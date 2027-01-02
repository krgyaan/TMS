import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { SandboxConfig } from "@/config/sandbox.config";
import { DRIZZLE } from "@/db/database.module";
import { sandboxEInvoices, sandboxEwayBills, type SandboxEInvoice } from "@/db/schemas/integrations/sandbox.schema";
import { saleInvoiceItems, saleInvoices } from "@/db/schemas/operations/sale-invoices.schema";
import type { DbInstance } from "@db";
import type { SandboxLogger } from "../../audit/sandbox-api-log.store";
import { SandboxBusinessError, SandboxError, SandboxValidationError } from "../../errors/sandbox.errors";
import { SandboxClient } from "../../client/sandbox.client";
import { SANDBOX_CONFIG } from "../../sandbox.constants";
import { EInvoiceAuthService } from "./einvoice-auth.service";
import { buildEInvoicePayload, round2, toNicDate } from "./einvoice-payload.builder";
import type { EInvoiceInput, EInvoiceItemInput, EInvoicePayload } from "./einvoice.types";
import { assertEInvoiceConfigured, assertEInvoiceReady, isValidGstin } from "./einvoice-validator";
import { VendorDispatchService } from "@/modules/operations/vendor-dispatch/vendor-dispatch.service";
import { SaleInvoiceService } from "@/modules/operations/sale-invoices/sale-invoice.service";

interface GenerateEInvoiceResponse {
    code?: number;
    data?: {
        Status?: number;
        ErrorDetails?: Array<{ ErrorCode?: string; ErrorMessage?: string }> | null;
        InfoDtls?: Array<{ InfCd?: string; Desc?: unknown }> | null;
        Data?: {
            Irn?: string;
            AckNo?: number | string;
            AckDt?: string;
            SignedInvoice?: string;
            SignedQRCode?: string;
        };
        Irn?: string;
        AckNo?: number | string;
        AckDt?: string;
        SignedInvoice?: string;
        SignedQRCode?: string;
    };
    transaction_id?: string;
}

interface GetEInvoiceResponse {
    code?: number;
    data?: {
        Status?: number;
        ErrorDetails?: Array<{ ErrorCode?: string; ErrorMessage?: string }> | null;
        Data?: {
            Irn?: string;
            AckNo?: number | string;
            AckDt?: string;
            SignedInvoice?: string;
            SignedQRCode?: string;
            Status?: string;
        } | null;
    };
    transaction_id?: string;
}

interface CancelEInvoiceResponse {
    code?: number;
    data?: {
        Status?: number;
        ErrorDetails?: Array<{ ErrorCode?: string; ErrorMessage?: string }> | null;
        Data?: { Irn?: string; CancelDate?: string } | null;
    };
    transaction_id?: string;
}

interface GeneratePdfResponse {
    code?: number;
    data?: { "e-invoice_pdf_url"?: string; irn?: string };
    transaction_id?: string;
}

export interface EInvoiceHistoryItem {
    id: number;
    status: EInvoiceStatusView["status"];
    irn: string | null;
    ackNo: string | null;
    ackDate: string | null;
    generatedAt: string | null;
    cancelledAt: string | null;
}

export interface EInvoiceStatusView {
    status: "not_generated" | "pending" | "generated" | "cancelled" | "failed";
    saleInvoiceId: number;
    irn: string | null;
    ackNo: string | null;
    ackDate: string | null;
    generatedAt: string | null;
    cancelledAt: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    cancelledHistory: EInvoiceHistoryItem[];
}

export interface EInvoicePdfResult {
    generated: boolean;
    version?: string;
    error?: string;
}

export interface EInvoiceCancelView extends EInvoiceStatusView {
    pdfGeneration: EInvoicePdfResult;
}

const DUPLICATE_IRN_CODES = new Set(["2150", "2278"]);

@Injectable()
export class EInvoiceService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger,
        @Inject(SANDBOX_CONFIG) private readonly config: SandboxConfig,
        private readonly client: SandboxClient,
        private readonly auth: EInvoiceAuthService,
        private readonly saleInvoices: SaleInvoiceService,
        private readonly vendorDispatch?: VendorDispatchService
    ) {}

    async getStatus(saleInvoiceId: number): Promise<EInvoiceStatusView> {
        const rows = await this.db.select().from(sandboxEInvoices).where(eq(sandboxEInvoices.saleInvoiceId, saleInvoiceId)).orderBy(desc(sandboxEInvoices.id));
        const active = rows.find(row => row.status !== "cancelled") ?? rows[0] ?? null;

        return this.toView(
            saleInvoiceId,
            active,
            rows.filter(row => row.status === "cancelled")
        );
    }

    async generate(
        saleInvoiceId: number,
        userId: number,
        document?: { invoiceNumber?: string; invoiceDate?: string },
    ): Promise<{ status: string; dryRun: boolean; payload?: EInvoicePayload; record?: EInvoiceStatusView }> {
        assertEInvoiceConfigured(this.config);

        const invoice = await this.loadInvoice(saleInvoiceId);

        if (invoice.status !== "approved" && invoice.status !== "e_invoiced" && invoice.status !== "cancelled") {
            throw new BadRequestException(
                `e-Invoice can only be generated after Accounts approval (current status: ${invoice.status})`
            );
        }

        const existing = await this.findActiveRecord(saleInvoiceId);

        if (existing?.status === "generated") {
            await this.regenerateSaleInvoicePdf(saleInvoiceId, "existing-generated");
            return { status: "generated", dryRun: false, record: await this.viewFor(saleInvoiceId, existing) };
        }

        if (!document?.invoiceNumber || !document?.invoiceDate) {
            throw new BadRequestException("Invoice number and invoice date are required");
        }
        const invoiceWithDocument = await this.saleInvoices.updateEInvoiceDocument(
            saleInvoiceId,
            { invoiceNumber: document.invoiceNumber, invoiceDate: document.invoiceDate },
            userId,
        );
        const input = await this.buildInput(saleInvoiceId, invoiceWithDocument);
        assertEInvoiceReady(input, this.config);
        const payload = buildEInvoicePayload(input);

        if (this.config.dryRun) {
            this.logger.info("Sandbox e-Invoice dry run", {
                saleInvoiceId,
                userId,
                invoiceNumber: input.invoiceNumber,
                total: payload.ValDtls.TotInvVal,
            });

            return { status: "dry_run", dryRun: true, payload };
        }

        const documentConflict = await this.findByDocument(input);

        if (documentConflict && documentConflict.saleInvoiceId !== saleInvoiceId) {
            throw new BadRequestException("Another sale invoice already uses this document number and date for e-invoicing");
        }

        const record = await this.upsertPending(input, existing);

        try {
            const response = await this.generateWithIrp(payload);
            const data = response.data?.data;
            const irn = data?.Data?.Irn ?? data?.Irn;
            const ackNo = data?.Data?.AckNo ?? data?.AckNo;
            const ackDt = data?.Data?.AckDt ?? data?.AckDt;
            const signedInvoice = data?.Data?.SignedInvoice ?? data?.SignedInvoice;
            const signedQr = data?.Data?.SignedQRCode ?? data?.SignedQRCode;

            if (data?.Status === 1 && irn) {
                const updated = await this.markGenerated(record.id, {
                    irn,
                    ackNo: ackNo != null ? String(ackNo) : null,
                    ackDate: ackDt ?? null,
                    signedInvoice: signedInvoice ?? null,
                    signedQr: signedQr ?? null,
                    transactionId: response.transactionId,
                });
                await this.markSaleInvoiceEInvoiced(saleInvoiceId);
                await this.regenerateSaleInvoicePdf(saleInvoiceId, "generate");
                this.vendorDispatch
                    ?.sendCopy("si", saleInvoiceId, userId)
                    .catch(err => this.logger.warn(`Sale Invoice customer copy dispatch failed for SI #${saleInvoiceId}: ${err}`));

                this.logger.info("Sandbox e-Invoice generated", { saleInvoiceId, irn, transactionId: response.transactionId });

                return { status: "generated", dryRun: false, record: await this.viewFor(saleInvoiceId, updated) };
            }

            const error = data?.ErrorDetails?.[0];

            if (error?.ErrorCode && DUPLICATE_IRN_CODES.has(error.ErrorCode)) {
                const recovered = await this.fetchByDocument(input);

                if (recovered?.irn) {
                    const updated = await this.markGenerated(record.id, {
                        irn: recovered.irn,
                        ackNo: recovered.ackNo,
                        ackDate: recovered.ackDate,
                        signedInvoice: recovered.signedInvoice,
                        signedQr: recovered.signedQr,
                        transactionId: response.transactionId,
                    });
                    await this.markSaleInvoiceEInvoiced(saleInvoiceId);
                    await this.regenerateSaleInvoicePdf(saleInvoiceId, "duplicate-recovery");
                    this.vendorDispatch
                        ?.sendCopy("si", saleInvoiceId, userId)
                        .catch(err => this.logger.warn(`Sale Invoice customer copy dispatch failed for SI #${saleInvoiceId}: ${err}`));

                    return { status: "generated", dryRun: false, record: await this.viewFor(saleInvoiceId, updated) };
                }
            }

            throw new SandboxBusinessError(error?.ErrorMessage ?? "Sandbox rejected the e-invoice", {
                transactionId: response.transactionId,
                providerCode: error?.ErrorCode ?? null,
            });
        } catch (error) {
            await this.markFailed(record.id, error);
            throw error;
        }
    }

    async cancel(saleInvoiceId: number, reasonCode: string, remark: string): Promise<EInvoiceCancelView> {
        assertEInvoiceConfigured(this.config);

        const row = await this.findActiveRecord(saleInvoiceId);

        if (!row) {
            const [cancelled] = await this.db
                .select()
                .from(sandboxEInvoices)
                .where(and(eq(sandboxEInvoices.saleInvoiceId, saleInvoiceId), eq(sandboxEInvoices.status, "cancelled")))
                .orderBy(desc(sandboxEInvoices.id))
                .limit(1);

            if (cancelled) {
                await this.markSaleInvoiceCancelled(saleInvoiceId);
                const pdfGeneration = await this.regenerateSaleInvoicePdf(saleInvoiceId, "already-cancelled");
                return { ...(await this.getStatus(saleInvoiceId)), pdfGeneration };
            }

            throw new NotFoundException("No e-invoice exists for this sale invoice");
        }

        if (row.status !== "generated" || !row.irn) {
            throw new BadRequestException("Only a generated e-invoice can be cancelled");
        }

        const [activeEwayBill] = await this.db
            .select({ id: sandboxEwayBills.id, ewayBillNo: sandboxEwayBills.ewayBillNo })
            .from(sandboxEwayBills)
            .where(and(eq(sandboxEwayBills.saleInvoiceId, saleInvoiceId), eq(sandboxEwayBills.status, "generated")))
            .limit(1);

        if (activeEwayBill) {
            throw new BadRequestException(`Cancel the active e-Way Bill (${activeEwayBill.ewayBillNo ?? "generated"}) before cancelling this e-invoice.`);
        }

        const token = await this.auth.getAccessToken();
        const response = await this.client.request<CancelEInvoiceResponse>({
            operation: "einvoice.cancel",
            path: `/gst/compliance/e-invoice/tax-payer/invoice/${encodeURIComponent(row.irn)}/cancel`,
            body: { Irn: row.irn, CnlRsn: reasonCode, CnlRem: remark },
            auth: "none",
            authorization: token,
            headers: { "x-source": "primary" },
        });

        const data = response.data.data;
        const error = data?.ErrorDetails?.[0];
        const alreadyInactive = data?.Status !== 1 && Boolean(error?.ErrorMessage && /invoice is not active/i.test(error.ErrorMessage));

        if (data?.Status !== 1 && !alreadyInactive) {
            throw new SandboxBusinessError(error?.ErrorMessage ?? "Sandbox rejected the e-invoice cancellation", {
                transactionId: response.transactionId,
                providerCode: error?.ErrorCode ?? null,
            });
        }

        if (alreadyInactive) {
            this.logger.warn("Sandbox e-Invoice cancellation reported IRN already inactive; marking local state cancelled", {
                saleInvoiceId,
                providerCode: error?.ErrorCode ?? null,
                transactionId: response.transactionId,
            });
        }

        await this.db
            .update(sandboxEInvoices)
            .set({ status: "cancelled", cancelledAt: new Date(), updatedAt: new Date(), providerTransactionId: response.transactionId })
            .where(eq(sandboxEInvoices.id, row.id));

        await this.markSaleInvoiceCancelled(saleInvoiceId);
        const pdfGeneration = await this.regenerateSaleInvoicePdf(saleInvoiceId, "cancel");

        return { ...(await this.getStatus(saleInvoiceId)), pdfGeneration };
    }

    async getPdfUrl(saleInvoiceId: number): Promise<{ url: string; irn: string }> {
        assertEInvoiceConfigured(this.config);

        const [row] = await this.db
            .select()
            .from(sandboxEInvoices)
            .where(and(eq(sandboxEInvoices.saleInvoiceId, saleInvoiceId), eq(sandboxEInvoices.status, "generated")))
            .orderBy(desc(sandboxEInvoices.id))
            .limit(1);

        if (!row || !row.irn || !row.signedInvoice || !row.signedQr) {
            throw new BadRequestException("Generate the e-invoice before downloading its PDF");
        }

        const response = await this.client.request<GeneratePdfResponse>({
            operation: "einvoice.pdf",
            path: "/gst/compliance/e-invoice/pdf/generate",
            body: {
                "@entity": "in.co.sandbox.gst.compliance.e-invoice.pdf.request",
                irn: row.irn,
                signed_invoice: row.signedInvoice,
                signed_qr_code: row.signedQr,
            },
            auth: "sandbox",
        });

        const url = response.data.data?.["e-invoice_pdf_url"];

        if (!url) {
            throw new SandboxBusinessError("Sandbox did not return an e-invoice PDF URL", { transactionId: response.transactionId });
        }

        return { url, irn: row.irn };
    }

    private async generateWithIrp(payload: EInvoicePayload): Promise<{ data: GenerateEInvoiceResponse; transactionId: string | null }> {
        const send = async () => {
            const token = await this.auth.getAccessToken();

            return this.client.request<GenerateEInvoiceResponse>({
                operation: "einvoice.generate",
                path: "/gst/compliance/e-invoice/tax-payer/invoice",
                body: payload,
                auth: "none",
                authorization: token,
                headers: { "x-source": "primary" },
            });
        };

        try {
            return await send();
        } catch (error) {
            if (error instanceof SandboxError && error.code === "AUTH") {
                this.auth.invalidate();

                return send();
            }

            throw error;
        }
    }

    private async loadInvoice(saleInvoiceId: number) {
        const [invoice] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, saleInvoiceId)).limit(1);

        if (!invoice) {
            throw new NotFoundException("Sale invoice not found");
        }

        return invoice;
    }

    private async findActiveRecord(saleInvoiceId: number): Promise<SandboxEInvoice | null> {
        const [row] = await this.db
            .select()
            .from(sandboxEInvoices)
            .where(and(eq(sandboxEInvoices.saleInvoiceId, saleInvoiceId), ne(sandboxEInvoices.status, "cancelled")))
            .limit(1);

        return row ?? null;
    }

    private async findByDocument(input: EInvoiceInput): Promise<SandboxEInvoice | null> {
        const [row] = await this.db
            .select()
            .from(sandboxEInvoices)
            .where(
                and(
                    eq(sandboxEInvoices.environment, this.config.environment),
                    eq(sandboxEInvoices.sellerGstin, input.seller.gstin),
                    eq(sandboxEInvoices.docType, "INV"),
                    eq(sandboxEInvoices.docNumber, input.invoiceNumber),
                    eq(sandboxEInvoices.docDate, input.invoiceDate),
                    ne(sandboxEInvoices.status, "cancelled")
                )
            )
            .limit(1);

        return row ?? null;
    }

    private async buildInput(saleInvoiceId: number, invoice: typeof saleInvoices.$inferSelect): Promise<EInvoiceInput> {
        const seller = this.config.einvoice.seller;
        const credentials = this.config.einvoice.credentials;

        if (!seller || !credentials) {
            throw new SandboxValidationError("Sandbox e-Invoice seller details are not configured");
        }

        if (!invoice.invoiceNumber || !invoice.invoiceDate) {
            throw new SandboxValidationError("Sale invoice number and date are required for e-invoicing");
        }

        if (!invoice.billingGst || !isValidGstin(invoice.billingGst)) {
            throw new SandboxValidationError("A valid billing GSTIN is required for a B2B e-invoice");
        }

        const items = await this.db
            .select()
            .from(saleInvoiceItems)
            .where(eq(saleInvoiceItems.saleInvoiceId, saleInvoiceId))
            .orderBy(saleInvoiceItems.srNo, saleInvoiceItems.id);
        const sellerState = seller.stateCode;
        const buyerState = invoice.billingGst.slice(0, 2).toUpperCase();
        const isInterstate = sellerState !== buyerState;

        const mappedItems: EInvoiceItemInput[] = items.map((item, index) => {
            const quantity = Number(item.quantity ?? 0);
            const unitPrice = Number(item.rate ?? 0);
            const grossAmount = Number(item.amount ?? quantity * unitPrice);
            const discountAmount = Number(item.discountAmount ?? 0);
            const taxableAmount = Number(item.amount ?? grossAmount) - discountAmount;
            const gstRate = Number(item.gstRate ?? 0);
            const gstAmount = Number(item.gstAmount ?? (taxableAmount * gstRate) / 100);
            const igstAmount = isInterstate ? gstAmount : 0;
            const cgstAmount = isInterstate ? 0 : round2(gstAmount / 2);
            const sgstAmount = isInterstate ? 0 : round2(gstAmount - cgstAmount);
            const totalAmount = Number(item.totalAmount ?? taxableAmount + gstAmount);
            const hsn = (item.hsnSac ?? "").trim();

            return {
                slNo: index + 1,
                description: item.itemDescription?.trim() || "Item",
                hsn,
                isService: hsn.startsWith("99"),
                quantity,
                unit: item.unit ?? "",
                unitPrice,
                grossAmount: round2(grossAmount),
                discountAmount: round2(discountAmount),
                taxableAmount: round2(taxableAmount),
                gstRate,
                igstAmount: round2(igstAmount),
                cgstAmount,
                sgstAmount,
                totalAmount: round2(totalAmount),
            };
        });

        const address = invoice.billingAddress?.trim() ?? "";
        const addressParts = address
            .split(",")
            .map(part => part.trim())
            .filter(Boolean);
        const location = invoice.billingPlaceOfSupply?.trim() || invoice.billingStateName?.trim() || addressParts.at(-1) || "NA";
        const pinMatch = /\b([1-9][0-9]{5})\b/.exec(address);
        const pin = invoice.billingPin?.trim() || pinMatch?.[1] || "";
        const phoneDigits = (invoice.billingPhone ?? "").replace(/\D/g, "");
        const phone = phoneDigits.length >= 6 && phoneDigits.length <= 12 ? phoneDigits : null;
        const rawEmail = invoice.billingEmail?.trim() ?? "";
        const email = /^[a-zA-Z0-9+_.-]+@[a-zA-Z0-9.-]+$/.test(rawEmail) ? rawEmail : null;

        return {
            saleInvoiceId,
            invoiceNumber: invoice.invoiceNumber,
            invoiceDate: invoice.invoiceDate,
            seller,
            buyer: {
                gstin: invoice.billingGst.trim().toUpperCase(),
                legalName: invoice.billingCustomerName?.trim() || "Customer",
                tradeName: null,
                address: address || "NA",
                location,
                pin,
                stateCode: buyerState,
                phone,
                email,
            },
            items: mappedItems,
            totals: {
                otherCharges: Number(invoice.freight ?? 0) + Number(invoice.otherCharges ?? 0),
                roundOff: Number(invoice.roundOff ?? 0),
                invoiceTotal: invoice.invoiceTotal != null ? Number(invoice.invoiceTotal) : null,
                invoiceTaxable: invoice.invoiceTaxableAmount != null ? Number(invoice.invoiceTaxableAmount) : null,
                invoiceIgst: invoice.invoiceIgst != null ? Number(invoice.invoiceIgst) : null,
                invoiceCgst: invoice.invoiceCgst != null ? Number(invoice.invoiceCgst) : null,
                invoiceSgst: invoice.invoiceSgst != null ? Number(invoice.invoiceSgst) : null,
            },
        };
    }

    private async upsertPending(input: EInvoiceInput, existing: SandboxEInvoice | null): Promise<SandboxEInvoice> {
        const values = {
            saleInvoiceId: input.saleInvoiceId,
            environment: this.config.environment,
            sellerGstin: input.seller.gstin,
            docType: "INV",
            docNumber: input.invoiceNumber,
            docDate: input.invoiceDate,
            buyerGstin: input.buyer.gstin,
            status: "pending" as const,
            errorCode: null,
            errorMessage: null,
            updatedAt: new Date(),
        };

        if (existing) {
            const [updated] = await this.db
                .update(sandboxEInvoices)
                .set({ ...values, attempts: sql`${sandboxEInvoices.attempts} + 1` })
                .where(eq(sandboxEInvoices.id, existing.id))
                .returning();

            return updated;
        }

        const [inserted] = await this.db
            .insert(sandboxEInvoices)
            .values({ ...values, attempts: 1 })
            .returning();

        return inserted;
    }

    private async markGenerated(
        id: number,
        result: {
            irn: string;
            ackNo: string | null;
            ackDate: string | null;
            signedInvoice: string | null;
            signedQr: string | null;
            transactionId: string | null;
        }
    ): Promise<SandboxEInvoice> {
        const [updated] = await this.db
            .update(sandboxEInvoices)
            .set({
                status: "generated",
                irn: result.irn,
                ackNo: result.ackNo,
                ackDate: result.ackDate,
                signedInvoice: result.signedInvoice,
                signedQr: result.signedQr,
                providerTransactionId: result.transactionId,
                generatedAt: new Date(),
                errorCode: null,
                errorMessage: null,
                updatedAt: new Date(),
            })
            .where(eq(sandboxEInvoices.id, id))
            .returning();

        return updated;
    }

    private async markSaleInvoiceEInvoiced(saleInvoiceId: number): Promise<void> {
        await this.db
            .update(saleInvoices)
            .set({ status: "e_invoiced", updatedAt: new Date() })
            .where(and(eq(saleInvoices.id, saleInvoiceId), inArray(saleInvoices.status, ["approved", "cancelled"])));
    }

    private async markSaleInvoiceCancelled(saleInvoiceId: number): Promise<void> {
        await this.db.update(saleInvoices).set({ status: "cancelled", updatedAt: new Date() }).where(eq(saleInvoices.id, saleInvoiceId));
    }

    private async regenerateSaleInvoicePdf(saleInvoiceId: number, context: string): Promise<EInvoicePdfResult> {
        try {
            const result = await this.saleInvoices.regeneratePdfWithEInvoice(saleInvoiceId);
            return { generated: result.generated, version: result.version };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn("Failed to regenerate Sale Invoice PDF with e-invoice details", {
                saleInvoiceId,
                context,
                error: message,
            });
            return { generated: false, error: message };
        }
    }

    private async markFailed(id: number, error: unknown): Promise<void> {
        const message = error instanceof Error ? error.message : String(error);
        const code = error instanceof SandboxError ? (error.providerCode ?? error.code) : "UNKNOWN";

        await this.db.update(sandboxEInvoices).set({ status: "failed", errorCode: code, errorMessage: message, updatedAt: new Date() }).where(eq(sandboxEInvoices.id, id));
    }

    private async fetchByDocument(input: EInvoiceInput): Promise<{
        irn: string;
        ackNo: string | null;
        ackDate: string | null;
        signedInvoice: string | null;
        signedQr: string | null;
    } | null> {
        try {
            const token = await this.auth.getAccessToken();
            const response = await this.client.request<GetEInvoiceResponse>({
                operation: "einvoice.getByDocument",
                method: "GET",
                path: "/gst/compliance/e-invoice/tax-payer/invoice",
                query: {
                    document_type: "INV",
                    document_number: input.invoiceNumber,
                    document_date: toNicDate(input.invoiceDate),
                },
                auth: "none",
                authorization: token,
                headers: { "x-source": "primary" },
            });

            const data = response.data.data;

            if (!data || data.Status !== 1 || !data.Data?.Irn) {
                return null;
            }

            return {
                irn: data.Data.Irn,
                ackNo: data.Data.AckNo != null ? String(data.Data.AckNo) : null,
                ackDate: data.Data.AckDt ?? null,
                signedInvoice: data.Data.SignedInvoice ?? null,
                signedQr: data.Data.SignedQRCode ?? null,
            };
        } catch (error) {
            this.logger.warn("Failed to recover duplicate e-invoice by document data", {
                invoiceNumber: input.invoiceNumber,
                error: error instanceof Error ? error.message : String(error),
            });

            return null;
        }
    }

    private async viewFor(saleInvoiceId: number, active: SandboxEInvoice | null): Promise<EInvoiceStatusView> {
        const cancelled = await this.db
            .select()
            .from(sandboxEInvoices)
            .where(and(eq(sandboxEInvoices.saleInvoiceId, saleInvoiceId), eq(sandboxEInvoices.status, "cancelled")))
            .orderBy(desc(sandboxEInvoices.id));

        return this.toView(saleInvoiceId, active ?? cancelled[0] ?? null, cancelled);
    }

    private toView(saleInvoiceId: number, row: SandboxEInvoice | null, cancelledRows: SandboxEInvoice[] = []): EInvoiceStatusView {
        return {
            status: (row?.status as EInvoiceStatusView["status"]) ?? "not_generated",
            saleInvoiceId,
            irn: row?.irn ?? null,
            ackNo: row?.ackNo ?? null,
            ackDate: row?.ackDate ?? null,
            generatedAt: row?.generatedAt ? row.generatedAt.toISOString() : null,
            cancelledAt: row?.cancelledAt ? row.cancelledAt.toISOString() : null,
            errorCode: row?.errorCode ?? null,
            errorMessage: row?.errorMessage ?? null,
            cancelledHistory: cancelledRows
                .filter(cancelled => !(row?.status === "cancelled" && cancelled.id === row.id))
                .map(cancelled => ({
                    id: cancelled.id,
                    status: "cancelled",
                    irn: cancelled.irn ?? null,
                    ackNo: cancelled.ackNo ?? null,
                    ackDate: cancelled.ackDate ?? null,
                    generatedAt: cancelled.generatedAt ? cancelled.generatedAt.toISOString() : null,
                    cancelledAt: cancelled.cancelledAt ? cancelled.cancelledAt.toISOString() : null,
                })),
        };
    }
}
