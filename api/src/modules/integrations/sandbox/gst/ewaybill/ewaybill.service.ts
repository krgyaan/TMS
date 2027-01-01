import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { SandboxConfig } from "@/config/sandbox.config";
import { DRIZZLE } from "@/db/database.module";
import { sandboxEwayBills, type SandboxEwayBill } from "@/db/schemas/integrations/sandbox.schema";
import { saleInvoiceItems, saleInvoices } from "@/db/schemas/operations/sale-invoices.schema";
import { deliveryChallanItems, deliveryChallans } from "@/db/schemas/operations/delivery-challans.schema";
import type { DbInstance } from "@db";
import type { SandboxLogger } from "../../audit/sandbox-api-log.store";
import { SandboxBusinessError, SandboxError, SandboxValidationError } from "../../errors/sandbox.errors";
import { SandboxClient } from "../../client/sandbox.client";
import { SANDBOX_CONFIG } from "../../sandbox.constants";
import { getGstStateCode } from "@/utils/gst.util";
import { round2, toNicDate } from "../einvoice/einvoice-payload.builder";
import { EWAYBILL_PATHS } from "./ewaybill.constants";
import { EwayBillAuthService } from "./ewaybill-auth.service";
import { buildEwayBillPayload } from "./ewaybill-payload.builder";
import { assertEwayBillConfigured, assertEwayBillReady, ewayBillThresholdInfo } from "./ewaybill-validator";
import type { EwayBillInput, EwayBillItemInput, EwayBillPartyInput, EwayBillPayload, EwayBillSourceType, EwayBillTransportInput } from "./ewaybill.types";
import { SaleInvoiceService } from "@/modules/operations/sale-invoices/sale-invoice.service";
import { DeliveryChallanService } from "@/modules/operations/delivery-challans/delivery-challan.service";

export interface EwayBillGenerateOptions {
    transportMode?: "1" | "2" | "3" | "4";
    vehicleNumber?: string;
    vehicleType?: "R" | "O";
    transporterGstin?: string;
    transporterName?: string;
    distanceKm?: number;
    lrNumber?: string;
    lrDate?: string;
    overrideThreshold?: boolean;
    subSupplyType?: string;
    transactionType?: "1" | "2" | "3" | "4";
}

interface ProviderErrorDetail {
    ErrorCode?: string;
    ErrorMessage?: string;
}

interface ProviderEnvelope {
    Status?: number;
    ErrorDetails?: ProviderErrorDetail[] | null;
    Data?: Record<string, unknown> | null;
    [key: string]: unknown;
}

interface SandboxEwayBillResponse {
    code?: number;
    data?: ProviderEnvelope & { Data?: Record<string, unknown> | null };
    transaction_id?: string;
}

interface ExtractedEwayBill {
    success: boolean;
    ewayBillNo: string | null;
    ewayBillDate: string | null;
    validUntil: string | null;
    providerCode: string | null;
    providerMessage: string | null;
    status: number | null;
    raw: Record<string, unknown>;
}

export interface EwayBillHistoryItem {
    id: number;
    status: EwayBillStatusView["status"];
    ewayBillNo: string | null;
    ewayBillDate: string | null;
    generatedAt: string | null;
    cancelledAt: string | null;
}

export interface EwayBillSourceTransportView {
    transporterName: string | null;
    transporterGstin: string | null;
    transporterPhone: string | null;
    transporterAddress: string | null;
    transportVia: string | null;
    vehicleNumber: string | null;
    lrNumber: string | null;
    dispatchFromName: string | null;
    dispatchFromAddress: string | null;
    dispatchFromGst: string | null;
}

export interface EwayBillStatusView {
    status: "not_generated" | "pending" | "generated" | "cancelled" | "failed";
    sourceType: EwayBillSourceType;
    sourceId: number;
    projectId: number;
    docType: "INV" | "CHL";
    docNumber: string;
    docDate: string;
    sourceTransport: EwayBillSourceTransportView;
    ewayBillNo: string | null;
    ewayBillDate: string | null;
    validUntil: string | null;
    transportMode: string | null;
    vehicleNumber: string | null;
    transporterName: string | null;
    distanceKm: number | null;
    consignmentValue: number | null;
    threshold: number;
    thresholdRequired: boolean;
    generatedAt: string | null;
    cancelledAt: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    cancelledHistory: EwayBillHistoryItem[];
}

export interface EwayBillListRow {
    id: number;
    sourceType: EwayBillSourceType;
    sourceId: number;
    projectId: number;
    docType: string;
    docNumber: string;
    docDate: string;
    buyerGstin: string | null;
    status: EwayBillStatusView["status"];
    ewayBillNo: string | null;
    ewayBillDate: string | null;
    validUntil: string | null;
    generatedAt: string | null;
    cancelledAt: string | null;
    errorCode: string | null;
    errorMessage: string | null;
}

export interface EwayBillPdfResult {
    generated: boolean;
    version?: string;
    error?: string;
}

interface EwayBillSourceItem {
    srNo: number | null;
    itemDescription: string | null;
    hsnSac: string | null;
    quantity: string | null;
    unit: string | null;
    rate: string | null;
    amount: string | null;
    discountAmount: string | null;
    gstRate: string | null;
    gstAmount: string | null;
    totalAmount: string | null;
}

interface EwayBillSource {
    sourceType: EwayBillSourceType;
    sourceId: number;
    projectId: number;
    status: string;
    docNumber: string | null;
    docDate: string | null;
    billingCustomerName: string | null;
    billingAddress: string | null;
    billingGst: string | null;
    billingPin: string | null;
    billingStateName: string | null;
    billingPlaceOfSupply: string | null;
    billingPhone: string | null;
    billingEmail: string | null;
    transporterDetails: { name?: string; phone?: string; gstNo?: string; address?: string } | null;
    transportVia: string | null;
    dispatchFromName: string | null;
    dispatchFromAddress: string | null;
    dispatchFromGst: string | null;
    dispatchVehicleNo: string | null;
    dispatchLrNo: string | null;
    freight: string | null;
    otherCharges: string | null;
    roundOff: string | null;
    grandTotal: string | null;
    invoiceTotal: string | null;
    invoiceTaxableAmount: string | null;
    invoiceIgst: string | null;
    invoiceCgst: string | null;
    invoiceSgst: string | null;
    items: EwayBillSourceItem[];
}

const DUPLICATE_EWAYBILL_CODES = new Set(["2148", "2150", "2278", "4001"]);
const ALREADY_INACTIVE_PATTERN = /already\s+cancel|not\s+active|does\s+not\s+exist|cancelled/i;

function parseProviderDate(value: unknown): Date | null {
    if (value == null) return null;

    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

    if (typeof value === "number") {
        if (!Number.isFinite(value)) return null;

        const parsed = new Date(value);

        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    if (typeof value !== "string") return null;

    const text = value.trim();

    if (!text) return null;

    const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);

    if (dmy) {
        const [, day, month, year, hour = "0", minute = "0", second = "0"] = dmy;
        const parsed = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));

        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    const parsed = new Date(text);

    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
    for (const key of keys) {
        const value = record[key];

        if (typeof value === "string" && value.trim()) return value.trim();
        if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }

    return null;
}

function extractEwayBillResponse(body: SandboxEwayBillResponse | undefined): ExtractedEwayBill {
    const top = (body ?? {}) as Record<string, unknown>;
    const envelope = (top.data ?? top ?? {}) as ProviderEnvelope;
    const nested = envelope.Data && typeof envelope.Data === "object" ? envelope.Data : null;
    const record = nested ?? envelope;
    const error = envelope.ErrorDetails?.[0];
    const nestedError = (record.ErrorDetails as ProviderErrorDetail[] | undefined)?.[0];
    const errorObject = (top.error ?? (envelope as Record<string, unknown>).error) as { error_cd?: string; message?: string } | undefined;

    const statusValue = envelope.Status ?? (typeof envelope.status === "number" ? envelope.status : null);
    const status = typeof statusValue === "number" ? statusValue : statusValue != null ? Number(statusValue) : null;
    const providerCode = error?.ErrorCode ?? nestedError?.ErrorCode ?? errorObject?.error_cd ?? firstString(record, ["ErrorCode", "error_code"]);
    const providerMessage = error?.ErrorMessage ?? nestedError?.ErrorMessage ?? errorObject?.message ?? firstString(record, ["ErrorMessage", "error_message", "message"]);

    const ewayBillNo = firstString(record, ["EwbNo", "EwbNo", "EWBNo", "ewbNo", "ewayBillNo", "eway_bill_no", "EwayBillNo", "ewayBillNumber"]);
    const ewayBillDate = firstString(record, ["EwbDt", "EwbDate", "ewayBillDate", "eway_bill_date", "generatedDate"]);
    const validUntil = firstString(record, ["EwbValidTill", "EwbValidUpto", "ValidUpto", "validUpto", "valid_until", "validUntil", "EwbValidTillDate"]);

    const success = (status == null || status === 1) && Boolean(ewayBillNo) && !providerCode;

    return {
        success,
        ewayBillNo,
        ewayBillDate,
        validUntil,
        providerCode,
        providerMessage,
        status,
        raw: record,
    };
}

@Injectable()
export class EwayBillService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger,
        @Inject(SANDBOX_CONFIG) private readonly config: SandboxConfig,
        private readonly client: SandboxClient,
        private readonly auth: EwayBillAuthService,
        private readonly saleInvoices: SaleInvoiceService,
        private readonly deliveryChallans: DeliveryChallanService
    ) {}

    async getStatus(sourceType: EwayBillSourceType, sourceId: number): Promise<EwayBillStatusView> {
        const source = await this.loadSource(sourceType, sourceId);
        const rows = await this.loadRows(sourceType, sourceId);
        const active = rows.find(row => row.status !== "cancelled") ?? rows[0] ?? null;

        return this.toView(
            source,
            active,
            rows.filter(row => row.status === "cancelled")
        );
    }

    async generate(
        sourceType: EwayBillSourceType,
        sourceId: number,
        userId: number,
        options: EwayBillGenerateOptions = {}
    ): Promise<{ status: string; dryRun: boolean; payload?: EwayBillPayload; record?: EwayBillStatusView }> {
        assertEwayBillConfigured(this.config);

        const source = await this.loadSource(sourceType, sourceId);
        this.assertSourceEligible(source);

        const existing = await this.findActiveRecord(sourceType, sourceId);

        if (existing?.status === "generated") {
            await this.regenerateSourcePdf(sourceType, sourceId, "existing-generated");
            return { status: "generated", dryRun: false, record: this.viewFor(source, existing) };
        }

        const input = this.buildInput(source, options);
        assertEwayBillReady(input, this.config);
        const payload = buildEwayBillPayload(input);

        if (this.config.dryRun) {
            this.logger.info("Sandbox e-Way Bill dry run", {
                sourceType,
                sourceId,
                userId,
                docNumber: input.docNumber,
                consignmentValue: input.totals.taxableAmount,
            });

            return { status: "dry_run", dryRun: true, payload };
        }

        const documentConflict = await this.findByDocument(input);

        if (
            documentConflict &&
            (documentConflict.saleInvoiceId !== (sourceType === "sale_invoice" ? sourceId : null) ||
                documentConflict.deliveryChallanId !== (sourceType === "delivery_challan" ? sourceId : null))
        ) {
            throw new BadRequestException("Another document already uses this number and date for an e-Way Bill");
        }

        const record = await this.upsertPending(source, input, existing);

        try {
            const response = await this.generateWithPortal(payload);
            const extracted = extractEwayBillResponse(response.data);

            if (extracted.success && extracted.ewayBillNo) {
                const updated = await this.markGenerated(record.id, extracted, response.transactionId);
                await this.syncSourceNumber(sourceType, sourceId, extracted.ewayBillNo);
                await this.regenerateSourcePdf(sourceType, sourceId, "generate");
                this.logger.info("Sandbox e-Way Bill generated", {
                    sourceType,
                    sourceId,
                    ewayBillNo: extracted.ewayBillNo,
                    transactionId: response.transactionId,
                });

                return { status: "generated", dryRun: false, record: this.viewFor(source, updated) };
            }

            const duplicate =
                (extracted.providerCode && DUPLICATE_EWAYBILL_CODES.has(extracted.providerCode)) ||
                (extracted.providerMessage && /already\s*generated|duplicate|already\s*exists/i.test(extracted.providerMessage));

            if (duplicate) {
                const recovered = await this.fetchByDocument(input);

                if (recovered?.ewayBillNo) {
                    const updated = await this.markGenerated(record.id, recovered, response.transactionId);
                    await this.syncSourceNumber(sourceType, sourceId, recovered.ewayBillNo);
                    await this.regenerateSourcePdf(sourceType, sourceId, "duplicate-recovery");

                    return { status: "generated", dryRun: false, record: this.viewFor(source, updated) };
                }
            }

            throw new SandboxBusinessError(extracted.providerMessage ?? "Sandbox rejected the e-Way Bill", {
                transactionId: response.transactionId,
                providerCode: extracted.providerCode,
            });
        } catch (error) {
            await this.markFailed(record.id, error);
            throw error;
        }
    }

    async cancel(sourceType: EwayBillSourceType, sourceId: number, reasonCode: string, remark: string): Promise<EwayBillStatusView & { pdfGeneration: EwayBillPdfResult }> {
        assertEwayBillConfigured(this.config);

        const row = await this.findActiveRecord(sourceType, sourceId);

        if (!row) {
            const rows = await this.loadRows(sourceType, sourceId);
            const latestCancelled = rows.find(entry => entry.status === "cancelled");

            if (latestCancelled) {
                const pdfGeneration = await this.regenerateSourcePdf(sourceType, sourceId, "already-cancelled");
                return { ...(await this.getStatus(sourceType, sourceId)), pdfGeneration };
            }

            throw new NotFoundException("No e-Way Bill exists for this document");
        }

        if (row.status !== "generated" || !row.ewayBillNo) {
            throw new BadRequestException("Only a generated e-Way Bill can be cancelled");
        }

        const token = await this.auth.getAccessToken();
        const response = await this.client.request<SandboxEwayBillResponse>({
            operation: "ewaybill.cancel",
            path: EWAYBILL_PATHS.cancel(row.ewayBillNo),
            body: {
                ewbNo: row.ewayBillNo,
                cancelRsnCode: reasonCode,
                cancelRmrk: remark,
            },
            auth: "none",
            authorization: token,
            headers: { "x-source": "primary" },
        });

        const extracted = extractEwayBillResponse(response.data);
        const cancelOk = !extracted.providerCode && extracted.status !== 0;
        const alreadyInactive = !cancelOk && Boolean(extracted.providerMessage && ALREADY_INACTIVE_PATTERN.test(extracted.providerMessage));

        if (!cancelOk && !alreadyInactive) {
            throw new SandboxBusinessError(extracted.providerMessage ?? "Sandbox rejected the e-Way Bill cancellation", {
                transactionId: response.transactionId,
                providerCode: extracted.providerCode,
            });
        }

        if (alreadyInactive) {
            this.logger.warn("Sandbox e-Way Bill cancellation reported already inactive; marking local state cancelled", {
                sourceType,
                sourceId,
                providerCode: extracted.providerCode,
                transactionId: response.transactionId,
            });
        }

        await this.db
            .update(sandboxEwayBills)
            .set({
                status: "cancelled",
                cancelledAt: new Date(),
                updatedAt: new Date(),
                providerTransactionId: response.transactionId ?? row.providerTransactionId,
            })
            .where(eq(sandboxEwayBills.id, row.id));

        await this.syncSourceNumber(sourceType, sourceId, null);
        const pdfGeneration = await this.regenerateSourcePdf(sourceType, sourceId, "cancel");

        return { ...(await this.getStatus(sourceType, sourceId)), pdfGeneration };
    }

    async listByProject(projectId: number): Promise<{ ewayBills: EwayBillListRow[] }> {
        const rows = await this.db.select().from(sandboxEwayBills).where(eq(sandboxEwayBills.projectId, projectId)).orderBy(desc(sandboxEwayBills.createdAt));

        return {
            ewayBills: rows.map(row => ({
                id: row.id,
                sourceType: row.sourceType as EwayBillSourceType,
                sourceId: (row.sourceType === "sale_invoice" ? row.saleInvoiceId : row.deliveryChallanId) ?? 0,
                projectId: row.projectId,
                docType: row.docType,
                docNumber: row.docNumber,
                docDate: row.docDate,
                buyerGstin: row.buyerGstin ?? null,
                status: row.status as EwayBillStatusView["status"],
                ewayBillNo: row.ewayBillNo ?? null,
                ewayBillDate: row.ewayBillDate ? row.ewayBillDate.toISOString() : null,
                validUntil: row.validUntil ? row.validUntil.toISOString() : null,
                generatedAt: row.generatedAt ? row.generatedAt.toISOString() : null,
                cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
                errorCode: row.errorCode ?? null,
                errorMessage: row.errorMessage ?? null,
            })),
        };
    }

    private async loadSource(sourceType: EwayBillSourceType, sourceId: number): Promise<EwayBillSource> {
        if (sourceType === "sale_invoice") {
            const [invoice] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, sourceId)).limit(1);

            if (!invoice) throw new NotFoundException("Sale invoice not found");

            const items = await this.db
                .select({
                    srNo: saleInvoiceItems.srNo,
                    itemDescription: saleInvoiceItems.itemDescription,
                    hsnSac: saleInvoiceItems.hsnSac,
                    quantity: saleInvoiceItems.quantity,
                    unit: saleInvoiceItems.unit,
                    rate: saleInvoiceItems.rate,
                    amount: saleInvoiceItems.amount,
                    discountAmount: saleInvoiceItems.discountAmount,
                    gstRate: saleInvoiceItems.gstRate,
                    gstAmount: saleInvoiceItems.gstAmount,
                    totalAmount: saleInvoiceItems.totalAmount,
                })
                .from(saleInvoiceItems)
                .where(eq(saleInvoiceItems.saleInvoiceId, sourceId))
                .orderBy(saleInvoiceItems.srNo, saleInvoiceItems.id);

            return {
                sourceType,
                sourceId,
                projectId: invoice.projectId,
                status: invoice.status ?? "tl_pending",
                docNumber: invoice.invoiceNumber,
                docDate: invoice.invoiceDate,
                billingCustomerName: invoice.billingCustomerName,
                billingAddress: invoice.billingAddress,
                billingGst: invoice.billingGst,
                billingPin: invoice.billingPin,
                billingStateName: invoice.billingStateName,
                billingPlaceOfSupply: invoice.billingPlaceOfSupply,
                billingPhone: invoice.billingPhone,
                billingEmail: invoice.billingEmail,
                transporterDetails: invoice.transporterDetails ?? null,
                transportVia: invoice.transportVia,
                dispatchFromName: invoice.dispatchFromName,
                dispatchFromAddress: invoice.dispatchFromAddress,
                dispatchFromGst: invoice.dispatchFromGst,
                dispatchVehicleNo: invoice.dispatchVehicleNo,
                dispatchLrNo: invoice.dispatchLrNo,
                freight: invoice.freight,
                otherCharges: invoice.otherCharges,
                roundOff: invoice.roundOff,
                grandTotal: invoice.grandTotal,
                invoiceTotal: invoice.invoiceTotal,
                invoiceTaxableAmount: invoice.invoiceTaxableAmount,
                invoiceIgst: invoice.invoiceIgst,
                invoiceCgst: invoice.invoiceCgst,
                invoiceSgst: invoice.invoiceSgst,
                items,
            };
        }

        const [challan] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, sourceId)).limit(1);

        if (!challan) throw new NotFoundException("Delivery challan not found");

        const items = await this.db
            .select({
                srNo: deliveryChallanItems.srNo,
                itemDescription: deliveryChallanItems.itemDescription,
                hsnSac: deliveryChallanItems.hsnSac,
                quantity: deliveryChallanItems.quantity,
                unit: deliveryChallanItems.unit,
                rate: deliveryChallanItems.rate,
                amount: deliveryChallanItems.amount,
                discountAmount: deliveryChallanItems.discountAmount,
                gstRate: deliveryChallanItems.gstRate,
                gstAmount: deliveryChallanItems.gstAmount,
                totalAmount: deliveryChallanItems.totalAmount,
            })
            .from(deliveryChallanItems)
            .where(eq(deliveryChallanItems.deliveryChallanId, sourceId))
            .orderBy(deliveryChallanItems.srNo, deliveryChallanItems.id);

        return {
            sourceType,
            sourceId,
            projectId: challan.projectId,
            status: challan.status ?? "tl_pending",
            docNumber: challan.invoiceNumber,
            docDate: challan.invoiceDate,
            billingCustomerName: challan.billingCustomerName,
            billingAddress: challan.billingAddress,
            billingGst: challan.billingGst,
            billingPin: challan.billingPin,
            billingStateName: challan.billingStateName,
            billingPlaceOfSupply: challan.billingPlaceOfSupply,
            billingPhone: challan.billingPhone,
            billingEmail: challan.billingEmail,
            transporterDetails: challan.transporterDetails ?? null,
            transportVia: challan.transportVia,
            dispatchFromName: challan.dispatchFromName,
            dispatchFromAddress: challan.dispatchFromAddress,
            dispatchFromGst: challan.dispatchFromGst,
            dispatchVehicleNo: challan.dispatchVehicleNo,
            dispatchLrNo: challan.dispatchLrNo,
            freight: challan.freight,
            otherCharges: challan.otherCharges,
            roundOff: challan.roundOff,
            grandTotal: challan.grandTotal,
            invoiceTotal: challan.invoiceTotal,
            invoiceTaxableAmount: challan.invoiceTaxableAmount,
            invoiceIgst: challan.invoiceIgst,
            invoiceCgst: challan.invoiceCgst,
            invoiceSgst: challan.invoiceSgst,
            items,
        };
    }

    private assertSourceEligible(source: EwayBillSource): void {
        if (source.sourceType === "sale_invoice") {
            if (source.status !== "approved" && source.status !== "e_invoiced") {
                throw new BadRequestException(`e-Way Bill can only be generated after Accounts approval (current status: ${source.status})`);
            }

            return;
        }

        if (source.status !== "draft" && source.status !== "created") {
            throw new BadRequestException(`e-Way Bill can only be generated after Accounts approval of the delivery challan (current status: ${source.status})`);
        }
    }

    private buildInput(source: EwayBillSource, options: EwayBillGenerateOptions): EwayBillInput {
        const seller = this.config.ewaybill.seller;
        const credentials = this.config.ewaybill.credentials;

        if (!seller || !credentials) {
            throw new SandboxValidationError("Sandbox e-Way Bill seller details are not configured");
        }

        if (!source.docNumber || !source.docDate) {
            throw new SandboxValidationError("Document number and date are required for an e-Way Bill");
        }

        if (!source.billingGst) {
            throw new SandboxValidationError("A valid recipient GSTIN is required for a B2B e-Way Bill");
        }

        const buyerGstin = source.billingGst.trim().toUpperCase();
        const buyerStateCode = getGstStateCode(buyerGstin) ?? buyerGstin.slice(0, 2);
        const sellerStateCode = seller.stateCode;
        const isInterstate = sellerStateCode !== buyerStateCode;

        const address = source.billingAddress?.trim() ?? "";
        const addressParts = address
            .split(",")
            .map(part => part.trim())
            .filter(Boolean);
        const location = source.billingPlaceOfSupply?.trim() || source.billingStateName?.trim() || addressParts.at(-1) || "NA";
        const pinMatch = /\b([1-9][0-9]{5})\b/.exec(address);
        const pin = source.billingPin?.trim() || pinMatch?.[1] || "";
        const phoneDigits = (source.billingPhone ?? "").replace(/\D/g, "");
        const phone = phoneDigits.length >= 6 && phoneDigits.length <= 12 ? phoneDigits : null;
        const rawEmail = source.billingEmail?.trim() ?? "";
        const email = /^[a-zA-Z0-9+_.-]+@[a-zA-Z0-9.-]+$/.test(rawEmail) ? rawEmail : null;

        const mappedItems: EwayBillItemInput[] = source.items.map((item, index) => {
            const quantity = Number(item.quantity ?? 0);
            const unitPrice = Number(item.rate ?? 0);
            const grossAmount = Number(item.amount ?? quantity * unitPrice);
            const discountAmount = Number(item.discountAmount ?? 0);
            const taxableAmount = grossAmount - discountAmount;
            const gstRate = Number(item.gstRate ?? 0);
            const gstAmount = Number(item.gstAmount ?? (taxableAmount * gstRate) / 100);
            const igstAmount = isInterstate ? gstAmount : 0;
            const cgstAmount = isInterstate ? 0 : round2(gstAmount / 2);
            const sgstAmount = isInterstate ? 0 : round2(gstAmount - cgstAmount);
            const totalAmount = Number(item.totalAmount ?? taxableAmount + gstAmount);
            const hsn = (item.hsnSac ?? "").trim();

            return {
                slNo: item.srNo ?? index + 1,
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

        const taxable = round2(mappedItems.reduce((sum, item) => sum + item.taxableAmount, 0));
        const igst = round2(mappedItems.reduce((sum, item) => sum + item.igstAmount, 0));
        const cgst = round2(mappedItems.reduce((sum, item) => sum + item.cgstAmount, 0));
        const sgst = round2(mappedItems.reduce((sum, item) => sum + item.sgstAmount, 0));
        const otherCharges = round2(Number(source.freight ?? 0) + Number(source.otherCharges ?? 0));
        const roundOff = round2(Number(source.roundOff ?? 0));
        const explicitTotal = source.invoiceTotal ?? source.grandTotal;
        const invoiceTotal =
            explicitTotal != null && Number.isFinite(Number(explicitTotal)) ? round2(Number(explicitTotal)) : round2(taxable + igst + cgst + sgst + otherCharges + roundOff);

        const transport: EwayBillTransportInput = {
            mode: options.transportMode ?? "1",
            vehicleNumber: options.vehicleNumber?.trim() || source.dispatchVehicleNo?.trim() || null,
            vehicleType: options.vehicleType ?? "R",
            transporterGstin: options.transporterGstin?.trim().toUpperCase() || source.transporterDetails?.gstNo?.trim().toUpperCase() || null,
            transporterName: options.transporterName?.trim() || source.transporterDetails?.name?.trim() || null,
            distanceKm: options.distanceKm != null && Number.isFinite(Number(options.distanceKm)) ? Number(options.distanceKm) : null,
            lrNumber: options.lrNumber?.trim() || source.dispatchLrNo?.trim() || null,
            lrDate: options.lrDate?.trim() || null,
        };

        const sellerParty: EwayBillPartyInput = {
            gstin: seller.gstin,
            name: seller.legalName,
            address: seller.address1,
            location: seller.location,
            pin: seller.pin,
            stateCode: sellerStateCode,
            phone: null,
            email: null,
        };

        const buyerParty: EwayBillPartyInput = {
            gstin: buyerGstin,
            name: source.billingCustomerName?.trim() || "Customer",
            address: address || "NA",
            location,
            pin,
            stateCode: buyerStateCode,
            phone,
            email,
        };

        return {
            sourceType: source.sourceType,
            sourceId: source.sourceId,
            projectId: source.projectId,
            docType: source.sourceType === "sale_invoice" ? "INV" : "CHL",
            docNumber: source.docNumber,
            docDate: source.docDate,
            seller: sellerParty,
            buyer: buyerParty,
            items: mappedItems,
            totals: {
                taxableAmount: taxable,
                igstAmount: igst,
                cgstAmount: cgst,
                sgstAmount: sgst,
                cessAmount: 0,
                otherCharges,
                roundOff,
                invoiceTotal,
            },
            transport,
            supplyType: "O",
            subSupplyType: options.subSupplyType?.trim() || "1",
            transactionType: options.transactionType ?? "1",
            irn: null,
            overrideThreshold: options.overrideThreshold === true,
        };
    }

    private async loadRows(sourceType: EwayBillSourceType, sourceId: number): Promise<SandboxEwayBill[]> {
        return this.db
            .select()
            .from(sandboxEwayBills)
            .where(
                and(
                    eq(sandboxEwayBills.sourceType, sourceType),
                    sourceType === "sale_invoice" ? eq(sandboxEwayBills.saleInvoiceId, sourceId) : eq(sandboxEwayBills.deliveryChallanId, sourceId)
                )
            )
            .orderBy(desc(sandboxEwayBills.id));
    }

    private async findActiveRecord(sourceType: EwayBillSourceType, sourceId: number): Promise<SandboxEwayBill | null> {
        const [row] = await this.db
            .select()
            .from(sandboxEwayBills)
            .where(
                and(
                    eq(sandboxEwayBills.sourceType, sourceType),
                    sourceType === "sale_invoice" ? eq(sandboxEwayBills.saleInvoiceId, sourceId) : eq(sandboxEwayBills.deliveryChallanId, sourceId),
                    ne(sandboxEwayBills.status, "cancelled")
                )
            )
            .orderBy(desc(sandboxEwayBills.id))
            .limit(1);

        return row ?? null;
    }

    private async findByDocument(input: EwayBillInput): Promise<SandboxEwayBill | null> {
        const [row] = await this.db
            .select()
            .from(sandboxEwayBills)
            .where(
                and(
                    eq(sandboxEwayBills.environment, this.config.environment),
                    eq(sandboxEwayBills.sellerGstin, input.seller.gstin),
                    eq(sandboxEwayBills.docType, input.docType),
                    eq(sandboxEwayBills.docNumber, input.docNumber),
                    eq(sandboxEwayBills.docDate, input.docDate),
                    ne(sandboxEwayBills.status, "cancelled")
                )
            )
            .limit(1);

        return row ?? null;
    }

    private async upsertPending(source: EwayBillSource, input: EwayBillInput, existing: SandboxEwayBill | null): Promise<SandboxEwayBill> {
        const values = {
            sourceType: source.sourceType,
            saleInvoiceId: source.sourceType === "sale_invoice" ? source.sourceId : null,
            deliveryChallanId: source.sourceType === "delivery_challan" ? source.sourceId : null,
            projectId: source.projectId,
            environment: this.config.environment,
            sellerGstin: input.seller.gstin,
            docType: input.docType,
            docNumber: input.docNumber,
            docDate: input.docDate,
            buyerGstin: input.buyer.gstin,
            status: "pending" as const,
            transportMode: input.transport.mode,
            vehicleNumber: input.transport.vehicleNumber,
            transporterGstin: input.transport.transporterGstin,
            transporterName: input.transport.transporterName,
            distanceKm: input.transport.distanceKm,
            consignmentValue: input.totals.invoiceTotal.toFixed(2),
            errorCode: null,
            errorMessage: null,
            updatedAt: new Date(),
        };

        if (existing) {
            const [updated] = await this.db
                .update(sandboxEwayBills)
                .set({ ...values, attempts: sql`${sandboxEwayBills.attempts} + 1` })
                .where(eq(sandboxEwayBills.id, existing.id))
                .returning();

            return updated;
        }

        const [inserted] = await this.db
            .insert(sandboxEwayBills)
            .values({ ...values, attempts: 1 })
            .returning();

        return inserted;
    }

    private async markGenerated(id: number, extracted: ExtractedEwayBill, transactionId: string | null): Promise<SandboxEwayBill> {
        const now = new Date();
        const ewayBillDate = parseProviderDate(extracted.ewayBillDate) ?? now;
        const validUntil = parseProviderDate(extracted.validUntil);

        const [updated] = await this.db
            .update(sandboxEwayBills)
            .set({
                status: "generated",
                ewayBillNo: extracted.ewayBillNo,
                ewayBillDate,
                validUntil,
                providerTransactionId: transactionId,
                generatedAt: now,
                errorCode: null,
                errorMessage: null,
                updatedAt: now,
            })
            .where(eq(sandboxEwayBills.id, id))
            .returning();

        return updated;
    }

    private async markFailed(id: number, error: unknown): Promise<void> {
        const message = error instanceof Error ? error.message : String(error);
        const code = error instanceof SandboxError ? (error.providerCode ?? error.code) : "UNKNOWN";

        await this.db.update(sandboxEwayBills).set({ status: "failed", errorCode: code, errorMessage: message, updatedAt: new Date() }).where(eq(sandboxEwayBills.id, id));
    }

    private async generateWithPortal(payload: EwayBillPayload): Promise<{ data: SandboxEwayBillResponse; transactionId: string | null }> {
        const send = async () => {
            const token = await this.auth.getAccessToken();

            return this.client.request<SandboxEwayBillResponse>({
                operation: "ewaybill.generate",
                path: EWAYBILL_PATHS.generate,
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

    private async fetchByDocument(input: EwayBillInput): Promise<ExtractedEwayBill | null> {
        try {
            const token = await this.auth.getAccessToken();
            const response = await this.client.request<SandboxEwayBillResponse>({
                operation: "ewaybill.getByDocument",
                method: "GET",
                path: EWAYBILL_PATHS.getByDocument,
                query: {
                    doc_type: input.docType,
                    doc_no: input.docNumber,
                    doc_date: toNicDate(input.docDate),
                },
                auth: "none",
                authorization: token,
                headers: { "x-source": "primary" },
            });
            const extracted = extractEwayBillResponse(response.data);

            return extracted.success ? extracted : null;
        } catch (error) {
            this.logger.warn("Failed to recover duplicate e-Way Bill by document data", {
                sourceType: input.sourceType,
                sourceId: input.sourceId,
                docNumber: input.docNumber,
                error: error instanceof Error ? error.message : String(error),
            });

            return null;
        }
    }

    private async syncSourceNumber(sourceType: EwayBillSourceType, sourceId: number, ewayBillNo: string | null): Promise<void> {
        if (sourceType === "sale_invoice") {
            await this.db.update(saleInvoices).set({ ewayBillNo, updatedAt: new Date() }).where(eq(saleInvoices.id, sourceId));

            return;
        }

        await this.db.update(deliveryChallans).set({ ewayBillNo, updatedAt: new Date() }).where(eq(deliveryChallans.id, sourceId));
    }

    private async regenerateSourcePdf(sourceType: EwayBillSourceType, sourceId: number, context: string): Promise<EwayBillPdfResult> {
        try {
            const result =
                sourceType === "sale_invoice" ? await this.saleInvoices.regeneratePdfWithEInvoice(sourceId) : await this.deliveryChallans.regeneratePdfWithEInvoice(sourceId);

            return { generated: result.generated, version: result.version };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.warn("Failed to regenerate PDF with e-Way Bill number", {
                sourceType,
                sourceId,
                context,
                error: message,
            });

            return { generated: false, error: message };
        }
    }

    private viewFor(source: EwayBillSource, active: SandboxEwayBill | null): EwayBillStatusView {
        return this.toView(source, active, []);
    }

    private toView(source: EwayBillSource, row: SandboxEwayBill | null, cancelledRows: SandboxEwayBill[] = []): EwayBillStatusView {
        const itemTaxable = source.items.reduce((sum, item) => {
            const quantity = Number(item.quantity ?? 0);
            const gross = Number(item.amount ?? quantity * Number(item.rate ?? 0));

            return sum + gross - Number(item.discountAmount ?? 0);
        }, 0);
        const itemGst = source.items.reduce((sum, item) => {
            const quantity = Number(item.quantity ?? 0);
            const gross = Number(item.amount ?? quantity * Number(item.rate ?? 0));
            const taxable = gross - Number(item.discountAmount ?? 0);
            const gst = item.gstAmount != null ? Number(item.gstAmount) : (taxable * Number(item.gstRate ?? 0)) / 100;

            return sum + gst;
        }, 0);
        const computedTotal = round2(itemTaxable + itemGst + Number(source.freight ?? 0) + Number(source.otherCharges ?? 0) + Number(source.roundOff ?? 0));
        const consignmentValue = Number(row?.consignmentValue ?? source.invoiceTotal ?? source.grandTotal ?? computedTotal);
        const isInterstate = Boolean(source.billingGst && source.billingGst.slice(0, 2) !== (this.config.ewaybill.seller?.stateCode ?? ""));
        const thresholdInfo = ewayBillThresholdInfo(consignmentValue, isInterstate, this.config.ewaybill.threshold);

        return {
            status: (row?.status as EwayBillStatusView["status"]) ?? "not_generated",
            sourceType: source.sourceType,
            sourceId: source.sourceId,
            projectId: source.projectId,
            docType: source.sourceType === "sale_invoice" ? "INV" : "CHL",
            docNumber: row?.docNumber ?? source.docNumber ?? "",
            docDate: row?.docDate ?? source.docDate ?? "",
            sourceTransport: {
                transporterName: source.transporterDetails?.name?.trim() || null,
                transporterGstin: source.transporterDetails?.gstNo?.trim().toUpperCase() || null,
                transporterPhone: source.transporterDetails?.phone?.trim() || null,
                transporterAddress: source.transporterDetails?.address?.trim() || null,
                transportVia: source.transportVia?.trim() || null,
                vehicleNumber: source.dispatchVehicleNo?.trim() || null,
                lrNumber: source.dispatchLrNo?.trim() || null,
                dispatchFromName: source.dispatchFromName?.trim() || null,
                dispatchFromAddress: source.dispatchFromAddress?.trim() || null,
                dispatchFromGst: source.dispatchFromGst?.trim() || null,
            },
            ewayBillNo: row?.ewayBillNo ?? null,
            ewayBillDate: row?.ewayBillDate ? row.ewayBillDate.toISOString() : null,
            validUntil: row?.validUntil ? row.validUntil.toISOString() : null,
            transportMode: row?.transportMode ?? null,
            vehicleNumber: row?.vehicleNumber ?? null,
            transporterName: row?.transporterName ?? null,
            distanceKm: row?.distanceKm ?? null,
            consignmentValue: Number.isFinite(consignmentValue) ? round2(consignmentValue) : thresholdInfo.consignmentValue,
            threshold: thresholdInfo.threshold,
            thresholdRequired: thresholdInfo.required,
            generatedAt: row?.generatedAt ? row.generatedAt.toISOString() : null,
            cancelledAt: row?.cancelledAt ? row.cancelledAt.toISOString() : null,
            errorCode: row?.errorCode ?? null,
            errorMessage: row?.errorMessage ?? null,
            cancelledHistory: cancelledRows
                .filter(cancelled => !(row?.status === "cancelled" && cancelled.id === row.id))
                .map(cancelled => ({
                    id: cancelled.id,
                    status: "cancelled",
                    ewayBillNo: cancelled.ewayBillNo ?? null,
                    ewayBillDate: cancelled.ewayBillDate ? cancelled.ewayBillDate.toISOString() : null,
                    generatedAt: cancelled.generatedAt ? cancelled.generatedAt.toISOString() : null,
                    cancelledAt: cancelled.cancelledAt ? cancelled.cancelledAt.toISOString() : null,
                })),
        };
    }
}
