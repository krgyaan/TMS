import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, inArray, isNull, notInArray, or } from "drizzle-orm";
import { access, readFile } from "fs/promises";
import { join } from "path";

import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { projects, tenderInfos, users } from "@/db/schemas";
import { emailLogs } from "@/db/schemas/email/email-log.schema";
import { whatsappLogs } from "@/db/schemas/integrations/whatsapp-logs.schema";
import { paymentRequests } from "@/db/schemas/operations";
import { instrumentChequeDetails, paymentInstruments } from "@/db/schemas/tendering/payment-requests.schema";
import { orderExtraCharges } from "@/db/schemas/operations/order-extra-charges.schema";
import { projectCashFlows } from "@/db/schemas/operations/project-cash-flows.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { saleInvoiceItems, saleInvoices } from "@/db/schemas/operations/sale-invoices.schema";
import { vendorWorkOrderItems } from "@/db/schemas/operations/vendor-work-order-items.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import type { NotificationDomain, RecipientSource } from "@/modules/notifications/dto/notification.dto";
import { WhatsappJidResolver } from "@/modules/notifications/helpers/whatsapp-jid.resolver";
import { NotificationsDispatcher } from "@/modules/notifications/notifications.dispatcher.service";
import { OpenwaService, type WhatsappSendContext } from "@/openwa/openwa.service";

import { normalizeVendorEmails, normalizeVendorNumbers } from "./vendor-contacts.util";
import { computePurchaseOrderContentHash, computeVendorWorkOrderContentHash } from "./vendor-document-hash.util";
import type { VendorDocType, VendorRecipientStore, VendorRecipients, VendorSendResult, VendorSendStatus } from "./vendor-dispatch.types";
import {
    mergeAccountEmails,
    mergeAccountNumbers,
    readRecipientStore,
    recipientEmails,
    recipientNumbers,
} from "./vendor-recipients.util";

const ACCOUNTS_MAILBOX = "accounts@volksenergie.in";
const COMPANY_NAME = "Volks Energie Pvt. Ltd.";
const WHATSAPP_GAP_MS = 1500;
/** A queued mail counts as claimed while it is this fresh, so a double click cannot duplicate it. */
const MAIL_CLAIM_WINDOW_MS = 15 * 60 * 1000;

const DOC_CONFIG: Record<VendorDocType, { label: string; prefix: string; referenceType: string; domain: NotificationDomain }> = {
    po: { label: "Purchase Order", prefix: "po", referenceType: "purchase_order", domain: "purchase_order" },
    vwo: { label: "Work Order", prefix: "vwo", referenceType: "vendor_work_order", domain: "vendor_work_order" },
    si: { label: "Sale Invoice", prefix: "si", referenceType: "sale_invoice", domain: "sale_invoice" },
};

const SI_APPROVED_STATUSES = new Set(["e_invoiced", "payment_received", "completed", "credit_note"]);

export interface CopyRequest {
    emails?: unknown;
    numbers?: unknown;
}

export interface PaymentDetailsRequest {
    paymentRequestId: number;
    emails?: string[];
    numbers?: string[];
}

interface LineItem {
    description: string | null;
    unit: string | null;
    qty: string;
    rate: string;
    gstRate: string;
    taxableAmount: string;
    gstAmount: string;
    totalAmount: string;
}

interface ChargeLine {
    label: string;
    taxableAmount: string;
    gstAmount: string;
    totalAmount: string;
}

interface VendorDocument {
    docType: VendorDocType;
    id: number;
    number: string;
    docDate: string | null;
    projectName: string | null;
    sellerName: string | null;
    vendorContactName: string | null;
    oeName: string | null;
    oePhone: string | null;
    oeEmail: string | null;
    shipToName: string | null;
    shippingAddress: string | null;
    sellerAddress: string | null;
    terms: Array<{ field?: string | null; value?: string | null }>;
    tenderNo: string | null;
    tenderName: string | null;
    raisedBy: number | null;
    requesterName: string | null;
    requesterEmail: string | null;
    requesterPhone: string | null;
    team: number | null;
    approved: boolean | null;
    /** Union of TL and Accounts choices, used for sending. */
    savedEmails: string[];
    savedNumbers: string[];
    /** The two groups as stored, so a writer can update only its own group. */
    recipientEmails: VendorRecipientStore;
    recipientNumbers: VendorRecipientStore;
    copySentAt: Date | null;
    pdfPath: string | null;
    items: LineItem[];
    charges: ChargeLine[];
}

type PaymentRow = typeof paymentRequests.$inferSelect & { paymentCompletedAt: Date | null };

const money = (value: string | number | null | undefined) =>
    Number(value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const sum = (values: string[]) => values.reduce((total, value) => total + Number(value ?? 0), 0);

const formatDate = (value: Date | string | null | undefined) => {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Selects the PDF whose content hash matches the current document, not merely the newest label. */
function pdfPathForHash(versions: unknown, contentHash: string): string | null {
    const entries = Object.entries((versions ?? {}) as Record<string, { path?: string; hash?: string }>);
    const match = entries.find(([, entry]) => entry?.path && entry.hash === contentHash);
    return match?.[1].path ?? null;
}

/** Sale invoices always regenerate their PDF on changes; the newest version is current. */
function latestPdfPath(versions: unknown): string | null {
    const entries = Object.entries((versions ?? {}) as Record<string, { path?: string }>).filter(([, entry]) => entry?.path);
    entries.sort(([a], [b]) => b.localeCompare(a));
    return entries[0]?.[1].path ?? null;
}

@Injectable()
export class VendorDispatchService {
    private readonly logger = new Logger(VendorDispatchService.name);
    private readonly inFlight = new Set<string>();

    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly notifications: NotificationsDispatcher,
        private readonly openwa: OpenwaService,
        private readonly jidResolver: WhatsappJidResolver,
    ) {}

    /**
     * Sends the document copy to every saved contact that has not received it yet.
     * Safe to call again: already-sent addresses are skipped.
     */
    async sendCopy(docType: VendorDocType, id: number, sentBy?: number | null): Promise<VendorSendResult> {
        return this.withDocumentLock(docType, id, () => this.sendCopyLocked(docType, id, sentBy));
    }

    private async sendCopyLocked(docType: VendorDocType, id: number, sentBy?: number | null): Promise<VendorSendResult> {
        const doc = await this.loadDocument(docType, id);
        const { label, prefix, referenceType, domain } = DOC_CONFIG[docType];

        if (doc.approved !== true) {
            throw new BadRequestException(`${label} must be approved by Accounts before it is sent to the vendor`);
        }

        const eventType = `${prefix}.copy_sent`;

        if (doc.savedEmails.length === 0 && doc.savedNumbers.length === 0) {
            return this.result("nothing_to_send");
        }

        const sent = await this.loadSentRecipients(docType, id, eventType);

        // If the provider delivered but stamping the document failed, recover the
        // copy-sent marker from confirmed delivery rows before deciding it is done.
        if (doc.copySentAt === null) {
            const allEmailsConfirmed = doc.savedEmails.every(email => sent.confirmedEmails.has(email));
            const allNumbersConfirmed = doc.savedNumbers.every(number => sent.confirmedNumbers.has(number));
            if (allEmailsConfirmed && allNumbersConfirmed) {
                await this.markCopySent(docType, id);
                doc.copySentAt = new Date();
            }
        }

        const emails = doc.savedEmails.filter(email => !sent.emails.has(email));
        const numbers = doc.savedNumbers.filter(number => !sent.numbers.has(number));
        if (emails.length === 0 && numbers.length === 0) {
            return this.result("already_sent");
        }
        if (!doc.pdfPath) {
            throw new BadRequestException(`No PDF has been generated for this ${label} yet`);
        }

        // Use the PDF whose content hash matches the current document, and fail before
        // any channel sends if that file is not on disk.
        const pdfAbsolutePath = join(process.cwd(), "uploads", doc.pdfPath);
        let pdfBase64: string | null = null;
        try {
            if (numbers.length > 0) {
                pdfBase64 = (await readFile(pdfAbsolutePath)).toString("base64");
            } else {
                await access(pdfAbsolutePath);
            }
        } catch {
            throw new BadRequestException(
                `The latest ${label} PDF is not available on the server. Regenerate the PDF and try again.`
            );
        }

        const fromUserId = doc.raisedBy ?? sentBy ?? null;
        if (fromUserId == null) {
            throw new BadRequestException(`No sender found for this ${label}`);
        }

        const result = this.result("sent");
        const cc = await this.buildCc(doc.raisedBy, doc.team);

        if (emails.length > 0) {
            try {
                const emailResult = await this.notifications.send({
                    channel: "email",
                    domain,
                    referenceId: id,
                    eventType,
                    fromUserId,
                    to: [{ type: "emails", emails }],
                    cc,
                    subject: this.copySubject(doc),
                    template: "vendor-document-copy",
                    data: this.copyData(doc),
                    attachments: { files: [doc.pdfPath] },
                });
                if (emailResult.success) {
                    // Queue acceptance is not delivery; only confirmed email_logs rows
                    // count towards emailSent and marking the copy as sent.
                    result.emailQueued = emails.length;
                    await this.supersedeFailedEmails(referenceType, id, eventType);
                } else {
                    result.failures.push(`email: ${emailResult.error ?? "send failed"}`);
                }
            } catch (error) {
                result.failures.push(`email: ${errorMessage(error)}`);
            }
        }

        if (numbers.length > 0 && pdfBase64) {
            const document = {
                base64: pdfBase64,
                mimetype: "application/pdf",
                filename: this.pdfFilename(doc),
                caption: this.copyCaption(doc),
            };
            for (const [index, number] of numbers.entries()) {
                if (index > 0) await wait(WHATSAPP_GAP_MS);
                try {
                    const delivery = await this.sendWhatsappDocument(number, document, {
                        eventType,
                        referenceType,
                        referenceId: id,
                        sentBy: sentBy ?? fromUserId,
                        metadata: { docType },
                    });
                    if (!delivery.simulated) result.whatsappSent += 1;
                } catch (error) {
                    result.failures.push(`whatsapp ${number}: ${errorMessage(error)}`);
                }
            }
        }

        if (result.emailSent + result.whatsappSent > 0 && doc.copySentAt === null) {
            await this.markCopySent(docType, id);
        }
        if (result.failures.length > 0) {
            this.logger.warn(`${label} #${id} vendor copy had failures: ${result.failures.join("; ")}`);
        }
        return result;
    }

    /**
     * Manual send used when no recipients were chosen at TL approval, and resend.
     * New recipients are accepted only until the first copy has gone out.
     */
    async submitCopy(docType: VendorDocType, id: number, input: CopyRequest | undefined, sentBy: number): Promise<VendorSendResult> {
        return this.withDocumentLock(docType, id, async () => {
            const emailList = input?.emails;
            const numberList = input?.numbers;
            const hasRecipients =
                (Array.isArray(emailList) && emailList.length > 0) || (Array.isArray(numberList) && numberList.length > 0);

            if (hasRecipients) {
                const doc = await this.loadDocument(docType, id);
                if (doc.copySentAt) {
                    throw new BadRequestException(`Recipients are locked once the ${DOC_CONFIG[docType].label} copy has been sent`);
                }
                const recipients: VendorRecipients = {
                    emails: normalizeVendorEmails(emailList),
                    numbers: normalizeVendorNumbers(numberList),
                };
                if (recipients.emails.length === 0 && recipients.numbers.length === 0) {
                    throw new BadRequestException("Add at least one email or WhatsApp number");
                }
                await this.saveRecipients(docType, id, recipients, doc);
            }

            return this.sendCopyLocked(docType, id, sentBy);
        });
    }

    /** Payment details to the vendor, for a payment request that is already payment_done. */
    async sendPaymentDetails(docType: VendorDocType, id: number, input: PaymentDetailsRequest, sentBy: number): Promise<VendorSendResult> {
        if (!input || typeof input !== "object") {
            throw new BadRequestException("Payment details request is required");
        }
        return this.withDocumentLock(docType, id, async () => {
            const doc = await this.loadDocument(docType, id);
            const { label, prefix, referenceType, domain } = DOC_CONFIG[docType];

            if (!doc.copySentAt) {
                throw new BadRequestException(`The ${label} copy has not been sent to the vendor yet`);
            }
            const payment = await this.loadPaymentRequest(docType, id, input.paymentRequestId);

            const emails = normalizeVendorEmails(input.emails);
            const numbers = normalizeVendorNumbers(input.numbers);
            const unknownEmail = emails.find(email => !doc.savedEmails.includes(email));
            if (unknownEmail) {
                throw new BadRequestException(`${unknownEmail} is not in the vendor's saved email list`);
            }
            const unknownNumber = numbers.find(number => !doc.savedNumbers.includes(number));
            if (unknownNumber) {
                throw new BadRequestException(`${unknownNumber} is not in the vendor's saved WhatsApp list`);
            }
            if (emails.length === 0 && numbers.length === 0) {
                throw new BadRequestException("Select at least one vendor email or WhatsApp number");
            }

            const eventType = `${prefix}.payment_sent`;
            const fromUserId = doc.raisedBy ?? sentBy;
            const result = this.result("sent");

            if (emails.length > 0) {
                try {
                    const emailResult = await this.notifications.send({
                        channel: "email",
                        domain,
                        referenceId: id,
                        eventType,
                        fromUserId,
                        to: [{ type: "emails", emails }],
                        cc: await this.buildCc(doc.raisedBy, doc.team),
                        subject: this.paymentSubject(doc, payment),
                        template: "vendor-payment-details",
                        data: this.paymentData(doc, payment),
                    });
                    if (emailResult.success) {
                        result.emailQueued = emails.length;
                    } else {
                        result.failures.push(`email: ${emailResult.error ?? "send failed"}`);
                    }
                } catch (error) {
                    result.failures.push(`email: ${errorMessage(error)}`);
                }
            }

            if (numbers.length > 0) {
                const text = this.paymentText(doc, payment);
                for (const [index, number] of numbers.entries()) {
                    if (index > 0) await wait(WHATSAPP_GAP_MS);
                    try {
                        const delivery = await this.sendWhatsappText(number, text, {
                            eventType,
                            referenceType,
                            referenceId: id,
                            sentBy,
                            metadata: { docType, paymentRequestId: payment.id },
                        });
                        if (!delivery.simulated) result.whatsappSent += 1;
                    } catch (error) {
                        result.failures.push(`whatsapp ${number}: ${errorMessage(error)}`);
                    }
                }
            }

            return result;
        });
    }

    /** Saved contacts plus the full mail and WhatsApp trail for one PO or VWO. */
    async getStatus(docType: VendorDocType, id: number) {
        const doc = await this.loadDocument(docType, id);
        const { prefix, referenceType } = DOC_CONFIG[docType];
        const copyEventType = `${prefix}.copy_sent`;
        const eventTypes = [copyEventType, `${prefix}.payment_sent`];
        const paymentDocFilter =
            docType === "po" ? eq(paymentRequests.purchaseOrderId, id) : eq(paymentRequests.vendorWorkOrderId, id);
        const invoiceDocFilter =
            docType === "po" ? eq(purchaseInvoices.purchaseOrderId, id) : eq(purchaseInvoices.vendorWorkOrderId, id);

        const [emailRows, whatsappRows, paidRows, invoiceRows] = await Promise.all([
            this.db
                .select({
                    eventType: emailLogs.eventType,
                    toEmails: emailLogs.toEmails,
                    status: emailLogs.status,
                    error: emailLogs.errorMessage,
                    metadata: emailLogs.templateData,
                    sentAt: emailLogs.sentAt,
                    createdAt: emailLogs.createdAt,
                })
                .from(emailLogs)
                .where(and(eq(emailLogs.referenceType, referenceType), eq(emailLogs.referenceId, id), inArray(emailLogs.eventType, eventTypes)))
                .orderBy(desc(emailLogs.createdAt)),
            this.db
                .select({
                    eventType: whatsappLogs.eventType,
                    chatId: whatsappLogs.chatId,
                    recipientPhone: whatsappLogs.recipientPhone,
                    status: whatsappLogs.status,
                    error: whatsappLogs.error,
                    metadata: whatsappLogs.metadata,
                    sentAt: whatsappLogs.sentAt,
                    createdAt: whatsappLogs.createdAt,
                })
                .from(whatsappLogs)
                .where(and(eq(whatsappLogs.referenceType, referenceType), eq(whatsappLogs.referenceId, id), inArray(whatsappLogs.eventType, eventTypes)))
                .orderBy(desc(whatsappLogs.createdAt)),
            docType === "si"
                ? Promise.resolve([])
                : (async () => {
                      const [opsPaid] = await this.db
                          .select({ id: paymentRequests.id })
                          .from(paymentRequests)
                          .where(and(paymentDocFilter, eq(paymentRequests.status, "payment_done")))
                          .limit(1);
                      if (opsPaid) return [opsPaid];
                      const chequeFilter =
                          docType === "po" ? eq(instrumentChequeDetails.purchaseOrderId, id) : eq(instrumentChequeDetails.vendorWorkOrderId, id);
                      return this.db
                          .select({ id: paymentInstruments.id })
                          .from(paymentInstruments)
                          .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
                          .where(
                              and(
                                  eq(paymentInstruments.instrumentType, "Cheque"),
                                  isNull(paymentInstruments.makerRequestId),
                                  chequeFilter,
                                  notInArray(paymentInstruments.status, ["PENDING", "ACCOUNTS_FORM_REJECTED", "CANCELLED_TORN", "CANCELLED"]),
                              ),
                          )
                          .limit(1);
                  })(),
            docType === "si"
                ? Promise.resolve([])
                : this.db.select({ id: purchaseInvoices.id }).from(purchaseInvoices).where(invoiceDocFilter).limit(1),
        ]);

        // A read reconciles a delivery that completed after the send response.
        if (!doc.copySentAt && (doc.savedEmails.length > 0 || doc.savedNumbers.length > 0)) {
            const confirmedEmails = new Set(
                emailRows
                    .filter(row => row.eventType === copyEventType && row.status === "sent")
                    .flatMap(row => row.toEmails ?? [])
                    .map(email => email.toLowerCase())
            );
            const confirmedNumbers = new Set(
                whatsappRows
                    .filter(
                        row =>
                            row.eventType === copyEventType &&
                            (row.status === "sent" || row.status === "delivery_unknown")
                    )
                    .map(row => row.recipientPhone)
                    .filter((phone): phone is string => !!phone)
            );
            if (
                doc.savedEmails.every(email => confirmedEmails.has(email)) &&
                doc.savedNumbers.every(number => confirmedNumbers.has(number))
            ) {
                await this.markCopySent(docType, id);
                doc.copySentAt = new Date();
            }
        }

        const trail = [
            ...emailRows.map(row => ({
                channel: "email" as const,
                eventType: row.eventType,
                recipients: row.toEmails ?? [],
                status: row.status,
                error: row.error,
                paymentRequestId: (row.metadata as { paymentRequestId?: number } | null)?.paymentRequestId ?? null,
                sentAt: row.sentAt,
                createdAt: row.createdAt,
            })),
            ...whatsappRows.map(row => ({
                channel: "whatsapp" as const,
                eventType: row.eventType,
                recipients: [row.recipientPhone ?? row.chatId],
                status: row.status,
                error: row.error,
                paymentRequestId: (row.metadata as { paymentRequestId?: number } | null)?.paymentRequestId ?? null,
                sentAt: row.sentAt,
                createdAt: row.createdAt,
            })),
        ].sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));

        const pdfAvailable = await this.pdfExists(doc.pdfPath);

        return {
            docType,
            id,
            approved: doc.approved,
            copySentAt: doc.copySentAt,
            savedEmails: doc.savedEmails,
            savedNumbers: doc.savedNumbers,
            recipients: {
                tl: { emails: doc.recipientEmails.tl, numbers: doc.recipientNumbers.tl },
                accounts: { emails: doc.recipientEmails.accounts, numbers: doc.recipientNumbers.accounts },
            },
            // Rejection stays available after approval until money moves or a vendor invoice arrives.
            rejectBlockedReason: docType === "si" ? null : paidRows.length > 0 ? "payment_done" : invoiceRows.length > 0 ? "invoice_received" : null,
            pendingReason: this.pendingReason(doc, pdfAvailable),
            trail,
        };
    }

    /**
     * Why a saved recipient set has not been dispatched yet. `null` means there is
     * nothing to explain: the copy went out, Accounts has not approved the document
     * yet (the approval sends it), or no recipients were saved.
     */
    private pendingReason(doc: VendorDocument, pdfAvailable: boolean): "no_pdf" | "not_sent" | null {
        if (doc.copySentAt || doc.approved !== true) return null;
        if (doc.savedEmails.length === 0 && doc.savedNumbers.length === 0) return null;
        return pdfAvailable ? "not_sent" : "no_pdf";
    }

    private async pdfExists(relativePath: string | null): Promise<boolean> {
        if (!relativePath) return false;
        try {
            await access(join(process.cwd(), "uploads", relativePath));
            return true;
        } catch {
            return false;
        }
    }

    // ---- Loading ----

    private async loadDocument(docType: VendorDocType, id: number): Promise<VendorDocument> {
        if (docType === "po") {
            const [po] = await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1);
            if (!po) throw new NotFoundException("Purchase Order not found");

            const products = await this.db
                .select()
                .from(purchaseOrderProducts)
                .where(eq(purchaseOrderProducts.purchaseOrderId, id))
                .orderBy(asc(purchaseOrderProducts.id));
            const charges = await this.db
                .select()
                .from(orderExtraCharges)
                .where(eq(orderExtraCharges.purchaseOrderId, id))
                .orderBy(asc(orderExtraCharges.id));

            const emailStore = readRecipientStore(po.vendorSendEmails);
            const numberStore = readRecipientStore(po.vendorSendNumbers);
            const creator = po.poRaisedBy != null ? await this.loadUser(po.poRaisedBy) : null;
            const tender = po.tenderId != null ? await this.loadTender(po.tenderId) : null;
            const contentHash = computePurchaseOrderContentHash(po, products, charges);

            return {
                docType,
                id,
                number: po.poNumber ?? `PO #${id}`,
                docDate: po.poDate,
                projectName: po.projectName,
                sellerName: po.sellerName,
                vendorContactName: po.vendorContactPersonName,
                oeName: po.contactPersonName,
                oePhone: po.contactPersonPhone,
                oeEmail: po.contactPersonEmail,
                shipToName: po.shipToName,
                shippingAddress: po.shippingAddress,
                sellerAddress: po.sellerAddress,
                terms: Array.isArray(po.termsAndConditions) ? po.termsAndConditions : [],
                tenderNo: tender?.tenderNo ?? null,
                tenderName: tender?.tenderName ?? null,
                raisedBy: po.poRaisedBy,
                requesterName: creator?.name ?? po.contactPersonName,
                requesterEmail: creator?.email ?? po.contactPersonEmail,
                requesterPhone: creator?.mobile ?? po.contactPersonPhone,
                team: po.team,
                approved: po.poApproved,
                savedEmails: recipientEmails(emailStore),
                savedNumbers: recipientNumbers(numberStore),
                recipientEmails: emailStore,
                recipientNumbers: numberStore,
                copySentAt: po.vendorCopySentAt,
                pdfPath: pdfPathForHash(po.generatedPdfVersions, contentHash),
                items: products.map(product => ({
                    description: product.description,
                    unit: product.unit,
                    qty: product.qty,
                    rate: product.rate,
                    gstRate: product.gstRate,
                    taxableAmount: product.taxableAmount,
                    gstAmount: product.gstAmount,
                    totalAmount: product.totalAmount,
                })),
                charges: charges.map(charge => ({
                    label: charge.label,
                    taxableAmount: charge.taxableAmount,
                    gstAmount: charge.gstAmount,
                    totalAmount: charge.totalAmount,
                })),
            };
        }

        if (docType === "si") {
            const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id)).limit(1);
            if (!si) throw new NotFoundException("Sale Invoice not found");

            const items = await this.db
                .select()
                .from(saleInvoiceItems)
                .where(eq(saleInvoiceItems.saleInvoiceId, id))
                .orderBy(asc(saleInvoiceItems.id));
            const [project] = si.projectId
                ? await this.db
                      .select({ projectName: projects.projectName })
                      .from(projects)
                      .where(eq(projects.id, si.projectId))
                      .limit(1)
                : [];
            const emailStore = readRecipientStore(si.vendorSendEmails);
            const numberStore = readRecipientStore(si.vendorSendNumbers);
            const creator = si.raisedBy != null ? await this.loadUser(si.raisedBy) : null;
            const tender = si.tenderId != null ? await this.loadTender(si.tenderId) : null;

            return {
                docType,
                id,
                number: si.invoiceNumber ?? `SI #${id}`,
                docDate: si.invoiceDate,
                projectName: project?.projectName ?? null,
                sellerName: si.billingCustomerName,
                vendorContactName: si.billingContactPerson ?? si.billingCustomerName,
                oeName: si.projectManagerName,
                oePhone: si.projectManagerPhone,
                oeEmail: si.projectManagerEmail,
                shipToName: si.shippingCustomerName,
                shippingAddress: si.shippingAddress,
                sellerAddress: si.billingAddress,
                terms: [],
                tenderNo: tender?.tenderNo ?? null,
                tenderName: tender?.tenderName ?? null,
                raisedBy: si.raisedBy,
                requesterName: creator?.name ?? si.projectManagerName ?? si.billingContactPerson,
                requesterEmail: creator?.email ?? si.projectManagerEmail ?? si.billingEmail,
                requesterPhone: creator?.mobile ?? si.projectManagerPhone ?? si.billingPhone,
                team: si.team,
                approved: SI_APPROVED_STATUSES.has(si.status ?? ""),
                savedEmails: recipientEmails(emailStore),
                savedNumbers: recipientNumbers(numberStore),
                recipientEmails: emailStore,
                recipientNumbers: numberStore,
                copySentAt: si.vendorCopySentAt,
                pdfPath: latestPdfPath(si.generatedPdfVersions),
                items: items.map(item => {
                    const qty = Number(item.quantity ?? 0);
                    const rate = Number(item.rate ?? 0);
                    const taxableAmount = Number(item.amount ?? qty * rate);
                    const gstAmount = Number(item.gstAmount ?? 0);
                    return {
                        description: item.itemDescription,
                        unit: item.unit,
                        qty: String(item.quantity ?? 0),
                        rate: String(item.rate ?? 0),
                        gstRate: String(item.gstRate ?? 0),
                        taxableAmount: String(taxableAmount),
                        gstAmount: String(gstAmount),
                        totalAmount: String(item.totalAmount ?? taxableAmount + gstAmount),
                    };
                }),
                charges: [],
            };
        }

        const [wo] = await this.db.select().from(vendorWorkOrders).where(eq(vendorWorkOrders.id, id)).limit(1);
        if (!wo) throw new NotFoundException("Vendor Work Order not found");

        const items = await this.db
            .select()
            .from(vendorWorkOrderItems)
            .where(eq(vendorWorkOrderItems.vendorWorkOrderId, id))
            .orderBy(asc(vendorWorkOrderItems.id));
        const charges = await this.db
            .select()
            .from(orderExtraCharges)
            .where(eq(orderExtraCharges.vendorWorkOrderId, id))
            .orderBy(asc(orderExtraCharges.id));

        const emailStore = readRecipientStore(wo.vendorSendEmails);
        const numberStore = readRecipientStore(wo.vendorSendNumbers);
        const creator = wo.woRaisedBy != null ? await this.loadUser(wo.woRaisedBy) : null;
        const tender = wo.tenderId != null ? await this.loadTender(wo.tenderId) : null;
        const contentHash = computeVendorWorkOrderContentHash(wo, items, charges);

        return {
            docType,
            id,
            number: wo.woNumber ?? `WO #${id}`,
            docDate: wo.woDate,
            projectName: wo.projectName,
            sellerName: wo.sellerName,
            vendorContactName: wo.vendorContactPersonName,
            oeName: wo.contactPersonName,
            oePhone: wo.contactPersonPhone,
            oeEmail: wo.contactPersonEmail,
            shipToName: wo.shipToName,
            shippingAddress: wo.shippingAddress,
            sellerAddress: wo.sellerAddress,
            terms: Array.isArray(wo.termsAndConditions) ? wo.termsAndConditions : [],
            tenderNo: tender?.tenderNo ?? null,
            tenderName: tender?.tenderName ?? null,
            raisedBy: wo.woRaisedBy,
            requesterName: creator?.name ?? wo.contactPersonName,
            requesterEmail: creator?.email ?? wo.contactPersonEmail,
            requesterPhone: creator?.mobile ?? wo.contactPersonPhone,
            team: wo.team,
            approved: wo.woApproved,
            savedEmails: recipientEmails(emailStore),
            savedNumbers: recipientNumbers(numberStore),
            recipientEmails: emailStore,
            recipientNumbers: numberStore,
            copySentAt: wo.vendorCopySentAt,
            pdfPath: pdfPathForHash(wo.generatedPdfVersions, contentHash),
            items: items.map(item => ({
                description: item.description,
                unit: null,
                qty: item.qty,
                rate: item.rate,
                gstRate: item.gstRate,
                taxableAmount: item.taxableAmount,
                gstAmount: item.gstAmount,
                totalAmount: item.totalAmount,
            })),
            charges: charges.map(charge => ({
                label: charge.label,
                taxableAmount: charge.taxableAmount,
                gstAmount: charge.gstAmount,
                totalAmount: charge.totalAmount,
            })),
        };
    }

    private async loadUser(userId: number) {
        const [user] = await this.db
            .select({ name: users.name, email: users.email, mobile: users.mobile })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);
        return user ?? null;
    }

    private async loadTender(tenderId: number) {
        const [tender] = await this.db
            .select({ tenderNo: tenderInfos.tenderNo, tenderName: tenderInfos.tenderName })
            .from(tenderInfos)
            .where(eq(tenderInfos.id, tenderId))
            .limit(1);
        return tender ?? null;
    }

    private async loadPaymentRequest(docType: VendorDocType, id: number, paymentRequestId: number): Promise<PaymentRow> {
        if (!Number.isInteger(paymentRequestId)) {
            throw new BadRequestException("paymentRequestId must be an integer");
        }
        const documentFilter =
            docType === "po" ? eq(paymentRequests.purchaseOrderId, id) : eq(paymentRequests.vendorWorkOrderId, id);
        const [payment] = await this.db
            .select()
            .from(paymentRequests)
            .where(and(eq(paymentRequests.id, paymentRequestId), documentFilter))
            .limit(1);
        if (!payment) throw new NotFoundException("Payment request not found for this document");
        if (payment.status !== "payment_done") {
            throw new BadRequestException("Payment details can be sent only after the payment is marked done");
        }

        // Resolve the actual payment-completion timestamp; updatedAt changes when
        // invoice/UTR fields are edited later.
        const [flow] = await this.db
            .select({ createdAt: projectCashFlows.createdAt })
            .from(projectCashFlows)
            .where(
                and(
                    eq(projectCashFlows.referenceType, "payment_request"),
                    eq(projectCashFlows.referenceId, payment.id),
                    eq(projectCashFlows.eventType, "payment_paid")
                )
            )
            .orderBy(desc(projectCashFlows.createdAt))
            .limit(1);

        return { ...payment, paymentCompletedAt: flow?.createdAt ?? payment.updatedAt };
    }

    /**
     * Addresses that already received this event, or whose send is still in
     * flight. Simulated outcomes (`test`, `skipped_dry_run`) are audit-only and
     * remain retryable. A queued mail is claimed for a short window so a double
     * click cannot duplicate it; a crashed claim becomes retryable again.
     */
    private async loadSentRecipients(
        docType: VendorDocType,
        id: number,
        eventType: string,
        includeClaims = true
    ) {
        const { referenceType } = DOC_CONFIG[docType];
        const claimedAfter = new Date(Date.now() - MAIL_CLAIM_WINDOW_MS);
        const emailRows = await this.db
            .select({ toEmails: emailLogs.toEmails, status: emailLogs.status })
            .from(emailLogs)
            .where(
                and(
                    eq(emailLogs.referenceType, referenceType),
                    eq(emailLogs.referenceId, id),
                    eq(emailLogs.eventType, eventType),
                    includeClaims
                        ? or(
                              eq(emailLogs.status, "sent"),
                              and(inArray(emailLogs.status, ["pending", "sending"]), gt(emailLogs.createdAt, claimedAfter))
                          )
                        : eq(emailLogs.status, "sent"),
                )
            );
        const numberRows = await this.db
            .select({ phone: whatsappLogs.recipientPhone, status: whatsappLogs.status })
            .from(whatsappLogs)
            .where(
                and(
                    eq(whatsappLogs.referenceType, referenceType),
                    eq(whatsappLogs.referenceId, id),
                    eq(whatsappLogs.eventType, eventType),
                    includeClaims
                        ? inArray(whatsappLogs.status, ["sent", "delivery_unknown", "sending"])
                        : inArray(whatsappLogs.status, ["sent", "delivery_unknown"]),
                )
            );

        const emailSet = (rows: typeof emailRows) =>
            new Set(rows.flatMap(row => row.toEmails ?? []).map(email => email.toLowerCase()));
        const numberSet = (rows: typeof numberRows) =>
            new Set(rows.map(row => row.phone).filter((phone): phone is string => !!phone));

        return {
            emails: emailSet(emailRows),
            numbers: numberSet(numberRows),
            confirmedEmails: emailSet(emailRows.filter(row => row.status === "sent")),
            confirmedNumbers: numberSet(
                numberRows.filter(row => row.status === "sent" || row.status === "delivery_unknown")
            ),
        };
    }

    // ---- Writes ----

    private async saveRecipients(docType: VendorDocType, id: number, recipients: VendorRecipients, doc: VendorDocument) {
        // Manual recipients join the Accounts group; TL choices are never overwritten.
        const emails = mergeAccountEmails(doc.recipientEmails, recipients.emails);
        const numbers = mergeAccountNumbers(doc.recipientNumbers, recipients.numbers);
        if (docType === "po") {
            await this.db
                .update(purchaseOrders)
                .set({ vendorSendEmails: emails, vendorSendNumbers: numbers, updatedAt: new Date() })
                .where(eq(purchaseOrders.id, id));
        } else if (docType === "si") {
            await this.db
                .update(saleInvoices)
                .set({ vendorSendEmails: emails, vendorSendNumbers: numbers, updatedAt: new Date() })
                .where(eq(saleInvoices.id, id));
        } else {
            await this.db
                .update(vendorWorkOrders)
                .set({ vendorSendEmails: emails, vendorSendNumbers: numbers, updatedAt: new Date() })
                .where(eq(vendorWorkOrders.id, id));
        }
    }

    private async markCopySent(docType: VendorDocType, id: number) {
        const sentAt = new Date();
        if (docType === "po") {
            await this.db.update(purchaseOrders).set({ vendorCopySentAt: sentAt }).where(eq(purchaseOrders.id, id));
        } else if (docType === "si") {
            await this.db.update(saleInvoices).set({ vendorCopySentAt: sentAt }).where(eq(saleInvoices.id, id));
        } else {
            await this.db.update(vendorWorkOrders).set({ vendorCopySentAt: sentAt }).where(eq(vendorWorkOrders.id, id));
        }
    }

    /** A successful resend covers every unsent address, so older failed rows must not be retried by the email cron. */
    private async supersedeFailedEmails(referenceType: string, id: number, eventType: string) {
        await this.db
            .update(emailLogs)
            .set({ status: "superseded" })
            .where(and(eq(emailLogs.referenceType, referenceType), eq(emailLogs.referenceId, id), eq(emailLogs.eventType, eventType), eq(emailLogs.status, "failed")));
    }

    // ---- Transport ----

    private async sendWhatsappDocument(
        number: string,
        document: { base64: string; mimetype: string; filename: string; caption: string },
        ctx: Omit<WhatsappSendContext, "recipientPhone">,
    ) {
        const chatId = await this.resolveWhatsappChat(number);
        return this.openwa.sendDocument(chatId, document, { ...ctx, recipientPhone: number });
    }

    private async sendWhatsappText(number: string, text: string, ctx: Omit<WhatsappSendContext, "recipientPhone">) {
        const chatId = await this.resolveWhatsappChat(number);
        return this.openwa.sendText(chatId, text, undefined, { ...ctx, recipientPhone: number });
    }

    /** In development every WhatsApp message goes to the dev user, like the email override. */
    private async resolveWhatsappChat(number: string): Promise<string> {
        if (process.env.NODE_ENV === "development") {
            const devJid = await this.jidResolver.toJid(this.devUserId());
            if (!devJid) throw new BadRequestException("Development WhatsApp number is not configured");
            return devJid;
        }
        const jid = this.jidResolver.fromPhone(number);
        if (!jid) throw new BadRequestException(`Invalid WhatsApp number ${number}`);
        return jid;
    }

    private devUserId(): number {
        const raw = Number(process.env.DEV_OVERRIDE_USER_ID ?? 13);
        return Number.isInteger(raw) && raw > 0 ? raw : 13;
    }

    /**
     * Accounts mailbox plus the Admin and Team Leader of the creator's team (same pattern as
     * the RFQ mail). Role resolution filters on `users.team`, while newer accounts may only
     * have `primaryTeamId`, so both are included and de-duplicated.
     */
    private async buildCc(raisedBy: number | null, team: number | null): Promise<RecipientSource[]> {
        let teamIds: number[] = [];
        if (raisedBy != null) {
            const [creator] = await this.db
                .select({ primaryTeamId: users.primaryTeamId, team: users.team })
                .from(users)
                .where(eq(users.id, raisedBy))
                .limit(1);
            teamIds = [creator?.team, creator?.primaryTeamId]
                .filter((value): value is number => value != null)
                .map(value => Number(value));
        }
        if (teamIds.length === 0 && team != null) {
            teamIds = [Number(team)];
        }

        const cc: RecipientSource[] = [{ type: "emails", emails: [ACCOUNTS_MAILBOX] }];
        for (const teamId of [...new Set(teamIds)]) {
            cc.push({ type: "role", role: "Admin", teamId }, { type: "role", role: "Team Leader", teamId });
        }
        return cc;
    }

    // ---- Vendor-facing content (TDS and internal remarks are never included) ----

    private documentHeader(doc: VendorDocument) {
        return {
            docLabel: DOC_CONFIG[doc.docType].label,
            docNo: doc.number,
            projectName: doc.projectName ?? "-",
            greetingName: doc.vendorContactName || `${doc.sellerName ?? "Vendor"} Team`,
            oeName: doc.oeName ?? "",
            oePhone: doc.oePhone ?? "",
            oeEmail: doc.oeEmail ?? "",
            companyName: COMPANY_NAME,
        };
    }

    private copyData(doc: VendorDocument) {
        const grandTotal = sum(doc.items.map(item => item.totalAmount)) + sum(doc.charges.map(charge => charge.totalAmount));
        const totalTaxable = sum(doc.items.map(item => item.taxableAmount)) + sum(doc.charges.map(charge => charge.taxableAmount));
        const totalGst = sum(doc.items.map(item => item.gstAmount)) + sum(doc.charges.map(charge => charge.gstAmount));

        return {
            ...this.documentHeader(doc),
            docShortLabel: doc.docType === "po" ? "PO" : doc.docType === "si" ? "SI" : "WO",
            isSaleInvoice: doc.docType === "si",
            docDate: formatDate(doc.docDate),
            tenderRef: [doc.tenderNo, doc.tenderName].filter(Boolean).join(" – "),
            billingAddress: doc.sellerAddress?.trim() || "-",
            shippingAddress:
                [doc.shipToName, doc.shippingAddress].filter(value => !!value?.trim()).join(", ") || "-",
            deliveryTime: this.termValue(doc.terms, ["Delivery Period", "Delivery Time"]),
            paymentTerms: this.termValue(doc.terms, ["Payment Terms"]),
            requesterName: doc.requesterName ?? "",
            requesterEmail: doc.requesterEmail ?? "",
            requesterPhone: doc.requesterPhone ?? "",
            items: doc.items.map(item => ({
                description: item.description ?? "",
                qty: Number(item.qty),
                unit: item.unit?.trim().toUpperCase() || "NOS",
                rate: money(item.rate),
                gstRate: Number(item.gstRate),
                amount: money(item.taxableAmount),
                gstAmount: money(item.gstAmount),
                total: money(item.totalAmount),
            })),
            charges: doc.charges.map(charge => ({
                label: charge.label,
                amount: money(charge.taxableAmount),
                gstAmount: money(charge.gstAmount),
                total: money(charge.totalAmount),
            })),
            hasCharges: doc.charges.length > 0,
            totalTaxable: money(totalTaxable),
            totalGst: money(totalGst),
            grandTotal: money(grandTotal),
            shipToName: doc.shipToName ?? "",
        };
    }

    /** First non-empty terms entry matching one of the given field names. */
    private termValue(terms: VendorDocument["terms"], fieldNames: string[]): string {
        const wanted = fieldNames.map(name => name.toLowerCase());
        const entry = terms.find(term => {
            const field = String(term.field ?? "").trim().toLowerCase();
            const value = String(term.value ?? "").trim();
            return wanted.includes(field) && value !== "";
        });
        return String(entry?.value ?? "").trim() || "-";
    }

    private paymentData(doc: VendorDocument, payment: PaymentRow) {
        const gross = Number(payment.amount ?? 0);
        const tds = Number(payment.actualTdsDeducted ?? 0);
        return {
            ...this.documentHeader(doc),
            paymentRequestId: payment.id,
            paymentRequestNo: payment.requestNo ?? `PR #${payment.id}`,
            paymentDate: formatDate(payment.paymentCompletedAt),
            utr: payment.utrNumber ?? "-",
            grossAmount: money(gross),
            tdsDeducted: money(tds),
            netPaid: money(gross - tds),
        };
    }

    private copySubject(doc: VendorDocument) {
        return `${DOC_CONFIG[doc.docType].label} ${doc.number} – ${doc.projectName ?? "Project"} – ${COMPANY_NAME}`;
    }

    private paymentSubject(doc: VendorDocument, payment: PaymentRow) {
        return `Payment Details – ${DOC_CONFIG[doc.docType].label} ${doc.number} – UTR ${payment.utrNumber ?? "N/A"}`;
    }

    private copyCaption(doc: VendorDocument) {
        const data = this.copyData(doc);
        return [
            `Dear ${data.greetingName}, please find attached ${data.docLabel} ${data.docNo} dated ${data.docDate} for ${data.projectName}.`,
            `Grand Total: ₹${data.grandTotal} (incl. GST). Kindly acknowledge receipt.`,
            `– ${data.oeName}, ${data.oePhone}, ${COMPANY_NAME}`,
        ].join("\n");
    }

    private paymentText(doc: VendorDocument, payment: PaymentRow) {
        const data = this.paymentData(doc, payment);
        return [
            `Payment details for ${data.docLabel} ${data.docNo} (${data.projectName}):`,
            `Amount: ₹${data.grossAmount}`,
            `TDS deducted: ₹${data.tdsDeducted}`,
            `Net paid: ₹${data.netPaid}`,
            `UTR: ${data.utr}`,
            `Kindly confirm receipt.`,
            `– ${data.oeName}, ${data.oePhone}, ${COMPANY_NAME}`,
        ].join("\n");
    }

    private pdfFilename(doc: VendorDocument) {
        return `${DOC_CONFIG[doc.docType].label.replace(/\s+/g, "_")}_${doc.number.replace(/[/\\]/g, "_")}.pdf`;
    }

    // ---- Helpers ----

    private result(status: VendorSendStatus): VendorSendResult {
        return { status, emailSent: 0, emailQueued: 0, whatsappSent: 0, failures: [] };
    }

    /** One vendor send per document at a time, so a double click cannot send twice. */
    private async withDocumentLock<T>(docType: VendorDocType, id: number, work: () => Promise<T>): Promise<T> {
        const key = `${docType}:${id}`;
        if (this.inFlight.has(key)) {
            throw new ConflictException("A vendor send is already in progress for this document");
        }
        this.inFlight.add(key);
        try {
            return await work();
        } finally {
            this.inFlight.delete(key);
        }
    }
}
