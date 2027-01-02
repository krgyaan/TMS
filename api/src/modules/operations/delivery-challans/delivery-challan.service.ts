import { ForbiddenException, Inject, Injectable, InternalServerErrorException, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, eq, desc, inArray, isNull, ne, or, sql, getTableColumns } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";
import { projects } from "@/db/schemas/master/projects.schema";
import { transporters } from "@/db/schemas/master/transporters.schema";
import { users } from "@/db/schemas/auth/users.schema";
import { woBasicDetails, woDetails, woBillingBoq, woBuybackBoq, woBillingAddresses, woShippingAddresses } from "@/db/schemas/operations/work-order.schema";
import { deliveryChallans, deliveryChallanItems, deliveryChallanNumberCounters } from "@/db/schemas/operations/delivery-challans.schema";
import { sandboxEwayBills } from "@/db/schemas/integrations/sandbox.schema";
import { hoInOut, hoItem } from "@/db/schemas/shared/ho-item.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";
import { PdfGeneratorService } from "@/modules/pdf/pdf-generator.service";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import type { CreateDeliveryChallanDto } from "./dto/create-delivery-challan.dto";
import { DELIVERY_CHALLAN_TABS, type DeliveryChallanTab } from "./dto/delivery-challan-query.dto";
import {
    formatPendingDeliveryChallanNumber,
    formatDeliveryChallanNumber,
    getDeliveryChallanFinancialYear,
} from "./delivery-challan-number.util";
import { evaluateStage1Approval } from "@/modules/operations/purchase-orders/stage1-approval.policy";
import { OperationNotificationService, type SubmitTlApprovalDto } from "@/modules/operations/operation-notification.service";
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

const DC_PRIVATE_PDF_DIR = join(process.cwd(), "private-storage", "delivery-challans");

const resolveDeliveryChallanPdfPath = (storedPath: string): string =>
    storedPath.startsWith("operations/dc/")
        ? join(process.cwd(), "uploads", storedPath)
        : join(DC_PRIVATE_PDF_DIR, storedPath);

const DELIVERY_CHALLAN_STATUS_TRANSITIONS: Record<string, string[]> = {
    draft: ["created"],
    created: ["cancelled"],
    cancelled: [],
    changes_requested: ["tl_pending"],
};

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
    return trimmed
        .split(",")
        .map(entry => entry.trim())
        .filter(Boolean);
};

export interface DeliveryChallanPdfSourceItem {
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

export interface AggregatedDeliveryChallanPdfItem extends DeliveryChallanPdfSourceItem {
    boqItemName: string;
    poDescriptions: string[];
}

export const buildDeliveryChallanPdfItems = (items: DeliveryChallanPdfSourceItem[], isInterstate: boolean) =>
    items.map((item, index) => {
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
export const aggregateDeliveryChallanItemsByBoq = (
    items: Array<DeliveryChallanPdfSourceItem & { lineItemSrNo: number | null; purchaseOrderProductId: number | null }>,
    boqBySrNo: Map<
        number,
        { itemDescription: string | null; itemCode?: string | null; quantity: string | number | null; rate: string | number | null; gstRate: string | number | null }
    >,
    poDescriptionById: Map<number, string | null>,
    poItemCodeById: Map<number, string | null> = new Map()
): AggregatedDeliveryChallanPdfItem[] => {
    const grouped = new Map<number, AggregatedDeliveryChallanPdfItem>();
    const order: number[] = [];
    const singleRows: AggregatedDeliveryChallanPdfItem[] = [];

    for (const item of items) {
        const srNo = item.lineItemSrNo ?? item.srNo ?? null;
        const boq = srNo != null ? boqBySrNo.get(srNo) : undefined;
        const poDescription = (item.purchaseOrderProductId != null ? poDescriptionById.get(item.purchaseOrderProductId) : null) || item.itemDescription || "";
        const poItemCode = item.purchaseOrderProductId != null ? (poItemCodeById.get(item.purchaseOrderProductId) ?? null) : null;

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
        const rate = Number(boq.rate ?? item.rate ?? 0);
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

    return [...order.map(srNo => grouped.get(srNo)!), ...singleRows].map(row => ({
        ...row,
        totalAmount: Number(row.amount) - Number(row.discountAmount) + Number(row.gstAmount),
    }));
};

export interface DeliveryChallanItemInput {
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

export interface ResolvedDeliveryChallanItem extends DeliveryChallanItemInput {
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
export const resolveDeliveryChallanItems = (
    items: DeliveryChallanItemInput[],
    boqBySrNo: Map<number, BoqPricingRow>,
    poProductMap: Map<number, PoProductPricingRow>
): ResolvedDeliveryChallanItem[] => {
    const groups = new Map<number, DeliveryChallanItemInput[]>();
    const order: number[] = [];
    for (const item of items) {
        const key = item.lineItemSrNo;
        if (!groups.has(key)) {
            groups.set(key, []);
            order.push(key);
        }
        groups.get(key)!.push(item);
    }

    const resolved: ResolvedDeliveryChallanItem[] = [];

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

        group.forEach(item => {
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
            const grossAmount = roundCurrency(item.qty * boqRate);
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
                rate: boqRate,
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

export const buildDeliveryChallanHsnSummary = (
    items: ReturnType<typeof buildDeliveryChallanPdfItems>
): Array<{ hsn_sac: string; rate: number; taxable_value: number; igst_amount: number; cgst_amount: number; sgst_amount: number; tax_amount: number }> => {
    const groups = new Map<string, { hsn_sac: string; rate: number; taxable_value: number; igst_amount: number; cgst_amount: number; sgst_amount: number; tax_amount: number }>();
    for (const item of items) {
        const hsnSac = item.hsn_sac?.trim() || "—";
        const key = `${hsnSac}\u0000${item.gst_rate}`;
        const group = groups.get(key) ?? {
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
        groups.set(key, group);
    }
    return [...groups.values()]
        .map(row => ({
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

export const computeDeliveryChallanPdfHash = (data: Record<string, unknown>): string =>
    createHash("sha256")
        .update(JSON.stringify({ templateRevision: 4, data }))
        .digest("hex");

@Injectable()
export class DeliveryChallanService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        private readonly pdfGenerator: PdfGeneratorService,
        private readonly notifications?: OperationNotificationService
    ) {}

    private async assertProjectAccess(projectId: number, actor?: ValidatedUser): Promise<void> {
        if (!actor || actor.dataScope === "all") return;
        const [project] = await this.db
            .select({ tenderId: projects.tenderId, woBasicDetailId: projects.woBasicDetailId })
            .from(projects)
            .where(eq(projects.id, projectId))
            .limit(1);
        if (!project) throw new NotFoundException("Project not found");
        const [basic] = project.woBasicDetailId
            ? await this.db
                  .select({ team: woBasicDetails.team, createdBy: woBasicDetails.createdBy })
                  .from(woBasicDetails)
                  .where(eq(woBasicDetails.id, project.woBasicDetailId))
                  .limit(1)
            : project.tenderId
              ? await this.db
                    .select({ team: woBasicDetails.team, createdBy: woBasicDetails.createdBy })
                    .from(woBasicDetails)
                    .where(eq(woBasicDetails.tenderId, project.tenderId))
                    .limit(1)
              : [];
        if (!basic) throw new ForbiddenException("You do not have access to this project");
        if (actor.dataScope === "team" && actor.teamId != null && basic.team != null && Number(basic.team) === Number(actor.teamId)) return;
        if (basic.createdBy != null && Number(basic.createdBy) === Number(actor.id)) return;
        throw new ForbiddenException("You do not have access to this project");
    }

    async getWoBillingData(projectId: number, actor?: ValidatedUser) {
        await this.assertProjectAccess(projectId, actor);
        const [project] = await this.db.select({ tenderId: projects.tenderId, woBasicDetailId: projects.woBasicDetailId }).from(projects).where(eq(projects.id, projectId));
        if (!project) throw new NotFoundException("Project not found");

        const [basicDetail] = project.woBasicDetailId
            ? await this.db.select({ id: woBasicDetails.id }).from(woBasicDetails).where(eq(woBasicDetails.id, project.woBasicDetailId)).limit(1)
            : project.tenderId
              ? await this.db.select({ id: woBasicDetails.id }).from(woBasicDetails).where(eq(woBasicDetails.tenderId, project.tenderId))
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
            [basicDetail] = await this.db.select({ id: woBasicDetails.id }).from(woBasicDetails).where(eq(woBasicDetails.id, project.woBasicDetailId)).limit(1);
        }
        if (!basicDetail && project.tenderId) {
            [basicDetail] = await this.db.select({ id: woBasicDetails.id }).from(woBasicDetails).where(eq(woBasicDetails.tenderId, project.tenderId)).limit(1);
        }
        if (!basicDetail) return null;

        const [woDetail] = await this.db.select({ id: woDetails.id }).from(woDetails).where(eq(woDetails.woBasicDetailId, basicDetail.id)).limit(1);
        return woDetail?.id ?? null;
    }

    async getItemCodeReadiness(projectId: number, actor?: ValidatedUser) {
        await this.assertProjectAccess(projectId, actor);
        const woDetailId = await this.getProjectWoDetailId(projectId);
        let woBasicDetailId: number | null = null;
        let woDraft: string[] = [];

        if (woDetailId) {
            const [woDetail] = await this.db.select({ woBasicDetailId: woDetails.woBasicDetailId }).from(woDetails).where(eq(woDetails.id, woDetailId)).limit(1);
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
                        SELECT SUM(sii.quantity::numeric) FROM delivery_challan_items sii
                        JOIN delivery_challans si ON si.id = sii.delivery_challan_id
                        WHERE sii.purchase_order_product_id = ${purchaseOrderProducts.id}
                          AND si.status IN ('tl_pending', 'accounts_pending', 'changes_requested', 'approved', 'e_invoiced', 'payment_received', 'completed', 'cancelled')
                    ), 0)
                    -
                    COALESCE((
                        SELECT SUM(sii.quantity::numeric) FROM delivery_challan_items sii
                        JOIN delivery_challans si ON si.id = sii.delivery_challan_id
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
            .map(row => {
                const qty = Number(row.qty ?? 0);
                const invoicedQty = Number(row.invoicedQty ?? 0);
                return {
                    ...row,
                    qty,
                    invoicedQty,
                    remainingQty: Math.min(qty, Math.max(0, qty - invoicedQty)),
                };
            })
            .filter(row => row.remainingQty > 0);

        const missingBoqItems = boqRows.filter(row => row.inventoryItemId == null || !row.itemCode?.trim() || !row.hsnSac?.trim() || !row.unit?.trim());
        const missingPoItems = poItems.filter(row => !row.itemCode?.trim() || !row.hsnSac?.trim());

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
        }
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
                [...boqMappings.map(row => row.inventoryItemId), ...poMappings.map(row => Number(row.inventoryItemId))].filter(
                    (id): id is number => typeof id === "number" && Number.isFinite(id)
                )
            ),
        ];
        const inventoryRows =
            inventoryItemIds.length > 0
                ? await this.db
                      .select({ id: inventoryItems.id, itemCode: inventoryItems.itemCode, hsnCode: inventoryItems.hsnCode, unit: inventoryItems.unit })
                      .from(inventoryItems)
                      .where(and(inArray(inventoryItems.id, inventoryItemIds), eq(inventoryItems.isActive, true)))
                : [];
        const inventoryById = new Map(inventoryRows.map(row => [row.id, row]));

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
            const ids = boqMappings.map(row => Number(row.id));
            const matching = await this.db
                .select({ id: woBillingBoq.id })
                .from(woBillingBoq)
                .where(and(eq(woBillingBoq.woDetailId, woDetailId), inArray(woBillingBoq.id, ids)));
            if (matching.length !== new Set(ids).size) {
                throw new BadRequestException("One or more BOQ items do not belong to this project");
            }
        }

        if (poMappings.length > 0) {
            const ids = poMappings.map(row => Number(row.id));
            const matching = await this.db
                .select({ id: purchaseOrderProducts.id })
                .from(purchaseOrderProducts)
                .innerJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderProducts.purchaseOrderId))
                .where(and(eq(purchaseOrders.projectId, projectId), eq(purchaseOrders.poApproved, true), inArray(purchaseOrderProducts.id, ids)));
            if (matching.length !== new Set(ids).size) {
                throw new BadRequestException("One or more PO items do not belong to an approved PO of this project");
            }
        }

        await this.db.transaction(async tx => {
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
                await tx.update(woBillingBoq).set(updateValues).where(eq(woBillingBoq.id, row.id));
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

    private async allocateInvoiceSequence(executor: any, financialYear: string, counterKey = financialYear): Promise<number> {
        const [row] = await executor
            .insert(deliveryChallanNumberCounters)
            .values({ financialYear: counterKey, lastNumber: 1 })
            .onConflictDoUpdate({
                target: deliveryChallanNumberCounters.financialYear,
                set: {
                    lastNumber: sql`${deliveryChallanNumberCounters.lastNumber} + 1`,
                    updatedAt: new Date(),
                },
            })
            .returning({ lastNumber: deliveryChallanNumberCounters.lastNumber });
        if (!row) throw new InternalServerErrorException("Failed to allocate delivery challan number");
        if (Number(row.lastNumber) > 999999) {
            throw new BadRequestException(`Delivery challan sequence for FY ${financialYear} exceeds the 6-digit limit`);
        }
        return Number(row.lastNumber);
    }

    async generateInvoiceNumber(_projectName?: string): Promise<string> {
        const fyString = getDeliveryChallanFinancialYear(new Date());
        return this.db.transaction(async tx => {
            const seq = await this.allocateInvoiceSequence(tx, fyString);
            return formatDeliveryChallanNumber(fyString, seq);
        });
    }

    private async generatePendingInvoiceNumber(invoiceDate?: string | null): Promise<string> {
        const fyString = getDeliveryChallanFinancialYear(invoiceDate || new Date());
        return this.db.transaction(async tx => {
            const seq = await this.allocateInvoiceSequence(tx, fyString, `${fyString}:pending`);
            return formatPendingDeliveryChallanNumber(fyString, seq);
        });
    }

    async create(body: CreateDeliveryChallanDto, userId: number, actor?: ValidatedUser) {
        const projectId = body.projectId;
        await this.assertProjectAccess(projectId, actor);

        const [project] = await this.db.select({ projectName: projects.projectName, tenderId: projects.tenderId }).from(projects).where(eq(projects.id, projectId));
        if (!project) throw new NotFoundException("Project not found");

        const tenderId = project.tenderId;
        let teamId: number | null = null;
        if (tenderId) {
            const [woBasic] = await this.db.select({ team: woBasicDetails.team }).from(woBasicDetails).where(eq(woBasicDetails.tenderId, tenderId)).limit(1);
            teamId = woBasic?.team ?? null;
        }

        // Validate BOQ line-item sr nos and snapshot BOQ pricing for this project's WO billing BOQ
        const boqBySrNo = new Map<
            number,
            {
                itemDescription: string | null;
                itemCode: string | null;
                quantity: string | null;
                rate: string | null;
                gstRate: string | null;
                hsnSac: string | null;
                unit: string | null;
                inventoryItemId: number | null;
            }
        >();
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
            boqRows.forEach(row => boqBySrNo.set(row.srNo, row));
            // An empty billing BOQ means there is nothing to map against (free-form
            // line items, srNo 0 from the no-BOQ fallback in the create form) — skip.
            if (boqBySrNo.size > 0) {
                for (const item of body.items) {
                    if (!boqBySrNo.has(item.lineItemSrNo)) {
                        throw new BadRequestException(`Line item ${item.lineItemSrNo} does not exist in the WO Billing BOQ for this project`);
                    }
                }
            }
        }

        const inventoryIds = body.items.map(i => (i.inventoryId != null ? Number(i.inventoryId) : null)).filter((id): id is number => id != null);
        const inventoryById = await this.loadHoStockMap(inventoryIds, this.db);

        const seenSourceKeys = new Set<string>();
        for (const item of body.items) {
            const sourceKey = item.inventoryId != null ? `inventory:${Number(item.inventoryId)}` : `po:${Number(item.purchaseOrderProductId)}`;
            if (seenSourceKeys.has(sourceKey)) {
                throw new BadRequestException("The same inventory or PO item is mapped more than once - combine quantities into a single row");
            }
            seenSourceKeys.add(sourceKey);
        }

        const enrichedItems = body.items.map(item => {
            const conversionFactor = Number(item.conversionFactor ?? 1);
            if (!Number.isFinite(conversionFactor) || conversionFactor <= 0) {
                throw new BadRequestException("Conversion factor must be greater than zero");
            }
            const computedInventoryQuantity = Number(item.qty) * conversionFactor;
            if (!Number.isFinite(computedInventoryQuantity) || computedInventoryQuantity <= 0) {
                throw new BadRequestException("Inventory issue quantity must be greater than zero");
            }
            if (
                item.inventoryQuantity != null &&
                Math.abs(Number(item.inventoryQuantity) - computedInventoryQuantity) > 0.0001
            ) {
                throw new BadRequestException("Inventory quantity must equal quantity multiplied by conversion factor");
            }
            if (item.inventoryId == null) {
                return {
                    ...item,
                    inventoryId: null,
                    inventoryQuantity: computedInventoryQuantity,
                    inventoryUnit: item.inventoryUnit || item.unit || null,
                    conversionFactor,
                    purchaseRate: undefined,
                };
            }
            const stock = inventoryById.get(Number(item.inventoryId));
            if (!stock || Number(stock.projectId) !== Number(projectId)) {
                throw new BadRequestException(`Inventory item "${item.itemDescription || item.inventoryId}" does not belong to this project`);
            }
            if (
                item.purchaseOrderProductId != null &&
                stock.sourcePoProductId != null &&
                Number(item.purchaseOrderProductId) !== Number(stock.sourcePoProductId)
            ) {
                throw new BadRequestException("Purchase order reference must match the selected inventory item");
            }
            const inventoryQuantity = computedInventoryQuantity;
            const available = Number(stock.remainingQty) - Number(stock.reservedQty);
            if (inventoryQuantity > available + 0.0001) {
                throw new BadRequestException(`Insufficient stock for "${stock.itemName}" — available ${available} ${stock.unit || ""}, requested ${inventoryQuantity}`);
            }
            return {
                ...item,
                purchaseOrderProductId: stock.sourcePoProductId ?? null,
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

        const linkedIds = enrichedItems.filter(i => i.purchaseOrderProductId != null).map(i => Number(i.purchaseOrderProductId));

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

            poProducts.forEach(p => poProductMap.set(p.id, p));

            for (const item of enrichedItems) {
                if (item.purchaseOrderProductId == null) continue;
                const prod = poProductMap.get(Number(item.purchaseOrderProductId));
                const valid = prod && Number(prod.projectId) === Number(projectId) && prod.poApproved === true;
                if (item.inventoryId != null) {
                    if (!valid) item.purchaseOrderProductId = null;
                    continue;
                }
                if (!valid) {
                    throw new BadRequestException(`Item "${item.itemDescription || "unknown"}" is not linked to an approved PO of this project`);
                }
            }
        }

        // Item code, HSN/SAC and unit are validated only against the WO Billing
        // BOQ. Missing PO item details are surfaced as non-blocking warnings in
        // getItemCodeReadiness(), not as create-time errors.
        if (boqBySrNo.size > 0) {
            const checkedSrNos = new Set<number>();
            for (const item of enrichedItems) {
                if (checkedSrNos.has(item.lineItemSrNo)) continue;
                checkedSrNos.add(item.lineItemSrNo);
                const boqRow = boqBySrNo.get(item.lineItemSrNo);
                if (!boqRow) continue;
                const label = boqRow.itemDescription || item.itemDescription || "unknown";
                if (boqRow.inventoryItemId == null) {
                    throw new BadRequestException(`WO BOQ item "${label}" is not linked to an Item Master item`);
                }
                if (!boqRow.itemCode?.trim()) {
                    throw new BadRequestException(`WO BOQ item "${label}" does not have an item code selected`);
                }
                if (!boqRow.hsnSac?.trim()) {
                    throw new BadRequestException(`WO BOQ item "${label}" does not have an HSN/SAC selected`);
                }
                if (!boqRow.unit?.trim()) {
                    throw new BadRequestException(`WO BOQ item "${label}" does not have a unit selected`);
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
        const resolvedItems = resolveDeliveryChallanItems(
            enrichedItems.map(item => ({
                ...item,
                qty: Number(item.qty),
                rate: Number(item.rate),
                gstRate: Number(item.gstRate),
                discountPercent: Number(item.discountPercent ?? 0),
            })),
            boqBySrNo,
            poProductMap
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
        const fyString = getDeliveryChallanFinancialYear(new Date());

        const si = await this.db.transaction(async tx => {
            const invoiceNumber = formatDeliveryChallanNumber(fyString, await this.allocateInvoiceSequence(tx, fyString));
            const [createdSi] = await tx
                .insert(deliveryChallans)
                .values({
                    projectId,
                    tenderId: project.tenderId,
                    woDetailId: body.woDetailId,
                    invoiceNumber,
                    invoiceDate: body.invoiceDate,
                    purpose: body.purpose || "sale_on_approval",
                    purposeRemarks: body.purposeRemarks || null,
                    ewayBillNo: body.ewayBillNo || null,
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
                    totalPreGst: totalPreGst.toString(),
                    totalGst: totalGst.toString(),
                    freight: freight.toString(),
                    otherCharges: otherCharges.toString(),
                    roundOff: roundOff.toString(),
                    grandTotal: grandTotal.toString(),
                    status: "tl_pending",
                    raisedBy: userId,
                    team: teamId,
                    remarks: body.remarks || null,
                })
                .returning();

            for (const item of resolvedItems) {
                if (item.inventoryId != null && item.inventoryQuantity != null) {
                    await this.reserveHoStockInTx(tx, item.inventoryId, projectId, Number(item.inventoryQuantity), item.itemDescription || "");
                }

                await tx.insert(deliveryChallanItems).values({
                    deliveryChallanId: createdSi.id,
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

        this.logger.info(`Delivery challan created: ${si.invoiceNumber}`);

        this.notifications
            ?.notifyDcCreated({
                deliveryChallanId: si.id,
                challanNumber: si.invoiceNumber ?? "",
                buyerName: body.billingCustomerName || null,
                grandTotal: grandTotal.toFixed(2),
                projectName: project.projectName ?? null,
                teamId,
                createdBy: userId,
            })
            .catch(err => this.logger.warn(`Delivery challan created notification failed: ${err}`));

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

    async addWoAddress(type: string, body: { woDetailId: number; customerName: string; address: string; gst: string }, userId: number) {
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

        const [woDetail] = await this.db.select({ id: woDetails.id }).from(woDetails).where(eq(woDetails.id, woDetailId));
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

        const [si] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id)).limit(1);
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
        const vendorRecipients = tlStatus === 1 && body?.vendorSend !== undefined ? parseVendorSendInput(body.vendorSend) : null;

        const updated = await this.db.transaction(async tx => {
            const [locked] = await tx.select().from(deliveryChallans).where(eq(deliveryChallans.id, id)).for("update");
            if (!locked) throw new NotFoundException("Delivery challan not found");
            const lockedEditable =
                locked.status === "tl_pending" ||
                locked.status === "changes_requested" ||
                (locked.status === "rejected" && locked.tlStatus === 2);
            if (!lockedEditable) {
                throw new BadRequestException(`Cannot change TL approval for a delivery challan in "${locked.status}" status.`);
            }

            if (tlStatus === 1) {
                await this.reacquireDeliveryChallanReservationsInTx(tx, id);
            }

            const [row] = await tx
                .update(deliveryChallans)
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
                                            ...readRecipientStore(locked.vendorSendEmails),
                                            tl: vendorRecipients.emails,
                                        },
                                        vendorSendNumbers: {
                                            ...readRecipientStore(locked.vendorSendNumbers),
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
                    actionLogs: [...(locked.actionLogs ?? []), actionEntry],
                })
                .where(eq(deliveryChallans.id, id))
                .returning();

            if (tlStatus === 2) {
                await this.releaseDeliveryChallanReservationsInTx(tx, id);
            }
            return row;
        });

        const [notifyProject] = si.projectId ? await this.db.select({ projectName: projects.projectName }).from(projects).where(eq(projects.id, si.projectId)).limit(1) : [];

        this.notifications
            ?.notifyDcTlDecision({
                deliveryChallanId: id,
                challanNumber: si.invoiceNumber ?? `DC #${id}`,
                buyerName: si.billingCustomerName ?? null,
                grandTotal: Number(si.grandTotal ?? 0).toFixed(2),
                projectName: notifyProject?.projectName ?? null,
                tlStatus: tlStatus,
                tlComment: comment,
                ...(rejectionFields.length > 0 ? { rejectionFields } : {}),
                ...(editFields.length > 0 ? { editFields } : {}),
                actedBy: user.id,
                createdBy: si.raisedBy ?? null,
                teamId: creatorTeamId,
            })
            .catch(err => this.logger.warn(`Delivery challan TL decision notification failed: ${err}`));

        this.logger.info(`Delivery challan #${id} TL decision ${tlStatus} by user #${user.id}`);
        return updated;
    }

    async setAccountsApproval(id: number, body: { approve: boolean; remark?: string; vendorAdditions?: VendorRecipientAdditions }, user?: ValidatedUser) {
        if (!user) {
            throw new ForbiddenException("Authentication is required to approve or reject a Delivery Challan.");
        }

        const result = await this.db.transaction(async tx => {
            const [si] = await tx.select().from(deliveryChallans).where(eq(deliveryChallans.id, id)).for("update");
            if (!si) throw new NotFoundException("Delivery challan not found");

            if (si.tlStatus !== 1) {
                throw new BadRequestException("Stage 1 TL approval is required before Accounts can approve this delivery challan.");
            }
            if (si.status !== "accounts_pending") {
                throw new BadRequestException(`Delivery challan must be pending Accounts approval (current status: ${si.status}).`);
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

                const [updated] = await tx
                    .update(deliveryChallans)
                    .set({
                        status: "rejected",
                        accountsApprovalRemark: remark,
                        changesRemark: remark,
                        vendorSendEmails: clearAccountAdditions(readRecipientStore(si.vendorSendEmails)),
                        vendorSendNumbers: clearAccountAdditions(readRecipientStore(si.vendorSendNumbers)),
                        updatedAt: new Date(),
                        actionLogs: [...(si.actionLogs ?? []), actionEntry],
                    })
                    .where(eq(deliveryChallans.id, id))
                    .returning();

                await this.releaseDeliveryChallanReservationsInTx(tx, id);
                return { updated, rejected: true as const };
            }

            const additions = normalizeVendorAdditions(body?.vendorAdditions);
            if ((additions.emails.length > 0 || additions.numbers.length > 0) && si.vendorCopySentAt != null) {
                throw new BadRequestException("Recipients are locked once the Delivery Challan copy has been sent");
            }
            const emailStore = mergeAccountEmails(readRecipientStore(si.vendorSendEmails), additions.emails);
            const numberStore = mergeAccountNumbers(readRecipientStore(si.vendorSendNumbers), additions.numbers);

            await this.assertInvoiceQuantitiesAvailable(id, tx);

            const now = new Date();
            const actionEntry = {
                action: "status_changed_to_draft",
                data: { approvedBy: user.id, remark: remark || null },
                updatedBy: user.id,
                updatedAt: now.toISOString(),
            };

            const [updated] = await tx
                .update(deliveryChallans)
                .set({
                    status: "draft",
                    approvedBy: user.id,
                    approvedAt: now,
                    accountsApprovalRemark: remark || null,
                    vendorSendEmails: emailStore,
                    vendorSendNumbers: numberStore,
                    updatedAt: now,
                    actionLogs: [...(si.actionLogs ?? []), actionEntry],
                })
                .where(eq(deliveryChallans.id, id))
                .returning();

            await this.issueDeliveryChallanInventoryInTx(tx, id, user.id);
            return { updated, rejected: false as const };
        });

        if (result.rejected) {
            this.notifications
                ?.notifyDcRejected({
                    deliveryChallanId: id,
                    challanNumber: result.updated.invoiceNumber ?? `DC #${id}`,
                    buyerName: result.updated.billingCustomerName ?? null,
                    grandTotal: Number(result.updated.grandTotal ?? 0).toFixed(2),
                    remark: result.updated.accountsApprovalRemark ?? "",
                    rejectedBy: user.id,
                })
                .catch(err => this.logger.warn(`Delivery challan Accounts rejection notification failed: ${err}`));
            this.logger.info(`Delivery challan #${id} rejected by Accounts user #${user.id}`);
            return result.updated;
        }

        this.notifications
            ?.notifyDcApproved({
                deliveryChallanId: id,
                challanNumber: result.updated.invoiceNumber ?? `DC #${id}`,
                buyerName: result.updated.billingCustomerName ?? null,
                grandTotal: Number(result.updated.grandTotal ?? 0).toFixed(2),
                approvedBy: user.id,
            })
            .catch(err => this.logger.warn(`Delivery challan Accounts approval notification failed: ${err}`));

        this.logger.info(`Delivery challan #${id} approved by Accounts user #${user.id}`);
        return result.updated;
    }

    private async assertInvoiceQuantitiesAvailable(id: number, executor: any = this.db): Promise<void> {
        const items = await executor.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));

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

        const stockMap = await this.loadHoStockMap([...qtyByInventory.keys()], executor);
        for (const [inventoryId, { qty: requestedQty, label }] of qtyByInventory) {
            const stock = stockMap.get(inventoryId);
            if (!stock) continue;
            const remaining = Number(stock.remainingQty);
            if (requestedQty > remaining + 0.0001) {
                throw new BadRequestException(`Cannot approve invoice: "${label}" quantity ${requestedQty} exceeds remaining inventory ${Math.max(0, remaining)}`);
            }
        }

        for (const [productId, { qty: requestedQty, label }] of qtyByProduct) {
            const [prod] = await executor.select({ qty: purchaseOrderProducts.qty }).from(purchaseOrderProducts).where(eq(purchaseOrderProducts.id, productId));
            if (!prod) continue;

            const invoicedQty = await this.getInvoicedQtyForProduct(productId, id, executor);
            const remaining = Number(prod.qty) - invoicedQty;
            if (requestedQty > remaining) {
                throw new BadRequestException(`Cannot approve invoice: "${label}" quantity ${requestedQty} exceeds remaining PO quantity ${Math.max(0, remaining)}`);
            }
        }
    }

    private async loadHoStockMap(ids: number[], executor: any = this.db): Promise<Map<number, any>> {
        const uniqueIds = [...new Set(ids)].filter(id => Number.isFinite(id) && id > 0);
        const result = new Map<number, any>();
        if (uniqueIds.length === 0) return result;

        const qtyAgg = executor
            .select({
                hoItemId: hoInOut.hoItemId,
                qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)`.as("qty"),
                latestUnit: sql<string | null>`(ARRAY_AGG(${hoInOut.unit} ORDER BY ${hoInOut.createdAt} DESC, ${hoInOut.id} DESC) FILTER (WHERE ${hoInOut.unit} IS NOT NULL AND BTRIM(${hoInOut.unit}) <> ''))[1]`.as("latest_unit"),
                latestHsn: sql<string | null>`(ARRAY_AGG(${hoInOut.hsnSac} ORDER BY ${hoInOut.createdAt} DESC, ${hoInOut.id} DESC) FILTER (WHERE ${hoInOut.hsnSac} IS NOT NULL AND BTRIM(${hoInOut.hsnSac}) <> ''))[1]`.as("latest_hsn"),
            })
            .from(hoInOut)
            .where(inArray(hoInOut.hoItemId, uniqueIds))
            .groupBy(hoInOut.hoItemId)
            .as("dc_ho_qty_agg");

        const rows = await executor
            .select({
                id: hoItem.id,
                projectId: hoItem.projectId,
                price: hoItem.price,
                reservedQty: hoItem.reservedQty,
                dispatchedQty: hoItem.dispatchedQty,
                itemDescription: hoItem.itemDescription,
                legacyItemName: hoItem.legacyItemName,
                legacyHsn: hoItem.legacyHsn,
                itemCode: inventoryItems.itemCode,
                itemName: inventoryItems.itemName,
                masterUnit: inventoryItems.unit,
                masterHsn: inventoryItems.hsnCode,
                remainingQty: sql<string>`COALESCE(${qtyAgg.qty}, 0)`,
                latestUnit: qtyAgg.latestUnit,
                latestHsn: qtyAgg.latestHsn,
            })
            .from(hoItem)
            .leftJoin(inventoryItems, eq(inventoryItems.id, hoItem.itemCode))
            .leftJoin(qtyAgg, eq(qtyAgg.hoItemId, hoItem.id))
            .where(inArray(hoItem.id, uniqueIds));

        for (const r of rows) {
            result.set(Number(r.id), {
                id: Number(r.id),
                projectId: r.projectId == null ? null : Number(r.projectId),
                price: r.price,
                remainingQty: r.remainingQty,
                reservedQty: r.reservedQty,
                dispatchedQty: r.dispatchedQty,
                itemCode: r.itemCode ?? null,
                itemName: r.itemName?.trim() || r.legacyItemName?.trim() || r.itemDescription,
                hsn: r.legacyHsn?.trim() || r.latestHsn?.trim() || r.masterHsn || null,
                unit: r.latestUnit?.trim() || r.masterUnit || null,
            });
        }
        return result;
    }

    private async reserveHoStockInTx(tx: any, hoItemId: number, projectId: number | null, reserveQty: number, label: string): Promise<void> {
        const [locked] = await tx
            .select({ id: hoItem.id, projectId: hoItem.projectId, reservedQty: hoItem.reservedQty })
            .from(hoItem)
            .where(eq(hoItem.id, hoItemId))
            .for("update");
        if (!locked || (projectId != null && Number(locked.projectId) !== projectId)) {
            throw new BadRequestException(`Insufficient available stock for "${label}"`);
        }
        const [bal] = await tx
            .select({ qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)` })
            .from(hoInOut)
            .where(eq(hoInOut.hoItemId, hoItemId));
        const remainingUnits = Math.round(Number(bal?.qty ?? 0) * 100);
        const reservedUnits = Math.round(Number(locked.reservedQty ?? 0) * 100);
        const reqUnits = Math.round(reserveQty * 100);
        if (remainingUnits - reservedUnits < reqUnits) {
            throw new BadRequestException(`Insufficient available stock for "${label}"`);
        }
        await tx
            .update(hoItem)
            .set({ reservedQty: ((reservedUnits + reqUnits) / 100).toFixed(2), updatedAt: new Date() })
            .where(eq(hoItem.id, hoItemId));
    }

    private async issueDeliveryChallanInventoryInTx(tx: any, id: number, userId: number): Promise<void> {
        const items = await tx.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));
        const inventoryItemsToIssue = items.filter(item => item.inventoryId != null && Number(item.inventoryQuantity ?? 0) > 0);
        if (inventoryItemsToIssue.length === 0) return;

        for (const item of inventoryItemsToIssue) {
            const marker = `dc_dispatch:${id}:${item.id}`;
            const alreadyIssued = await tx
                .select({ id: hoInOut.id })
                .from(hoInOut)
                .where(eq(hoInOut.remark, marker))
                .limit(1);
            if (alreadyIssued.length > 0) {
                if (item.reservationActive) {
                    await tx.update(deliveryChallanItems).set({ reservationActive: false }).where(eq(deliveryChallanItems.id, item.id));
                }
                continue;
            }

            const hoItemId = Number(item.inventoryId);
            const issueQty = Number(item.inventoryQuantity);
            const issueUnits = Math.round(issueQty * 100);
            const hasReservation = item.reservationActive !== false;

            const [locked] = await tx
                .select({
                    id: hoItem.id,
                    price: hoItem.price,
                    reservedQty: hoItem.reservedQty,
                    dispatchedQty: hoItem.dispatchedQty,
                    legacyHsn: hoItem.legacyHsn,
                })
                .from(hoItem)
                .where(eq(hoItem.id, hoItemId))
                .for("update");
            if (!locked) {
                throw new BadRequestException(`Cannot issue "${item.itemDescription || ""}" — inventory quantity is no longer available`);
            }

            const [bal] = await tx
                .select({ qty: sql<string>`COALESCE(SUM(CASE WHEN ${hoInOut.movementType} = 'IN' THEN ${hoInOut.qty} ELSE -${hoInOut.qty} END), 0)` })
                .from(hoInOut)
                .where(eq(hoInOut.hoItemId, hoItemId));
            const remainingUnits = Math.round(Number(bal?.qty ?? 0) * 100);
            const reservedUnits = Math.round(Number(locked.reservedQty ?? 0) * 100);
            const dispatchedUnits = Math.round(Number(locked.dispatchedQty ?? 0) * 100);
            if (remainingUnits < issueUnits || (hasReservation && reservedUnits < issueUnits)) {
                throw new BadRequestException(`Cannot issue "${item.itemDescription || ""}" — inventory quantity is no longer available`);
            }

            const rate = Number(item.purchaseRate ?? locked.price ?? 0);
            const total = Math.round(issueQty * rate * 100) / 100;

            await tx.insert(hoInOut).values({
                hoItemId,
                movementType: "OUT",
                qty: (issueUnits / 100).toFixed(2),
                price: total.toFixed(2),
                hsnSac: item.hsnSac || locked.legacyHsn || null,
                unit: item.inventoryUnit || item.unit || null,
                rate: rate.toFixed(2),
                gstPercent: "0.00",
                taxableAmount: total.toFixed(2),
                gstAmount: "0.00",
                totalAmount: total.toFixed(2),
                remark: marker,
                createdBy: userId,
            });

            await tx
                .update(hoItem)
                .set({
                    ...(hasReservation ? { reservedQty: Math.max(0, (reservedUnits - issueUnits) / 100).toFixed(2) } : {}),
                    dispatchedQty: ((dispatchedUnits + issueUnits) / 100).toFixed(2),
                    updatedAt: new Date(),
                })
                .where(eq(hoItem.id, hoItemId));

            if (hasReservation) {
                await tx.update(deliveryChallanItems).set({ reservationActive: false }).where(eq(deliveryChallanItems.id, item.id));
            }
        }
    }

    private async releaseDeliveryChallanReservationsInTx(tx: any, id: number): Promise<void> {
        const items = await tx.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));
        const reservedItems = items.filter(
            item => item.reservationActive !== false && item.inventoryId != null && Number(item.inventoryQuantity ?? 0) > 0
        );
        if (reservedItems.length === 0) return;

        const issued = await tx
            .select({ id: hoInOut.id })
            .from(hoInOut)
            .where(sql`${hoInOut.remark} LIKE ${`dc_dispatch:${id}:%`}`)
            .limit(1);
        if (issued.length > 0) {
            await tx.update(deliveryChallanItems).set({ reservationActive: false }).where(eq(deliveryChallanItems.deliveryChallanId, id));
            return;
        }

        for (const item of reservedItems) {
            const hoItemId = Number(item.inventoryId);
            const releaseUnits = Math.round(Number(item.inventoryQuantity) * 100);
            const [locked] = await tx
                .select({ id: hoItem.id, reservedQty: hoItem.reservedQty })
                .from(hoItem)
                .where(eq(hoItem.id, hoItemId))
                .for("update");
            const reservedUnits = Math.round(Number(locked?.reservedQty ?? 0) * 100);
            if (!locked || reservedUnits < releaseUnits) {
                throw new BadRequestException(`Cannot release reservation for "${item.itemDescription || ""}" — reserved stock no longer matches this challan`);
            }
            await tx
                .update(hoItem)
                .set({
                    reservedQty: ((reservedUnits - releaseUnits) / 100).toFixed(2),
                    updatedAt: new Date(),
                })
                .where(eq(hoItem.id, hoItemId));
            await tx.update(deliveryChallanItems).set({ reservationActive: false }).where(eq(deliveryChallanItems.id, item.id));
        }
    }

    private async reacquireDeliveryChallanReservationsInTx(tx: any, id: number): Promise<void> {
        const items = await tx.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));
        const releasedItems = items.filter(
            item => item.reservationActive === false && item.inventoryId != null && Number(item.inventoryQuantity ?? 0) > 0
        );
        if (releasedItems.length === 0) return;

        const issued = await tx
            .select({ id: hoInOut.id })
            .from(hoInOut)
            .where(sql`${hoInOut.remark} LIKE ${`dc_dispatch:${id}:%`}`)
            .limit(1);
        if (issued.length > 0) {
            throw new BadRequestException("Cannot reacquire reservations for a dispatched delivery challan");
        }

        for (const item of releasedItems) {
            await this.reserveHoStockInTx(tx, Number(item.inventoryId), null, Number(item.inventoryQuantity), item.itemDescription || "");
            await tx.update(deliveryChallanItems).set({ reservationActive: true }).where(eq(deliveryChallanItems.id, item.id));
        }
    }

    private async returnDeliveryChallanInventoryInTx(tx: any, id: number, userId: number): Promise<void> {
        const issued = await tx
            .select()
            .from(hoInOut)
            .where(sql`${hoInOut.remark} LIKE ${`dc_dispatch:${id}:%`}`);
        if (issued.length === 0) return;

        for (const movement of issued) {
            const returnMarker = `dc_return:${id}:${movement.id}`;
            const alreadyReturned = await tx
                .select({ id: hoInOut.id })
                .from(hoInOut)
                .where(eq(hoInOut.remark, returnMarker))
                .limit(1);
            if (alreadyReturned.length > 0) continue;

            const hoItemId = Number(movement.hoItemId);
            const returnUnits = Math.round(Number(movement.qty) * 100);
            const [locked] = await tx
                .select({ id: hoItem.id, dispatchedQty: hoItem.dispatchedQty })
                .from(hoItem)
                .where(eq(hoItem.id, hoItemId))
                .for("update");
            if (!locked) continue;

            const dispatchedUnits = Math.round(Number(locked.dispatchedQty ?? 0) * 100);
            await tx.insert(hoInOut).values({
                hoItemId,
                movementType: "IN",
                qty: (returnUnits / 100).toFixed(2),
                price: movement.price,
                hsnSac: movement.hsnSac,
                unit: movement.unit,
                rate: movement.rate,
                gstPercent: movement.gstPercent ?? "0.00",
                taxableAmount: movement.taxableAmount ?? movement.price,
                gstAmount: movement.gstAmount ?? "0.00",
                totalAmount: movement.totalAmount ?? movement.price,
                remark: returnMarker,
                createdBy: userId,
            });

            await tx
                .update(hoItem)
                .set({
                    dispatchedQty: Math.max(0, (dispatchedUnits - returnUnits) / 100).toFixed(2),
                    updatedAt: new Date(),
                })
                .where(eq(hoItem.id, hoItemId));
        }
    }

    private async returnOrReleaseDeliveryChallanInventoryInTx(tx: any, id: number, userId: number): Promise<void> {
        const issued = await tx
            .select({ id: hoInOut.id })
            .from(hoInOut)
            .where(sql`${hoInOut.remark} LIKE ${`dc_dispatch:${id}:%`}`)
            .limit(1);
        if (issued.length > 0) await this.returnDeliveryChallanInventoryInTx(tx, id, userId);
        else await this.releaseDeliveryChallanReservationsInTx(tx, id);
    }

    private async getInvoicedQtyForProduct(productId: number, excludeInvoiceId?: number, executor: any = this.db): Promise<number> {
        const [row] = await executor
            .select({
                qty: sql<string>`
                    COALESCE(SUM(
                        CASE
                            WHEN ${deliveryChallans.status} IN ('tl_pending', 'accounts_pending', 'changes_requested', 'draft', 'created', 'cancelled') THEN ${deliveryChallanItems.quantity}::numeric
                            ELSE 0
                        END
                    ), 0)`,
            })
            .from(deliveryChallanItems)
            .innerJoin(deliveryChallans, eq(deliveryChallans.id, deliveryChallanItems.deliveryChallanId))
            .where(
                and(eq(deliveryChallanItems.purchaseOrderProductId, productId), excludeInvoiceId != null ? ne(deliveryChallanItems.deliveryChallanId, excludeInvoiceId) : undefined)
            );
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
        const [creator] = si.raisedBy ? await this.db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, si.raisedBy)) : [];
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
        const boqBySrNo = new Map(billingBoqRows.map(row => [row.srNo, row]));
        const linkedProductIds = items.map(item => item.purchaseOrderProductId).filter((id): id is number => id != null);
        const poProducts =
            linkedProductIds.length > 0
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
        const poDescriptionById = new Map(poProducts.map(row => [row.id, row.description]));
        const poItemCodeById = new Map(poProducts.map(row => [row.id, row.itemCode]));
        const poHsnById = new Map(poProducts.map(row => [row.id, pickHsnSac(row.masterHsnSac, row.hsnSac)]));
        const isInterstate = buyerStateCode !== "07";
        // Rows captured before HSN was snapshotted (or with an empty snapshot)
        // fall back to the item master / PO HSN so the PDF still prints it.
        const pdfSourceItems = items.map(item => ({
            ...item,
            hsnSac: pickHsnSac(item.hsnSac, item.purchaseOrderProductId != null ? poHsnById.get(item.purchaseOrderProductId) : null),
        }));
        const groupedItems = aggregateDeliveryChallanItemsByBoq(pdfSourceItems, boqBySrNo, poDescriptionById, poItemCodeById);
        const rows = buildDeliveryChallanPdfItems(groupedItems, isInterstate).map((row, index) => ({
            ...row,
            boq_item_name: groupedItems[index]?.boqItemName || "",
            po_item_description: groupedItems[index]?.poDescriptions[0] || "",
            po_item_descriptions: groupedItems[index]?.poDescriptions ?? [],
        }));
        const hasDiscount = rows.some(row => Number(row.discount_percent) > 0 || Number(row.discount_amount) > 0);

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

        const data = {
            invoice_number: si.invoiceNumber || "",
            invoice_date: si.invoiceDate || "",
            is_cancelled: si.status === "cancelled",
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
            hsn_summary: buildDeliveryChallanHsnSummary(rows),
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
            prepared_by_phone: "",
            approved_by_name: "",
            approved_by_email: "",
            approved_by_phone: "",
            remarks: si.remarks || "",
            purpose: si.purpose || "",
            purpose_remarks: si.purposeRemarks || "",
            eway_bill_no: si.ewayBillNo || "",
        };

        return data;
    }

    private computeSIHash(data: Record<string, unknown>): string {
        return computeDeliveryChallanPdfHash(data);
    }

    private async generateSiPdf(si: any, items: any[]): Promise<{ generated: boolean; version?: string }> {
        const data = await this.buildSiPdfData(si, items);
        const contentHash = this.computeSIHash(data);
        const versions = (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
        const existingVersion = Object.entries(versions).find(([, version]) => version.hash === contentHash);
        if (existingVersion) {
            try {
                await access(resolveDeliveryChallanPdfPath(existingVersion[1].path));
                this.logger.info(`SI ${si.id}: no changes detected, reusing existing PDF`);
                return { generated: false };
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
                await this.db
                    .update(deliveryChallans)
                    .set({ generatedPdfVersions: sql`COALESCE(${deliveryChallans.generatedPdfVersions}, '{}'::jsonb) - ${existingVersion[0]}` })
                    .where(eq(deliveryChallans.id, si.id));
            }
        }

        const pdfPaths = await this.pdfGenerator.generatePdfs("dc", data, si.id, "DC");
        const siSequence = si.invoiceNumber?.split("/").pop() || `DC${si.id}`;
        const fileName = `${siSequence}-${randomUUID().slice(0, 8)}.pdf`;
        const oldPath = join(process.cwd(), "uploads", pdfPaths[0]);
        const newPath = join(DC_PRIVATE_PDF_DIR, fileName);
        await mkdir(DC_PRIVATE_PDF_DIR, { recursive: true });

        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                await rename(oldPath, newPath);
                break;
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT" || attempt === 2) throw error;
                await new Promise(resolve => setTimeout(resolve, 200 * (attempt + 1)));
            }
        }

        const now = new Date();
        const label = `v-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(now.getSeconds()).padStart(2, "0")}-${String(now.getMilliseconds()).padStart(3, "0")}-${randomUUID().slice(0, 8)}`;
        const version = { path: fileName, hash: contentHash };

        let stored: { id: number } | undefined;
        try {
            [stored] = await this.db
                .update(deliveryChallans)
                .set({
                    generatedPdfVersions: sql`COALESCE(${deliveryChallans.generatedPdfVersions}, '{}'::jsonb) || ${JSON.stringify({ [label]: version })}::jsonb`,
                })
                .where(
                    and(
                        eq(deliveryChallans.id, si.id),
                        sql`NOT EXISTS (
                        SELECT 1 FROM jsonb_each(${deliveryChallans.generatedPdfVersions}) AS entry
                        WHERE entry.value->>'hash' = ${contentHash}
                    )`
                    )
                )
                .returning({ id: deliveryChallans.id });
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

    async getDeliveryChallanPdf(id: number, version?: string, actor?: ValidatedUser): Promise<{ path: string; filename: string; absolutePath: string }> {
        // The file lives outside the public uploads mount and is streamed only after permission and scope checks.
        const [si] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id));
        if (!si) throw new NotFoundException("Delivery challan not found");
        this.assertDeliveryChallanAccess(si, actor);

        const versions = (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;

        if (version) {
            const entry = versions[version];
            if (!entry) throw new NotFoundException(`PDF version "${version}" not found`);
            return {
                path: entry.path,
                absolutePath: resolveDeliveryChallanPdfPath(entry.path),
                filename: `DC_${si.invoiceNumber?.replace(/\//g, "_") || id}_${version}.pdf`,
            };
        }

        const sorted = Object.entries(versions).sort(([a], [b]) => b.localeCompare(a));
        if (sorted.length === 0) throw new NotFoundException("No PDF versions found for this delivery challan");
        const [latestLabel, latestEntry] = sorted[0];
        return {
            path: latestEntry.path,
            absolutePath: resolveDeliveryChallanPdfPath(latestEntry.path),
            filename: `DC_${si.invoiceNumber?.replace(/\//g, "_") || id}_${latestLabel}.pdf`,
        };
    }

    async getDeliveryChallanPdfVersions(id: number, actor?: ValidatedUser): Promise<Record<string, { path: string; hash: string }>> {
        const [si] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id));
        if (!si) throw new NotFoundException("Delivery challan not found");
        this.assertDeliveryChallanAccess(si, actor);
        return (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
    }

    async deletePdfVersion(id: number, version: string, actor?: ValidatedUser): Promise<void> {
        const [si] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id));
        if (!si) throw new NotFoundException("Delivery challan not found");
        this.assertDeliveryChallanAccess(si, actor);

        const versions = (si.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
        if (!versions[version]) throw new NotFoundException(`PDF version "${version}" not found`);
        if (version === Object.keys(versions).sort().at(-1)) {
            throw new BadRequestException("The latest PDF version cannot be deleted");
        }

        const [updated] = await this.db
            .update(deliveryChallans)
            .set({ generatedPdfVersions: sql`${deliveryChallans.generatedPdfVersions} - ${version}` })
            .where(
                and(
                    eq(deliveryChallans.id, id),
                    sql`jsonb_exists(COALESCE(${deliveryChallans.generatedPdfVersions}, '{}'::jsonb), ${version})`,
                    sql`EXISTS (
                    SELECT 1 FROM jsonb_object_keys(COALESCE(${deliveryChallans.generatedPdfVersions}, '{}'::jsonb)) AS keys(key)
                    WHERE keys.key > ${version}
                )`
                )
            )
            .returning({ id: deliveryChallans.id });
        if (!updated) throw new BadRequestException("The latest PDF version cannot be deleted");

        await unlink(resolveDeliveryChallanPdfPath(versions[version].path)).catch(error => {
            this.logger.warn(`Failed to remove DC ${id} PDF version file: ${error instanceof Error ? error.message : String(error)}`);
        });
    }

    private readonly deliveryChallanTabStatuses: Record<DeliveryChallanTab, string[]> = {
        tlPending: ["tl_pending", "changes_requested"],
        accountsPending: ["accounts_pending"],
        draft: ["draft"],
        created: ["created"],
        rejected: ["rejected"],
        cancelled: ["cancelled"],
    };

    private assertDeliveryChallanAccess(row: { team?: number | null; raisedBy?: number | null }, actor?: ValidatedUser): void {
        if (!actor || actor.dataScope === "all") return;
        if (actor.dataScope === "team" && actor.teamId != null && row.team != null && Number(row.team) === Number(actor.teamId)) return;
        if (actor.dataScope === "team" || actor.dataScope === "self") {
            if (row.raisedBy != null && Number(row.raisedBy) === Number(actor.id)) return;
        }
        throw new ForbiddenException("You do not have access to this delivery challan");
    }

    private buildDeliveryChallanScopeConditions(actor?: ValidatedUser, _section?: string) {
        const conditions: any[] = [];
        if (!actor || actor.dataScope === "all") return conditions;
        if (actor.dataScope === "self") {
            conditions.push(eq(deliveryChallans.raisedBy, actor.id));
            return conditions;
        }
        if (actor.teamId != null) {
            conditions.push(or(eq(deliveryChallans.team, actor.teamId), eq(deliveryChallans.raisedBy, actor.id)));
        } else {
            conditions.push(eq(deliveryChallans.raisedBy, actor.id));
        }
        return conditions;
    }

    private buildDeliveryChallanListConditions(actor?: ValidatedUser, section?: string, tab?: DeliveryChallanTab) {
        const conditions = this.buildDeliveryChallanScopeConditions(actor, section);
        if (tab) {
            conditions.push(inArray(deliveryChallans.status, this.deliveryChallanTabStatuses[tab]));
        }
        return conditions;
    }

    async getAll(actor?: ValidatedUser, section?: string, tab?: DeliveryChallanTab) {
        const conditions = this.buildDeliveryChallanListConditions(actor, section, tab);
        const rows = await this.db
            .select({
                id: deliveryChallans.id,
                projectId: deliveryChallans.projectId,
                invoiceNumber: deliveryChallans.invoiceNumber,
                invoiceDate: deliveryChallans.invoiceDate,
                billingCustomerName: deliveryChallans.billingCustomerName,
                billingGst: deliveryChallans.billingGst,
                billingContactPerson: deliveryChallans.billingContactPerson,
                billingPhone: deliveryChallans.billingPhone,
                billingEmail: deliveryChallans.billingEmail,
                totalPreGst: deliveryChallans.totalPreGst,
                totalGst: deliveryChallans.totalGst,
                grandTotal: deliveryChallans.grandTotal,
                status: deliveryChallans.status,
                tlStatus: deliveryChallans.tlStatus,
                tlComment: deliveryChallans.tlComment,
                accountsApprovalRemark: deliveryChallans.accountsApprovalRemark,
                approvedBy: deliveryChallans.approvedBy,
                approvedAt: deliveryChallans.approvedAt,
                raisedBy: deliveryChallans.raisedBy,
                team: deliveryChallans.team,
                invoiceDocPaths: deliveryChallans.invoiceDocPaths,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                raisedByName: users.name,
                createdAt: deliveryChallans.createdAt,
            })
            .from(deliveryChallans)
            .leftJoin(projects, eq(deliveryChallans.projectId, projects.id))
            .leftJoin(users, eq(deliveryChallans.raisedBy, users.id))
            .where(conditions.length > 0 ? and(...conditions) : undefined)
            .orderBy(desc(deliveryChallans.createdAt));

        if (!actor) return { deliveryChallans: rows };

        const raiserIds = [...new Set(rows.map(row => row.raisedBy).filter((id): id is number => id != null))];
        const raiserRows =
            raiserIds.length > 0
                ? await this.db.select({ id: users.id, roleId: users.roleId, primaryTeamId: users.primaryTeamId, team: users.team }).from(users).where(inArray(users.id, raiserIds))
                : [];
        const raisersById = new Map(raiserRows.map(row => [row.id, row] as const));

        return {
            deliveryChallans: rows.map(row => {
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
        const scopeConditions = this.buildDeliveryChallanScopeConditions(actor, section);
        const countFor = async (tab: DeliveryChallanTab): Promise<number> => {
            const [row] = await this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(deliveryChallans)
                .where(and(...scopeConditions, inArray(deliveryChallans.status, this.deliveryChallanTabStatuses[tab])));
            return Number(row?.count ?? 0);
        };

        const [tlPending, accountsPending, draft, created, rejected, cancelled] = await Promise.all(DELIVERY_CHALLAN_TABS.map(tab => countFor(tab)));

        return {
            tlPending,
            accountsPending,
            draft,
            created,
            rejected,
            cancelled,
        };
    }

    private assertStatusTransition(currentStatus: string, targetStatus: string): void {
        if (targetStatus === currentStatus) return;
        if (!DELIVERY_CHALLAN_STATUS_TRANSITIONS[currentStatus]?.includes(targetStatus)) {
            throw new BadRequestException(`Cannot transition from "${currentStatus}" to "${targetStatus}"`);
        }
    }

    private async persistStatusTransitionInTx(
        tx: any,
        existing: any,
        targetStatus: string,
        userId: number,
        updateData: Record<string, any> = {}
    ): Promise<any> {
        const currentStatus = existing.status ?? "tl_pending";
        this.assertStatusTransition(currentStatus, targetStatus);
        if (targetStatus === "cancelled" && currentStatus !== "cancelled") {
            const [activeEwayBill] = await tx
                .select({ id: sandboxEwayBills.id, ewayBillNo: sandboxEwayBills.ewayBillNo })
                .from(sandboxEwayBills)
                .where(
                    and(
                        eq(sandboxEwayBills.deliveryChallanId, existing.id),
                        eq(sandboxEwayBills.status, "generated")
                    )
                )
                .limit(1);

            if (activeEwayBill) {
                throw new BadRequestException(
                    `Cancel the active e-Way Bill (${activeEwayBill.ewayBillNo ?? "generated"}) before cancelling this delivery challan.`
                );
            }
        }
        const [updated] = await tx
            .update(deliveryChallans)
            .set({
                ...updateData,
                status: targetStatus,
                updatedAt: new Date(),
            })
            .where(eq(deliveryChallans.id, existing.id))
            .returning();
        if (!updated) throw new BadRequestException("Delivery challan status changed concurrently; please retry");
        if (targetStatus === "cancelled" && currentStatus !== "cancelled") {
            await this.returnOrReleaseDeliveryChallanInventoryInTx(tx, existing.id, userId);
        }
        return updated;
    }

    async updateStatus(id: number, body: { status: string; invoiceDocPaths?: string[] }, userId = 0) {
        const updated = await this.db.transaction(async tx => {
            const [existing] = await tx.select().from(deliveryChallans).where(eq(deliveryChallans.id, id)).for("update");
            if (!existing) throw new NotFoundException("Delivery challan not found");
            const updateData: Record<string, any> = {};
            if (body.invoiceDocPaths !== undefined) {
                updateData.invoiceDocPaths = body.invoiceDocPaths;
            }
            return this.persistStatusTransitionInTx(tx, existing, body.status, userId, updateData);
        });

        this.logger.info(`Delivery challan #${id} status updated to "${body.status}"`);
        return updated;
    }

    async update(id: number, body: Record<string, any>, userId: number) {
        const result = await this.db.transaction(async tx => {
            const [existing] = await tx.select().from(deliveryChallans).where(eq(deliveryChallans.id, id)).for("update");
            if (!existing) throw new NotFoundException("Delivery challan not found");

            const currentStatus = existing.status ?? "tl_pending";
            let newStatus = currentStatus;

            if (currentStatus === "changes_requested" && (!body.status || body.status === "changes_requested")) {
                newStatus = "tl_pending";
            }

            if (body.status && body.status !== currentStatus) {
                this.assertStatusTransition(currentStatus, body.status);
                newStatus = body.status;
            }

            const updateData: Record<string, any> = {};

            if (newStatus === "tl_pending" && currentStatus === "changes_requested") {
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

            const actionEntry = {
                action:
                    newStatus !== currentStatus
                        ? `status_changed_to_${newStatus}`
                        : `${Object.keys(body)
                              .filter(k => k !== "status")
                              .join("_")}_updated`,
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
            updateData.actionLogs = [...(existing.actionLogs ?? []), actionEntry];

            const updated = await this.persistStatusTransitionInTx(tx, existing, newStatus, userId, updateData);
            return { updated, existing, resubmitted: newStatus === "tl_pending" && currentStatus === "changes_requested" };
        });

        if (result.resubmitted) {
            this.notifications
                ?.notifyDcUpdated({
                    deliveryChallanId: id,
                    challanNumber: result.existing.invoiceNumber ?? `DC #${id}`,
                    buyerName: result.existing.billingCustomerName ?? null,
                    grandTotal: result.existing.grandTotal ?? null,
                    updatedBy: userId,
                })
                .catch(err => this.logger.warn(`Delivery challan updated notification failed: ${err}`));
        }

        this.logger.info(`Delivery challan #${id} updated`);
        return result.updated;
    }

    async updateFull(id: number, body: CreateDeliveryChallanDto, userId: number) {
        const [existing] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id));
        if (!existing) throw new NotFoundException("Sale invoice not found");
        const previousStatus = existing.status ?? "tl_pending";
        if (!["tl_pending", "accounts_pending", "rejected", "changes_requested"].includes(previousStatus)) {
            throw new BadRequestException("Only pending or rejected sale invoices can be edited");
        }
        const projectId = Number(existing.projectId);
        if (Number(body.projectId) !== projectId) {
            throw new BadRequestException("Project cannot be changed while editing a sale invoice");
        }
        const woDetailId = body.woDetailId ?? existing.woDetailId ?? null;
        const oldItems = await this.db.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));
        if (body.items.length !== oldItems.length) {
            throw new BadRequestException("Items cannot be added or removed while editing a sale invoice");
        }
        const oldById = new Map(oldItems.map(item => [item.id, item]));
        const submittedIds = body.items.map(item => item.id);
        if (submittedIds.some(id => id == null)) {
            throw new BadRequestException("Every delivery challan item must include its ID");
        }
        const uniqueSubmittedIds = new Set(submittedIds as number[]);
        if (uniqueSubmittedIds.size !== submittedIds.length) {
            throw new BadRequestException("Duplicate delivery challan item IDs are not allowed");
        }
        if (uniqueSubmittedIds.size !== oldById.size || [...uniqueSubmittedIds].some(id => !oldById.has(id))) {
            throw new BadRequestException("Submitted items must match the existing delivery challan items exactly");
        }
        for (const submitted of body.items) {
            const old = oldById.get(submitted.id!)!;
            const sameInventory = (submitted.inventoryId ?? null) === (old.inventoryId ?? null);
            if (!sameInventory || submitted.lineItemSrNo !== old.lineItemSrNo) {
                throw new BadRequestException("Only invoice quantity and conversion factor can be changed while editing");
            }
        }

        const ownReservedByInventory = new Map<number, number>();
        for (const item of oldItems) {
            if (item.reservationActive !== false && item.inventoryId != null && item.inventoryQuantity != null) {
                ownReservedByInventory.set(Number(item.inventoryId), (ownReservedByInventory.get(Number(item.inventoryId)) ?? 0) + Number(item.inventoryQuantity));
            }
        }

        const inventoryIds = oldItems.map(item => (item.inventoryId != null ? Number(item.inventoryId) : null)).filter((value): value is number => value != null);
        const inventoryById = await this.loadHoStockMap(inventoryIds, this.db);

        const enrichedItems = body.items.map(submitted => {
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
                const availableForEdit = Number(stock.remainingQty) - Number(stock.reservedQty) + (ownReservedByInventory.get(stock.id) ?? 0);
                if (inventoryQuantity > availableForEdit + 0.0001) {
                    throw new BadRequestException(`Insufficient stock for "${stock.itemName}" — available ${availableForEdit} ${stock.unit || ""}, requested ${inventoryQuantity}`);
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
                rate: Number(old.rate ?? 0),
                gstRate: Number(old.gstRate ?? 0),
                discountPercent: Number(old.discountPercent ?? 0),
                itemDescription: old.itemDescription || "",
                unit: old.unit,
                hsnSac: old.hsnSac,
                srNo: old.srNo,
            };
        });

        const oldPoProductIds = enrichedItems.filter(item => item.purchaseOrderProductId != null).map(item => Number(item.purchaseOrderProductId));
        if (oldPoProductIds.length > 0) {
            const existingPoProducts = await this.db
                .select({ id: purchaseOrderProducts.id })
                .from(purchaseOrderProducts)
                .where(inArray(purchaseOrderProducts.id, [...new Set(oldPoProductIds)]));
            const existingPoProductIds = new Set(existingPoProducts.map(p => p.id));
            for (const item of enrichedItems) {
                if (item.purchaseOrderProductId != null && !existingPoProductIds.has(Number(item.purchaseOrderProductId))) {
                    item.purchaseOrderProductId = null;
                }
            }
        }

        const resolvedItems = resolveDeliveryChallanItems(
            enrichedItems.map(item => ({
                ...item,
                qty: Number(item.qty),
                rate: Number(item.rate),
                gstRate: Number(item.gstRate),
                discountPercent: Number(item.discountPercent ?? 0),
            })),
            new Map(),
            new Map()
        );

        let totalPreGst = 0;
        let totalGst = 0;
        for (const item of resolvedItems) {
            totalPreGst += item.taxableAmount;
            totalGst += item.gstAmount;
        }
        const freight = Number(existing.freight ?? 0);
        const otherCharges = Number(existing.otherCharges ?? 0);
        const roundOff = Number(existing.roundOff ?? 0);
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

        await this.db.transaction(async tx => {
            const now = new Date();
            const [locked] = await tx.select().from(deliveryChallans).where(eq(deliveryChallans.id, id)).for("update");
            if (!locked) throw new NotFoundException("Delivery challan not found");
            const lockedStatus = locked.status ?? "tl_pending";
            if (!["tl_pending", "accounts_pending", "rejected", "changes_requested"].includes(lockedStatus) || lockedStatus !== previousStatus) {
                throw new BadRequestException("Delivery challan status changed while editing; reload and retry");
            }
            const currentItems = await tx.select({ id: deliveryChallanItems.id }).from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));
            const currentIds = new Set(currentItems.map(item => item.id));
            if (currentIds.size !== oldById.size || [...currentIds].some(itemId => !oldById.has(itemId))) {
                throw new BadRequestException("Delivery challan items changed while editing; reload and retry");
            }

            await this.releaseDeliveryChallanReservationsInTx(tx, id);

            await tx.delete(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));
            for (const item of resolvedItems) {
                if (item.inventoryId != null && item.inventoryQuantity != null) {
                    await this.reserveHoStockInTx(tx, item.inventoryId, null, Number(item.inventoryQuantity), item.itemDescription || "");
                }
                await tx.insert(deliveryChallanItems).values({
                    deliveryChallanId: id,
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
                .update(deliveryChallans)
                .set({
                    woDetailId,
                    invoiceDate: body.invoiceDate,
                    purpose: body.purpose || "sale_on_approval",
                    purposeRemarks: body.purposeRemarks || null,
                    ewayBillNo: body.ewayBillNo || null,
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
                    remarks: existing.remarks,
                    status: "tl_pending",
                    tlStatus: 0,
                    tlComment: null,
                    tlFeedback: null,
                    accountsApprovalRemark: null,
                    approvedBy: null,
                    approvedAt: null,
                    changesRemark: null,
                    updatedAt: now,
                    actionLogs: [
                        ...(existing.actionLogs ?? []),
                        {
                            action: "delivery_challan_edited",
                            data: { previousStatus },
                            updatedBy: userId,
                            updatedAt: now.toISOString(),
                        },
                    ],
                })
                .where(eq(deliveryChallans.id, id));
        });

        this.logger.info(`Sale Invoice #${id} edited and resubmitted for TL review`);
        const updated = await this.getById(id);
        try {
            const result = await this.generateSiPdf(updated, updated.items ?? []);
            return { ...updated, pdfGeneration: { status: result.generated ? "generated" : "unchanged", version: result.version } };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return { ...updated, pdfGeneration: { status: "failed", message } };
        }
    }

    async updateBillingDetails(id: number, body: { billingCustomerName: string; billingAddress: string; billingGst: string; billingPin: string }, userId: number) {
        const [existing] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id));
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
            .update(deliveryChallans)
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
            .where(eq(deliveryChallans.id, id))
            .returning();

        if (resubmitting) {
            this.notifications
                ?.notifyDcUpdated({
                    deliveryChallanId: id,
                    challanNumber: existing.invoiceNumber ?? `DC #${id}`,
                    buyerName: body.billingCustomerName ?? null,
                    grandTotal: existing.grandTotal ?? null,
                    updatedBy: userId,
                })
                .catch(err => this.logger.warn(`Delivery challan updated notification failed: ${err}`));
        }

        const items = await this.db.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));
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
        const [si] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id)).limit(1);
        if (!si) throw new NotFoundException("Sale invoice not found");

        const items = await this.db.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));

        return this.generateSiPdf(si, items);
    }

    async retryPdfGeneration(id: number, actor?: ValidatedUser) {
        const [si] = await this.db.select().from(deliveryChallans).where(eq(deliveryChallans.id, id));
        if (!si) throw new NotFoundException("Delivery challan not found");
        this.assertDeliveryChallanAccess(si, actor);
        const items = await this.db.select().from(deliveryChallanItems).where(eq(deliveryChallanItems.deliveryChallanId, id));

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

    async getByProject(projectId: number, actor?: ValidatedUser) {
        const conditions = [eq(deliveryChallans.projectId, projectId), ...this.buildDeliveryChallanScopeConditions(actor)];
        const rows = await this.db
            .select({
                ...getTableColumns(deliveryChallans),
                raisedByName: users.name,
            })
            .from(deliveryChallans)
            .leftJoin(users, eq(users.id, deliveryChallans.raisedBy))
            .where(and(...conditions))
            .orderBy(desc(deliveryChallans.createdAt));
        return { deliveryChallans: rows };
    }

    async getById(id: number, actor?: ValidatedUser) {
        const [row] = await this.db
            .select({
                id: deliveryChallans.id,
                projectId: deliveryChallans.projectId,
                tenderId: deliveryChallans.tenderId,
                woDetailId: deliveryChallans.woDetailId,
                invoiceNumber: deliveryChallans.invoiceNumber,
                invoiceDate: deliveryChallans.invoiceDate,
                projectManagerName: deliveryChallans.projectManagerName,
                projectManagerPhone: deliveryChallans.projectManagerPhone,
                projectManagerEmail: deliveryChallans.projectManagerEmail,
                billingCustomerName: deliveryChallans.billingCustomerName,
                billingAddress: deliveryChallans.billingAddress,
                billingGst: deliveryChallans.billingGst,
                billingPin: deliveryChallans.billingPin,
                billingStateName: deliveryChallans.billingStateName,
                billingPlaceOfSupply: deliveryChallans.billingPlaceOfSupply,
                billingContactPerson: deliveryChallans.billingContactPerson,
                billingPhone: deliveryChallans.billingPhone,
                billingEmail: deliveryChallans.billingEmail,
                billingPanNo: deliveryChallans.billingPanNo,
                billingAddressId: deliveryChallans.billingAddressId,
                shippingCustomerName: deliveryChallans.shippingCustomerName,
                shippingAddress: deliveryChallans.shippingAddress,
                shippingGst: deliveryChallans.shippingGst,
                shippingPin: deliveryChallans.shippingPin,
                shippingStateName: deliveryChallans.shippingStateName,
                shippingPlaceOfSupply: deliveryChallans.shippingPlaceOfSupply,
                shippingContactPerson: deliveryChallans.shippingContactPerson,
                shippingPhone: deliveryChallans.shippingPhone,
                shippingPanNo: deliveryChallans.shippingPanNo,
                shippingAddressId: deliveryChallans.shippingAddressId,
                transporterId: deliveryChallans.transporterId,
                transporterDetails: deliveryChallans.transporterDetails,
                transportVia: deliveryChallans.transportVia,
                dispatchFromName: deliveryChallans.dispatchFromName,
                dispatchFromAddress: deliveryChallans.dispatchFromAddress,
                dispatchFromGst: deliveryChallans.dispatchFromGst,
                dispatchVehicleNo: deliveryChallans.dispatchVehicleNo,
                dispatchLrNo: deliveryChallans.dispatchLrNo,
                totalPreGst: deliveryChallans.totalPreGst,
                totalGst: deliveryChallans.totalGst,
                freight: deliveryChallans.freight,
                otherCharges: deliveryChallans.otherCharges,
                roundOff: deliveryChallans.roundOff,
                grandTotal: deliveryChallans.grandTotal,
                invoiceTaxableAmount: deliveryChallans.invoiceTaxableAmount,
                invoiceIgst: deliveryChallans.invoiceIgst,
                invoiceCgst: deliveryChallans.invoiceCgst,
                invoiceSgst: deliveryChallans.invoiceSgst,
                invoiceTotal: deliveryChallans.invoiceTotal,
                invoiceDocPaths: deliveryChallans.invoiceDocPaths,
                status: deliveryChallans.status,
                tlStatus: deliveryChallans.tlStatus,
                tlComment: deliveryChallans.tlComment,
                tlFeedback: deliveryChallans.tlFeedback,
                accountsApprovalRemark: deliveryChallans.accountsApprovalRemark,
                raisedBy: deliveryChallans.raisedBy,
                raisedByName: users.name,
                team: deliveryChallans.team,
                remarks: deliveryChallans.remarks,
                approvedBy: deliveryChallans.approvedBy,
                approvedAt: deliveryChallans.approvedAt,
                changesRemark: deliveryChallans.changesRemark,
                generatedPdfVersions: deliveryChallans.generatedPdfVersions,
                actionLogs: deliveryChallans.actionLogs,
                createdAt: deliveryChallans.createdAt,
                updatedAt: deliveryChallans.updatedAt,
            })
            .from(deliveryChallans)
            .leftJoin(users, eq(deliveryChallans.raisedBy, users.id))
            .where(eq(deliveryChallans.id, id));
        if (!row) throw new NotFoundException("Delivery challan not found");
        this.assertDeliveryChallanAccess(row, actor);

        const [approvedByNameRow] = row.approvedBy ? await this.db.select({ name: users.name }).from(users).where(eq(users.id, row.approvedBy)) : [];
        const [raiserRow] = row.raisedBy
            ? await this.db.select({ roleId: users.roleId, primaryTeamId: users.primaryTeamId, team: users.team }).from(users).where(eq(users.id, row.raisedBy)).limit(1)
            : [];

        const items = await this.db
            .select({
                id: deliveryChallanItems.id,
                deliveryChallanId: deliveryChallanItems.deliveryChallanId,
                purchaseOrderProductId: deliveryChallanItems.purchaseOrderProductId,
                inventoryId: deliveryChallanItems.inventoryId,
                inventoryQuantity: deliveryChallanItems.inventoryQuantity,
                inventoryUnit: deliveryChallanItems.inventoryUnit,
                conversionFactor: deliveryChallanItems.conversionFactor,
                isBillable: deliveryChallanItems.isBillable,
                lineItemSrNo: deliveryChallanItems.lineItemSrNo,
                unit: deliveryChallanItems.unit,
                hsnSac: deliveryChallanItems.hsnSac,
                srNo: deliveryChallanItems.srNo,
                itemDescription: deliveryChallanItems.itemDescription,
                quantity: deliveryChallanItems.quantity,
                rate: deliveryChallanItems.rate,
                amount: deliveryChallanItems.amount,
                discountPercent: deliveryChallanItems.discountPercent,
                discountAmount: deliveryChallanItems.discountAmount,
                purchaseRate: deliveryChallanItems.purchaseRate,
                purchaseAmount: deliveryChallanItems.purchaseAmount,
                gstRate: deliveryChallanItems.gstRate,
                gstAmount: deliveryChallanItems.gstAmount,
                totalAmount: deliveryChallanItems.totalAmount,
                createdAt: deliveryChallanItems.createdAt,
                updatedAt: deliveryChallanItems.updatedAt,
                purchaseOrderId: purchaseOrders.id,
                poNumber: purchaseOrders.poNumber,
            })
            .from(deliveryChallanItems)
            .leftJoin(purchaseOrderProducts, eq(purchaseOrderProducts.id, deliveryChallanItems.purchaseOrderProductId))
            .leftJoin(purchaseOrders, eq(purchaseOrders.id, purchaseOrderProducts.purchaseOrderId))
            .where(eq(deliveryChallanItems.deliveryChallanId, id))
            .orderBy(deliveryChallanItems.srNo);

        const referencedPoIds = [...new Set(items.map(item => item.purchaseOrderId).filter((poId): poId is number => poId != null))];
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
        const itemsWithInvoices = items.map(item => ({
            ...item,
            purchaseInvoices: item.purchaseOrderId != null ? (invoicesByPoId.get(item.purchaseOrderId) ?? []) : [],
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

        const creatorTeamId = raiserRow?.primaryTeamId != null ? Number(raiserRow.primaryTeamId) : raiserRow?.team != null ? Number(raiserRow.team) : row.team;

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
