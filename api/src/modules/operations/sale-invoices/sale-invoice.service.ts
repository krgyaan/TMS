import { ForbiddenException, Inject, Injectable, InternalServerErrorException, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, eq, desc, inArray, isNull, ne, or, sql, getTableColumns } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { access, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";
import { projects } from "@/db/schemas/master/projects.schema";
import { transporters } from "@/db/schemas/master/transporters.schema";
import { users } from "@/db/schemas/auth/users.schema";
import { woBasicDetails, woDetails, woBillingBoq, woBuybackBoq, woBillingAddresses, woShippingAddresses } from "@/db/schemas/operations/work-order.schema";
import { saleInvoices, saleInvoiceItems } from "@/db/schemas/operations/sale-invoices.schema";
import { inventory } from "@/db/schemas/operations/inventory.schema";
import { inventoryMovements } from "@/db/schemas/operations/inventory-movements.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";
import { sandboxEInvoices } from "@/db/schemas/integrations/sandbox.schema";
import { generateEInvoiceQrBase64 } from "./einvoice-pdf.util";
import { PdfGeneratorService } from "@/modules/pdf/pdf-generator.service";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import type { CreateSaleInvoiceDto } from "./dto/create-sale-invoice.dto";
import { SALE_INVOICE_TABS, type SaleInvoiceTab } from "./dto/sale-invoice-query.dto";
import {
    formatPendingSaleInvoiceNumber,
    formatSaleInvoiceNumber,
    getSaleInvoiceFinancialYear,
    isFinalSaleInvoiceNumber,
    SALE_INVOICE_NUMBER_PREFIX,
    SALE_INVOICE_PENDING_PREFIX,
} from "./sale-invoice-number.util";
import { evaluateStage1Approval } from "@/modules/operations/purchase-orders/stage1-approval.policy";
import {
    OperationNotificationService,
    type SubmitTlApprovalDto,
} from "@/modules/operations/operation-notification.service";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import type { VendorRecipientAdditions } from "@/modules/operations/vendor-dispatch/vendor-dispatch.types";
import {
    clearAccountAdditions,
    emptyRecipientStore,
    mergeAccountEmails,
    mergeAccountNumbers,
    normalizeVendorAdditions,
    readRecipientStore,
} from "@/modules/operations/vendor-dispatch/vendor-recipients.util";
import { parseVendorSendInput } from "@/modules/operations/vendor-dispatch/vendor-contacts.util";
import { GST_STATE_NAMES, getGstStateCode, isValidGstin } from "@/utils/gst.util";

const parseStoredFileList = (value: unknown): string[] => {
    if (Array.isArray(value)) {
        return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
    }
    if (typeof value !== "string") return [];
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
        try {
            const parsed: unknown = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
                return parsed.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
            }
        } catch {
            // Fall back to plain path parsing below.
        }
    }
    return trimmed.split(",").map((entry) => entry.trim()).filter(Boolean);
};

export interface SaleInvoicePdfSourceItem {
    srNo: number | null;
    lineItemSrNo?: number | null;
    purchaseOrderProductId?: number | null;
    itemDescription: string | null;
    itemCode?: string | null;
    quantity: string | number | null;
    rate: string | number | null;
    gstRate: string | number | null;
    amount: string | number | null;
    discountPercent?: string | number | null;
    discountAmount?: string | number | null;
    boqQuantity?: string | number | null;
    gstAmount: string | number | null;
    totalAmount: string | number | null;
    unit: string | null;
    hsnSac: string | null;
}

export interface AggregatedSaleInvoicePdfItem extends SaleInvoicePdfSourceItem {
    boqItemName: string;
    poDescriptions: string[];
}

export const buildSaleInvoicePdfItems = (
    items: SaleInvoicePdfSourceItem[],
    isInterstate: boolean,
) => items.map((item, index) => {
    const quantity = Number(item.quantity ?? 0);
    const rate = Number(item.rate ?? 0);
    const gstRate = Number(item.gstRate ?? 0);
    const grossAmount = Number(item.amount ?? quantity * rate);
    const discountPercent = Number(item.discountPercent ?? 0);
    const discountAmount = Number(item.discountAmount ?? (grossAmount * discountPercent) / 100);
    const taxableValue = grossAmount - discountAmount;
    const taxAmount = Number(item.gstAmount ?? (taxableValue * gstRate) / 100);
    const igstAmount = isInterstate ? taxAmount : 0;
    const cgstAmount = isInterstate ? 0 : Math.round((taxAmount / 2) * 100) / 100;
    const sgstAmount = isInterstate ? 0 : taxAmount - cgstAmount;

    return {
        sr_no: item.srNo ?? index + 1,
        description: item.itemDescription || "",
        item_code: item.itemCode || "",
        hsn_sac: item.hsnSac || "",
        quantity,
        rate,
        unit: item.unit || "",
        discount_percent: discountPercent,
        discount_amount: discountAmount,
        taxable_value: taxableValue,
        boq_quantity: item.boqQuantity != null ? Number(item.boqQuantity) : null,
        gst_rate: gstRate,
        igst_rate: isInterstate ? gstRate : 0,
        igst_amount: igstAmount,
        cgst_rate: isInterstate ? 0 : gstRate / 2,
        cgst_amount: cgstAmount,
        sgst_rate: isInterstate ? 0 : gstRate / 2,
        sgst_amount: sgstAmount,
        tax_amount: taxAmount,
        total: Number(item.totalAmount ?? taxableValue + taxAmount),
    };
});

/**
 * Collapses every PO-mapping row of a WO Billing BOQ line into a single invoice
 * line so the PDF shows one line per BOQ item, with the mapped PO descriptions
 * listed beneath it. Rows that do not belong to a BOQ line (no-BOQ projects) are
 * left untouched.
 */
export const aggregateSaleInvoiceItemsByBoq = (
    items: Array<SaleInvoicePdfSourceItem & { lineItemSrNo: number | null; purchaseOrderProductId: number | null }>,
    boqBySrNo: Map<number, { itemDescription: string | null; itemCode?: string | null; quantity: string | number | null; rate: string | number | null; gstRate: string | number | null }>,
    poDescriptionById: Map<number, string | null>,
    poItemCodeById: Map<number, string | null> = new Map(),
): AggregatedSaleInvoicePdfItem[] => {
    const grouped = new Map<number, AggregatedSaleInvoicePdfItem>();
    const order: number[] = [];
    const singleRows: AggregatedSaleInvoicePdfItem[] = [];

    for (const item of items) {
        const srNo = item.lineItemSrNo ?? item.srNo ?? null;
        const boq = srNo != null ? boqBySrNo.get(srNo) : undefined;
        const poDescription = (item.purchaseOrderProductId != null ? poDescriptionById.get(item.purchaseOrderProductId) : null) || item.itemDescription || "";
        const poItemCode = item.purchaseOrderProductId != null ? poItemCodeById.get(item.purchaseOrderProductId) ?? null : null;

        if (!boq || srNo == null) {
            const grossAmount = Number(item.amount ?? Number(item.quantity ?? 0) * Number(item.rate ?? 0));
            singleRows.push({
                ...item,
                purchaseOrderProductId: item.purchaseOrderProductId ?? null,
                itemCode: poItemCode || item.itemCode || null,
                boqItemName: "",
                poDescriptions: poDescription ? [poDescription] : [],
                amount: grossAmount,
                discountPercent: Number(item.discountPercent ?? 0),
                discountAmount: Number(item.discountAmount ?? 0),
                boqQuantity: item.boqQuantity ?? null,
            });
            continue;
        }

        const quantity = Number(item.quantity ?? 0);
        const billableQuantity = (item as any).isBillable === false ? 0 : quantity;
        const rate = Number(item.rate ?? boq.rate ?? 0);
        const gstRate = Number(boq.gstRate ?? item.gstRate ?? 0);
        const grossAmount = Number(item.amount ?? quantity * rate);
        const discountPercent = Number(item.discountPercent ?? 0);
        const discountAmount = Number(item.discountAmount ?? (grossAmount * discountPercent) / 100);
        const gstAmount = Number(item.gstAmount ?? ((grossAmount - discountAmount) * gstRate) / 100);

        const existing = grouped.get(srNo);
        if (existing) {
            existing.quantity = Number(existing.quantity) + billableQuantity;
            existing.amount = Number(existing.amount) + grossAmount;
            existing.discountAmount = Number(existing.discountAmount) + discountAmount;
            existing.gstAmount = Number(existing.gstAmount) + gstAmount;
            existing.hsnSac = pickHsnSac(existing.hsnSac, item.hsnSac);
            if (poDescription) existing.poDescriptions.push(poDescription);
        } else {
            grouped.set(srNo, {
                srNo: item.srNo ?? srNo,
                lineItemSrNo: srNo,
                purchaseOrderProductId: null,
                itemDescription: boq.itemDescription ?? item.itemDescription,
                itemCode: boq.itemCode || poItemCode || item.itemCode || null,
                quantity: billableQuantity,
                rate,
                gstRate,
                amount: grossAmount,
                discountPercent,
                discountAmount,
                boqQuantity: boq.quantity,
                gstAmount,
                totalAmount: grossAmount - discountAmount + gstAmount,
                unit: item.unit,
                hsnSac: item.hsnSac,
                boqItemName: boq.itemDescription || "",
                poDescriptions: poDescription ? [poDescription] : [],
            });
            order.push(srNo);
        }
    }

    return [...order.map((srNo) => grouped.get(srNo)!), ...singleRows].map((row) => ({
        ...row,
        totalAmount: Number(row.amount) - Number(row.discountAmount) + Number(row.gstAmount),
    }));
};

export interface SaleInvoiceItemInput {
    lineItemSrNo: number;
    purchaseOrderProductId?: number | null;
    inventoryId?: number | null;
    inventoryQuantity?: number | null;
    inventoryUnit?: string | null;
    conversionFactor?: number;
    isBillable?: boolean;
    purchaseRate?: number;
    qty: number;
    rate: number;
    gstRate: number;
    discountPercent?: number;
    itemDescription: string;
    unit?: string | null;
    hsnSac?: string | null;
    srNo?: number | null;
}

export interface ResolvedSaleInvoiceItem extends SaleInvoiceItemInput {
    rate: number;
    gstRate: number;
    discountPercent: number;
    inventoryId: number | null;
    inventoryQuantity: number | null;
    inventoryUnit: string | null;
    conversionFactor: number;
    grossAmount: number;
    discountAmount: number;
    taxableAmount: number;
    gstAmount: number;
    totalAmount: number;
    purchaseRate: number;
    purchaseAmount: number;
    itemDescription: string;
    unit: string | null;
    hsnSac: string | null;
    srNo: number | null;
}

type BoqPricingRow = {
    itemDescription: string | null;
    quantity: string | number | null;
    rate: string | number | null;
    gstRate: string | number | null;
    hsnSac?: string | null;
};

type PoProductPricingRow = {
    rate?: string | number | null;
    unit?: string | null;
    hsnSac?: string | null;
    masterHsnSac?: string | null;
};

export const roundCurrency = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Picks the first non-blank HSN/SAC from the supplied candidates. Callers pass
 * them in priority order (item master, stored snapshot, PO line, ...).
 */
export const pickHsnSac = (...values: Array<string | null | undefined>): string | null => {
    for (const value of values) {
        const trimmed = typeof value === "string" ? value.trim() : "";
        if (trimmed) return trimmed;
    }
    return null;
};

/**
 * Resolves invoice rows for BOQ-based billing. Rows are priced from the mapped
 * quantity at the WO Billing BOQ rate/GST, so partial mapping bills only the
 * mapped quantity. Purchase rate/amount are snapshotted for P&L.
 */
export const resolveSaleInvoiceItems = (
    items: SaleInvoiceItemInput[],
    boqBySrNo: Map<number, BoqPricingRow>,
    poProductMap: Map<number, PoProductPricingRow>,
): ResolvedSaleInvoiceItem[] => {
    const groups = new Map<number, SaleInvoiceItemInput[]>();
    const order: number[] = [];
    for (const item of items) {
        const key = item.lineItemSrNo;
        if (!groups.has(key)) {
            groups.set(key, []);
            order.push(key);
        }
        groups.get(key)!.push(item);
    }

    const resolved: ResolvedSaleInvoiceItem[] = [];

    for (const key of order) {
        const group = groups.get(key)!;
        const boq = boqBySrNo.get(key);

        if (!boq) {
            for (const item of group) {
                const prod = item.purchaseOrderProductId != null ? poProductMap.get(Number(item.purchaseOrderProductId)) : undefined;
                const discountPercent = Number(item.discountPercent ?? 0);
                const grossAmount = roundCurrency(item.qty * item.rate);
                const discountAmount = roundCurrency((grossAmount * discountPercent) / 100);
                const taxableAmount = roundCurrency(grossAmount - discountAmount);
                const gstAmount = roundCurrency((taxableAmount * item.gstRate) / 100);
                const totalAmount = roundCurrency(taxableAmount + gstAmount);
                const purchaseRate = Number(item.purchaseRate ?? prod?.rate ?? 0);
                const inventoryQuantity = Number(item.inventoryQuantity ?? item.qty);
                const conversionFactor = Number(item.conversionFactor ?? (item.qty > 0 ? inventoryQuantity / item.qty : 1));

                resolved.push({
                    ...item,
                    rate: item.rate,
                    gstRate: item.gstRate,
                    discountPercent,
                    inventoryId: item.inventoryId ?? null,
                    inventoryQuantity,
                    inventoryUnit: item.inventoryUnit || item.unit || prod?.unit || null,
                    conversionFactor,
                    grossAmount,
                    discountAmount,
                    taxableAmount,
                    gstAmount,
                    totalAmount,
                    purchaseRate,
                    purchaseAmount: roundCurrency(inventoryQuantity * purchaseRate),
                    itemDescription: item.itemDescription,
                    unit: item.unit || prod?.unit || null,
                    hsnSac: pickHsnSac(prod?.masterHsnSac, item.hsnSac, prod?.hsnSac),
                    srNo: item.srNo || item.lineItemSrNo || null,
                });
            }
            continue;
        }

        const boqRate = Number(boq.rate ?? 0);
        const boqGstRate = Number(boq.gstRate ?? 0);
        const discountPercent = Number(group[0]?.discountPercent ?? 0);

        group.forEach((item) => {
            if (item.isBillable === false) {
                const prod = item.purchaseOrderProductId != null ? poProductMap.get(Number(item.purchaseOrderProductId)) : undefined;
                const purchaseRate = Number(item.purchaseRate ?? prod?.rate ?? 0);
                const inventoryQuantity = Number(item.inventoryQuantity ?? item.qty);
                const conversionFactor = Number(item.conversionFactor ?? 1);
                resolved.push({
                    ...item,
                    rate: 0,
                    gstRate: 0,
                    discountPercent: 0,
                    inventoryId: item.inventoryId ?? null,
                    inventoryQuantity,
                    inventoryUnit: item.inventoryUnit || item.unit || prod?.unit || null,
                    conversionFactor,
                    isBillable: false,
                    grossAmount: 0,
                    discountAmount: 0,
                    taxableAmount: 0,
                    gstAmount: 0,
                    totalAmount: 0,
                    purchaseRate,
                    purchaseAmount: roundCurrency(inventoryQuantity * purchaseRate),
                    itemDescription: item.itemDescription,
                    unit: item.unit || prod?.unit || null,
                    hsnSac: pickHsnSac(prod?.masterHsnSac, item.hsnSac, prod?.hsnSac, boq?.hsnSac),
                    srNo: item.srNo || item.lineItemSrNo || null,
                });
                return;
            }
            const itemRate = Number((item as any).rate ?? boqRate);
            const rowRate = Number.isFinite(itemRate) ? itemRate : boqRate;
            const grossAmount = roundCurrency(item.qty * rowRate);
            const discountAmount = roundCurrency((grossAmount * discountPercent) / 100);
            const taxableAmount = roundCurrency(grossAmount - discountAmount);
            const gstAmount = roundCurrency((taxableAmount * boqGstRate) / 100);
            const totalAmount = roundCurrency(taxableAmount + gstAmount);

            const prod = item.purchaseOrderProductId != null ? poProductMap.get(Number(item.purchaseOrderProductId)) : undefined;
            const purchaseRate = Number(item.purchaseRate ?? prod?.rate ?? 0);
            const inventoryQuantity = Number(item.inventoryQuantity ?? item.qty);
            const conversionFactor = Number(item.conversionFactor ?? (item.qty > 0 ? inventoryQuantity / item.qty : 1));

            resolved.push({
                ...item,
                rate: rowRate,
                gstRate: boqGstRate,
                discountPercent,
                inventoryId: item.inventoryId ?? null,
                inventoryQuantity,
                inventoryUnit: item.inventoryUnit || item.unit || prod?.unit || null,
                conversionFactor,
                grossAmount,
                discountAmount,
                taxableAmount,
                gstAmount,
                totalAmount,
                purchaseRate,
                purchaseAmount: roundCurrency(inventoryQuantity * purchaseRate),
                itemDescription: boq.itemDescription || item.itemDescription,
                unit: item.unit || prod?.unit || null,
                hsnSac: pickHsnSac(prod?.masterHsnSac, item.hsnSac, prod?.hsnSac, boq?.hsnSac),
                srNo: item.srNo || item.lineItemSrNo || null,
            });
        });
    }

    return resolved;
};

export const buildSaleInvoiceHsnSummary = (
    items: ReturnType<typeof buildSaleInvoicePdfItems>,
): Array<{ hsn_sac: string; rate: number; taxable_value: number; igst_amount: number; cgst_amount: number; sgst_amount: number; tax_amount: number }> => {
    const groups = new Map<
        string,
        { hsn_sac: string; rate: number; taxable_value: number; igst_amount: number; cgst_amount: number; sgst_amount: number; tax_amount: number }
    >();
    for (const item of items) {
        const hsnSac = item.hsn_sac?.trim() || "—";
        const group = groups.get(hsnSac) ?? {
            hsn_sac: hsnSac,
            rate: item.gst_rate,
            taxable_value: 0,
            igst_amount: 0,
            cgst_amount: 0,
            sgst_amount: 0,
            tax_amount: 0,
        };
        group.taxable_value += item.taxable_value;
        group.igst_amount += item.igst_amount;
        group.cgst_amount += item.cgst_amount;
        group.sgst_amount += item.sgst_amount;
        group.tax_amount += item.tax_amount;
        groups.set(hsnSac, group);
    }
    return [...groups.values()]
        .map((row) => ({
            ...row,
            taxable_value: roundCurrency(row.taxable_value),
            igst_amount: roundCurrency(row.igst_amount),
            cgst_amount: roundCurrency(row.cgst_amount),
            sgst_amount: roundCurrency(row.sgst_amount),
            tax_amount: roundCurrency(row.tax_amount),
        }))
        .sort((a, b) => {
            if (a.hsn_sac === b.hsn_sac) return a.rate - b.rate;
            if (a.hsn_sac === "—") return 1;
            if (b.hsn_sac === "—") return -1;
            return a.hsn_sac.localeCompare(b.hsn_sac);
        });
};

export const computeSaleInvoicePdfHash = (data: Record<string, unknown>): string =>
    createHash("sha256").update(JSON.stringify({ templateRevision: 5, data })).digest("hex");

@Injectable()
export class SaleInvoiceService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        private readonly pdfGenerator: PdfGeneratorService,
        private readonly notifications?: OperationNotificationService,
    ) {}

    async getWoBillingData(projectId: number) {
        const [project] = await this.db
            .select({ tenderId: projects.tenderId, woBasicDetailId: projects.woBasicDetailId })
            .from(projects)
            .where(eq(projects.id, projectId));
        if (!project) throw new NotFoundException("Project not found");

        const [basicDetail] = project.woBasicDetailId
            ? await this.db
                .select({ id: woBasicDetails.id })
                .from(woBasicDetails)
                .where(eq(woBasicDetails.id, project.woBasicDetailId))
                .limit(1)
            : project.tenderId
                ? await this.db
                    .select({ id: woBasicDetails.id })
                    .from(woBasicDetails)
                    .where(eq(woBasicDetails.tenderId, project.tenderId))
                : [];

        if (!basicDetail) {
            return { billingBoq: [], buybackBoq: [], billingAddresses: [], shippingAddresses: [] };
        }

        const [woDetail] = await this.db
            .select({ id: woDetails.id, buybackBoqApplicable: woDetails.buybackBoqApplicable })
            .from(woDetails)
            .where(eq(woDetails.woBasicDetailId, basicDetail.id));

        if (!woDetail) {
            return { billingBoq: [], buybackBoq: [], billingAddresses: [], shippingAddresses: [] };
        }

        const [billingBoq, buybackBoq, billingAddresses, shippingAddresses] = await Promise.all([
            this.db.select().from(woBillingBoq).where(eq(woBillingBoq.woDetailId, woDetail.id)).orderBy(woBillingBoq.srNo),
            this.db.select().from(woBuybackBoq).where(eq(woBuybackBoq.woDetailId, woDetail.id)).orderBy(woBuybackBoq.srNo),
            this.db.select().from(woBillingAddresses).where(eq(woBillingAddresses.woDetailId, woDetail.id)),
            this.db.select().from(woShippingAddresses).where(eq(woShippingAddresses.woDetailId, woDetail.id)),
        ]);

        return {
            woDetailId: woDetail.id,
            woBasicDetailId: basicDetail.id,
            buybackBoqApplicable: woDetail.buybackBoqApplicable,
            billingBoq,
            buybackBoq,
            billingAddresses,
            shippingAddresses,
        };
    }

    private async getProjectWoDetailId(projectId: number): Promise<number | null> {
        const [project] = await this.db
            .select({ tenderId: projects.tenderId, woBasicDetailId: projects.woBasicDetailId })
            .from(projects)
            .where(eq(projects.id, projectId))
            .limit(1);
        if (!project) throw new NotFoundException("Project not found");

        let basicDetail: { id: number } | undefined;
        if (project.woBasicDetailId) {
            [basicDetail] = await this.db
                .select({ id: woBasicDetails.id })
                .from(woBasicDetails)
                .where(eq(woBasicDetails.id, project.woBasicDetailId))
                .limit(1);
        }
        if (!basicDetail && project.tenderId) {
            [basicDetail] = await this.db
                .select({ id: woBasicDetails.id })
                .from(woBasicDetails)
                .where(eq(woBasicDetails.tenderId, project.tenderId))
                .limit(1);
        }
        if (!basicDetail) return null;

        const [woDetail] = await this.db
            .select({ id: woDetails.id })
            .from(woDetails)
            .where(eq(woDetails.woBasicDetailId, basicDetail.id))
            .limit(1);
        return woDetail?.id ?? null;
    }

    async getItemCodeReadiness(projectId: number) {
        const woDetailId = await this.getProjectWoDetailId(projectId);
        let woBasicDetailId: number | null = null;
        let woDraft: string[] = [];

        if (woDetailId) {
            const [woDetail] = await this.db
                .select({ woBasicDetailId: woDetails.woBasicDetailId })
                .from(woDetails)
                .where(eq(woDetails.id, woDetailId))
                .limit(1);
            if (woDetail) {
                woBasicDetailId = woDetail.woBasicDetailId;
                const [basicDetail] = await this.db
                    .select({ woDraft: woBasicDetails.woDraft })
                    .from(woBasicDetails)
                    .where(eq(woBasicDetails.id, woDetail.woBasicDetailId))
                    .limit(1);
                if (basicDetail?.woDraft) {
                    try {
                        const parsed = JSON.parse(basicDetail.woDraft);
                        if (Array.isArray(parsed)) {
                            woDraft = parsed.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "");
                        } else if (typeof parsed === "string" && parsed.trim()) {
                            woDraft = [parsed];
                        }
                    } catch {
                        woDraft = basicDetail.woDraft.trim() ? [basicDetail.woDraft.trim()] : [];
                    }
                }
            }
        }

        const boqRows = woDetailId
            ? await this.db
                  .select({
                      id: woBillingBoq.id,
                      srNo: woBillingBoq.srNo,
                      itemDescription: woBillingBoq.itemDescription,
                      itemCode: sql<string | null>`COALESCE(NULLIF(${inventoryItems.itemCode}, ''), ${woBillingBoq.itemCode})`,
                      hsnSac: sql<string | null>`COALESCE(NULLIF(${inventoryItems.hsnCode}, ''), ${woBillingBoq.hsnSac})`,
                      unit: woBillingBoq.unit,
                      quantity: woBillingBoq.quantity,
                      rate: woBillingBoq.rate,
                      inventoryItemId: woBillingBoq.inventoryItemId,
                  })
                  .from(woBillingBoq)
                  .leftJoin(inventoryItems, eq(woBillingBoq.inventoryItemId, inventoryItems.id))
                  .where(eq(woBillingBoq.woDetailId, woDetailId))
                  .orderBy(woBillingBoq.srNo)
            : [];

        const poRows = await this.db
            .select({
                id: purchaseOrderProducts.id,
                poId: purchaseOrders.id,
                poNumber: purchaseOrders.poNumber,
                description: purchaseOrderProducts.description,
                itemCode: sql<string | null>`COALESCE(NULLIF(${inventoryItems.itemCode}, ''), ${purchaseOrderProducts.itemCode})`,
                hsnSac: sql<string | null>`COALESCE(NULLIF(${inventoryItems.hsnCode}, ''), ${purchaseOrderProducts.hsnSac})`,
                inventoryItemId: purchaseOrderProducts.inventoryItemId,
                unit: purchaseOrderProducts.unit,
                qty: purchaseOrderProducts.qty,
                invoicedQty: sql<number>`
                    COALESCE((
                        SELECT SUM(sii.quantity::numeric) FROM sale_invoice_items sii
                        JOIN sale_invoices si ON si.id = sii.sale_invoice_id
                        WHERE sii.purchase_order_product_id = ${purchaseOrderProducts.id}
                          AND si.status IN ('tl_pending', 'accounts_pending', 'changes_requested', 'approved', 'e_invoiced', 'payment_received', 'completed', 'cancelled')
                    ), 0)
                    -
                    COALESCE((
                        SELECT SUM(sii.quantity::numeric) FROM sale_invoice_items sii
                        JOIN sale_invoices si ON si.id = sii.sale_invoice_id
                        WHERE sii.purchase_order_product_id = ${purchaseOrderProducts.id}
                          AND si.status = 'credit_note'
                    ), 0)`,
            })
            .from(purchaseOrderProducts)
            .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderProducts.purchaseOrderId))
            .leftJoin(
                inventoryItems,
                or(
                    eq(purchaseOrderProducts.inventoryItemId, inventoryItems.id),
                    and(isNull(purchaseOrderProducts.inventoryItemId), eq(purchaseOrderProducts.itemCode, inventoryItems.itemCode))
                )
            )
            .where(and(eq(purchaseOrders.projectId, projectId), eq(purchaseOrders.poApproved, true)))
            .orderBy(desc(purchaseOrders.createdAt), purchaseOrderProducts.id);

        const poItems = poRows
            .map((row) => {
                const qty = Number(row.qty ?? 0);
                const invoicedQty = Number(row.invoicedQty ?? 0);
                return {
                    ...row,
                    qty,
                    invoicedQty,
                    remainingQty: Math.min(qty, Math.max(0, qty - invoicedQty)),
                };
            })
            .filter((row) => row.remainingQty > 0);

        const missingBoqItems = boqRows.filter(
            (row) => row.inventoryItemId == null || !row.itemCode?.trim() || !row.hsnSac?.trim() || !row.unit?.trim(),
        );
        const missingPoItems = poItems.filter((row) => !row.itemCode?.trim() || !row.hsnSac?.trim());

        return {
            ready: missingBoqItems.length === 0,
            boqItems: boqRows,
            poItems,
            missingBoqItems,
            missingPoItems,
            woDraft,
            woDetailId,
            woBasicDetailId,
        };
    }

    async saveItemCodes(
        projectId: number,
        body: {
            boqItems?: Array<{ id: number; inventoryItemId?: number; unit?: string }>;
            poItems?: Array<{ id: number; inventoryItemId: number }>;
        },
    ) {
        const boqMappings = body.boqItems ?? [];
        const poMappings = body.poItems ?? [];
        if (boqMappings.length === 0 && poMappings.length === 0) {
            return this.getItemCodeReadiness(projectId);
        }

        const duplicateKeys = new Set<string>();
        for (const [source, rows] of [
            ["boq", boqMappings],
            ["po", poMappings],
        ] as const) {
            for (const row of rows) {
                const key = `${source}:${row.id}`;
                if (duplicateKeys.has(key)) {
                    throw new BadRequestException("Duplicate item mapping in request");
                }
                duplicateKeys.add(key);
            }
        }

        const inventoryItemIds = [
            ...new Set(
                [...boqMappings.map((row) => row.inventoryItemId), ...poMappings.map((row) => Number(row.inventoryItemId))]
                    .filter((id): id is number => typeof id === "number" && Number.isFinite(id)),
            ),
        ];
        const inventoryRows = inventoryItemIds.length > 0
            ? await this.db
                .select({ id: inventoryItems.id, itemCode: inventoryItems.itemCode, hsnCode: inventoryItems.hsnCode, unit: inventoryItems.unit })
                .from(inventoryItems)
                .where(and(inArray(inventoryItems.id, inventoryItemIds), eq(inventoryItems.isActive, true)))
            : [];
        const inventoryById = new Map(inventoryRows.map((row) => [row.id, row]));

        for (const id of inventoryItemIds) {
            const item = inventoryById.get(id);
            if (!item) {
                throw new BadRequestException(`Selected item code #${id} was not found or is inactive`);
            }
            if (!item.itemCode?.trim() || !item.hsnCode?.trim()) {
                throw new BadRequestException(`Selected item "${item.itemCode || id}" must have both item code and HSN/SAC`);
            }
        }

        for (const row of boqMappings) {
            const item = row.inventoryItemId ? inventoryById.get(Number(row.inventoryItemId)) : undefined;
            const unit = row.unit?.trim() || item?.unit?.trim();
            if (!unit) {
                throw new BadRequestException("Unit is required for every WO Billing BOQ item");
            }
            if (unit.length > 20) {
                throw new BadRequestException("BOQ unit must be at most 20 characters");
            }
        }

        if (boqMappings.length > 0) {
            const woDetailId = await this.getProjectWoDetailId(projectId);
            if (!woDetailId) {
                throw new BadRequestException("WO billing BOQ is not available for this project");
            }
            const ids = boqMappings.map((row) => Number(row.id));
            const matching = await this.db
                .select({ id: woBillingBoq.id })
                .from(woBillingBoq)
                .where(and(eq(woBillingBoq.woDetailId, woDetailId), inArray(woBillingBoq.id, ids)));
            if (matching.length !== new Set(ids).size) {
                throw new BadRequestException("One or more BOQ items do not belong to this project");
            }
        }

        if (poMappings.length > 0) {
            const ids = poMappings.map((row) => Number(row.id));
            const matching = await this.db
                .select({ id: purchaseOrderProducts.id })
                .from(purchaseOrderProducts)
                .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderProducts.purchaseOrderId))
                .where(
                    and(
                        eq(purchaseOrders.projectId, projectId),
                        eq(purchaseOrders.poApproved, true),
                        inArray(purchaseOrderProducts.id, ids),
                    ),
                );
            if (matching.length !== new Set(ids).size) {
                throw new BadRequestException("One or more PO items do not belong to an approved PO of this project");
            }
        }

        await this.db.transaction(async (tx) => {
            const now = new Date();
            for (const row of boqMappings) {
                const item = row.inventoryItemId ? inventoryById.get(Number(row.inventoryItemId)) : undefined;
                const unit = row.unit?.trim() || item?.unit?.trim() || null;
                const updateValues: any = {
                    unit,
                    updatedAt: now,
                };
                if (item) {
                    updateValues.inventoryItemId = item.id;
                    updateValues.itemCode = item.itemCode.trim();
                    updateValues.hsnSac = item.hsnCode?.trim() || null;
                }
                await tx
                    .update(woBillingBoq)
                    .set(updateValues)
                    .where(eq(woBillingBoq.id, row.id));
            }
            for (const row of poMappings) {
                const item = inventoryById.get(Number(row.inventoryItemId))!;
                await tx
                    .update(purchaseOrderProducts)
                    .set({
                        inventoryItemId: item.id,
                        itemCode: item.itemCode.trim(),
                        hsnSac: item.hsnCode?.trim() || null,
                        updatedAt: now,
                    })
                    .where(eq(purchaseOrderProducts.id, row.id));
            }
        });

        return this.getItemCodeReadiness(projectId);
    }

    async generateInvoiceNumber(_projectName?: string): Promise<string> {
        const now = new Date();
        const fyString = getSaleInvoiceFinancialYear(now);
        const prefix = `${SALE_INVOICE_NUMBER_PREFIX}/${fyString}/`;

        const [last] = await this.db
            .select({ num: saleInvoices.invoiceNumber })
            .from(saleInvoices)
            .where(sql`${saleInvoices.invoiceNumber} LIKE ${`${prefix}%`}`)
            .orderBy(desc(saleInvoices.id))
            .limit(1);

        let seq = 1;
        if (last?.num) {
            const lastSeq = Number.parseInt(last.num.split("/").at(-1) || "0", 10);
            seq = Number.isFinite(lastSeq) ? lastSeq + 1 : 1;
        }

        if (seq > 999999) {
            throw new BadRequestException(`Sale invoice sequence for FY ${fyString} exceeds the 6-digit e-invoice limit`);
        }

        return formatSaleInvoiceNumber(fyString, seq);
    }

    private async generatePendingInvoiceNumber(invoiceDate?: string | null): Promise<string> {
        const fyString = getSaleInvoiceFinancialYear(invoiceDate || new Date());
        const prefix = `${SALE_INVOICE_PENDING_PREFIX}/${fyString}/`;
        const [last] = await this.db
            .select({ num: saleInvoices.invoiceNumber })
            .from(saleInvoices)
            .where(sql`${saleInvoices.invoiceNumber} LIKE ${`${prefix}%`}`)
            .orderBy(desc(saleInvoices.id))
            .limit(1);

        let seq = 1;
        if (last?.num) {
            const lastSeq = Number.parseInt(last.num.split("/").at(-1) || "0", 10);
            seq = Number.isFinite(lastSeq) ? lastSeq + 1 : 1;
        }
        return formatPendingSaleInvoiceNumber(fyString, seq);
    }

    /**
     * Stores the e-invoice document number/date entered by Accounts before the
     * billable GST/Sandbox call.
     */
    async updateEInvoiceDocument(
        id: number,
        body: { invoiceNumber: string; invoiceDate: string },
        actorId?: number,
    ) {
        const invoiceNumber = body.invoiceNumber.trim();
        const invoiceDate = body.invoiceDate.trim();

        if (!isFinalSaleInvoiceNumber(invoiceNumber)) {
            throw new BadRequestException("Invoice number must match VE/T/YY-YY/xxxx (e.g. VE/T/26-27/0001)");
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate) || Number.isNaN(new Date(`${invoiceDate}T00:00:00Z`).getTime())) {
            throw new BadRequestException("Invoice date must be a valid YYYY-MM-DD date");
        }

        const [existing] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id)).limit(1);
        if (!existing) throw new NotFoundException("Sale invoice not found");

        const [duplicate] = await this.db
            .select({ id: saleInvoices.id })
            .from(saleInvoices)
            .where(and(eq(saleInvoices.invoiceNumber, invoiceNumber), ne(saleInvoices.id, id)))
            .limit(1);
        if (duplicate) {
            throw new BadRequestException("Another sale invoice already uses this invoice number");
        }

        const now = new Date();
        const unchanged = existing.invoiceNumber === invoiceNumber && existing.invoiceDate === invoiceDate;
        const actionLogs = unchanged
            ? existing.actionLogs ?? []
            : [
                  ...(existing.actionLogs ?? []),
                  {
                      action: "e_invoice_document_updated",
                      data: {
                          previousInvoiceNumber: existing.invoiceNumber,
                          invoiceNumber,
                          previousInvoiceDate: existing.invoiceDate,
                          invoiceDate,
                      },
                      updatedBy: actorId ?? 0,
                      updatedAt: now.toISOString(),
                  },
              ];

        const [updated] = await this.db
            .update(saleInvoices)
            .set({ invoiceNumber, invoiceDate, updatedAt: now, actionLogs })
            .where(eq(saleInvoices.id, id))
            .returning();

        return updated;
    }

    async create(body: CreateSaleInvoiceDto, userId: number) {
        const projectId = body.projectId;
        const isDraft = body.asDraft === true;

        const [project] = await this.db
            .select({ projectName: projects.projectName, tenderId: projects.tenderId })
            .from(projects)
            .where(eq(projects.id, projectId));
        if (!project) throw new NotFoundException("Project not found");

        const tenderId = project.tenderId;
        let teamId: number | null = null;
        if (tenderId) {
            const [woBasic] = await this.db
                .select({ team: woBasicDetails.team })
                .from(woBasicDetails)
                .where(eq(woBasicDetails.tenderId, tenderId))
                .limit(1);
            teamId = woBasic?.team ?? null;
        }

        const invoiceNumber = await this.generatePendingInvoiceNumber(body.invoiceDate);

        // Validate BOQ line-item sr nos and snapshot BOQ pricing for this project's WO billing BOQ
        const boqBySrNo = new Map<number, { itemDescription: string | null; itemCode: string | null; quantity: string | null; rate: string | null; gstRate: string | null; hsnSac: string | null; unit: string | null; inventoryItemId: number | null }>();
        if (body.woDetailId) {
            const boqRows = await this.db
                .select({
                    srNo: woBillingBoq.srNo,
                    itemDescription: woBillingBoq.itemDescription,
                    itemCode: woBillingBoq.itemCode,
                    hsnSac: woBillingBoq.hsnSac,
                    unit: woBillingBoq.unit,
                    inventoryItemId: woBillingBoq.inventoryItemId,
                    quantity: woBillingBoq.quantity,
                    rate: woBillingBoq.rate,
                    gstRate: woBillingBoq.gstRate,
                })
                .from(woBillingBoq)
                .where(eq(woBillingBoq.woDetailId, body.woDetailId));
            boqRows.forEach((row) => boqBySrNo.set(row.srNo, row));
            // An empty billing BOQ means there is nothing to map against (free-form
            // line items, srNo 0 from the no-BOQ fallback in the create form) — skip.
            if (boqBySrNo.size > 0) {
                for (const item of body.items) {
                    if (!boqBySrNo.has(item.lineItemSrNo)) {
                        throw new BadRequestException(
                            `Line item ${item.lineItemSrNo} does not exist in the WO Billing BOQ for this project`,
                        );
                    }
                }
            }
        }

        const inventoryIds = body.items
            .map((i) => (i.inventoryId != null ? Number(i.inventoryId) : null))
            .filter((id): id is number => id != null);
        const inventoryById = new Map<number, any>();
        if (inventoryIds.length > 0) {
            const stockRows = await this.db
                .select()
                .from(inventory)
                .where(inArray(inventory.id, [...new Set(inventoryIds)]));
            for (const row of stockRows) inventoryById.set(row.id, row);
        }

        const seenSourceKeys = new Set<string>();
        for (const item of body.items) {
            const sourceKey = item.inventoryId != null
                ? `inventory:${Number(item.inventoryId)}`
                : item.purchaseOrderProductId != null
                  ? `po:${Number(item.purchaseOrderProductId)}`
                  : `boq:${Number(item.lineItemSrNo)}`;
            if (seenSourceKeys.has(sourceKey)) {
                throw new BadRequestException(
                    "The same inventory or PO item is mapped more than once - combine quantities into a single row",
                );
            }
            seenSourceKeys.add(sourceKey);
        }

        const enrichedItems = body.items.map((item) => {
            if (item.inventoryId == null) {
                return {
                    ...item,
                    inventoryId: null,
                    inventoryQuantity: Number(item.inventoryQuantity ?? item.qty),
                    inventoryUnit: item.inventoryUnit || item.unit || null,
                    conversionFactor: Number(item.conversionFactor ?? 1),
                    purchaseRate: undefined,
                };
            }
            const stock = inventoryById.get(Number(item.inventoryId));
            if (!stock || stock.projectId !== projectId) {
                throw new BadRequestException(
                    `Inventory item "${item.itemDescription || item.inventoryId}" does not belong to this project`,
                );
            }
            const conversionFactor = Number(item.conversionFactor ?? 1);
            if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
                throw new BadRequestException("Conversion factor must be greater than zero");
            }
            const inventoryQuantity = Number(item.inventoryQuantity ?? Number(item.qty) * conversionFactor);
            if (!Number.isFinite(inventoryQuantity) || inventoryQuantity <= 0) {
                throw new BadRequestException("Inventory issue quantity must be greater than zero");
            }
            const available = Number(stock.remainingQty) - Number(stock.reservedQty);
            if (!isDraft && inventoryQuantity > available + 0.0001) {
                throw new BadRequestException(
                    `Insufficient stock for "${stock.itemName}" — available ${available} ${stock.unit || ""}, requested ${inventoryQuantity}`,
                );
            }
            return {
                ...item,
                purchaseOrderProductId: item.purchaseOrderProductId ?? stock.sourcePoProductId ?? null,
                inventoryId: stock.id,
                inventoryQuantity,
                inventoryUnit: item.inventoryUnit || stock.unit || null,
                conversionFactor,
                purchaseRate: Number(stock.price),
                unit: item.unit || stock.unit || null,
                hsnSac: pickHsnSac(item.hsnSac, stock.hsn),
                itemDescription: item.itemDescription || stock.itemName,
            };
        });

        const linkedIds = enrichedItems
            .filter((i) => i.purchaseOrderProductId != null)
            .map((i) => Number(i.purchaseOrderProductId));

        const poProductMap = new Map<number, any>();
        if (linkedIds.length > 0) {
            const poProducts = await this.db
                .select({
                    id: purchaseOrderProducts.id,
                    poId: purchaseOrders.id,
                    poNumber: purchaseOrders.poNumber,
                    projectId: purchaseOrders.projectId,
                    poApproved: purchaseOrders.poApproved,
                    description: purchaseOrderProducts.description,
                    poItemCode: purchaseOrderProducts.itemCode,
                    masterItemCode: inventoryItems.itemCode,
                    hsnSac: purchaseOrderProducts.hsnSac,
                    masterHsnSac: sql<string | null>`NULLIF(${inventoryItems.hsnCode}, '')`,
                    unit: purchaseOrderProducts.unit,
                    rate: purchaseOrderProducts.rate,
                    gstRate: purchaseOrderProducts.gstRate,
                })
                .from(purchaseOrderProducts)
                .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderProducts.purchaseOrderId))
                .leftJoin(
                    inventoryItems,
                    or(
                        eq(purchaseOrderProducts.inventoryItemId, inventoryItems.id),
                        and(isNull(purchaseOrderProducts.inventoryItemId), eq(purchaseOrderProducts.itemCode, inventoryItems.itemCode))
                    )
                )
                .where(inArray(purchaseOrderProducts.id, linkedIds));

            poProducts.forEach((p) => poProductMap.set(p.id, p));

            // Inventory-backed items only carry the PO product id as metadata
            // (from inventory.source_po_product_id or the client). That source
            // is not FK-protected, so drop dangling references instead of
            // failing the sale_invoice_items FK insert.
            for (const item of enrichedItems) {
                if (item.inventoryId != null && item.purchaseOrderProductId != null) {
                    if (!poProductMap.has(Number(item.purchaseOrderProductId))) {
                        item.purchaseOrderProductId = null;
                    }
                }
            }

            for (const item of enrichedItems) {
                if (isDraft || item.inventoryId != null) continue;
                const prod = poProductMap.get(Number(item.purchaseOrderProductId));
                if (!prod || prod.projectId !== projectId || prod.poApproved !== true) {
                    throw new BadRequestException(
                        `Item "${item.itemDescription || "unknown"}" is not linked to an approved PO of this project`,
                    );
                }
            }
        }

        // Item code, HSN/SAC and unit are validated only against the WO Billing
        // BOQ for real Sale Invoices. Draft SI intentionally skips all of these
        // checks because inventory / Item Master mapping may happen later.
        if (!isDraft && boqBySrNo.size > 0) {
            const checkedSrNos = new Set<number>();
            for (const item of enrichedItems) {
                if (checkedSrNos.has(item.lineItemSrNo)) continue;
                checkedSrNos.add(item.lineItemSrNo);
                const boqRow = boqBySrNo.get(item.lineItemSrNo);
                if (!boqRow) continue;
                const label = (boqRow.itemDescription || item.itemDescription || "unknown").trim();
                if (boqRow.inventoryItemId == null) {
                    throw new BadRequestException(
                        `WO BOQ item "${label}" is not linked to an Item Master item. Link it in WO Details → Billing BOQ before creating the Sale Invoice.`,
                    );
                }
                if (!boqRow.itemCode?.trim()) {
                    throw new BadRequestException(
                        `WO BOQ item "${label}" does not have an item code selected. Link it in WO Details → Billing BOQ before creating the Sale Invoice.`,
                    );
                }
                if (!boqRow.hsnSac?.trim()) {
                    throw new BadRequestException(
                        `WO BOQ item "${label}" does not have an HSN/SAC selected. Link it in WO Details → Billing BOQ before creating the Sale Invoice.`,
                    );
                }
                if (!boqRow.unit?.trim()) {
                    throw new BadRequestException(
                        `WO BOQ item "${label}" does not have a unit selected. Link it in WO Details → Billing BOQ before creating the Sale Invoice.`,
                    );
                }
            }
        }

        // Validate transporter (snapshot details so later master edits don't alter history)
        let transporterSnapshot: { name?: string; phone?: string; gstNo?: string; address?: string } | null = null;
        if (body.transporterId) {
            const [transporter] = await this.db
                .select()
                .from(transporters)
                .where(and(eq(transporters.id, body.transporterId), eq(transporters.status, true)));
            if (!transporter) {
                throw new BadRequestException("Selected transporter was not found or is inactive");
            }
            transporterSnapshot = {
                name: transporter.name ?? undefined,
                phone: transporter.phone ?? undefined,
                gstNo: transporter.gstNo ?? undefined,
                address: transporter.address ?? undefined,
            };
        }

        // BOQ rows are priced from the mapped quantity at the BOQ rate/GST, so a
        // partially mapped line bills only that quantity.
        const resolvedItems = resolveSaleInvoiceItems(
            enrichedItems.map((item) => ({
                ...item,
                qty: Number(item.qty),
                rate: Number(item.rate),
                gstRate: Number(item.gstRate),
                discountPercent: Number(item.discountPercent ?? 0),
            })),
            boqBySrNo,
            poProductMap,
        );

        let totalPreGst = 0;
        let totalGst = 0;
        for (const item of resolvedItems) {
            totalPreGst += item.taxableAmount;
            totalGst += item.gstAmount;
        }
        const freight = Number(body.freight || 0);
        const otherCharges = Number(body.otherCharges || 0);
        const roundOff = Number(body.roundOff || 0);
        const grandTotal = totalPreGst + totalGst + freight + otherCharges + roundOff;

        const si = await this.db.transaction(async (tx) => {
            const [createdSi] = await tx
                .insert(saleInvoices)
                .values({
                    projectId,
                    tenderId: project.tenderId,
                    woDetailId: body.woDetailId,
                    invoiceNumber,
                    invoiceDate: body.invoiceDate,
                    projectManagerName: body.projectManagerName || null,
                    projectManagerPhone: body.projectManagerPhone || null,
                    projectManagerEmail: body.projectManagerEmail || null,
                    billingCustomerName: body.billingCustomerName,
                    billingAddress: body.billingAddress,
                    billingGst: body.billingGst || null,
                    billingPin: body.billingPin || null,
                    billingStateName: body.billingStateName || null,
                    billingPlaceOfSupply: body.billingPlaceOfSupply || null,
                    billingContactPerson: body.billingContactPerson || null,
                    billingPhone: body.billingPhone || null,
                    billingEmail: body.billingEmail || null,
                    billingPanNo: body.billingPanNo || null,
                    billingAddressId: body.billingAddressId ?? null,
                    shippingCustomerName: body.shippingCustomerName,
                    shippingAddress: body.shippingAddress,
                    shippingGst: body.shippingGst || null,
                    shippingPin: body.shippingPin || null,
                    shippingStateName: body.shippingStateName || null,
                    shippingPlaceOfSupply: body.shippingPlaceOfSupply || null,
                    shippingContactPerson: body.shippingContactPerson || null,
                    shippingPhone: body.shippingPhone || null,
                    shippingPanNo: body.shippingPanNo || null,
                    shippingAddressId: body.shippingAddressId ?? null,
                    transporterId: body.transporterId ?? null,
                    transporterDetails: transporterSnapshot,
                    transportVia: body.transportVia || null,
                    dispatchFromName: body.dispatchFromName || null,
                    dispatchFromAddress: body.dispatchFromAddress || null,
                    dispatchFromGst: body.dispatchFromGst || null,
                    dispatchVehicleNo: body.dispatchVehicleNo || null,
                    dispatchLrNo: body.dispatchLrNo || null,
                    freight: freight.toString(),
                    otherCharges: otherCharges.toString(),
                    roundOff: roundOff.toString(),
                    status: isDraft ? "draft" : "tl_pending",
                    raisedBy: userId,
                    team: teamId,
                    remarks: body.remarks || null,
                })
                .returning();

            for (const item of resolvedItems) {
                if (!isDraft && item.inventoryId != null && item.inventoryQuantity != null) {
                    const reservedQty = Number(item.inventoryQuantity);
                    const reserved = await tx
                        .update(inventory)
                        .set({
                            reservedQty: sql`${inventory.reservedQty} + ${reservedQty}`,
                            updatedAt: new Date(),
                        })
                        .where(
                            and(
                                eq(inventory.id, item.inventoryId),
                                eq(inventory.projectId, projectId),
                                sql`${inventory.remainingQty} - ${inventory.reservedQty} >= ${reservedQty}`,
                            ),
                        )
                        .returning({ id: inventory.id });
                    if (reserved.length === 0) {
                        throw new BadRequestException(
                            `Insufficient available stock for "${item.itemDescription}"`,
                        );
                    }
                }

                await tx.insert(saleInvoiceItems).values({
                    saleInvoiceId: createdSi.id,
                    purchaseOrderProductId: item.purchaseOrderProductId != null ? Number(item.purchaseOrderProductId) : null,
                    inventoryId: item.inventoryId,
                    lineItemSrNo: item.lineItemSrNo,
                    unit: item.unit || null,
                    inventoryUnit: item.inventoryUnit,
                    conversionFactor: item.conversionFactor.toString(),
                    isBillable: item.isBillable !== false,
                    hsnSac: item.hsnSac || null,
                    srNo: item.srNo,
                    itemDescription: item.itemDescription,
                    quantity: item.qty.toString(),
                    inventoryQuantity: item.inventoryQuantity != null ? item.inventoryQuantity.toString() : null,
                    rate: item.rate.toString(),
                    amount: item.grossAmount.toString(),
                    discountPercent: item.discountPercent.toString(),
                    discountAmount: item.discountAmount.toString(),
                    purchaseRate: item.purchaseRate.toString(),
                    purchaseAmount: item.purchaseAmount.toString(),
                    gstRate: item.gstRate.toString(),
                    gstAmount: item.gstAmount.toString(),
                    totalAmount: item.totalAmount.toString(),
                });
            }
            return createdSi;
        });

        await this.db
            .update(saleInvoices)
            .set({
                totalPreGst: totalPreGst.toString(),
                totalGst: totalGst.toString(),
                grandTotal: grandTotal.toString(),
            })
            .where(eq(saleInvoices.id, si.id));

        this.logger.info(`Sale Invoice created: ${invoiceNumber}`);

        if (!isDraft) {
            this.notifications
                ?.notifySiCreated({
                    saleInvoiceId: si.id,
                    invoiceNumber,
                    buyerName: body.billingCustomerName || null,
                    grandTotal: grandTotal.toFixed(2),
                    projectName: project.projectName ?? null,
                    teamId,
                    createdBy: userId,
                })
                .catch(err => this.logger.warn(`SI created notification failed: ${err}`));
        }

        const created = await this.getById(si.id);
        try {
            const result = await this.generateSiPdf(created, created.items);
            return { ...created, pdfGeneration: { status: result.generated ? "generated" : "unchanged", version: result.version } };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`PDF generation failed for SI ${si.id}: ${message}`);
            return { ...created, pdfGeneration: { status: "failed", message } };
        }
    }

    async addWoAddress(
        type: string,
        body: { woDetailId: number; customerName: string; address: string; gst: string },
        userId: number,
    ) {
        if (type !== "billing" && type !== "shipping") {
            throw new BadRequestException(`Address type must be "billing" or "shipping"`);
        }
        const woDetailId = Number(body.woDetailId);
        const customerName = (body.customerName || "").trim();
        const address = (body.address || "").trim();
        const gst = (body.gst || "").trim().toUpperCase();
        if (!woDetailId) throw new BadRequestException("woDetailId is required");
        if (!customerName) throw new BadRequestException("Customer name is required");
        if (!address) throw new BadRequestException("Address is required");
        if (!isValidGstin(gst)) {
            throw new BadRequestException("Enter a valid 15-character GSTIN");
        }

        const [woDetail] = await this.db
            .select({ id: woDetails.id })
            .from(woDetails)
            .where(eq(woDetails.id, woDetailId));
        if (!woDetail) throw new NotFoundException("Work order detail not found");

        const table = type === "billing" ? woBillingAddresses : woShippingAddresses;
        const [row] = await this.db
            .insert(table)
            .values({
                woDetailId,
                srNos: [],
                customerName,
                address,
                gst,
            })
            .returning();

        this.logger.info(`WO ${type} address #${row.id} added for woDetail ${woDetailId} by user ${userId}`);
        return row;
    }

    async submitTlApproval(id: number, body: SubmitTlApprovalDto, user?: ValidatedUser) {
        if (!user) {
            throw new ForbiddenException("Authentication is required to approve or reject a Sale Invoice.");
        }

        const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id)).limit(1);
        if (!si) throw new NotFoundException("Sale invoice not found");

        const tlEditable = si.status === "tl_pending" || si.status === "changes_requested" || (si.status === "rejected" && si.tlStatus === 2);
        if (!tlEditable) {
            throw new BadRequestException(`Cannot change TL approval for a sale invoice in "${si.status}" status.`);
        }

        let creatorTeamId: number | null = si.team != null ? Number(si.team) : null;
        let raiserRoleId: number | null = null;
        if (si.raisedBy) {
            const [creator] = await this.db
                .select({ primaryTeamId: users.primaryTeamId, team: users.team, roleId: users.roleId })
                .from(users)
                .where(eq(users.id, si.raisedBy))
                .limit(1);

            creatorTeamId = creator?.primaryTeamId != null ? Number(creator.primaryTeamId) : creator?.team != null ? Number(creator.team) : creatorTeamId;
            raiserRoleId = creator?.roleId != null ? Number(creator.roleId) : null;
        }

        const decision = evaluateStage1Approval(
            { id: user.id, roleId: user.roleId, roleName: user.role, teamId: user.teamId },
            { raisedById: si.raisedBy, raiserRoleId, creatorTeamId }
        );
        if (!decision.allowed) throw new ForbiddenException(decision.message);

        const tlStatus = Number(body?.tlStatus);
        if (tlStatus !== 1 && tlStatus !== 2 && tlStatus !== 3) {
            throw new BadRequestException("tlStatus must be 1 (Approved), 2 (Rejected), or 3 (Edit Requested)");
        }

        const rawComment = typeof body?.tlComment === "string" ? body.tlComment.trim() || null : null;
        const rejectionFields = Array.isArray(body?.rejectionFields)
            ? body.rejectionFields
                  .map(f => ({
                      field: String(f?.field ?? "").trim(),
                      label: String(f?.label ?? f?.field ?? "").trim(),
                      remark: String(f?.remark ?? "").trim(),
                  }))
                  .filter(f => f.field && f.remark)
            : [];
        const editFields = Array.isArray(body?.editFields)
            ? body.editFields
                  .map(f => ({
                      field: String(f?.field ?? "").trim(),
                      label: String(f?.label ?? f?.field ?? "").trim(),
                      oldValue: String(f?.oldValue ?? "").trim(),
                      newValue: String(f?.newValue ?? "").trim(),
                      ...(typeof f?.remark === "string" && f.remark.trim() ? { remark: f.remark.trim() } : {}),
                  }))
                  .filter(f => f.field && f.newValue)
            : [];

        if (tlStatus === 2 && !rawComment && rejectionFields.length === 0) {
            throw new BadRequestException("A rejection reason is required when rejecting a Sale Invoice.");
        }
        if (tlStatus === 3 && !rawComment && editFields.length === 0) {
            throw new BadRequestException("At least one requested field change or edit remark is required when requesting an edit.");
        }

        const comment =
            tlStatus === 2 && rejectionFields.length > 0
                ? [...rejectionFields.map(f => `${f.label || f.field}: ${f.remark}`), ...(rawComment ? [`Note: ${rawComment}`] : [])].join(" | ")
                : tlStatus === 3 && editFields.length > 0
                  ? [
                        ...editFields.map(f => `${f.label || f.field}: "${f.oldValue || "—"}" → "${f.newValue}"${f.remark ? ` (${f.remark})` : ""}`),
                        ...(rawComment ? [`Note: ${rawComment}`] : []),
                    ].join(" | ")
                  : rawComment;

        const now = new Date();
        const tlFeedback = {
            action: tlStatus === 1 ? ("approve" as const) : tlStatus === 2 ? ("reject" as const) : ("edit" as const),
            generalRemark: rawComment,
            ...(tlStatus === 2 && rejectionFields.length > 0 ? { rejectionFields } : {}),
            ...(tlStatus === 3 && editFields.length > 0 ? { editFields } : {}),
            actedBy: user.id,
            actedAt: now.toISOString(),
        };

        const nextStatus = tlStatus === 1 ? "accounts_pending" : tlStatus === 3 ? "changes_requested" : "rejected";
        const actionEntry = {
            action: tlStatus === 1 ? "tl_approved" : tlStatus === 3 ? "tl_edit_requested" : "tl_rejected",
            data: { tlStatus, tlComment: comment },
            updatedBy: user.id,
            updatedAt: now.toISOString(),
        };

        // Only rewrite recipients when the TL sent a choice; a re-approval without
        // the picker keeps the saved recipients.
        const vendorRecipients =
            tlStatus === 1 && body?.vendorSend !== undefined ? parseVendorSendInput(body.vendorSend) : null;

        const [updated] = await this.db
            .update(saleInvoices)
            .set({
                tlStatus,
                tlComment: comment,
                tlFeedback,
                status: nextStatus,
                ...(tlStatus === 1
                    ? {
                          changesRemark: null,
                          ...(vendorRecipients
                              ? {
                                    vendorSendEmails: {
                                        ...readRecipientStore(si.vendorSendEmails),
                                        tl: vendorRecipients.emails,
                                    },
                                    vendorSendNumbers: {
                                        ...readRecipientStore(si.vendorSendNumbers),
                                        tl: vendorRecipients.numbers,
                                    },
                                }
                              : {}),
                      }
                    : {
                          changesRemark: comment,
                          vendorSendEmails: emptyRecipientStore(),
                          vendorSendNumbers: emptyRecipientStore(),
                      }),
                updatedAt: now,
                actionLogs: [...(si.actionLogs ?? []), actionEntry],
            })
            .where(eq(saleInvoices.id, id))
            .returning();

        if (tlStatus === 2) {
            await this.releaseSaleInvoiceReservations(id);
        }

        const [notifyProject] = si.projectId
            ? await this.db.select({ projectName: projects.projectName }).from(projects).where(eq(projects.id, si.projectId)).limit(1)
            : [];

        this.notifications
            ?.notifySiTlDecision({
                saleInvoiceId: id,
                invoiceNumber: si.invoiceNumber ?? `SI #${id}`,
                buyerName: si.billingCustomerName ?? null,
                grandTotal: Number(si.grandTotal ?? 0).toFixed(2),
                projectName: notifyProject?.projectName ?? null,
                tlStatus: tlStatus as 1 | 2 | 3,
                tlComment: comment,
                ...(rejectionFields.length > 0 ? { rejectionFields } : {}),
                ...(editFields.length > 0 ? { editFields } : {}),
                actedBy: user.id,
                createdBy: si.raisedBy ?? null,
                teamId: creatorTeamId,
            })
            .catch(err => this.logger.warn(`SI TL decision notification failed: ${err}`));

        this.logger.info(`Sale Invoice #${id} TL decision ${tlStatus} by user #${user.id}`);
        return updated;
    }

    async setAccountsApproval(
        id: number,
        body: { approve: boolean; remark?: string; vendorAdditions?: VendorRecipientAdditions },
        user?: ValidatedUser,
    ) {
        if (!user) {
            throw new ForbiddenException("Authentication is required to approve or reject a Sale Invoice.");
        }

        const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id)).limit(1);
        if (!si) throw new NotFoundException("Sale invoice not found");

        if (si.tlStatus !== 1) {
            throw new BadRequestException("Stage 1 TL approval is required before Accounts can approve this sale invoice.");
        }
        if (si.status !== "accounts_pending") {
            throw new BadRequestException(
                `Sale invoice must be pending Accounts approval (current status: ${si.status}).`
            );
        }

        const remark = typeof body?.remark === "string" ? body.remark.trim() : "";

        if (body?.approve !== true) {
            if (!remark) throw new BadRequestException("A rejection remark is required");

            const actionEntry = {
                action: "accounts_rejected",
                data: { rejectedBy: user.id, remark },
                updatedBy: user.id,
                updatedAt: new Date().toISOString(),
            };

            const [updated] = await this.db
                .update(saleInvoices)
                .set({
                    status: "rejected",
                    accountsApprovalRemark: remark,
                    changesRemark: remark,
                    vendorSendEmails: clearAccountAdditions(readRecipientStore(si.vendorSendEmails)),
                    vendorSendNumbers: clearAccountAdditions(readRecipientStore(si.vendorSendNumbers)),
                    updatedAt: new Date(),
                    actionLogs: [...(si.actionLogs ?? []), actionEntry],
                })
                .where(eq(saleInvoices.id, id))
                .returning();

            this.notifications
                ?.notifySiRejected({
                    saleInvoiceId: id,
                    invoiceNumber: si.invoiceNumber ?? `SI #${id}`,
                    buyerName: si.billingCustomerName ?? null,
                    grandTotal: Number(si.grandTotal ?? 0).toFixed(2),
                    remark,
                    rejectedBy: user.id,
                })
                .catch(err => this.logger.warn(`SI Accounts rejection notification failed: ${err}`));

            await this.releaseSaleInvoiceReservations(id);
            this.logger.info(`Sale Invoice #${id} rejected by Accounts user #${user.id}`);
            return updated;
        }

        const additions = normalizeVendorAdditions(body?.vendorAdditions);
        if ((additions.emails.length > 0 || additions.numbers.length > 0) && si.vendorCopySentAt != null) {
            throw new BadRequestException("Recipients are locked once the Sale Invoice copy has been sent");
        }
        const emailStore = mergeAccountEmails(readRecipientStore(si.vendorSendEmails), additions.emails);
        const numberStore = mergeAccountNumbers(readRecipientStore(si.vendorSendNumbers), additions.numbers);

        await this.assertInvoiceQuantitiesAvailable(id);

        const now = new Date();
        const actionEntry = {
            action: "status_changed_to_approved",
            data: { approvedBy: user.id, remark: remark || null },
            updatedBy: user.id,
            updatedAt: now.toISOString(),
        };

        const [updated] = await this.db
            .update(saleInvoices)
            .set({
                status: "approved",
                approvedBy: user.id,
                approvedAt: now,
                accountsApprovalRemark: remark || null,
                vendorSendEmails: emailStore,
                vendorSendNumbers: numberStore,
                updatedAt: now,
                actionLogs: [...(si.actionLogs ?? []), actionEntry],
            })
            .where(eq(saleInvoices.id, id))
            .returning();

        this.notifications
            ?.notifySiApproved({
                saleInvoiceId: id,
                invoiceNumber: si.invoiceNumber ?? `SI #${id}`,
                buyerName: si.billingCustomerName ?? null,
                grandTotal: Number(si.grandTotal ?? 0).toFixed(2),
                approvedBy: user.id,
            })
            .catch(err => this.logger.warn(`SI Accounts approval notification failed: ${err}`));

        await this.issueSaleInvoiceInventory(id, user.id);
        this.logger.info(`Sale Invoice #${id} approved by Accounts user #${user.id}`);
        return updated;
    }

    private async assertInvoiceQuantitiesAvailable(id: number): Promise<void> {
        const items = await this.db.select().from(saleInvoiceItems).where(eq(saleInvoiceItems.saleInvoiceId, id));

        const qtyByProduct = new Map<number, { qty: number; label: string }>();
        const qtyByInventory = new Map<number, { qty: number; label: string }>();
        for (const item of items) {
            if (item.inventoryId != null && item.inventoryQuantity != null) {
                const key = Number(item.inventoryId);
                const existing = qtyByInventory.get(key);
                if (existing) existing.qty += Number(item.inventoryQuantity);
                else qtyByInventory.set(key, { qty: Number(item.inventoryQuantity), label: item.itemDescription || "" });
                continue;
            }
            if (item.purchaseOrderProductId == null) continue;
            const key = Number(item.purchaseOrderProductId);
            const existing = qtyByProduct.get(key);
            if (existing) {
                existing.qty += Number(item.quantity);
            } else {
                qtyByProduct.set(key, { qty: Number(item.quantity), label: item.itemDescription || "" });
            }
        }

        for (const [inventoryId, { qty: requestedQty, label }] of qtyByInventory) {
            const [stock] = await this.db.select().from(inventory).where(eq(inventory.id, inventoryId));
            if (!stock) continue;
            const remaining = Number(stock.remainingQty);
            if (requestedQty > remaining + 0.0001) {
                throw new BadRequestException(
                    `Cannot approve invoice: "${label}" quantity ${requestedQty} exceeds remaining inventory ${Math.max(0, remaining)}`,
                );
            }
        }

        for (const [productId, { qty: requestedQty, label }] of qtyByProduct) {
            const [prod] = await this.db
                .select({ qty: purchaseOrderProducts.qty })
                .from(purchaseOrderProducts)
                .where(eq(purchaseOrderProducts.id, productId));
            if (!prod) continue;

            const invoicedQty = await this.getInvoicedQtyForProduct(productId, id);
            const remaining = Number(prod.qty) - invoicedQty;
            if (requestedQty > remaining) {
                throw new BadRequestException(
                    `Cannot approve invoice: "${label}" quantity ${requestedQty} exceeds remaining PO quantity ${Math.max(0, remaining)}`
                );
            }
        }
    }

    private async issueSaleInvoiceInventory(id: number, userId: number): Promise<void> {
        const items = await this.db
            .select()
            .from(saleInvoiceItems)
            .where(eq(saleInvoiceItems.saleInvoiceId, id));
        const inventoryItemsToIssue = items.filter(
            (item) => item.inventoryId != null && Number(item.inventoryQuantity ?? 0) > 0,
        );
        if (inventoryItemsToIssue.length === 0) return;

        await this.db.transaction(async (tx) => {
            for (const item of inventoryItemsToIssue) {
                const alreadyIssued = await tx
                    .select({ id: inventoryMovements.id })
                    .from(inventoryMovements)
                    .where(
                        and(
                            eq(inventoryMovements.referenceType, "sale_invoice"),
                            eq(inventoryMovements.referenceId, id),
                            eq(inventoryMovements.referenceLineId, item.id),
                            eq(inventoryMovements.movementType, "sale_issue"),
                        ),
                    )
                    .limit(1);
                if (alreadyIssued.length > 0) continue;

                const issueQty = Number(item.inventoryQuantity);
                const [stock] = await tx
                    .update(inventory)
                    .set({
                        remainingQty: sql`${inventory.remainingQty} - ${issueQty}`,
                        reservedQty: sql`GREATEST(${inventory.reservedQty} - ${issueQty}, 0)`,
                        updatedAt: new Date(),
                    })
                    .where(
                        and(
                            eq(inventory.id, Number(item.inventoryId)),
                            sql`${inventory.remainingQty} >= ${issueQty}`,
                        ),
                    )
                    .returning();
                if (!stock) {
                    throw new BadRequestException(
                        `Cannot issue "${item.itemDescription || ""}" — inventory quantity is no longer available`,
                    );
                }

                await tx.insert(inventoryMovements).values({
                    inventoryId: stock.id,
                    projectId: stock.projectId,
                    warehouseId: stock.warehouseId,
                    movementType: "sale_issue",
                    direction: "out",
                    referenceType: "sale_invoice",
                    referenceId: id,
                    referenceLineId: item.id,
                    idempotencyKey: `sale_issue:${id}:${item.id}`,
                    qty: issueQty.toString(),
                    balanceAfter: stock.remainingQty,
                    price: (item.purchaseRate ?? stock.price).toString(),
                    itemCode: stock.itemCode,
                    itemName: stock.itemName,
                    hsn: stock.hsn,
                    unit: stock.unit,
                    remarks: `Issued against sale invoice #${id}`,
                    createdBy: userId,
                });
            }
        });
    }

    private async releaseSaleInvoiceReservations(id: number): Promise<void> {
        const items = await this.db
            .select()
            .from(saleInvoiceItems)
            .where(eq(saleInvoiceItems.saleInvoiceId, id));
        const reservedItems = items.filter(
            (item) => item.inventoryId != null && Number(item.inventoryQuantity ?? 0) > 0,
        );
        if (reservedItems.length === 0) return;

        const issued = await this.db
            .select({ id: inventoryMovements.id })
            .from(inventoryMovements)
            .where(
                and(
                    eq(inventoryMovements.referenceType, "sale_invoice"),
                    eq(inventoryMovements.referenceId, id),
                    eq(inventoryMovements.movementType, "sale_issue"),
                ),
            )
            .limit(1);
        if (issued.length > 0) return;

        await this.db.transaction(async (tx) => {
            for (const item of reservedItems) {
                const releaseQty = Number(item.inventoryQuantity);
                await tx
                    .update(inventory)
                    .set({
                        reservedQty: sql`GREATEST(${inventory.reservedQty} - ${releaseQty}, 0)`,
                        updatedAt: new Date(),
                    })
                    .where(eq(inventory.id, Number(item.inventoryId)));
            }
        });
    }

    private async returnSaleInvoiceInventory(id: number, userId: number): Promise<void> {
        const issued = await this.db
            .select()
            .from(inventoryMovements)
            .where(
                and(
                    eq(inventoryMovements.referenceType, "sale_invoice"),
                    eq(inventoryMovements.referenceId, id),
                    eq(inventoryMovements.movementType, "sale_issue"),
                ),
            );
        if (issued.length === 0) return;

        await this.db.transaction(async (tx) => {
            for (const movement of issued) {
                if (movement.inventoryId == null) continue;
                const alreadyReturned = await tx
                    .select({ id: inventoryMovements.id })
                    .from(inventoryMovements)
                    .where(
                        and(
                            eq(inventoryMovements.referenceType, "sale_invoice_return"),
                            eq(inventoryMovements.referenceId, id),
                            eq(inventoryMovements.referenceLineId, movement.id),
                        ),
                    )
                    .limit(1);
                if (alreadyReturned.length > 0) continue;

                const returnQty = Number(movement.qty);
                const [stock] = await tx
                    .update(inventory)
                    .set({
                        remainingQty: sql`${inventory.remainingQty} + ${returnQty}`,
                        updatedAt: new Date(),
                    })
                    .where(eq(inventory.id, movement.inventoryId))
                    .returning();
                if (!stock) continue;

                await tx.insert(inventoryMovements).values({
                    inventoryId: stock.id,
                    projectId: stock.projectId,
                    warehouseId: stock.warehouseId,
                    movementType: "sale_return",
                    direction: "in",
                    referenceType: "sale_invoice_return",
                    referenceId: id,
                    referenceLineId: movement.id,
                    idempotencyKey: `sale_return:${id}:${movement.id}`,
                    qty: returnQty.toString(),
                    balanceAfter: stock.remainingQty,
                    price: movement.price,
                    itemCode: stock.itemCode,
                    itemName: stock.itemName,
                    hsn: stock.hsn,
                    unit: stock.unit,
                    remarks: `Returned on cancellation of sale invoice #${id}`,
                    createdBy: userId,
                });
            }
        });
    }

    private async getInvoicedQtyForProduct(productId: number, excludeInvoiceId?: number): Promise<number> {
        const [row] = await this.db
            .select({
                qty: sql<string>`
                    COALESCE(SUM(
                        CASE
                            WHEN ${saleInvoices.status} IN ('tl_pending', 'accounts_pending', 'changes_requested', 'approved', 'e_invoiced', 'payment_received', 'completed', 'cancelled') THEN ${saleInvoiceItems.quantity}::numeric
                            WHEN ${saleInvoices.status} = 'credit_note' THEN -${saleInvoiceItems.quantity}::numeric
                            ELSE 0
                        END
                    ), 0)`,
            })
            .from(saleInvoiceItems)
            .innerJoin(saleInvoices, eq(saleInvoices.id, saleInvoiceItems.saleInvoiceId))
            .where(and(
                eq(saleInvoiceItems.purchaseOrderProductId, productId),
                excludeInvoiceId != null ? ne(saleInvoiceItems.saleInvoiceId, excludeInvoiceId) : undefined,
            ));
        return Number(row?.qty || 0);
    }

    private async buildSiPdfData(si: any, items: any[]) {
        const buyerStateCode = getGstStateCode(si.billingGst);
        const buyerState = buyerStateCode ? GST_STATE_NAMES[buyerStateCode] : undefined;
        if (!buyerStateCode || !buyerState) {
            throw new BadRequestException("A valid billing GSTIN is required to generate the invoice PDF");
        }

        const [project] = await this.db
            .select({
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                poNo: projects.poNo,
                poDate: projects.poDate,
            })
            .from(projects)
            .where(eq(projects.id, si.projectId));
        const [creator] = si.raisedBy
            ? await this.db.select({ name: users.name, email: users.email, mobile: users.mobile }).from(users).where(eq(users.id, si.raisedBy))
            : [];
        const [approver] = si.approvedBy
            ? await this.db.select({ name: users.name, email: users.email, mobile: users.mobile }).from(users).where(eq(users.id, si.approvedBy))
            : [];
        const billingBoqRows = si.woDetailId
            ? await this.db
                .select({
                    srNo: woBillingBoq.srNo,
                    itemDescription: woBillingBoq.itemDescription,
                    itemCode: woBillingBoq.itemCode,
                    quantity: woBillingBoq.quantity,
                    rate: woBillingBoq.rate,
                    gstRate: woBillingBoq.gstRate,
                })
                .from(woBillingBoq)
                .where(eq(woBillingBoq.woDetailId, si.woDetailId))
            : [];
        const boqBySrNo = new Map(billingBoqRows.map((row) => [row.srNo, row]));
        const linkedProductIds = items
            .map((item) => item.purchaseOrderProductId)
            .filter((id): id is number => id != null);
        const poProducts = linkedProductIds.length > 0
            ? await this.db
                .select({
                    id: purchaseOrderProducts.id,
                    description: purchaseOrderProducts.description,
                    itemCode: purchaseOrderProducts.itemCode,
                    hsnSac: purchaseOrderProducts.hsnSac,
                    masterHsnSac: sql<string | null>`NULLIF(${inventoryItems.hsnCode}, '')`,
                })
                .from(purchaseOrderProducts)
                .leftJoin(
                    inventoryItems,
                    or(
                        eq(purchaseOrderProducts.inventoryItemId, inventoryItems.id),
                        and(isNull(purchaseOrderProducts.inventoryItemId), eq(purchaseOrderProducts.itemCode, inventoryItems.itemCode))
                    )
                )
                .where(inArray(purchaseOrderProducts.id, linkedProductIds))
            : [];
        const poDescriptionById = new Map(poProducts.map((row) => [row.id, row.description]));
        const poItemCodeById = new Map(poProducts.map((row) => [row.id, row.itemCode]));
        const poHsnById = new Map(
            poProducts.map((row) => [row.id, pickHsnSac(row.masterHsnSac, row.hsnSac)]),
        );
        const isInterstate = buyerStateCode !== "07";
        // Rows captured before HSN was snapshotted (or with an empty snapshot)
        // fall back to the item master / PO HSN so the PDF still prints it.
        const pdfSourceItems = items.map((item) => ({
            ...item,
            hsnSac: pickHsnSac(item.hsnSac, item.purchaseOrderProductId != null ? poHsnById.get(item.purchaseOrderProductId) : null),
        }));
        const groupedItems = aggregateSaleInvoiceItemsByBoq(pdfSourceItems, boqBySrNo, poDescriptionById, poItemCodeById);
        const rows = buildSaleInvoicePdfItems(groupedItems, isInterstate).map((row, index) => ({
            ...row,
            boq_item_name: groupedItems[index]?.boqItemName || "",
            po_item_description: groupedItems[index]?.poDescriptions[0] || "",
            po_item_descriptions: groupedItems[index]?.poDescriptions ?? [],
        }));
        const hasDiscount = rows.some((row) => Number(row.discount_percent) > 0 || Number(row.discount_amount) > 0);

        const totalQuantity = rows.reduce((sum, item) => sum + item.quantity, 0);
        const lineItemSubtotal = rows.reduce((sum, item) => sum + item.total, 0);
        const totalTaxableValue = rows.reduce((sum, item) => sum + item.taxable_value, 0);
        const totalIgst = rows.reduce((sum, item) => sum + item.igst_amount, 0);
        const totalCgst = rows.reduce((sum, item) => sum + item.cgst_amount, 0);
        const totalSgst = rows.reduce((sum, item) => sum + item.sgst_amount, 0);
        const totalTax = totalIgst + totalCgst + totalSgst;
        const freight = Number(si.freight ?? 0);
        const otherCharges = Number(si.otherCharges ?? 0);
        const roundOff = Number(si.roundOff ?? 0);
        const grandTotal = Number(si.grandTotal ?? totalTaxableValue + totalTax + freight + otherCharges + roundOff);
        const transporter = (si.transporterDetails ?? {}) as { name?: string; gstNo?: string; phone?: string };
        const dispatchStateCode = getGstStateCode(si.dispatchFromGst);

        const [einvoice] = await this.db
            .select()
            .from(sandboxEInvoices)
            .where(and(eq(sandboxEInvoices.saleInvoiceId, si.id), eq(sandboxEInvoices.status, "generated")))
            .limit(1);

        let irn = "";
        let ackNumber = "";
        let ackDate = "";
        let qrCodeBase64 = "";

        if (einvoice?.irn) {
            if (!einvoice.signedQr) {
                throw new Error(`Generated e-invoice for sale invoice #${si.id} is missing its signed QR code`);
            }

            try {
                qrCodeBase64 = await generateEInvoiceQrBase64(einvoice.signedQr);
            } catch (error) {
                throw new Error(
                    `Failed to generate QR code for sale invoice #${si.id}: ${error instanceof Error ? error.message : String(error)}`,
                );
            }

            irn = einvoice.irn;
            ackNumber = einvoice.ackNo ?? "";
            ackDate = einvoice.ackDate ?? "";
        }

        const data = {
            invoice_number: si.invoiceNumber || "",
            invoice_date: si.invoiceDate || "",
            is_cancelled: si.status === "cancelled",
            is_draft: si.status === "draft",
            irn,
            ack_number: ackNumber,
            ack_date: ackDate,
            qr_code_base64: qrCodeBase64,
            seller_name: "Volks Energie Pvt. Ltd.",
            seller_address_line1: "",
            seller_address_line2: "",
            seller_city_state_pin: "",
            seller_udyam: "",
            seller_gst: "",
            seller_state: "Delhi",
            seller_state_code: "07",
            seller_cin: "",
            buyer_order_number: project?.poNo || "",
            buyer_order_date: project?.poDate || "",
            project_code: project?.projectCode || "",
            project_name: project?.projectName || "",
            project_manager: si.projectManagerName || "",
            project_manager_phone: si.projectManagerPhone || "",
            project_manager_email: si.projectManagerEmail || "",
            transporter_name: transporter.name || "",
            transporter_gst: transporter.gstNo || "",
            transporter_mode: si.transportVia || "",
            transporter_phone: transporter.phone || "",
            bill_of_lading_number: si.dispatchLrNo || "",
            vehicle_number: si.dispatchVehicleNo || "",
            buyer_name: si.billingCustomerName || "",
            buyer_address: si.billingAddress || "",
            buyer_pin: si.billingPin || "",
            buyer_gst: si.billingGst || "",
            buyer_pan: si.billingPanNo || "",
            buyer_state: si.billingStateName || buyerState,
            buyer_place_of_supply: si.billingPlaceOfSupply || buyerState,
            buyer_contact_person: si.billingContactPerson || "",
            buyer_phone: si.billingPhone || "",
            consignee_name: si.shippingCustomerName || "",
            consignee_address: si.shippingAddress || "",
            consignee_pin: si.shippingPin || "",
            consignee_gst: si.shippingGst || "",
            consignee_pan: si.shippingPanNo || "",
            consignee_state: si.shippingStateName || GST_STATE_NAMES[getGstStateCode(si.shippingGst) || ""] || "",
            consignee_place_of_supply: si.shippingPlaceOfSupply || GST_STATE_NAMES[getGstStateCode(si.shippingGst) || ""] || "",
            consignee_contact_person: si.shippingContactPerson || "",
            consignee_phone: si.shippingPhone || "",
            dispatch_from_name: si.dispatchFromName || "",
            dispatch_address: si.dispatchFromAddress || "",
            dispatch_pin: "",
            dispatch_gst: si.dispatchFromGst || "",
            dispatch_pan: "",
            dispatch_state: GST_STATE_NAMES[dispatchStateCode || ""] || "",
            dispatch_contact_person: "",
            dispatch_phone: "",
            is_interstate: isInterstate,
            has_discount: hasDiscount,
            items: rows,
            hsn_summary: buildSaleInvoiceHsnSummary(rows),
            quantity: totalQuantity,
            line_item_subtotal: lineItemSubtotal,
            taxable_value: totalTaxableValue,
            igst_rate: isInterstate && totalTaxableValue > 0 ? (totalIgst / totalTaxableValue) * 100 : 0,
            igst_amount: totalIgst,
            cgst_rate: !isInterstate && totalTaxableValue > 0 ? (totalCgst / totalTaxableValue) * 100 : 0,
            cgst_amount: totalCgst,
            sgst_rate: !isInterstate && totalTaxableValue > 0 ? (totalSgst / totalTaxableValue) * 100 : 0,
            sgst_amount: totalSgst,
            total_tax_amount: totalTax,
            freight,
            other_charges: otherCharges,
            round_off: roundOff,
            grand_total: grandTotal,
            amount_in_words: this.pdfGenerator.grandTotalInWords(grandTotal),
            tax_amount_in_words: this.pdfGenerator.grandTotalInWords(totalTax),
            company_pan: "",
            bank_name: "",
            bank_account_number: "",
            bank_branch_ifsc: "",
            prepared_by_name: creator?.name || "",
            prepared_by_email: creator?.email || "",
            prepared_by_phone: creator?.mobile || "",
            approved_by_name: approver?.name || "",
            approved_by_email: approver?.email || "",
            approved_by_phone: approver?.mobile || "",
            remarks: si.remarks || "",
        };

        return data;
    }

    private computeSIHash(data: Record<string, unknown>): string {
        return computeSaleInvoicePdfHash(data);
    }

    private async generateSiPdf(si: any, items: any[]): Promise<{ generated: boolean; version?: string }> {
        const data = await this.buildSiPdfData(si, items);
        const contentHash = this.computeSIHash(data);
        const versions = (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
        const existingVersion = Object.entries(versions).find(([, version]) => version.hash === contentHash);
        if (existingVersion) {
            try {
                await access(join(process.cwd(), "uploads", existingVersion[1].path));
                this.logger.info(`SI ${si.id}: no changes detected, reusing existing PDF`);
                return { generated: false };
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
                await this.db
                    .update(saleInvoices)
                    .set({ generatedPdfVersions: sql`COALESCE(${saleInvoices.generatedPdfVersions}, '{}'::jsonb) - ${existingVersion[0]}` })
                    .where(eq(saleInvoices.id, si.id));
            }
        }

        const pdfPaths = await this.pdfGenerator.generatePdfs("si", data, si.id, "SI");
        const siSequence = si.invoiceNumber?.split("/").pop() || `SI${si.id}`;
        const fileName = `${siSequence}-${randomUUID().slice(0, 8)}.pdf`;
        const storageDir = "operations/si";
        const oldPath = join(process.cwd(), "uploads", pdfPaths[0]);
        const newPath = join(process.cwd(), "uploads", storageDir, fileName);

        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                await rename(oldPath, newPath);
                break;
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT" || attempt === 2) throw error;
                await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
            }
        }

        const now = new Date();
        const label = `v-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(now.getSeconds()).padStart(2, "0")}-${String(now.getMilliseconds()).padStart(3, "0")}-${randomUUID().slice(0, 8)}`;
        const version = { path: `${storageDir}/${fileName}`, hash: contentHash };

        let stored: { id: number } | undefined;
        try {
            [stored] = await this.db
                .update(saleInvoices)
                .set({
                    generatedPdfVersions: sql`COALESCE(${saleInvoices.generatedPdfVersions}, '{}'::jsonb) || ${JSON.stringify({ [label]: version })}::jsonb`,
                })
                .where(and(
                    eq(saleInvoices.id, si.id),
                    sql`NOT EXISTS (
                        SELECT 1 FROM jsonb_each(${saleInvoices.generatedPdfVersions}) AS entry
                        WHERE entry.value->>'hash' = ${contentHash}
                    )`,
                ))
                .returning({ id: saleInvoices.id });
        } catch (error) {
            await unlink(newPath).catch(() => undefined);
            throw error;
        }

        if (!stored) {
            await unlink(newPath).catch(() => undefined);
            this.logger.info(`SI ${si.id}: concurrent generation stored identical content`);
            return { generated: false };
        }

        return { generated: true, version: label };
    }

    async getSaleInvoicePdf(id: number, version?: string): Promise<{ path: string; filename: string }> {
        const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id));
        if (!si) throw new NotFoundException("Sale invoice not found");

        const versions = (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;

        if (version) {
            const entry = versions[version];
            if (!entry) throw new NotFoundException(`PDF version "${version}" not found`);
            return {
                path: entry.path,
                filename: `SI_${si.invoiceNumber?.replace(/\//g, "_") || id}_${version}.pdf`,
            };
        }

        const sorted = Object.entries(versions).sort(([a], [b]) => b.localeCompare(a));
        if (sorted.length === 0) throw new NotFoundException("No PDF versions found for this Sale Invoice");
        const [latestLabel, latestEntry] = sorted[0];
        return {
            path: latestEntry.path,
            filename: `SI_${si.invoiceNumber?.replace(/\//g, "_") || id}_${latestLabel}.pdf`,
        };
    }

    async getSaleInvoicePdfVersions(id: number): Promise<Record<string, { path: string; hash: string }>> {
        const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id));
        if (!si) throw new NotFoundException("Sale invoice not found");
        return (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
    }

    async deletePdfVersion(id: number, version: string): Promise<void> {
        const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id));
        if (!si) throw new NotFoundException("Sale invoice not found");

        const versions = (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
        if (!versions[version]) throw new NotFoundException(`PDF version "${version}" not found`);
        if (version === Object.keys(versions).sort().at(-1)) {
            throw new BadRequestException("The latest PDF version cannot be deleted");
        }

        const [updated] = await this.db
            .update(saleInvoices)
            .set({ generatedPdfVersions: sql`${saleInvoices.generatedPdfVersions} - ${version}` })
            .where(and(
                eq(saleInvoices.id, id),
                sql`jsonb_exists(COALESCE(${saleInvoices.generatedPdfVersions}, '{}'::jsonb), ${version})`,
                sql`NOT EXISTS (
                    SELECT 1 FROM jsonb_object_keys(COALESCE(${saleInvoices.generatedPdfVersions}, '{}'::jsonb)) AS keys(key)
                    WHERE keys.key > ${version}
                )`,
            ))
            .returning({ id: saleInvoices.id });
        if (!updated) throw new BadRequestException("The latest PDF version cannot be deleted");

        await unlink(join(process.cwd(), "uploads", versions[version].path)).catch((error) => {
            this.logger.warn(`Failed to remove SI ${id} PDF version file: ${error instanceof Error ? error.message : String(error)}`);
        });
    }

    private readonly saleInvoiceTabStatuses: Record<SaleInvoiceTab, string[]> = {
        draft: ["draft"],
        tlPending: ["tl_pending", "changes_requested"],
        accountsPending: ["accounts_pending"],
        approved: ["approved"],
        e_invoiced: ["e_invoiced"],
        rejected: ["rejected"],
        cancelled: ["cancelled"],
    };

    private buildSaleInvoiceScopeConditions(actor?: ValidatedUser, section?: string) {
        const conditions: any[] = [];
        if (section === "operations" && actor && actor.dataScope !== "all" && actor.teamId) {
            conditions.push(eq(saleInvoices.team, actor.teamId));
        }
        return conditions;
    }

    private buildSaleInvoiceListConditions(actor?: ValidatedUser, section?: string, tab?: SaleInvoiceTab) {
        const conditions = this.buildSaleInvoiceScopeConditions(actor, section);
        if (tab) {
            conditions.push(inArray(saleInvoices.status, this.saleInvoiceTabStatuses[tab]));
        }
        return conditions;
    }

    async getAll(actor?: ValidatedUser, section?: string, tab?: SaleInvoiceTab) {
        const conditions = this.buildSaleInvoiceListConditions(actor, section, tab);
        const rows = await this.db
            .select({
                id: saleInvoices.id,
                projectId: saleInvoices.projectId,
                invoiceNumber: saleInvoices.invoiceNumber,
                invoiceDate: saleInvoices.invoiceDate,
                billingCustomerName: saleInvoices.billingCustomerName,
                billingGst: saleInvoices.billingGst,
                billingContactPerson: saleInvoices.billingContactPerson,
                billingPhone: saleInvoices.billingPhone,
                billingEmail: saleInvoices.billingEmail,
                totalPreGst: saleInvoices.totalPreGst,
                totalGst: saleInvoices.totalGst,
                grandTotal: saleInvoices.grandTotal,
                status: saleInvoices.status,
                tlStatus: saleInvoices.tlStatus,
                tlComment: saleInvoices.tlComment,
                accountsApprovalRemark: saleInvoices.accountsApprovalRemark,
                approvedBy: saleInvoices.approvedBy,
                approvedAt: saleInvoices.approvedAt,
                raisedBy: saleInvoices.raisedBy,
                team: saleInvoices.team,
                invoiceDocPaths: saleInvoices.invoiceDocPaths,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                raisedByName: users.name,
                createdAt: saleInvoices.createdAt,
            })
            .from(saleInvoices)
            .leftJoin(projects, eq(saleInvoices.projectId, projects.id))
            .leftJoin(users, eq(saleInvoices.raisedBy, users.id))
            .where(conditions.length > 0 ? and(...conditions) : undefined)
            .orderBy(desc(saleInvoices.createdAt));

        if (!actor) return { saleInvoices: rows };

        const raiserIds = [...new Set(rows.map(row => row.raisedBy).filter((id): id is number => id != null))];
        const raiserRows =
            raiserIds.length > 0
                ? await this.db
                      .select({ id: users.id, roleId: users.roleId, primaryTeamId: users.primaryTeamId, team: users.team })
                      .from(users)
                      .where(inArray(users.id, raiserIds))
                : [];
        const raisersById = new Map(raiserRows.map(row => [row.id, row] as const));

        return {
            saleInvoices: rows.map(row => {
                const raiser = row.raisedBy != null ? raisersById.get(row.raisedBy) : undefined;
                const creatorTeamId = raiser?.primaryTeamId != null ? Number(raiser.primaryTeamId) : raiser?.team != null ? Number(raiser.team) : row.team;

                return {
                    ...row,
                    canTlApprove: evaluateStage1Approval(
                        { id: actor.id, roleId: actor.roleId, roleName: actor.role, teamId: actor.teamId },
                        { raisedById: row.raisedBy, raiserRoleId: raiser?.roleId ?? null, creatorTeamId }
                    ).allowed,
                };
            }),
        };
    }

    async getTabCounts(actor?: ValidatedUser, section?: string) {
        const scopeConditions = this.buildSaleInvoiceScopeConditions(actor, section);
        const countFor = async (tab: SaleInvoiceTab): Promise<number> => {
            const [row] = await this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(saleInvoices)
                .where(
                    and(
                        ...scopeConditions,
                        inArray(saleInvoices.status, this.saleInvoiceTabStatuses[tab]),
                    ),
                );
            return Number(row?.count ?? 0);
        };

        const [draft, tlPending, accountsPending, approved, eInvoiced, rejected, cancelled] = await Promise.all(
            SALE_INVOICE_TABS.map((tab) => countFor(tab)),
        );

        return {
            draft,
            tlPending,
            accountsPending,
            approved,
            e_invoiced: eInvoiced,
            rejected,
            cancelled,
        };
    }

    async updateStatus(id: number, body: { status: string; invoiceDocPaths?: string[] }) {
        const [existing] = await this.db
            .select()
            .from(saleInvoices)
            .where(eq(saleInvoices.id, id));
        if (!existing) throw new NotFoundException("Sale invoice not found");

        const validTransitions: Record<string, string[]> = {
            approved: ["e_invoiced"],
            e_invoiced: ["credit_note", "payment_received", "cancelled"],
            credit_note: ["payment_received"],
            cancelled: ["e_invoiced"],
            payment_received: ["completed"],
        };

        const currentStatus = existing.status ?? "tl_pending";
        if (body.status !== currentStatus) {
            if (!validTransitions[currentStatus]?.includes(body.status)) {
                throw new BadRequestException(
                    `Cannot transition from "${currentStatus}" to "${body.status}"`
                );
            }
        }

        const updateData: Record<string, any> = {
            status: body.status,
            updatedAt: new Date(),
        };

        if (body.invoiceDocPaths !== undefined) {
            updateData.invoiceDocPaths = body.invoiceDocPaths;
        }

        const [updated] = await this.db
            .update(saleInvoices)
            .set(updateData)
            .where(eq(saleInvoices.id, id))
            .returning();

        if (body.status === "cancelled") {
            const issued = await this.db
                .select({ id: inventoryMovements.id })
                .from(inventoryMovements)
                .where(
                    and(
                        eq(inventoryMovements.referenceType, "sale_invoice"),
                        eq(inventoryMovements.referenceId, id),
                        eq(inventoryMovements.movementType, "sale_issue"),
                    ),
                )
                .limit(1);
            if (issued.length > 0) await this.returnSaleInvoiceInventory(id, 0);
            else await this.releaseSaleInvoiceReservations(id);
        }

        this.logger.info(`Sale Invoice #${id} status updated to "${body.status}"`);
        return updated;
    }

    async update(id: number, body: Record<string, any>, userId: number) {
        const [existing] = await this.db
            .select()
            .from(saleInvoices)
            .where(eq(saleInvoices.id, id));
        if (!existing) throw new NotFoundException("Sale invoice not found");

        const currentStatus = existing.status ?? "tl_pending";
        let newStatus = currentStatus;

        if (currentStatus === "changes_requested" && (!body.status || body.status === "changes_requested")) {
            // Any save on an edit-requested invoice sends it back to TL review.
            newStatus = "tl_pending";
        }

        if (body.status && body.status !== currentStatus) {
            const validTransitions: Record<string, string[]> = {
                e_invoiced: ["credit_note", "payment_received", "cancelled"],
                credit_note: ["payment_received"],
                cancelled: ["e_invoiced"],
                payment_received: ["completed"],
            };
            if (!validTransitions[currentStatus]?.includes(body.status)) {
                throw new BadRequestException(
                    `Cannot transition from "${currentStatus}" to "${body.status}"`
                );
            }
            newStatus = body.status;
        }

        const updateData: Record<string, any> = {
            updatedAt: new Date(),
        };

        if (body.status) updateData.status = body.status;

        if (newStatus === "tl_pending" && currentStatus === "changes_requested") {
            updateData.status = "tl_pending";
            updateData.tlStatus = 0;
            updateData.tlComment = null;
            updateData.tlFeedback = null;
            updateData.accountsApprovalRemark = null;
        }

        if (body.billingPin !== undefined) updateData.billingPin = body.billingPin || null;
        if (body.shippingPin !== undefined) updateData.shippingPin = body.shippingPin || null;

        if (body.invoiceTaxableAmount !== undefined) updateData.invoiceTaxableAmount = body.invoiceTaxableAmount.toString();
        if (body.invoiceIgst !== undefined) updateData.invoiceIgst = body.invoiceIgst.toString();
        if (body.invoiceCgst !== undefined) updateData.invoiceCgst = body.invoiceCgst.toString();
        if (body.invoiceSgst !== undefined) updateData.invoiceSgst = body.invoiceSgst.toString();
        if (body.invoiceDocPaths !== undefined) updateData.invoiceDocPaths = body.invoiceDocPaths;

        if (body.invoiceTaxableAmount !== undefined || body.invoiceIgst !== undefined || body.invoiceCgst !== undefined || body.invoiceSgst !== undefined) {
            updateData.invoiceTotal = (
                Number(body.invoiceTaxableAmount ?? existing.invoiceTaxableAmount ?? 0) +
                Number(body.invoiceIgst ?? existing.invoiceIgst ?? 0) +
                Number(body.invoiceCgst ?? existing.invoiceCgst ?? 0) +
                Number(body.invoiceSgst ?? existing.invoiceSgst ?? 0)
            ).toFixed(2);
        }

        const actionLog = existing.actionLogs ?? [];
        const actionEntry = {
            action: newStatus !== currentStatus ? `status_changed_to_${newStatus}` : `${Object.keys(body).filter(k => k !== 'status').join('_')}_updated`,
            data:
                newStatus === "tl_pending" && currentStatus === "changes_requested"
                    ? {
                          ...body,
                          previousTlComment: existing.tlComment,
                          previousTlFeedback: existing.tlFeedback,
                      }
                    : body,
            updatedBy: userId,
            updatedAt: new Date().toISOString(),
        };
        updateData.actionLogs = [...actionLog, actionEntry];

        const [updated] = await this.db
            .update(saleInvoices)
            .set(updateData)
            .where(eq(saleInvoices.id, id))
            .returning();

        if (newStatus === "tl_pending" && currentStatus === "changes_requested") {
            this.notifications
                ?.notifySiUpdated({
                    saleInvoiceId: id,
                    invoiceNumber: existing.invoiceNumber ?? `SI #${id}`,
                    buyerName: existing.billingCustomerName ?? null,
                    grandTotal: existing.grandTotal ?? null,
                    updatedBy: userId,
                })
                .catch(err => this.logger.warn(`SI updated notification failed: ${err}`));
        }

        this.logger.info(`Sale Invoice #${id} updated`);
        return updated;
    }

    async updateFull(id: number, body: CreateSaleInvoiceDto, userId: number) {
        const [existing] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id));
        if (!existing) throw new NotFoundException("Sale invoice not found");
        const previousStatus = existing.status ?? "tl_pending";
        const isDraft = previousStatus === "draft";
        const keepDraft = isDraft && body.asDraft === true;
        // Drafts, TL-pending and rejected invoices can be fully edited (all header
        // details and line items). Other editable statuses keep the limited
        // quantity/conversion-factor edit path.
        const fullEdit = isDraft || previousStatus === "tl_pending" || previousStatus === "rejected";
        if (!isDraft && !["tl_pending", "accounts_pending", "rejected", "changes_requested"].includes(previousStatus)) {
            throw new BadRequestException("Only pending or rejected sale invoices can be edited");
        }
        const projectId = Number(existing.projectId);
        if (Number(body.projectId) !== projectId) {
            throw new BadRequestException("Project cannot be changed while editing a sale invoice");
        }
        const woDetailId = body.woDetailId ?? existing.woDetailId ?? null;
        const oldItems = await this.db.select().from(saleInvoiceItems).where(eq(saleInvoiceItems.saleInvoiceId, id));

        let enrichedItems: any[];
        let resolvedItems: any[];

        if (fullEdit) {
            const boqBySrNo = new Map<number, any>();
            if (woDetailId) {
                const boqRows = await this.db
                    .select({
                        srNo: woBillingBoq.srNo,
                        itemDescription: woBillingBoq.itemDescription,
                        itemCode: woBillingBoq.itemCode,
                        hsnSac: woBillingBoq.hsnSac,
                        unit: woBillingBoq.unit,
                        inventoryItemId: woBillingBoq.inventoryItemId,
                        quantity: woBillingBoq.quantity,
                        rate: woBillingBoq.rate,
                        gstRate: woBillingBoq.gstRate,
                    })
                    .from(woBillingBoq)
                    .where(eq(woBillingBoq.woDetailId, woDetailId));
                boqRows.forEach((row) => boqBySrNo.set(row.srNo, row));
                if (boqBySrNo.size > 0) {
                    for (const item of body.items) {
                        if (!boqBySrNo.has(item.lineItemSrNo)) {
                            throw new BadRequestException(
                                `Line item ${item.lineItemSrNo} does not exist in the WO Billing BOQ for this project`,
                            );
                        }
                    }
                }
            }

            const inventoryIds = body.items
                .map((item) => (item.inventoryId != null ? Number(item.inventoryId) : null))
                .filter((value): value is number => value != null);
            const stockRows = inventoryIds.length > 0
                ? await this.db.select().from(inventory).where(inArray(inventory.id, [...new Set(inventoryIds)]))
                : [];
            const inventoryById = new Map(stockRows.map((row) => [row.id, row]));

            const seenSourceKeys = new Set<string>();
            for (const item of body.items) {
                const sourceKey = item.inventoryId != null
                    ? `inventory:${Number(item.inventoryId)}`
                    : item.purchaseOrderProductId != null
                      ? `po:${Number(item.purchaseOrderProductId)}`
                      : `boq:${Number(item.lineItemSrNo)}`;
                if (seenSourceKeys.has(sourceKey)) {
                    throw new BadRequestException(
                        "The same inventory or PO item is mapped more than once - combine quantities into a single row",
                    );
                }
                seenSourceKeys.add(sourceKey);
            }

            enrichedItems = body.items.map((item) => {
                if (item.inventoryId == null) {
                    return {
                        ...item,
                        inventoryId: null,
                        inventoryQuantity: Number(item.inventoryQuantity ?? item.qty),
                        inventoryUnit: item.inventoryUnit || item.unit || null,
                        conversionFactor: Number(item.conversionFactor ?? 1),
                        purchaseRate: undefined,
                    };
                }
                const stock = inventoryById.get(Number(item.inventoryId));
                if (!stock || stock.projectId !== projectId) {
                    throw new BadRequestException(
                        `Inventory item "${item.itemDescription || item.inventoryId}" does not belong to this project`,
                    );
                }
                const conversionFactor = Number(item.conversionFactor ?? 1);
                if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
                    throw new BadRequestException("Conversion factor must be greater than zero");
                }
                const inventoryQuantity = Number(item.inventoryQuantity ?? Number(item.qty) * conversionFactor);
                if (!Number.isFinite(inventoryQuantity) || inventoryQuantity <= 0) {
                    throw new BadRequestException("Inventory issue quantity must be greater than zero");
                }
                return {
                    ...item,
                    purchaseOrderProductId: item.purchaseOrderProductId ?? stock.sourcePoProductId ?? null,
                    inventoryId: stock.id,
                    inventoryQuantity,
                    inventoryUnit: item.inventoryUnit || stock.unit || null,
                    conversionFactor,
                    purchaseRate: stock.price,
                    unit: item.unit || stock.unit || null,
                    hsnSac: pickHsnSac(item.hsnSac, stock.hsn),
                    itemDescription: item.itemDescription || stock.itemName,
                };
            });

            const linkedIds = enrichedItems
                .filter((item) => item.purchaseOrderProductId != null)
                .map((item) => Number(item.purchaseOrderProductId));
            const poProductMap = new Map<number, any>();
            if (linkedIds.length > 0) {
                const poProducts = await this.db
                    .select({
                        id: purchaseOrderProducts.id,
                        poId: purchaseOrders.id,
                        poNumber: purchaseOrders.poNumber,
                        projectId: purchaseOrders.projectId,
                        poApproved: purchaseOrders.poApproved,
                        description: purchaseOrderProducts.description,
                        poItemCode: purchaseOrderProducts.itemCode,
                        masterItemCode: inventoryItems.itemCode,
                        hsnSac: purchaseOrderProducts.hsnSac,
                        masterHsnSac: sql<string | null>`NULLIF(${inventoryItems.hsnCode}, '')`,
                        unit: purchaseOrderProducts.unit,
                        rate: purchaseOrderProducts.rate,
                        gstRate: purchaseOrderProducts.gstRate,
                    })
                    .from(purchaseOrderProducts)
                    .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderProducts.purchaseOrderId))
                    .leftJoin(
                        inventoryItems,
                        or(
                            eq(purchaseOrderProducts.inventoryItemId, inventoryItems.id),
                            and(isNull(purchaseOrderProducts.inventoryItemId), eq(purchaseOrderProducts.itemCode, inventoryItems.itemCode))
                        )
                    )
                    .where(inArray(purchaseOrderProducts.id, linkedIds));
                poProducts.forEach((p) => poProductMap.set(p.id, p));

                for (const item of enrichedItems) {
                    if (item.inventoryId != null && item.purchaseOrderProductId != null) {
                        if (!poProductMap.has(Number(item.purchaseOrderProductId))) {
                            item.purchaseOrderProductId = null;
                        }
                    }
                }
                for (const item of enrichedItems) {
                    if (keepDraft || item.inventoryId != null) continue;
                    const prod = poProductMap.get(Number(item.purchaseOrderProductId));
                    if (!prod || prod.projectId !== projectId || prod.poApproved !== true) {
                        throw new BadRequestException(
                            `Item "${item.itemDescription || "unknown"}" is not linked to an approved PO of this project`,
                        );
                    }
                }
            }

            if (!keepDraft) {
                for (const item of enrichedItems) {
                    if (item.inventoryId == null && item.purchaseOrderProductId == null) {
                        throw new BadRequestException(
                            `Item "${item.itemDescription || "unknown"}" must be mapped to inventory or an approved PO item before submitting`,
                        );
                    }
                }
                if (boqBySrNo.size > 0) {
                    for (const item of enrichedItems) {
                        const boqRow = boqBySrNo.get(item.lineItemSrNo);
                        if (!boqRow) continue;
                        const boqQty = Number(boqRow.quantity ?? 0);
                        if (Number.isFinite(boqQty) && Number(item.qty) > boqQty + 0.0001) {
                            throw new BadRequestException(
                                `Invoice quantity for BOQ line ${item.lineItemSrNo} cannot exceed BOQ quantity (${boqQty})`,
                            );
                        }
                    }
                    const checkedSrNos = new Set<number>();
                    for (const item of enrichedItems) {
                        if (checkedSrNos.has(item.lineItemSrNo)) continue;
                        checkedSrNos.add(item.lineItemSrNo);
                        const boqRow = boqBySrNo.get(item.lineItemSrNo);
                        if (!boqRow) continue;
                        const label = (boqRow.itemDescription || item.itemDescription || "unknown").trim();
                        if (boqRow.inventoryItemId == null) {
                            throw new BadRequestException(
                                `WO BOQ item "${label}" is not linked to an Item Master item. Link it in WO Details → Billing BOQ before submitting the Sale Invoice.`,
                            );
                        }
                        if (!boqRow.itemCode?.trim()) {
                            throw new BadRequestException(
                                `WO BOQ item "${label}" does not have an item code selected. Link it in WO Details → Billing BOQ before submitting the Sale Invoice.`,
                            );
                        }
                        if (!boqRow.hsnSac?.trim()) {
                            throw new BadRequestException(
                                `WO BOQ item "${label}" does not have an HSN/SAC selected. Link it in WO Details → Billing BOQ before submitting the Sale Invoice.`,
                            );
                        }
                        if (!boqRow.unit?.trim()) {
                            throw new BadRequestException(
                                `WO BOQ item "${label}" does not have a unit selected. Link it in WO Details → Billing BOQ before submitting the Sale Invoice.`,
                            );
                        }
                    }
                }
            }

            resolvedItems = resolveSaleInvoiceItems(
                enrichedItems.map((item) => ({
                    ...item,
                    qty: Number(item.qty),
                    rate: Number(item.rate),
                    gstRate: Number(item.gstRate),
                    discountPercent: Number(item.discountPercent ?? 0),
                })),
                boqBySrNo,
                poProductMap,
            );
        } else {
            if (body.items.length !== oldItems.length) {
                throw new BadRequestException("Items cannot be added or removed while editing a sale invoice");
            }
            const oldById = new Map(oldItems.map((item) => [item.id, item]));
            for (const submitted of body.items) {
                if (submitted.id == null || !oldById.has(submitted.id)) {
                    throw new BadRequestException("An invoice item is missing or does not belong to this sale invoice");
                }
                const old = oldById.get(submitted.id)!;
                const sameInventory =
                    (submitted.inventoryId ?? null) === (old.inventoryId ?? null);
                if (!sameInventory || submitted.lineItemSrNo !== old.lineItemSrNo) {
                    throw new BadRequestException("Only invoice quantity and conversion factor can be changed while editing");
                }
            }

            const ownReservedByInventory = new Map<number, number>();
            for (const item of oldItems) {
                if (item.inventoryId != null && item.inventoryQuantity != null) {
                    ownReservedByInventory.set(
                        Number(item.inventoryId),
                        (ownReservedByInventory.get(Number(item.inventoryId)) ?? 0) + Number(item.inventoryQuantity),
                    );
                }
            }

            const inventoryIds = oldItems
                .map((item) => (item.inventoryId != null ? Number(item.inventoryId) : null))
                .filter((value): value is number => value != null);
            const stockRows = inventoryIds.length > 0
                ? await this.db.select().from(inventory).where(inArray(inventory.id, [...new Set(inventoryIds)]))
                : [];
            const inventoryById = new Map(stockRows.map((row) => [row.id, row]));

            enrichedItems = body.items.map((submitted) => {
                const old = oldById.get(submitted.id!)!;
                const conversionFactor = Number(submitted.conversionFactor ?? old.conversionFactor ?? 1);
                if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
                    throw new BadRequestException("Conversion factor must be greater than zero");
                }
                const qty = Number(submitted.qty);
                const inventoryQuantity = qty * conversionFactor;
                if (!Number.isFinite(qty) || qty <= 0) {
                    throw new BadRequestException("Invoice quantity must be greater than zero");
                }
                if (!Number.isFinite(inventoryQuantity) || inventoryQuantity <= 0) {
                    throw new BadRequestException("Inventory issue quantity must be greater than zero");
                }
                let purchaseRate = Number(old.purchaseRate ?? 0);
                if (old.inventoryId != null) {
                    const stock = inventoryById.get(Number(old.inventoryId));
                    if (!stock || stock.projectId !== projectId) {
                        throw new BadRequestException(`Inventory item "${old.itemDescription || old.inventoryId}" does not belong to this project`);
                    }
                    const availableForEdit =
                        Number(stock.remainingQty) - Number(stock.reservedQty) + (ownReservedByInventory.get(stock.id) ?? 0);
                    if (inventoryQuantity > availableForEdit + 0.0001) {
                        throw new BadRequestException(
                            `Insufficient stock for "${stock.itemName}" — available ${availableForEdit} ${stock.unit || ""}, requested ${inventoryQuantity}`,
                        );
                    }
                    purchaseRate = Number(stock.price);
                }
                return {
                    id: old.id,
                    lineItemSrNo: old.lineItemSrNo ?? 0,
                    purchaseOrderProductId: old.purchaseOrderProductId,
                    inventoryId: old.inventoryId,
                    inventoryQuantity,
                    inventoryUnit: old.inventoryUnit,
                    conversionFactor,
                    isBillable: old.isBillable !== false,
                    purchaseRate,
                    qty,
                    rate: Number(submitted.rate ?? old.rate ?? 0),
                    gstRate: Number(old.gstRate ?? 0),
                    discountPercent: Number(old.discountPercent ?? 0),
                    itemDescription: old.itemDescription || "",
                    unit: old.unit,
                    hsnSac: old.hsnSac,
                    srNo: old.srNo,
                };
            });

            const oldPoProductIds = enrichedItems
                .filter((item) => item.purchaseOrderProductId != null)
                .map((item) => Number(item.purchaseOrderProductId));
            if (oldPoProductIds.length > 0) {
                const existingPoProducts = await this.db
                    .select({ id: purchaseOrderProducts.id })
                    .from(purchaseOrderProducts)
                    .where(inArray(purchaseOrderProducts.id, [...new Set(oldPoProductIds)]));
                const existingPoProductIds = new Set(existingPoProducts.map((p) => p.id));
                for (const item of enrichedItems) {
                    if (item.purchaseOrderProductId != null && !existingPoProductIds.has(Number(item.purchaseOrderProductId))) {
                        item.purchaseOrderProductId = null;
                    }
                }
            }

            resolvedItems = resolveSaleInvoiceItems(
                enrichedItems.map((item) => ({
                    ...item,
                    qty: Number(item.qty),
                    rate: Number(item.rate),
                    gstRate: Number(item.gstRate),
                    discountPercent: Number(item.discountPercent ?? 0),
                })),
                new Map(),
                new Map(),
            );
        }

        let totalPreGst = 0;
        let totalGst = 0;
        for (const item of resolvedItems) {
            totalPreGst += item.taxableAmount;
            totalGst += item.gstAmount;
        }
        const nextStatus = keepDraft ? "draft" : "tl_pending";
        const shouldReserve = !keepDraft;
        const freight = Number((fullEdit ? body.freight : existing.freight) ?? 0);
        const otherCharges = Number((fullEdit ? body.otherCharges : existing.otherCharges) ?? 0);
        const roundOff = Number((fullEdit ? body.roundOff : existing.roundOff) ?? 0);
        const grandTotal = totalPreGst + totalGst + freight + otherCharges + roundOff;

        let transporterSnapshot: { name?: string; phone?: string; gstNo?: string; address?: string } | null = null;
        if (body.transporterId) {
            const [transporter] = await this.db
                .select()
                .from(transporters)
                .where(and(eq(transporters.id, body.transporterId), eq(transporters.status, true)));
            if (!transporter) throw new BadRequestException("Selected transporter was not found or is inactive");
            transporterSnapshot = {
                name: transporter.name ?? undefined,
                phone: transporter.phone ?? undefined,
                gstNo: transporter.gstNo ?? undefined,
                address: transporter.address ?? undefined,
            };
        }

        await this.db.transaction(async (tx) => {
            const now = new Date();
            if (!isDraft) {
                for (const item of oldItems) {
                    if (item.inventoryId == null || item.inventoryQuantity == null) continue;
                    const releaseQty = Number(item.inventoryQuantity);
                    await tx
                        .update(inventory)
                        .set({
                            reservedQty: sql`GREATEST(${inventory.reservedQty} - ${releaseQty}, 0)`,
                            updatedAt: now,
                        })
                        .where(eq(inventory.id, Number(item.inventoryId)));
                }
            }

            await tx.delete(saleInvoiceItems).where(eq(saleInvoiceItems.saleInvoiceId, id));
            for (const item of resolvedItems) {
                if (shouldReserve && item.inventoryId != null && item.inventoryQuantity != null) {
                    const reserveQty = Number(item.inventoryQuantity);
                    const reserved = await tx
                        .update(inventory)
                        .set({ reservedQty: sql`${inventory.reservedQty} + ${reserveQty}`, updatedAt: now })
                        .where(
                            and(
                                eq(inventory.id, item.inventoryId),
                                sql`${inventory.remainingQty} - ${inventory.reservedQty} >= ${reserveQty}`,
                            ),
                        )
                        .returning({ id: inventory.id });
                    if (reserved.length === 0) {
                        throw new BadRequestException(`Insufficient available stock for "${item.itemDescription}"`);
                    }
                }
                await tx.insert(saleInvoiceItems).values({
                    saleInvoiceId: id,
                    purchaseOrderProductId: item.purchaseOrderProductId != null ? Number(item.purchaseOrderProductId) : null,
                    inventoryId: item.inventoryId,
                    lineItemSrNo: item.lineItemSrNo,
                    unit: item.unit || null,
                    inventoryUnit: item.inventoryUnit,
                    conversionFactor: item.conversionFactor.toString(),
                    isBillable: item.isBillable !== false,
                    hsnSac: item.hsnSac || null,
                    srNo: item.srNo,
                    itemDescription: item.itemDescription,
                    quantity: item.qty.toString(),
                    inventoryQuantity: item.inventoryQuantity != null ? item.inventoryQuantity.toString() : null,
                    rate: item.rate.toString(),
                    amount: item.grossAmount.toString(),
                    discountPercent: item.discountPercent.toString(),
                    discountAmount: item.discountAmount.toString(),
                    purchaseRate: item.purchaseRate.toString(),
                    purchaseAmount: item.purchaseAmount.toString(),
                    gstRate: item.gstRate.toString(),
                    gstAmount: item.gstAmount.toString(),
                    totalAmount: item.totalAmount.toString(),
                });
            }

            await tx
                .update(saleInvoices)
                .set({
                    woDetailId,
                    invoiceDate: body.invoiceDate,
                    projectManagerName: body.projectManagerName || null,
                    projectManagerPhone: body.projectManagerPhone || null,
                    projectManagerEmail: body.projectManagerEmail || null,
                    billingCustomerName: body.billingCustomerName,
                    billingAddress: body.billingAddress,
                    billingGst: body.billingGst,
                    billingPin: body.billingPin || null,
                    billingStateName: body.billingStateName || null,
                    billingPlaceOfSupply: body.billingPlaceOfSupply || null,
                    billingContactPerson: body.billingContactPerson || null,
                    billingPhone: body.billingPhone || null,
                    billingEmail: body.billingEmail || null,
                    billingPanNo: body.billingPanNo || null,
                    billingAddressId: body.billingAddressId ?? null,
                    shippingCustomerName: body.shippingCustomerName,
                    shippingAddress: body.shippingAddress,
                    shippingGst: body.shippingGst,
                    shippingPin: body.shippingPin || null,
                    shippingStateName: body.shippingStateName || null,
                    shippingPlaceOfSupply: body.shippingPlaceOfSupply || null,
                    shippingContactPerson: body.shippingContactPerson || null,
                    shippingPhone: body.shippingPhone || null,
                    shippingPanNo: body.shippingPanNo || null,
                    shippingAddressId: body.shippingAddressId ?? null,
                    transporterId: body.transporterId ?? null,
                    transporterDetails: transporterSnapshot,
                    transportVia: body.transportVia || null,
                    dispatchFromName: body.dispatchFromName || null,
                    dispatchFromAddress: body.dispatchFromAddress || null,
                    dispatchFromGst: body.dispatchFromGst || null,
                    dispatchVehicleNo: body.dispatchVehicleNo || null,
                    dispatchLrNo: body.dispatchLrNo || null,
                    freight: freight.toString(),
                    otherCharges: otherCharges.toString(),
                    roundOff: roundOff.toString(),
                    totalPreGst: totalPreGst.toString(),
                    totalGst: totalGst.toString(),
                    grandTotal: grandTotal.toString(),
                    remarks: fullEdit ? (body.remarks || null) : existing.remarks,
                    status: nextStatus,
                    ...(keepDraft
                        ? {}
                        : {
                              tlStatus: 0,
                              tlComment: null,
                              tlFeedback: null,
                              accountsApprovalRemark: null,
                              approvedBy: null,
                              approvedAt: null,
                              changesRemark: null,
                          }),
                    updatedAt: now,
                    actionLogs: [
                        ...(existing.actionLogs ?? []),
                        {
                            action: isDraft ? (keepDraft ? "draft_saved" : "draft_submitted") : "sale_invoice_edited",
                            data: { previousStatus },
                            updatedBy: userId,
                            updatedAt: now.toISOString(),
                        },
                    ],
                })
                .where(eq(saleInvoices.id, id));
        });

        if (fullEdit && !keepDraft) {
            this.notifications
                ?.notifySiUpdated({
                    saleInvoiceId: id,
                    invoiceNumber: existing.invoiceNumber ?? `SI #${id}`,
                    buyerName: body.billingCustomerName ?? null,
                    grandTotal: grandTotal.toFixed(2),
                    updatedBy: userId,
                })
                .catch(err => this.logger.warn(`SI updated notification failed: ${err}`));
        }

        this.logger.info(
            isDraft
                ? `Sale Invoice #${id} ${keepDraft ? "saved as draft" : "submitted for TL review"}`
                : `Sale Invoice #${id} edited and resubmitted for TL review`,
        );
        const updated = await this.getById(id);
        try {
            const result = await this.generateSiPdf(updated, updated.items ?? []);
            return { ...updated, pdfGeneration: { status: result.generated ? "generated" : "unchanged", version: result.version } };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return { ...updated, pdfGeneration: { status: "failed", message } };
        }
    }

    async updateBillingDetails(
        id: number,
        body: { billingCustomerName: string; billingAddress: string; billingGst: string; billingPin: string },
        userId: number,
    ) {
        const [existing] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id));
        if (!existing) throw new NotFoundException("Sale invoice not found");
        if (!["tl_pending", "accounts_pending", "changes_requested"].includes(existing.status ?? "tl_pending")) {
            throw new BadRequestException("Billing details can only be corrected before invoice approval");
        }

        const resubmitting = existing.status === "changes_requested";
        const actionEntry = {
            action: "billing_details_corrected",
            data: body,
            updatedBy: userId,
            updatedAt: new Date().toISOString(),
        };
        const resubmitEntry = resubmitting
            ? {
                  action: "status_changed_to_tl_pending",
                  data: {
                      reason: "billing_details_corrected",
                      previousTlComment: existing.tlComment,
                      previousTlFeedback: existing.tlFeedback,
                  },
                  updatedBy: userId,
                  updatedAt: new Date().toISOString(),
              }
            : null;
        const [updated] = await this.db
            .update(saleInvoices)
            .set({
                billingCustomerName: body.billingCustomerName,
                billingAddress: body.billingAddress,
                billingGst: body.billingGst,
                billingPin: body.billingPin || null,
                ...(resubmitting
                    ? {
                          status: "tl_pending",
                          tlStatus: 0,
                          tlComment: null,
                          tlFeedback: null,
                          accountsApprovalRemark: null,
                      }
                    : {}),
                updatedAt: new Date(),
                actionLogs: [...(existing.actionLogs ?? []), ...(resubmitEntry ? [resubmitEntry] : []), actionEntry],
            })
            .where(eq(saleInvoices.id, id))
            .returning();

        if (resubmitting) {
            this.notifications
                ?.notifySiUpdated({
                    saleInvoiceId: id,
                    invoiceNumber: existing.invoiceNumber ?? `SI #${id}`,
                    buyerName: body.billingCustomerName ?? null,
                    grandTotal: existing.grandTotal ?? null,
                    updatedBy: userId,
                })
                .catch(err => this.logger.warn(`SI updated notification failed: ${err}`));
        }

        const items = await this.db.select().from(saleInvoiceItems).where(eq(saleInvoiceItems.saleInvoiceId, id));
        try {
            const result = await this.generateSiPdf(updated, items);
            return { ...updated, pdfGeneration: { status: result.generated ? "generated" : "unchanged", version: result.version } };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`PDF generation failed after correcting SI ${id}: ${message}`);
            return { ...updated, pdfGeneration: { status: "failed", message } };
        }
    }

    async regeneratePdfWithEInvoice(id: number): Promise<{ generated: boolean; version?: string }> {
        const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id)).limit(1);
        if (!si) throw new NotFoundException("Sale invoice not found");

        const items = await this.db.select().from(saleInvoiceItems).where(eq(saleInvoiceItems.saleInvoiceId, id));

        return this.generateSiPdf(si, items);
    }

    async retryPdfGeneration(id: number) {
        const [si] = await this.db.select().from(saleInvoices).where(eq(saleInvoices.id, id));
        if (!si) throw new NotFoundException("Sale invoice not found");
        const items = await this.db.select().from(saleInvoiceItems).where(eq(saleInvoiceItems.saleInvoiceId, id));

        try {
            const result = await this.generateSiPdf(si, items);
            return { status: result.generated ? "generated" : "unchanged", version: result.version };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`PDF generation retry failed for SI ${id}: ${message}`);
            if (error instanceof BadRequestException) throw error;
            throw new InternalServerErrorException("Invoice PDF generation failed. Please retry.");
        }
    }

    async getByProject(projectId: number) {
        const rows = await this.db
            .select({
                ...getTableColumns(saleInvoices),
                raisedByName: users.name,
            })
            .from(saleInvoices)
            .leftJoin(users, eq(users.id, saleInvoices.raisedBy))
            .where(eq(saleInvoices.projectId, projectId))
            .orderBy(desc(saleInvoices.createdAt));
        return { saleInvoices: rows };
    }

    async getById(id: number, actor?: ValidatedUser) {
        const [row] = await this.db
            .select({
                id: saleInvoices.id,
                projectId: saleInvoices.projectId,
                tenderId: saleInvoices.tenderId,
                woDetailId: saleInvoices.woDetailId,
                invoiceNumber: saleInvoices.invoiceNumber,
                invoiceDate: saleInvoices.invoiceDate,
                projectManagerName: saleInvoices.projectManagerName,
                projectManagerPhone: saleInvoices.projectManagerPhone,
                projectManagerEmail: saleInvoices.projectManagerEmail,
                billingCustomerName: saleInvoices.billingCustomerName,
                billingAddress: saleInvoices.billingAddress,
                billingGst: saleInvoices.billingGst,
                billingPin: saleInvoices.billingPin,
                billingStateName: saleInvoices.billingStateName,
                billingPlaceOfSupply: saleInvoices.billingPlaceOfSupply,
                billingContactPerson: saleInvoices.billingContactPerson,
                billingPhone: saleInvoices.billingPhone,
                billingEmail: saleInvoices.billingEmail,
                billingPanNo: saleInvoices.billingPanNo,
                billingAddressId: saleInvoices.billingAddressId,
                shippingCustomerName: saleInvoices.shippingCustomerName,
                shippingAddress: saleInvoices.shippingAddress,
                shippingGst: saleInvoices.shippingGst,
                shippingPin: saleInvoices.shippingPin,
                shippingStateName: saleInvoices.shippingStateName,
                shippingPlaceOfSupply: saleInvoices.shippingPlaceOfSupply,
                shippingContactPerson: saleInvoices.shippingContactPerson,
                shippingPhone: saleInvoices.shippingPhone,
                shippingPanNo: saleInvoices.shippingPanNo,
                shippingAddressId: saleInvoices.shippingAddressId,
                transporterId: saleInvoices.transporterId,
                transporterDetails: saleInvoices.transporterDetails,
                transportVia: saleInvoices.transportVia,
                dispatchFromName: saleInvoices.dispatchFromName,
                dispatchFromAddress: saleInvoices.dispatchFromAddress,
                dispatchFromGst: saleInvoices.dispatchFromGst,
                dispatchVehicleNo: saleInvoices.dispatchVehicleNo,
                dispatchLrNo: saleInvoices.dispatchLrNo,
                totalPreGst: saleInvoices.totalPreGst,
                totalGst: saleInvoices.totalGst,
                freight: saleInvoices.freight,
                otherCharges: saleInvoices.otherCharges,
                roundOff: saleInvoices.roundOff,
                grandTotal: saleInvoices.grandTotal,
                invoiceTaxableAmount: saleInvoices.invoiceTaxableAmount,
                invoiceIgst: saleInvoices.invoiceIgst,
                invoiceCgst: saleInvoices.invoiceCgst,
                invoiceSgst: saleInvoices.invoiceSgst,
                invoiceTotal: saleInvoices.invoiceTotal,
                invoiceDocPaths: saleInvoices.invoiceDocPaths,
                status: saleInvoices.status,
                tlStatus: saleInvoices.tlStatus,
                tlComment: saleInvoices.tlComment,
                tlFeedback: saleInvoices.tlFeedback,
                accountsApprovalRemark: saleInvoices.accountsApprovalRemark,
                raisedBy: saleInvoices.raisedBy,
                raisedByName: users.name,
                team: saleInvoices.team,
                remarks: saleInvoices.remarks,
                approvedBy: saleInvoices.approvedBy,
                approvedAt: saleInvoices.approvedAt,
                changesRemark: saleInvoices.changesRemark,
                generatedPdfVersions: saleInvoices.generatedPdfVersions,
                actionLogs: saleInvoices.actionLogs,
                createdAt: saleInvoices.createdAt,
                updatedAt: saleInvoices.updatedAt,
            })
            .from(saleInvoices)
            .leftJoin(users, eq(saleInvoices.raisedBy, users.id))
            .where(eq(saleInvoices.id, id));
        if (!row) throw new NotFoundException("Sale invoice not found");

        const [approvedByNameRow] = row.approvedBy
            ? await this.db.select({ name: users.name }).from(users).where(eq(users.id, row.approvedBy))
            : [];
        const [raiserRow] = row.raisedBy
            ? await this.db
                  .select({ roleId: users.roleId, primaryTeamId: users.primaryTeamId, team: users.team })
                  .from(users)
                  .where(eq(users.id, row.raisedBy))
                  .limit(1)
            : [];

        const items = await this.db
            .select({
                id: saleInvoiceItems.id,
                saleInvoiceId: saleInvoiceItems.saleInvoiceId,
                purchaseOrderProductId: saleInvoiceItems.purchaseOrderProductId,
                lineItemSrNo: saleInvoiceItems.lineItemSrNo,
                unit: saleInvoiceItems.unit,
                hsnSac: saleInvoiceItems.hsnSac,
                srNo: saleInvoiceItems.srNo,
                itemDescription: saleInvoiceItems.itemDescription,
                quantity: saleInvoiceItems.quantity,
                rate: saleInvoiceItems.rate,
                amount: saleInvoiceItems.amount,
                discountPercent: saleInvoiceItems.discountPercent,
                discountAmount: saleInvoiceItems.discountAmount,
                purchaseRate: saleInvoiceItems.purchaseRate,
                purchaseAmount: saleInvoiceItems.purchaseAmount,
                gstRate: saleInvoiceItems.gstRate,
                gstAmount: saleInvoiceItems.gstAmount,
                totalAmount: saleInvoiceItems.totalAmount,
                createdAt: saleInvoiceItems.createdAt,
                updatedAt: saleInvoiceItems.updatedAt,
                purchaseOrderId: purchaseOrders.id,
                poNumber: purchaseOrders.poNumber,
            })
            .from(saleInvoiceItems)
            .leftJoin(purchaseOrderProducts, eq(purchaseOrderProducts.id, saleInvoiceItems.purchaseOrderProductId))
            .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderProducts.purchaseOrderId))
            .where(eq(saleInvoiceItems.saleInvoiceId, id))
            .orderBy(saleInvoiceItems.srNo);

        const referencedPoIds = [
            ...new Set(
                items
                    .map((item) => item.purchaseOrderId)
                    .filter((poId): poId is number => poId != null),
            ),
        ];
        const invoiceRows = referencedPoIds.length
            ? await this.db
                  .select({
                      id: purchaseInvoices.id,
                      purchaseOrderId: purchaseInvoices.purchaseOrderId,
                      invoiceNo: purchaseInvoices.invoiceNo,
                      invoiceFile: purchaseInvoices.invoiceFile,
                  })
                  .from(purchaseInvoices)
                  .where(inArray(purchaseInvoices.purchaseOrderId, referencedPoIds))
                  .orderBy(desc(purchaseInvoices.createdAt))
            : [];
        const invoicesByPoId = new Map<number, Array<{ id: number; invoiceNo: string | null; invoiceFile: string | null }>>();
        for (const invoice of invoiceRows) {
            if (invoice.purchaseOrderId == null) continue;
            const list = invoicesByPoId.get(invoice.purchaseOrderId) ?? [];
            list.push({
                id: invoice.id,
                invoiceNo: invoice.invoiceNo,
                invoiceFile: invoice.invoiceFile,
            });
            invoicesByPoId.set(invoice.purchaseOrderId, list);
        }
        const itemsWithInvoices = items.map((item) => ({
            ...item,
            purchaseInvoices: item.purchaseOrderId != null ? invoicesByPoId.get(item.purchaseOrderId) ?? [] : [],
        }));

        const [projectRow] = await this.db
            .select({
                id: projects.id,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                tenderId: projects.tenderId,
                woBasicDetailId: projects.woBasicDetailId,
                poNo: projects.poNo,
                poDate: projects.poDate,
            })
            .from(projects)
            .where(eq(projects.id, row.projectId))
            .limit(1);

        const [woBasicRow] = projectRow?.woBasicDetailId
            ? await this.db
                  .select({
                      id: woBasicDetails.id,
                      woNumber: woBasicDetails.woNumber,
                      woDate: woBasicDetails.woDate,
                      projectCode: woBasicDetails.projectCode,
                      woValuePreGst: woBasicDetails.woValuePreGst,
                      woValueGstAmt: woBasicDetails.woValueGstAmt,
                      orderNature: woBasicDetails.orderNature,
                      poReceivedStatus: woBasicDetails.poReceivedStatus,
                      currentStage: woBasicDetails.currentStage,
                      woDraft: woBasicDetails.woDraft,
                  })
                  .from(woBasicDetails)
                  .where(eq(woBasicDetails.id, projectRow.woBasicDetailId))
                  .limit(1)
            : projectRow?.tenderId
              ? await this.db
                    .select({
                        id: woBasicDetails.id,
                        woNumber: woBasicDetails.woNumber,
                        woDate: woBasicDetails.woDate,
                        projectCode: woBasicDetails.projectCode,
                        woValuePreGst: woBasicDetails.woValuePreGst,
                        woValueGstAmt: woBasicDetails.woValueGstAmt,
                        orderNature: woBasicDetails.orderNature,
                        poReceivedStatus: woBasicDetails.poReceivedStatus,
                        currentStage: woBasicDetails.currentStage,
                        woDraft: woBasicDetails.woDraft,
                    })
                    .from(woBasicDetails)
                    .where(eq(woBasicDetails.tenderId, projectRow.tenderId))
                    .limit(1)
              : [];

        const projectDetails = projectRow
            ? {
                  id: projectRow.id,
                  projectName: projectRow.projectName,
                  projectCode: projectRow.projectCode ?? woBasicRow?.projectCode ?? null,
                  poNo: projectRow.poNo,
                  poDate: projectRow.poDate,
              }
            : null;
        const workOrderDetails = woBasicRow
            ? {
                  woBasicDetailId: woBasicRow.id,
                  woNumber: woBasicRow.woNumber,
                  woDate: woBasicRow.woDate,
                  projectCode: woBasicRow.projectCode,
                  woValuePreGst: woBasicRow.woValuePreGst,
                  woValueGstAmt: woBasicRow.woValueGstAmt,
                  orderNature: woBasicRow.orderNature,
                  poReceivedStatus: woBasicRow.poReceivedStatus,
                  currentStage: woBasicRow.currentStage,
                  woDraftFiles: parseStoredFileList(woBasicRow.woDraft),
              }
            : null;

        const creatorTeamId =
            raiserRow?.primaryTeamId != null ? Number(raiserRow.primaryTeamId) : raiserRow?.team != null ? Number(raiserRow.team) : row.team;

        return {
            ...row,
            approvedByName: approvedByNameRow?.name ?? null,
            canTlApprove: actor
                ? evaluateStage1Approval(
                      { id: actor.id, roleId: actor.roleId, roleName: actor.role, teamId: actor.teamId },
                      { raisedById: row.raisedBy, raiserRoleId: raiserRow?.roleId ?? null, creatorTeamId }
                  ).allowed
                : undefined,
            projectDetails,
            workOrderDetails,
            items: itemsWithInvoices,
        };
    }
}
