import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, InternalServerErrorException, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { PdfGeneratorService } from "@/modules/pdf/pdf-generator.service";
import { ClientDirectorySyncService } from "@/modules/shared/client-directory/client-directory-sync.service";
import { CashFlowService } from "@/modules/operations/cash-flows/cash-flow.service";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { users } from "@/db/schemas";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";
import { projects } from "@/db/schemas/master/projects.schema";
import { paymentRequests, purchaseInvoices } from "@/db/schemas/operations";
import { instrumentChequeDetails, paymentInstruments, paymentRequests as biPaymentRequests } from "@/db/schemas/tendering/payment-requests.schema";
import { withLegacyPaymentRequestLinksList } from "@/modules/operations/payment-requests/helpers/payment-request-link";
import { projectParties } from "@/db/schemas/operations/project-parties.schema";
import { vendorOrganizations } from "@/db/schemas/vendors/vendor-organizations.schema";
import { vendors } from "@/db/schemas/vendors/vendors.schema";
import { vendorGsts } from "@/db/schemas/vendors/vendor-gsts.schema";
import { normalizeVendorName, isUniqueViolation } from "@/modules/master/vendor-master/vendor-name.util";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { purchaseInvoiceItems } from "@/db/schemas/operations/purchase-invoice-items.schema";
import { gst2bReco } from "@/db/schemas/operations/gst2b-reco.schema";
import { orderExtraCharges } from "@/db/schemas/operations/order-extra-charges.schema";
import { assertPoInvoiceRemovable } from "@/modules/operations/inventory/inventory.materialize";
import { woBasicDetails } from "@/db/schemas/operations/work-order.schema";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { OperationNotificationService } from "@/modules/operations/operation-notification.service";
import { round2, CLOSURE_TOLERANCE } from "@/utils/money.util";
import { getGstStateNameFromGstin, normalizeGstin } from "@/utils/gst.util";
import { computePurchaseOrderContentHash } from "@/modules/operations/vendor-dispatch/vendor-document-hash.util";

import { evaluateStage1Approval } from "./stage1-approval.policy";

@Injectable()
export class PurchaseOrderService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,

        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger: Logger,

        private readonly pdfGenerator: PdfGeneratorService,
        private readonly clientDirectorySyncService: ClientDirectorySyncService,
        private readonly notifications: OperationNotificationService,
        private readonly cashFlowService: CashFlowService
    ) {}

    async getPurchaseOrders(projectId: number) {
        const purchaseOrdersData = await this.db
            .select({
                id: purchaseOrders.id,
                projectId: purchaseOrders.projectId,
                projectName: purchaseOrders.projectName,
                projectCode: projects.projectCode,
                poNumber: purchaseOrders.poNumber,
                sellerName: purchaseOrders.sellerName,
                sellerGstNo: purchaseOrders.sellerGstNo,
                vendorContactPersonName: purchaseOrders.vendorContactPersonName,
                vendorContactPersonPhone: purchaseOrders.vendorContactPersonPhone,
                vendorContactPersonEmail: purchaseOrders.vendorContactPersonEmail,
                shipToName: purchaseOrders.shipToName,
                shippingAddress: purchaseOrders.shippingAddress,
                shipToGst: purchaseOrders.shipToGst,
                shipToPan: purchaseOrders.shipToPan,
                poDate: purchaseOrders.poDate,
                poRaisedBy: users.name,
                creatorTeamId: sql<number | null>`COALESCE(${users.primaryTeamId}, ${users.team}, ${purchaseOrders.team})`,
                createdAt: purchaseOrders.createdAt,
                poPdfVersions: purchaseOrders.generatedPdfVersions,
                tdsPercentage: purchaseOrders.tdsPercentage,
                tdsSection: purchaseOrders.tdsSection,
                tdsAmount: purchaseOrders.tdsAmount,
                amountAfterTds: purchaseOrders.amountAfterTds,
                tlStatus: purchaseOrders.tlStatus,
                tlComment: purchaseOrders.tlComment,
                tlFeedback: purchaseOrders.tlFeedback,
                totalAmount: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                totalGstAmt: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                grandTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                extraChargesTaxable: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                extraChargesGst: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                extraChargesTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                totalPaymentRequested: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status != 'rejected'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                totalMakerDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'maker_done'), 0)`,
                totalPaymentDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'payment_done'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                totalPiAmount: sql<number>`COALESCE((SELECT SUM(value_pre_gst::numeric + gst_amount::numeric) FROM project_purchase_invoices WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                totalPiCount: sql<number>`COALESCE((SELECT COUNT(*) FROM project_purchase_invoices WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                poApproved: purchaseOrders.poApproved,
                poApprovalRemark: purchaseOrders.poApprovalRemark,
                closedAt: purchaseOrders.closedAt,
            })
            .from(purchaseOrders)
            .leftJoin(users, eq(users.id, purchaseOrders.poRaisedBy))
            .leftJoin(projects, eq(projects.id, purchaseOrders.projectId))
            .where(eq(purchaseOrders.projectId, projectId));

        return { purchaseOrders: purchaseOrdersData };
    }

    async getProjectInventory(projectId: number) {
        const items = await this.db
            .select({
                id: purchaseOrderProducts.id,
                poId: purchaseOrders.id,
                poNumber: purchaseOrders.poNumber,
                description: purchaseOrderProducts.description,
                itemCode: sql<string | null>`COALESCE(${inventoryItems.itemCode}, ${purchaseOrderProducts.itemCode})`,
                hsnSac: sql<string | null>`COALESCE(NULLIF(${inventoryItems.hsnCode}, ''), ${purchaseOrderProducts.hsnSac})`,
                unit: purchaseOrderProducts.unit,
                qty: purchaseOrderProducts.qty,
                rate: purchaseOrderProducts.rate,
                gstRate: purchaseOrderProducts.gstRate,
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

        const inventory = items.map(item => {
            const qty = Number(item.qty);
            const invoicedQty = Number(item.invoicedQty || 0);
            const remainingQty = Math.min(qty, Math.max(0, qty - invoicedQty));
            return {
                ...item,
                qty,
                rate: Number(item.rate),
                gstRate: Number(item.gstRate),
                invoicedQty,
                remainingQty,
            };
        });

        return { items: inventory };
    }

    async getAllPurchaseOrders(status?: string, section?: string, user?: any) {
        const conditions: any[] = [];
        if (section === "operations" && user && user.dataScope !== "all") {
            if (user.teamId) {
                conditions.push(eq(purchaseOrders.team, user.teamId));
            }
        }

        const effectiveAmount = sql`COALESCE(${purchaseOrders.amountAfterTds}::numeric, (SELECT SUM(total_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0))`;
        const paymentDoneTotal = sql`(SELECT COALESCE(SUM(amount::numeric), 0) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'payment_done') + (SELECT COALESCE(SUM(pi.amount::numeric), 0) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED'))`;
        const piTotal = sql`(SELECT COALESCE(SUM(value_pre_gst::numeric + gst_amount::numeric), 0) FROM project_purchase_invoices WHERE purchase_order_id = ${purchaseOrders.id})`;
        const closureGrossTotal = sql`ROUND((
            CASE
                WHEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}) > 0
                THEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id})
                    + (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id})
                ELSE COALESCE(${purchaseOrders.amountAfterTds}::numeric, 0) + COALESCE(${purchaseOrders.tdsAmount}::numeric, 0)
            END
        ), 2)`;
        const readyToCloseCondition = sql`
            ${purchaseOrders.poApproved} = true
            AND ${purchaseOrders.closedAt} IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM project_payment_requests
                WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status <> 'payment_done'
            )
            AND NOT EXISTS (
                SELECT 1 FROM payment_instruments pi
                JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id
                WHERE pi.instrument_type = 'Cheque'
                  AND pi.maker_request_id IS NULL
                  AND icd.purchase_order_id = ${purchaseOrders.id}
                  AND pi.status = 'PENDING'
            )
            AND ABS(${closureGrossTotal} - ROUND(${paymentDoneTotal}, 2)) < ${CLOSURE_TOLERANCE}
            AND ABS(${closureGrossTotal} - ROUND(${piTotal}, 2)) < ${CLOSURE_TOLERANCE}
        `;

        if (status === "pending") {
            conditions.push(isNull(purchaseOrders.poApproved));
        } else if (status === "tl-pending") {
            conditions.push(sql`${purchaseOrders.poApproved} IS NULL AND ${purchaseOrders.tlStatus} <> 1`);
        } else if (status === "accounts-pending") {
            conditions.push(sql`${purchaseOrders.poApproved} IS NULL AND ${purchaseOrders.tlStatus} = 1`);
        } else if (status === "approved") {
            // approved but not yet closed: payment progress is no longer what
            // separates these two tabs, `closed_at` is (see closePurchaseOrder).
            conditions.push(sql`${purchaseOrders.poApproved} = true AND ${purchaseOrders.closedAt} IS NULL`);
        } else if (status === "rejected") {
            conditions.push(eq(purchaseOrders.poApproved, false));
        } else if (status === "new") {
            conditions.push(sql`${purchaseOrders.poApproved} IS NOT FALSE`);
        } else if (status === "closed") {
            conditions.push(isNotNull(purchaseOrders.closedAt));
        } else if (status === "invoice-pending") {
            conditions.push(
                sql`${purchaseOrders.poApproved} = true AND ${purchaseOrders.closedAt} IS NULL AND ${paymentDoneTotal} >= ${effectiveAmount} AND ${piTotal} < ${effectiveAmount}`
            );
        } else if (status === "ready-to-close") {
            // Mirrors checkClosure() / closePurchaseOrder(): approved and not
            // closed, all payment requests settled, no pending cheques, and
            // gross value reconciled with both payments and invoices.
            conditions.push(readyToCloseCondition);
        }

        const purchaseOrdersData = await this.db
            .select({
                id: purchaseOrders.id,
                projectId: purchaseOrders.projectId,
                projectName: purchaseOrders.projectName,
                projectCode: projects.projectCode,
                poNumber: purchaseOrders.poNumber,
                sellerName: purchaseOrders.sellerName,
                sellerGstNo: purchaseOrders.sellerGstNo,
                vendorContactPersonName: purchaseOrders.vendorContactPersonName,
                vendorContactPersonPhone: purchaseOrders.vendorContactPersonPhone,
                vendorContactPersonEmail: purchaseOrders.vendorContactPersonEmail,
                shipToName: purchaseOrders.shipToName,
                shippingAddress: purchaseOrders.shippingAddress,
                shipToGst: purchaseOrders.shipToGst,
                shipToPan: purchaseOrders.shipToPan,
                poDate: purchaseOrders.poDate,
                poRaisedBy: users.name,
                creatorTeamId: sql<number | null>`COALESCE(${users.primaryTeamId}, ${users.team}, ${purchaseOrders.team})`,
                createdAt: purchaseOrders.createdAt,
                poPdfVersions: purchaseOrders.generatedPdfVersions,
                tdsPercentage: purchaseOrders.tdsPercentage,
                tdsSection: purchaseOrders.tdsSection,
                tdsAmount: purchaseOrders.tdsAmount,
                amountAfterTds: purchaseOrders.amountAfterTds,
                tlStatus: purchaseOrders.tlStatus,
                tlComment: purchaseOrders.tlComment,
                tlFeedback: purchaseOrders.tlFeedback,
                poApproved: purchaseOrders.poApproved,
                poApprovalRemark: purchaseOrders.poApprovalRemark,
                closedAt: purchaseOrders.closedAt,
                totalAmount: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                totalGstAmt: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                grandTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                extraChargesTaxable: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                extraChargesGst: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                extraChargesTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                totalPaymentRequested: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status != 'rejected'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                totalMakerDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'maker_done'), 0)`,
                totalPaymentDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'payment_done'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                totalPiAmount: sql<number>`COALESCE((SELECT SUM(value_pre_gst::numeric + gst_amount::numeric) FROM project_purchase_invoices WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                totalPiCount: sql<number>`COALESCE((SELECT COUNT(*) FROM project_purchase_invoices WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
            })
            .from(purchaseOrders)
            .leftJoin(users, eq(users.id, purchaseOrders.poRaisedBy))
            .leftJoin(projects, eq(projects.id, purchaseOrders.projectId))
            .where(conditions.length > 0 ? and(...conditions) : undefined)
            .orderBy(desc(purchaseOrders.createdAt));

        return { purchaseOrders: purchaseOrdersData };
    }

    async getApprovalCounts(section?: string, user?: any) {
        const teamCondition = section === "operations" && user && user.dataScope !== "all" && user.teamId ? eq(purchaseOrders.team, user.teamId) : undefined;

        const baseQuery = () => this.db.select({ id: purchaseOrders.id }).from(purchaseOrders).leftJoin(users, eq(users.id, purchaseOrders.poRaisedBy));

        const buildCount = async (condition: any) => {
            const q = baseQuery().where(teamCondition ? and(teamCondition, condition) : condition);
            const rows = await q;
            return rows.length;
        };

        const effectiveAmount = sql`COALESCE(${purchaseOrders.amountAfterTds}::numeric, (SELECT SUM(total_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0))`;
        const paymentDoneTotal = sql`(SELECT COALESCE(SUM(amount::numeric), 0) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'payment_done') + (SELECT COALESCE(SUM(pi.amount::numeric), 0) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED'))`;
        const piTotal = sql`(SELECT COALESCE(SUM(value_pre_gst::numeric + gst_amount::numeric), 0) FROM project_purchase_invoices WHERE purchase_order_id = ${purchaseOrders.id})`;
        const closureGrossTotal = sql`ROUND((
            CASE
                WHEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}) > 0
                THEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id})
                    + (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id})
                ELSE COALESCE(${purchaseOrders.amountAfterTds}::numeric, 0) + COALESCE(${purchaseOrders.tdsAmount}::numeric, 0)
            END
        ), 2)`;
        const readyToCloseCondition = sql`
            ${purchaseOrders.poApproved} = true
            AND ${purchaseOrders.closedAt} IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM project_payment_requests
                WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status <> 'payment_done'
            )
            AND NOT EXISTS (
                SELECT 1 FROM payment_instruments pi
                JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id
                WHERE pi.instrument_type = 'Cheque'
                  AND pi.maker_request_id IS NULL
                  AND icd.purchase_order_id = ${purchaseOrders.id}
                  AND pi.status = 'PENDING'
            )
            AND ABS(${closureGrossTotal} - ROUND(${paymentDoneTotal}, 2)) < ${CLOSURE_TOLERANCE}
            AND ABS(${closureGrossTotal} - ROUND(${piTotal}, 2)) < ${CLOSURE_TOLERANCE}
        `;

        const [pending, tlPending, accountsPending, approved, newCount, rejected, closedCount, invoicePendingCount, readyToCloseCount] = await Promise.all([
            buildCount(isNull(purchaseOrders.poApproved)),
            buildCount(sql`${purchaseOrders.poApproved} IS NULL AND ${purchaseOrders.tlStatus} <> 1`),
            buildCount(sql`${purchaseOrders.poApproved} IS NULL AND ${purchaseOrders.tlStatus} = 1`),
            buildCount(sql`${purchaseOrders.poApproved} = true AND ${purchaseOrders.closedAt} IS NULL`),
            buildCount(sql`${purchaseOrders.poApproved} IS NOT FALSE`),
            buildCount(eq(purchaseOrders.poApproved, false)),
            buildCount(isNotNull(purchaseOrders.closedAt)),
            buildCount(
                sql`${purchaseOrders.poApproved} = true AND ${purchaseOrders.closedAt} IS NULL AND ${paymentDoneTotal} >= ${effectiveAmount} AND ${piTotal} < ${effectiveAmount}`
            ),
            buildCount(readyToCloseCondition),
        ]);

        return {
            pending,
            tlPending,
            accountsPending,
            approved,
            rejected,
            new: newCount,
            closed: closedCount,
            invoicePending: invoicePendingCount,
            readyToClose: readyToCloseCount,
        };
    }

    private sanitizeProjectName(name: string): string {
        return name
            .replace(/[^a-zA-Z0-9\s-]/g, "")
            .trim()
            .replace(/[\s-]+/g, "_");
    }

    async generatePONumber(projectName?: string) {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const from = month >= 4 ? year.toString().slice(-2) : (year - 1).toString().slice(-2);
        const to = ((parseInt(from) + 1) % 100).toString().padStart(2, "0");
        const fy = `${from}${to}`;

        const sanitizedName = projectName ? this.sanitizeProjectName(projectName) : "PROJECT";
        const prefix = `VE/${sanitizedName}/${fy}`;

        const last = await this.db
            .select({
                id: purchaseOrders.id,
                poNumber: purchaseOrders.poNumber,
            })
            .from(purchaseOrders)
            .where(like(purchaseOrders.poNumber, `VE/%/${fy}/PO%`))
            .orderBy(desc(purchaseOrders.id));

        let next = 1;
        if (last[0]?.poNumber) {
            const match = last[0].poNumber.match(/PO(\d{4})$/);
            if (match) next = parseInt(match[1]) + 1;
        }

        return `${prefix}/PO${next.toString().padStart(4, "0")}`;
    }

    private normalizeInventoryItemId(value: unknown): number | null {
        const id = Number(value);
        return Number.isInteger(id) && id > 0 ? id : null;
    }

    /**
     * Resolve Item Master snapshots (code + HSN) for optional inventory links.
     * Item code and HSN are never taken from the client, mirroring WO BOQ.
     */
    private async resolveInventoryMeta(
        products: any[],
    ): Promise<Map<number, { itemCode: string; hsnCode: string | null }>> {
        const ids = [...new Set(
            products
                .map(product => this.normalizeInventoryItemId(product?.inventoryItemId))
                .filter((id): id is number => id !== null),
        )];
        if (ids.length === 0) return new Map();

        const rows = await this.db
            .select({
                id: inventoryItems.id,
                itemCode: inventoryItems.itemCode,
                hsnCode: inventoryItems.hsnCode,
            })
            .from(inventoryItems)
            .where(inArray(inventoryItems.id, ids));

        const meta = new Map(rows.map(row => [row.id, { itemCode: row.itemCode, hsnCode: row.hsnCode }]));
        const missingIds = ids.filter(id => !meta.has(id));
        if (missingIds.length > 0) {
            throw new BadRequestException(`Invalid inventory item id(s): ${missingIds.join(", ")}`);
        }
        return meta;
    }

    async createPurchaseOrder(body: any, userId: number) {
        const poNumber = await this.generatePONumber(body.projectName);

        const tenderId = body.tenderId ?? null;
        // Tenderless orders are supported. Only look up the WO team when a
        // tender is actually supplied.
        const [woBasic] = tenderId !== null
            ? await this.db.select({ team: woBasicDetails.team }).from(woBasicDetails).where(eq(woBasicDetails.tenderId, tenderId)).limit(1)
            : [];
        this.logger.debug(`Work Order Basic Details: ${JSON.stringify(woBasic)}`);
        this.logger.info(`Creating Purchase Order: ${poNumber} for project: ${body.projectName}, tenderId: ${tenderId}, team: ${woBasic?.team}`);

        const po = (
            await this.db
                .insert(purchaseOrders)
                .values({
                    tenderId,
                    poNumber,
                    poDate: body.poDate,
                    projectName: body.projectName,

                    sellerName: normalizeVendorName(body.sellerName),
                    sellerOrganizationId: body.sellerOrganizationId || null,
                    sellerGstId: body.sellerGstId || null,
                    vendorPersonId: body.vendorPersonId || null,
                    sellerAddress: body.sellerAddress,
                    sellerEmail: body.sellerEmail,
                    sellerGstNo: body.sellerGstNo,
                    sellerPanNo: body.sellerPanNo,
                    sellerMsmeNo: body.sellerMsmeNo,
                    sellerCinNo: body.sellerCinNo,
                    contactPersonName: body.contactPersonName,
                    contactPersonPhone: body.contactPersonPhone,
                    contactPersonEmail: body.contactPersonEmail,
                    vendorContactPersonName: body.vendorContactPersonName,
                    vendorContactPersonPhone: body.vendorContactPersonPhone,
                    vendorContactPersonEmail: body.vendorContactPersonEmail,

                    shipToPartyId: body.shipToPartyId || null,
                    shipToName: body.shipToName,
                    shippingAddress: body.shippingAddress,
                    shipToGst: body.shipToGst,
                    shipToPan: body.shipToPan,

                    poType: body.poType || "new",
                    piAttachments: body.piAttachments,
                    category: body.category,
                    quotationNo: body.quotationNo,
                    quotationDate: body.quotationDate,
                    termsAndConditions: body.termsAndConditions
                        ? typeof body.termsAndConditions === "string"
                            ? JSON.parse(body.termsAndConditions)
                            : body.termsAndConditions
                        : [],
                    technicalSpecsAttachments: body.technicalSpecsAttachments,
                    accessoriesPackagingListAttachments: body.accessoriesPackagingListAttachments,
                    remarks: body.remarks,
                    certRecipient: body.certRecipient,
                    certRecipients: body.certRecipients ?? [],
                    poRaisedBy: userId,
                    team: woBasic?.team,
                    projectId: body.projectId,
                })
                .returning()
        )[0];

        await this.syncPartyFromPO(body);

        if (body.products && body.products.length > 0) {
            const inventoryMeta = await this.resolveInventoryMeta(body.products);
            for (const product of body.products) {
                const qty = Number(product.qty);
                const rate = Number(product.rate);
                const gstRate = Number(product.gstRate);
                const taxableAmount = qty * rate;
                const gstAmount = (taxableAmount * gstRate) / 100;
                const totalAmount = taxableAmount + gstAmount;
                const inventoryItemId = this.normalizeInventoryItemId(product.inventoryItemId);
                const meta = inventoryItemId ? inventoryMeta.get(inventoryItemId) : undefined;
                const itemCodeInput = typeof product.itemCode === "string" ? product.itemCode.trim() : "";
                const hsnSacInput = typeof product.hsnSac === "string" ? product.hsnSac.trim() : "";

                await this.db.insert(purchaseOrderProducts).values({
                    purchaseOrderId: po.id,
                    inventoryItemId,
                    itemCode: meta?.itemCode ?? (itemCodeInput || null),
                    description: product.description,
                    hsnSac: meta?.hsnCode || hsnSacInput || null,
                    qty: product.qty,
                    unit: (product.unit || "").trim().toUpperCase() || "NOS",
                    rate: product.rate.toString(),
                    taxableAmount: taxableAmount.toString(),
                    gstRate: product.gstRate.toString(),
                    gstAmount: gstAmount.toString(),
                    totalAmount: totalAmount.toString(),
                });
            }
        }

        this.logger.info(`Purchase Order created: ${poNumber}`);

        // Compute grandTotal from products for notification
        const grandTotal = (body.products || []).reduce((sum: number, p: any) => {
            const qty = Number(p.qty);
            const rate = Number(p.rate);
            const gstRate = Number(p.gstRate);
            const taxable = qty * rate;
            const gst = (taxable * gstRate) / 100;
            return sum + taxable + gst;
        }, 0);

        this.notifications
            .notifyPoCreated({
                purchaseOrderId: po.id,
                poNumber,
                sellerName: normalizeVendorName(body.sellerName),
                grandTotal: grandTotal.toFixed(2),
                projectName: body.projectName,
                teamId: po.team ?? null,
                createdBy: userId,
            })
            .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));

        this.generatePdfForPO(po, body.products).catch(err => {
            this.logger.error(`Failed to generate PO PDF: ${err.message}`);
        });

        if (po.projectId) {
            await this.cashFlowService
                .create({
                    projectId: po.projectId,
                    eventType: "po_created",
                    amount: grandTotal.toString(),
                    direction: "outflow",
                    referenceType: "purchase_order",
                    referenceId: po.id,
                    referenceNo: poNumber ?? `PO #${po.id}`,
                    remark: `PO created: ${poNumber}`,
                    createdBy: userId,
                })
                .catch(err => this.logger.warn(`Cash flow creation failed for PO #${po.id}: ${err}`));
        }

        return this.getPurchaseOrder(po.id);
    }

    private computePOHash(po: any, products: any[], extraCharges: any[] = []): string {
        return computePurchaseOrderContentHash(po, products, extraCharges);
    }

    private async generatePdfForPO(po: any, products: any[]): Promise<{ generated: boolean; version?: string }> {
        const extraCharges = await this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.purchaseOrderId, po.id)).orderBy(asc(orderExtraCharges.id));
        const contentHash = this.computePOHash(po, products, extraCharges);

        const versions = (po.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
        const existingEntry = Object.entries(versions).find(([, v]) => v.hash === contentHash);
        if (existingEntry) {
            this.logger.info(`PO ${po.id}: no changes detected, reusing existing PDF`);
            return { generated: false, version: existingEntry[0] };
        }

        const items = (products || []).map((p: any, i: number) => {
            const qty = Number(p.qty);
            const unit = (p.unit || "").trim().toUpperCase() || "NOS";
            const rate = Number(p.rate);
            const gstRate = Number(p.gstRate);
            const amount = qty * rate;
            const gstAmount = (amount * gstRate) / 100;
            const total = amount + gstAmount;
            return {
                description: p.description || "",
                item_code: (p.itemCode || "").trim(),
                quantity: qty,
                unit,
                rate,
                amount,
                gst_rate: gstRate,
                gst_amount: gstAmount,
                total,
            };
        });

        const itemsAmount = items.reduce((s: number, i: any) => s + i.amount, 0);
        const itemsGstAmt = items.reduce((s: number, i: any) => s + i.gst_amount, 0);

        const otherCharges = extraCharges.map((c: any) => ({
            label: c.label || "",
            amount: Number(c.taxableAmount ?? 0),
            gst_rate: Number(c.gstRate ?? 0),
            gst_amount: Number(c.gstAmount ?? 0),
            total: Number(c.totalAmount ?? 0),
        }));
        const chargesTotalAmount = otherCharges.reduce((s: number, c: any) => s + c.amount, 0);
        const chargesGstAmt = otherCharges.reduce((s: number, c: any) => s + c.gst_amount, 0);
        const chargesGrandTotal = otherCharges.reduce((s: number, c: any) => s + c.total, 0);

        const totalAmount = itemsAmount + chargesTotalAmount;
        const totalGstAmt = itemsGstAmt + chargesGstAmt;
        const grandTotal = itemsAmount + itemsGstAmt + chargesGrandTotal;

        const [creatorUser] = await this.db.select({ team: users.team }).from(users).where(eq(users.id, po.poRaisedBy)).limit(1);
        const team = creatorUser?.team;
        const isProd = process.env.NODE_ENV === "production";
        const rootDir = isProd ? "dist" : "src";
        const assetsPath = join(process.cwd(), rootDir, "modules", "pdf", "assets");
        const signFile = team === 1 ? "arju-boi.png" : "sign-po.jpg";
        const signBuffer = await readFile(join(assetsPath, signFile));
        const img_sign_po_base64 = signBuffer.toString("base64");
        this.logger.info(`PO ${po.id}: generating PDF with signature for team ${team}, signature file: ${join(assetsPath, signFile)}`);

        const termsAndConditions = (Array.isArray(po.termsAndConditions) ? po.termsAndConditions : [])
            .filter((term: any) => typeof term?.value === "string" && term.value.trim().length > 0);
        const shipToContact = await this.getShipToContact(po.shipToPartyId);

        const data = {
            img_sign_po_base64,
            po_date: po.poDate || "",
            po_number: po.poNumber || "",
            project_name: po.projectName || "",
            oe_name: po.contactPersonName || "",
            oe_number: po.contactPersonPhone || "",
            oe_email: po.contactPersonEmail || "",
            vendor_contact_name: po.vendorContactPersonName || "",
            vendor_contact_phone: po.vendorContactPersonPhone || "",
            vendor_contact_email: po.vendorContactPersonEmail || "",
            seller_name: po.sellerName || "",
            seller_address: po.sellerAddress || "",
            seller_pan: po.sellerPanNo || "",
            seller_gst: po.sellerGstNo || "",
            seller_msme: po.sellerMsmeNo || "",
            shipping_to_name: po.shipToName || "",
            shipping_to_address: po.shippingAddress || "",
            shipping_to_contact_person: shipToContact.shipToContactPerson || "",
            shipping_to_contact_phone: shipToContact.shipToContactPhone || "",
            shipping_to_contact_email: shipToContact.shipToContactEmail || "",
            shipping_to_pan: po.shipToPan || "",
            shipping_to_gst: po.shipToGst || "",
            items,
            other_charges: otherCharges,
            has_other_charges: otherCharges.length > 0,
            charges_total_amount: chargesTotalAmount,
            charges_gst_amt: chargesGstAmt,
            charges_grand_total: chargesGrandTotal,
            total_amount: totalAmount,
            total_gst_amt: totalGstAmt,
            grand_total: grandTotal,
            grand_total_in_words: this.pdfGenerator.grandTotalInWords(grandTotal),
            terms_and_conditions: termsAndConditions,
            has_terms: termsAndConditions.length > 0,
            test_certificate_email: await this.resolveCertRecipientEmails(po),
        };

        try {
            const pdfPaths = await this.pdfGenerator.generatePdfs("po", data, po.id, "PO");
            if (pdfPaths.length === 0) {
                return { generated: false };
            }

            const poSeq = po.poNumber?.split("/").pop() || `PO${po.id}`;
            const rand = randomUUID().split("-")[0];
            const newFileName = `${poSeq}-${rand}.pdf`;
            const storageDir = "operations/po";

            const oldPath = join(process.cwd(), "uploads", pdfPaths[0]);
            const newPath = join(process.cwd(), "uploads", storageDir, newFileName);

            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    await rename(oldPath, newPath);
                    break;
                } catch (e) {
                    if ((e as NodeJS.ErrnoException).code !== "ENOENT" || attempt === 2) throw e;
                    await new Promise(r => setTimeout(r, 200 * (attempt + 1)));
                }
            }

            const finalPath = `${storageDir}/${newFileName}`;

            const now = new Date();
            const label = `v-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(now.getSeconds()).padStart(2, "0")}`;

            const updatedVersions = { ...versions, [label]: { path: finalPath, hash: contentHash } };

            await this.db
                .update(purchaseOrders)
                .set({
                    generatedPdfVersions: updatedVersions,
                })
                .where(eq(purchaseOrders.id, po.id));

            return { generated: true, version: label };
        } catch (error) {
            this.logger.error(`PDF generation failed for PO ${po.id}: ${error instanceof Error ? error.message : String(error)}`);
            throw error;
        }
    }

    /**
     * Closure is an explicit, permissioned decision rather than a derived state:
     * `closed_at` is what the "Closed" tab and the approval counts read, so a PO
     * that is merely fully paid stays in "Approved" until someone closes it.
     */
    async closePurchaseOrder(id: number, closureNote?: string, userId?: number) {
        const po = await this.db
            .select()
            .from(purchaseOrders)
            .where(eq(purchaseOrders.id, id))
            .then(rows => rows[0]);

        if (!po) throw new NotFoundException("Purchase Order not found");
        if (po.closedAt) {
            throw new BadRequestException("Purchase Order is already closed");
        }
        if (po.poApproved !== true) {
            throw new BadRequestException("Only approved Purchase Orders can be closed");
        }

        const note = closureNote?.trim();
        if (!note) {
            throw new BadRequestException("Closure note is required");
        }

        const closureStatus = await this.checkClosure(id);
        if (!closureStatus.canClose) {
            throw new BadRequestException(
                `Purchase Order cannot be closed until invoices cover the PO value and payments match the invoices (each difference under ₹${CLOSURE_TOLERANCE}).`
            );
        }

        const [updated] = await this.db
            .update(purchaseOrders)
            .set({
                closedAt: new Date(),
                closedBy: userId ?? null,
                closureNote: note,
                updatedAt: new Date(),
            })
            .where(eq(purchaseOrders.id, id))
            .returning();

        this.logger.info(`Purchase Order closed #${id} by user #${userId ?? "unknown"}`);
        return updated ?? po;
    }

    async getPurchaseOrder(id: number, actor?: ValidatedUser) {
        this.logger.debug("PO details called");
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");
        const poProducts = await this.db.select().from(purchaseOrderProducts).where(eq(purchaseOrderProducts.purchaseOrderId, id));
        const itemTotals = this.getTotalProductValues(poProducts);

        const extraCharges = await this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.purchaseOrderId, id)).orderBy(asc(orderExtraCharges.id));

        const extraChargesTotals = extraCharges.reduce(
            (acc, c) => {
                acc.total += Number(c.taxableAmount ?? 0);
                acc.totalGst += Number(c.gstAmount ?? 0);
                acc.totalWithGst += Number(c.totalAmount ?? 0);
                return acc;
            },
            { total: 0, totalGst: 0, totalWithGst: 0 }
        );

        const total = {
            total: itemTotals.total + extraChargesTotals.total,
            totalGst: itemTotals.totalGst + extraChargesTotals.totalGst,
            totalWithGst: itemTotals.totalWithGst + extraChargesTotals.totalWithGst,
            // Explicit breakdown so Stage 2 TDS uses the item base, not charges.
            itemsTaxable: itemTotals.total,
            itemsGst: itemTotals.totalGst,
            extraChargesTaxable: extraChargesTotals.total,
            extraChargesGst: extraChargesTotals.totalGst,
        };

        const receivedByProduct = new Map<number, number>();
        if (poProducts.length > 0) {
            const receivedRows = await this.db
                .select({
                    sourceId: purchaseInvoiceItems.purchaseOrderProductId,
                    receivedQty: sql<string>`COALESCE(SUM(${purchaseInvoiceItems.qtyReceived}::numeric), 0)`,
                })
                .from(purchaseInvoiceItems)
                .where(inArray(purchaseInvoiceItems.purchaseOrderProductId, poProducts.map(product => product.id)))
                .groupBy(purchaseInvoiceItems.purchaseOrderProductId);
            for (const row of receivedRows) {
                if (row.sourceId != null) receivedByProduct.set(Number(row.sourceId), Number(row.receivedQty ?? 0));
            }
        }

        const enrichedProducts = poProducts.map(product => {
            const itemTotal = Number(product.rate) * Number(product.qty);
            const itemTotalGst = (itemTotal * Number(product.gstRate)) / 100;
            const itemTotalWithGst = itemTotal + itemTotalGst;
            const orderedQty = Number(product.qty);
            const receivedQty = receivedByProduct.get(Number(product.id)) ?? 0;
            const remainingQty = Math.max(0, orderedQty - receivedQty);

            return {
                ...product,
                itemTotal,
                itemTotalGst,
                itemTotalWithGst,
                orderedQty,
                receivedQty,
                remainingQty,
            };
        });

        let raisedByName: string | null = null;
        let creatorTeamId: number | null = po.team != null ? Number(po.team) : null;
        let raiserRoleId: number | null = null;
        if (po.poRaisedBy) {
            const [raisedByUser] = await this.db
                .select({
                    name: users.name,
                    primaryTeamId: users.primaryTeamId,
                    team: users.team,
                    roleId: users.roleId,
                })
                .from(users)
                .where(eq(users.id, po.poRaisedBy));
            raisedByName = raisedByUser?.name ?? null;
            creatorTeamId =
                raisedByUser?.primaryTeamId != null
                    ? Number(raisedByUser.primaryTeamId)
                    : raisedByUser?.team != null
                      ? Number(raisedByUser.team)
                      : creatorTeamId;
            raiserRoleId =
                raisedByUser?.roleId != null
                    ? Number(raisedByUser.roleId)
                    : null;
        }

        const paymentRequestsData = await this.db
            .select({
                id: paymentRequests.id,
                requestNo: paymentRequests.requestNo,
                partyName: paymentRequests.partyName,
                amount: paymentRequests.amount,
                status: paymentRequests.status,
                actualTdsDeducted: paymentRequests.actualTdsDeducted,
                requestedByName: users.name,
                createdAt: paymentRequests.createdAt,
            })
            .from(paymentRequests)
            .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
            .where(and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, id)))
            .orderBy(desc(paymentRequests.createdAt));

        // BI payment cheques raised from Operations > Raise Payment are not
        // stored in operations.payment_requests; surface them alongside the
        // maker entries in the PO's Payment Requests section.
        const chequePaymentRequestsData = await this.db
            .select({
                id: paymentInstruments.id,
                requestNo: sql<string>`'CHQ-' || ${paymentInstruments.id}`,
                partyName: paymentInstruments.favouring,
                amount: paymentInstruments.amount,
                status: sql<string>`CASE
                    WHEN ${paymentInstruments.status} = 'PENDING' THEN 'pending'
                    WHEN ${paymentInstruments.status} = 'ACCOUNTS_FORM_REJECTED' THEN 'rejected'
                    WHEN ${paymentInstruments.status} IN ('CANCELLED_TORN', 'CANCELLED') THEN 'rejected'
                    ELSE 'payment_done'
                END`,
                actualTdsDeducted: sql<string>`'0'`,
                requestedByName: users.name,
                createdAt: paymentInstruments.createdAt,
                paymentMode: sql<string>`'CHEQUE'`,
                requestId: biPaymentRequests.id,
            })
            .from(paymentInstruments)
            .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .innerJoin(biPaymentRequests, eq(biPaymentRequests.id, paymentInstruments.requestId))
            .leftJoin(users, eq(users.id, biPaymentRequests.requestedBy))
            .where(and(
                eq(paymentInstruments.instrumentType, 'Cheque'),
                isNull(paymentInstruments.makerRequestId),
                eq(instrumentChequeDetails.purchaseOrderId, id),
            ))
            .orderBy(desc(paymentInstruments.createdAt));

        const purchaseInvoicesData = await this.db
            .select({
                id: purchaseInvoices.id,
                invoiceNo: purchaseInvoices.invoiceNo,
                valuePreGst: purchaseInvoices.valuePreGst,
                gstAmount: purchaseInvoices.gstAmount,
                invoiceDate: purchaseInvoices.invoiceDate,
                invoiceFile: purchaseInvoices.invoiceFile,
                uploadedByName: users.name,
                approvalStatus: purchaseInvoices.approvalStatus,
            })
            .from(purchaseInvoices)
            .leftJoin(users, eq(purchaseInvoices.uploadedBy, users.id))
            .where(eq(purchaseInvoices.purchaseOrderId, id))
            .orderBy(desc(purchaseInvoices.createdAt));
        const shipToContact = await this.getShipToContact(po.shipToPartyId);

        return {
            ...po,
            ...shipToContact,
            creatorTeamId,
            canTlApprove: actor
                ? evaluateStage1Approval(
                      {
                          id: actor.id,
                          roleId: actor.roleId,
                          roleName: actor.role,
                          teamId: actor.teamId,
                      },
                      {
                          raisedById: po.poRaisedBy,
                          raiserRoleId,
                          creatorTeamId,
                      }
                  ).allowed
                : undefined,
            products: enrichedProducts,
            total,
            itemTotals,
            extraCharges,
            extraChargesTotals,
            raisedByName,
            paymentRequests: [...paymentRequestsData, ...chequePaymentRequestsData].sort(
                (a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime(),
            ),
            purchaseInvoices: purchaseInvoicesData,
        };
    }

    async getPurchaseOrderPdf(id: number, version?: string): Promise<{ path: string; filename: string }> {
        try {
            const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
            if (!po) throw new NotFoundException("Purchase Order not found");

            const versions = (po.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;

            if (version) {
                const entry = versions[version];
                if (!entry) throw new NotFoundException(`PDF version "${version}" not found`);
                return {
                    path: entry.path,
                    filename: `PO_${po.poNumber?.replace(/\//g, "_") || id}_${version}.pdf`,
                };
            }

            const sorted = Object.entries(versions).sort((a, b) => this.parseLabelDate(b[0]).getTime() - this.parseLabelDate(a[0]).getTime());
            if (sorted.length === 0) throw new NotFoundException("No PDF versions found for this Purchase Order");
            const [latestLabel, latestEntry] = sorted[0];
            return {
                path: latestEntry.path,
                filename: `PO_${po.poNumber?.replace(/\//g, "_") || id}_${latestLabel}.pdf`,
            };
        } catch (error) {
            this.logger.error(`Failed to get PO PDF: ${error instanceof Error ? error.message : String(error)}`);
            throw error;
        }
    }

    private parseLabelDate(label: string): Date {
        if (label === "v-original") return new Date(0);
        const match = label.match(/^v-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})$/);
        if (match) {
            const [, y, m, d, h, min, s] = match.map(Number);
            return new Date(y, m - 1, d, h, min, s);
        }
        return new Date(0);
    }

    async getPurchaseOrderPdfVersions(id: number): Promise<Record<string, { path: string; hash: string }>> {
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");
        return (po.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
    }

    async deletePdfVersion(id: number, version: string): Promise<void> {
        try {
            const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
            if (!po) throw new NotFoundException("Purchase Order not found");

            const versions = (po.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
            if (!versions[version]) throw new NotFoundException(`PDF version "${version}" not found`);

            delete versions[version];

            await this.db.update(purchaseOrders).set({ generatedPdfVersions: versions }).where(eq(purchaseOrders.id, id));
        } catch (error) {
            this.logger.error(`Failed to delete PDF version: ${error instanceof Error ? error.message : String(error)}`);
            throw error;
        }
    }

    private getTotalProductValues(products: any[]) {
        let total = 0;
        let totalGst = 0;
        let totalWithGst = 0;

        for (const product of products) {
            const prodTotal = product.qty * product.rate;
            const prodGstAmount = (prodTotal * product.gstRate) / 100;
            const prodTotalWithGst = prodTotal + prodGstAmount;

            total += prodTotal;
            totalGst += prodGstAmount;
            totalWithGst += prodTotalWithGst;
        }

        return { total, totalGst, totalWithGst };
    }

    // Seller orgs are unique on lower(btrim(name)). Reuse the existing row
    // rather than letting the create path collide with the unique index - the
    // PO/VWO "Add new seller" dialogs are the historical source of case/space
    // duplicate vendor_organizations.
    private async findSellerOrgByName(name: string) {
        const normalized = normalizeVendorName(name).toLowerCase();
        const [org] = await this.db
            .select()
            .from(vendorOrganizations)
            .where(sql`lower(btrim(${vendorOrganizations.name})) = ${normalized}`)
            .orderBy(desc(vendorOrganizations.status), asc(vendorOrganizations.id))
            .limit(1);
        return org;
    }

    private normalizeShipToGst(value: unknown): string | null {
        const normalized = normalizeGstin(value == null ? "" : String(value));
        return normalized || null;
    }

    private async findShipToByGst(gstNo: string) {
        const [existing] = await this.db
            .select()
            .from(projectParties)
            .where(
                and(
                    eq(projectParties.type, "ship_to"),
                    sql`lower(btrim(${projectParties.gstNo})) = ${gstNo.toLowerCase()}`,
                ),
            )
            .orderBy(desc(projectParties.isActive), asc(projectParties.createdAt), asc(projectParties.id))
            .limit(1);
        return existing;
    }

    private async getShipToContact(partyId: number | null | undefined) {
        if (!partyId) {
            return { shipToContactPerson: null, shipToContactPhone: null, shipToContactEmail: null };
        }
        const [party] = await this.db
            .select({
                contactPerson: projectParties.contactPerson,
                mobileNumber: projectParties.mobileNumber,
                email: projectParties.email,
            })
            .from(projectParties)
            .where(eq(projectParties.id, Number(partyId)))
            .limit(1);
        return {
            shipToContactPerson: party?.contactPerson ?? null,
            shipToContactPhone: party?.mobileNumber ?? null,
            shipToContactEmail: party?.email ?? null,
        };
    }

    async createParty(body: any) {
        const type = body.type || "seller";

        if (type === "seller") {
            const name = normalizeVendorName(body.name);
            if (!name) {
                throw new BadRequestException("Seller name is required");
            }

            const existing = await this.findSellerOrgByName(name);
            if (existing) {
                if (!existing.status) {
                    await this.db.update(vendorOrganizations).set({ status: true, updatedAt: new Date() }).where(eq(vendorOrganizations.id, existing.id));
                    existing.status = true;
                }
                this.logger.info(`Seller already exists, reusing vendor org: ${existing.name} (ID: ${existing.id})`);
                return { ...existing, type: "seller", source: "vendor_org" };
            }

            try {
                const org = await this.db.transaction(async tx => {
                    const [created] = await tx
                        .insert(vendorOrganizations)
                        .values({
                            name,
                            msme: body.msme || null,
                            pan: body.pan || null,
                            address: body.address || null,
                        })
                        .returning();

                    await tx.insert(vendors).values({
                        orgId: created.id,
                        name: body.contact_person || null,
                        email: body.email || null,
                        mobile: body.mobile_number || null,
                        address: null,
                    });

                    const gstNo = (body.gstNo || "").trim();
                    if (gstNo) {
                        await tx.insert(vendorGsts).values({
                            orgId: created.id,
                            gstState: body.gstState || null,
                            gstNo,
                            address: body.address || null,
                        });
                    }

                    return created;
                });

                if (org.name) {
                    await this.clientDirectorySyncService.syncToClientDirectory([
                        {
                            name: org.name,
                            email: body.email || null,
                            phone: body.mobile_number || null,
                            org: null,
                        },
                    ]);
                }

                this.logger.info(`Seller created as vendor org: ${org.name} (ID: ${org.id})`);
                return { ...org, type: "seller", source: "vendor_org" };
            } catch (error) {
                // Lost a concurrent race on the unique index: the other request
                // won, so reuse its row instead of surfacing a conflict.
                if (isUniqueViolation(error)) {
                    const raced = await this.findSellerOrgByName(name);
                    if (raced) {
                        this.logger.info(`Seller create raced, reusing vendor org: ${raced.name} (ID: ${raced.id})`);
                        return { ...raced, type: "seller", source: "vendor_org" };
                    }
                }
                throw error;
            }
        }

        const gstNo = this.normalizeShipToGst(body.gstNo);
        if (type === "ship_to" && gstNo) {
            const existing = await this.findShipToByGst(gstNo);
            if (existing) {
                if (!existing.isActive) {
                    await this.db
                        .update(projectParties)
                        .set({ isActive: true, updatedAt: new Date() })
                        .where(eq(projectParties.id, existing.id));
                    existing.isActive = true;
                }
                this.logger.info(`Ship-to GST already exists, reusing party: ${existing.name} (ID: ${existing.id})`);
                return { ...existing, source: "party", reused: true };
            }
        }

        const party = (
            await this.db
                .insert(projectParties)
                .values({
                    name: body.name,
                    alias: body.alias || null,
                    email: body.email || null,
                    address: body.address || null,
                    gstNo,
                    pan: body.pan || null,
                    msme: body.msme || null,
                    type,
                    contactPerson: body.contact_person || null,
                    mobileNumber: body.mobile_number || null,
                })
                .returning()
        )[0];

        if (party.name) {
            await this.clientDirectorySyncService.syncToClientDirectory([
                {
                    name: party.name,
                    email: party.email,
                    phone: party.mobileNumber || null,
                    org: null,
                },
            ]);
        }

        this.logger.info(`Party created: ${party.name} (ID: ${party.id}, type: ${party.type})`);
        return { ...party, source: "party" };
    }

    async updatePurchaseOrder(id: number, body: any, userId?: number) {
        const existingPO = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];

        if (!existingPO) {
            throw new NotFoundException("Purchase Order not found");
        }

        // if (existingPO.poApproved === true) {
        //     throw new BadRequestException("Cannot edit an approved Purchase Order. Only rejected or pending POs can be updated.");
        // }

        const wasRejected = existingPO.poApproved === false;
        const isUnapproved = existingPO.poApproved !== true;
        const [woBasic] = existingPO.tenderId !== null
            ? await this.db.select({ team: woBasicDetails.team }).from(woBasicDetails).where(eq(woBasicDetails.tenderId, existingPO.tenderId)).limit(1)
            : [];
        this.logger.info(`Updating Purchase Order: ${body.poNumber} for project: ${body.projectName}, tenderId: ${body.tenderId}, team: ${woBasic?.team}`);

        const updatedPO = (
            await this.db
                .update(purchaseOrders)
                .set({
                    poDate: body.poDate,

                    sellerName: normalizeVendorName(body.sellerName),
                    sellerOrganizationId: body.sellerOrganizationId || null,
                    sellerGstId: body.sellerGstId || null,
                    vendorPersonId: body.vendorPersonId || null,
                    sellerAddress: body.sellerAddress,
                    sellerEmail: body.sellerEmail,
                    sellerGstNo: body.sellerGstNo,
                    sellerPanNo: body.sellerPanNo,
                    sellerMsmeNo: body.sellerMsmeNo,
                    sellerCinNo: body.sellerCinNo,
                    contactPersonName: body.contactPersonName,
                    contactPersonPhone: body.contactPersonPhone,
                    contactPersonEmail: body.contactPersonEmail,
                    vendorContactPersonName: body.vendorContactPersonName,
                    vendorContactPersonPhone: body.vendorContactPersonPhone,
                    vendorContactPersonEmail: body.vendorContactPersonEmail,

                    shipToPartyId: body.shipToPartyId || null,
                    shipToName: body.shipToName,
                    shippingAddress: body.shippingAddress,
                    shipToGst: body.shipToGst,
                    shipToPan: body.shipToPan,

                    poType: body.poType || existingPO.poType || "new",
                    piAttachments: body.piAttachments,
                    category: body.category,
                    quotationNo: body.quotationNo,
                    quotationDate: body.quotationDate,
                    termsAndConditions: body.termsAndConditions
                        ? typeof body.termsAndConditions === "string"
                            ? JSON.parse(body.termsAndConditions)
                            : body.termsAndConditions
                        : [],
                    technicalSpecsAttachments: body.technicalSpecsAttachments,
                    accessoriesPackagingListAttachments: body.accessoriesPackagingListAttachments,
                    remarks: body.remarks,
                    certRecipient: body.certRecipient,
                    certRecipients: body.certRecipients ?? [],
                    poRaisedBy: userId ?? body.poRaisedBy,

                    team: woBasic?.team ?? existingPO.team,

                    ...(existingPO.poApproved !== true && {
                        tlStatus: 0,
                        tlComment: null,
                        tlFeedback: null,
                    }),

                    ...(wasRejected && {
                        poApproved: null,
                        tdsPercentage: null,
                        tdsSection: null,
                        tdsAmount: null,
                        amountAfterTds: null,
                        poApprovalRemark: null,
                    }),

                    updatedAt: new Date(),
                })
                .where(eq(purchaseOrders.id, id))
                .returning()
        )[0];

        await this.syncPartyFromPO(body);

        await this.db.delete(purchaseOrderProducts).where(eq(purchaseOrderProducts.purchaseOrderId, id));

        if (body.products && body.products.length > 0) {
            const inventoryMeta = await this.resolveInventoryMeta(body.products);
            for (const product of body.products) {
                const qty = Number(product.qty);
                const rate = Number(product.rate);
                const gstRate = Number(product.gstRate);
                const taxableAmount = qty * rate;
                const gstAmount = (taxableAmount * gstRate) / 100;
                const totalAmount = taxableAmount + gstAmount;
                const inventoryItemId = this.normalizeInventoryItemId(product.inventoryItemId);
                const meta = inventoryItemId ? inventoryMeta.get(inventoryItemId) : undefined;
                const itemCodeInput = typeof product.itemCode === "string" ? product.itemCode.trim() : "";
                const hsnSacInput = typeof product.hsnSac === "string" ? product.hsnSac.trim() : "";

                await this.db.insert(purchaseOrderProducts).values({
                    purchaseOrderId: id,
                    inventoryItemId,
                    itemCode: meta?.itemCode ?? (itemCodeInput || null),
                    description: product.description,
                    hsnSac: meta?.hsnCode || hsnSacInput || null,
                    qty: product.qty,
                    rate: product.rate.toString(),
                    taxableAmount: taxableAmount.toString(),
                    gstRate: product.gstRate.toString(),
                    gstAmount: gstAmount.toString(),
                    totalAmount: totalAmount.toString(),
                    unit: (product.unit || "").trim().toUpperCase() || "NOS",
                });
            }
        }

        this.generatePdfForPO(updatedPO, body.products).catch(err => {
            this.logger.error(`Failed to generate PO PDF after update: ${err.message}`);
        });

        this.logger.info(`Purchase Order updated: ${updatedPO.poNumber}`);

        const [savedItems, savedCharges] = await Promise.all([
            this.db.select().from(purchaseOrderProducts).where(eq(purchaseOrderProducts.purchaseOrderId, id)),
            this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.purchaseOrderId, id)),
        ]);
        const grandTotal =
            savedItems.reduce((sum, item) => sum + Number(item.totalAmount ?? 0), 0) +
            savedCharges.reduce((sum, charge) => sum + Number(charge.totalAmount ?? 0), 0);

        this.notifications
            .notifyPoUpdated({
                purchaseOrderId: id,
                poNumber: updatedPO.poNumber ?? `#${id}`,
                sellerName: normalizeVendorName(body.sellerName),
                projectName: updatedPO.projectName ?? body.projectName ?? null,
                grandTotal: grandTotal.toFixed(2),
                teamId: updatedPO.team ?? null,
                updatedBy: userId ?? 0,
            })
            .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));

        return updatedPO;
    }

    // Writes the seller block back to the vendor master: organization, the
    // selected GST registration, and the selected contact person. Conflicts are
    // logged and skipped so a vendor-master collision never loses a PO.
    private async syncPartyFromPO(body: any) {
        if (body.sellerOrganizationId) {
            const orgId = Number(body.sellerOrganizationId);
            const hasGst = Number(body.sellerGstId) > 0;
            const patch: Record<string, any> = {
                msme: body.sellerMsmeNo || null,
                pan: body.sellerPanNo || null,
                // The address field belongs to the selected GST registration
                // when one is chosen; otherwise it is the org address.
                ...(hasGst ? {} : { address: body.sellerAddress || null }),
                updatedAt: new Date(),
            };

            const formattedName = normalizeVendorName(body.sellerName);
            try {
                await this.db
                    .update(vendorOrganizations)
                    .set({ ...patch, ...(formattedName ? { name: formattedName } : {}) })
                    .where(eq(vendorOrganizations.id, orgId));
            } catch (error) {
                if (isUniqueViolation(error) && formattedName) {
                    this.logger.warn(`Seller name "${formattedName}" already belongs to another vendor; keeping the existing name on vendor organization ${orgId}.`);
                    await this.db.update(vendorOrganizations).set(patch).where(eq(vendorOrganizations.id, orgId));
                } else {
                    throw error;
                }
            }

            await this.syncVendorGst(orgId, body);
            await this.syncVendorPerson(orgId, body);
        }
        if (body.shipToPartyId) {
            await this.db
                .update(projectParties)
                .set({
                    name: body.shipToName,
                    email: null,
                    address: body.shippingAddress || null,
                    gstNo: body.shipToGst || null,
                    pan: body.shipToPan || null,
                })
                .where(eq(projectParties.id, body.shipToPartyId));
        }
    }

    private async syncVendorGst(orgId: number, body: any) {
        const gstId = Number(body.sellerGstId);
        if (!gstId) return;

        const [row] = await this.db
            .select({ id: vendorGsts.id })
            .from(vendorGsts)
            .where(and(eq(vendorGsts.id, gstId), eq(vendorGsts.orgId, orgId)))
            .limit(1);
        if (!row) return;

        const gstNo = body.sellerGstNo ? String(body.sellerGstNo).trim().toUpperCase() : null;
        if (gstNo) {
            const duplicate = await this.db
                .select({ id: vendorGsts.id })
                .from(vendorGsts)
                .where(and(eq(vendorGsts.orgId, orgId), ne(vendorGsts.id, gstId), sql`lower(trim(${vendorGsts.gstNo})) = ${gstNo.toLowerCase()}`))
                .limit(1);
            if (duplicate[0]) {
                this.logger.warn(`GST number ${gstNo} already exists for vendor organization ${orgId}; GST not synced.`);
                return;
            }
        }

        const gstState = getGstStateNameFromGstin(gstNo);
        await this.db
            .update(vendorGsts)
            .set({
                gstNo,
                ...(gstState ? { gstState } : {}),
                ...(body.sellerAddress !== undefined ? { address: body.sellerAddress || null } : {}),
            })
            .where(and(eq(vendorGsts.id, gstId), eq(vendorGsts.orgId, orgId)));
    }

    private async syncVendorPerson(orgId: number, body: any) {
        const personId = Number(body.vendorPersonId);
        if (!personId) return;

        const [row] = await this.db
            .select({ id: vendors.id })
            .from(vendors)
            .where(and(eq(vendors.id, personId), eq(vendors.orgId, orgId)))
            .limit(1);
        if (!row) return;

        const name = body.vendorContactPersonName ? String(body.vendorContactPersonName).trim() : null;
        const email = body.vendorContactPersonEmail ? String(body.vendorContactPersonEmail).trim() : null;
        const mobile = body.vendorContactPersonPhone ? String(body.vendorContactPersonPhone).trim() : null;

        const conflictConditions: SQL<unknown>[] = [];
        if (email) conflictConditions.push(sql`lower(trim(${vendors.email})) = ${email.toLowerCase()}`);
        if (mobile) conflictConditions.push(sql`trim(${vendors.mobile}) = ${mobile}`);
        if (conflictConditions.length > 0) {
            const duplicate = await this.db
                .select({ id: vendors.id })
                .from(vendors)
                .where(and(eq(vendors.orgId, orgId), ne(vendors.id, personId), or(...conflictConditions)))
                .limit(1);
            if (duplicate[0]) {
                this.logger.warn(`Contact details already exist for vendor organization ${orgId}; contact not synced.`);
                return;
            }
        }

        await this.db.update(vendors).set({ name, email, mobile }).where(and(eq(vendors.id, personId), eq(vendors.orgId, orgId)));
    }

    private async resolveCertRecipientEmails(po: any): Promise<string> {
        const ids: number[] = Array.isArray(po.certRecipients) && po.certRecipients.length > 0 ? po.certRecipients : po.certRecipient ? [po.certRecipient] : [];
        if (ids.length === 0) return "";
        const users_data = await this.db.select({ email: users.email }).from(users).where(inArray(users.id, ids));
        return users_data
            .map(u => u.email)
            .filter(Boolean)
            .join(", ");
    }

    async checkClosure(id: number) {
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");

        const paymentRequestsData = await this.db
            .select({
                id: paymentRequests.id,
                requestNo: paymentRequests.requestNo,
                amount: paymentRequests.amount,
                status: paymentRequests.status,
                paymentAgainst: paymentRequests.paymentAgainst,
            })
            .from(paymentRequests)
            .where(and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, id), ne(paymentRequests.status, "payment_done")))
            .orderBy(desc(paymentRequests.createdAt));

        const pendingCheques = await this.db
            .select({
                id: paymentInstruments.id,
                amount: paymentInstruments.amount,
                status: paymentInstruments.status,
                paymentAgainst: instrumentChequeDetails.paymentAgainst,
            })
            .from(paymentInstruments)
            .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .where(
                and(
                    eq(paymentInstruments.instrumentType, "Cheque"),
                    isNull(paymentInstruments.makerRequestId),
                    eq(instrumentChequeDetails.purchaseOrderId, id),
                    eq(paymentInstruments.status, "PENDING"),
                ),
            )
            .orderBy(desc(paymentInstruments.createdAt));

        const remainingPayments = [
            ...paymentRequestsData,
            ...pendingCheques.map(cheque => ({
                id: cheque.id,
                requestNo: `CHQ-${cheque.id}`,
                amount: cheque.amount,
                status: cheque.status,
                paymentAgainst: cheque.paymentAgainst,
            })),
        ];

        const purchaseInvoicesData = await this.db
            .select({
                id: purchaseInvoices.id,
                invoiceNo: purchaseInvoices.invoiceNo,
                valuePreGst: purchaseInvoices.valuePreGst,
                gstAmount: purchaseInvoices.gstAmount,
                invoiceDate: purchaseInvoices.invoiceDate,
            })
            .from(purchaseInvoices)
            .where(eq(purchaseInvoices.purchaseOrderId, id))
            .orderBy(desc(purchaseInvoices.createdAt));

        const advancePaid = paymentRequestsData.some(pr => pr.paymentAgainst?.toLowerCase().includes("advance"));

        // Sums are computed in SQL (exact numeric) instead of JS floats so the
        // API gate can never disagree with the closure page's rounded values.
        // NOTE: drizzle renders a column reference inside a raw `sql` subquery as a
        // bare column name (e.g. `"id"`), so correlated references to the outer
        // table would bind to the subquery's own table and always return 0. The id
        // is therefore bound as a parameter instead:
        const [productTotals] = await this.db
            .select({
                total: sql<string>`COALESCE(SUM(${purchaseOrderProducts.totalAmount}::numeric), 0)`,
            })
            .from(purchaseOrderProducts)
            .where(eq(purchaseOrderProducts.purchaseOrderId, id));

        const [chargesTotals] = await this.db
            .select({
                total: sql<string>`COALESCE(SUM(${orderExtraCharges.totalAmount}::numeric), 0)`,
            })
            .from(orderExtraCharges)
            .where(eq(orderExtraCharges.purchaseOrderId, id));

        const [paymentTotals] = await this.db
            .select({
                gross: sql<string>`COALESCE(SUM(${paymentRequests.amount}::numeric), 0)`,
                tds: sql<string>`COALESCE(SUM(${paymentRequests.actualTdsDeducted}::numeric), 0)`,
            })
            .from(paymentRequests)
            .where(and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, id), eq(paymentRequests.status, "payment_done")));

        const [chequePaymentTotals] = await this.db
            .select({
                gross: sql<string>`COALESCE(SUM(${paymentInstruments.amount}::numeric), 0)`,
            })
            .from(paymentInstruments)
            .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .where(
                and(
                    eq(paymentInstruments.instrumentType, "Cheque"),
                    isNull(paymentInstruments.makerRequestId),
                    eq(instrumentChequeDetails.purchaseOrderId, id),
                    notInArray(paymentInstruments.status, ["PENDING", "ACCOUNTS_FORM_REJECTED", "CANCELLED_TORN", "CANCELLED"]),
                ),
            );

        const [invoiceTotals] = await this.db
            .select({
                invoiced: sql<string>`COALESCE(SUM(${purchaseInvoices.valuePreGst}::numeric + ${purchaseInvoices.gstAmount}::numeric), 0)`,
            })
            .from(purchaseInvoices)
            .where(eq(purchaseInvoices.purchaseOrderId, id));

        // Closure reconciles against the GROSS PO value (products incl. GST);
        // for POs without product rows, fall back to amountAfterTds + tdsAmount.
        const grandTotal = round2(
            Number(productTotals.total) > 0 ? Number(productTotals.total) + Number(chargesTotals.total) : Number(po.amountAfterTds ?? 0) + Number(po.tdsAmount ?? 0)
        );
        const totalPaymentDone = round2(Number(paymentTotals.gross) + Number(chequePaymentTotals.gross));
        const totalTdsDeducted = round2(paymentTotals.tds);
        const totalPaidAfterTds = round2(totalPaymentDone - totalTdsDeducted);
        const totalPiAmount = round2(invoiceTotals.invoiced);
        const effectiveAmount = round2(po.amountAfterTds ?? grandTotal);
        const remainingToPay = round2(grandTotal - totalPaymentDone);
        const remainingInvoice = round2(grandTotal - totalPiAmount);

        // Symmetric settlement: invoices must cover the PO value AND payments must
        // match the invoices, each within CLOSURE_TOLERANCE (over- and under-side).
        const canClose = remainingPayments.length === 0 && Math.abs(remainingToPay) < CLOSURE_TOLERANCE && Math.abs(remainingInvoice) < CLOSURE_TOLERANCE;

        return {
            canClose,
            effectiveAmount,
            grandTotal,
            totalPaymentDone,
            totalTdsDeducted,
            totalPaidAfterTds,
            totalPiAmount,
            remainingToPay,
            remainingInvoice,
            remainingPayments,
            remainingInvoices: purchaseInvoicesData,
            advancePaid,
        };
    }

    async getPurchaseOrderClosure(id: number) {
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");

        const poProducts = await this.db
            .select({ rate: purchaseOrderProducts.rate, qty: purchaseOrderProducts.qty, gstRate: purchaseOrderProducts.gstRate })
            .from(purchaseOrderProducts)
            .where(eq(purchaseOrderProducts.purchaseOrderId, id));

        const { totalWithGst, totalGst } = this.getTotalProductValues(poProducts);

        const extraCharges = await this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.purchaseOrderId, id)).orderBy(asc(orderExtraCharges.id));
        const chargesGst = extraCharges.reduce((s, c) => s + Number(c.gstAmount ?? 0), 0);
        const chargesGrandTotal = extraCharges.reduce((s, c) => s + Number(c.totalAmount ?? 0), 0);

        const paymentRequestsData = await this.db
            .select({
                id: paymentRequests.id,
                requestNo: paymentRequests.requestNo,
                partyName: paymentRequests.partyName,
                amount: paymentRequests.amount,
                status: paymentRequests.status,
                paymentMode: paymentRequests.paymentMode,
                paymentAgainst: paymentRequests.paymentAgainst,
                utrNumber: paymentRequests.utrNumber,
                actualTdsDeducted: paymentRequests.actualTdsDeducted,
                createdAt: paymentRequests.createdAt,
            })
            .from(paymentRequests)
            .where(and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, id)))
            .orderBy(desc(paymentRequests.createdAt));

        const purchaseInvoicesData = await this.db
            .select({
                id: purchaseInvoices.id,
                invoiceNo: purchaseInvoices.invoiceNo,
                category: purchaseInvoices.category,
                partyName: purchaseInvoices.partyName,
                valuePreGst: purchaseInvoices.valuePreGst,
                gstAmount: purchaseInvoices.gstAmount,
                invoiceDate: purchaseInvoices.invoiceDate,
                invoiceFile: purchaseInvoices.invoiceFile,
                approvalStatus: purchaseInvoices.approvalStatus,
            })
            .from(purchaseInvoices)
            .where(eq(purchaseInvoices.purchaseOrderId, id))
            .orderBy(desc(purchaseInvoices.createdAt));

        const paidCheques = await this.db
            .select({
                id: paymentInstruments.id,
                amount: paymentInstruments.amount,
                status: paymentInstruments.status,
                paymentAgainst: instrumentChequeDetails.paymentAgainst,
                partyName: paymentInstruments.favouring,
                utrNumber: paymentInstruments.utr,
                createdAt: paymentInstruments.createdAt,
            })
            .from(paymentInstruments)
            .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .where(
                and(
                    eq(paymentInstruments.instrumentType, "Cheque"),
                    isNull(paymentInstruments.makerRequestId),
                    eq(instrumentChequeDetails.purchaseOrderId, id),
                    notInArray(paymentInstruments.status, ["PENDING", "ACCOUNTS_FORM_REJECTED", "CANCELLED_TORN", "CANCELLED"]),
                ),
            )
            .orderBy(desc(paymentInstruments.createdAt));

        const totalPaymentDone = round2(
            paymentRequestsData.filter(pr => pr.status === "payment_done").reduce((sum, pr) => sum + Number(pr.amount || 0), 0) +
            paidCheques.reduce((sum, cheque) => sum + Number(cheque.amount || 0), 0)
        );

        const totalTdsDeducted = round2(paymentRequestsData.filter(pr => pr.status === "payment_done").reduce((sum, pr) => sum + Number(pr.actualTdsDeducted || 0), 0));

        const totalPaidAfterTds = round2(totalPaymentDone - totalTdsDeducted);

        const totalPiAmount = round2(purchaseInvoicesData.reduce((sum, inv) => sum + Number(inv.valuePreGst || 0) + Number(inv.gstAmount || 0), 0));

        const closedByName = po.closedBy ? ((await this.db.select({ name: users.name }).from(users).where(eq(users.id, po.closedBy)))[0]?.name ?? null) : null;

        return {
            id: po.id,
            projectId: po.projectId,
            poNumber: po.poNumber,
            sellerName: po.sellerName,
            projectName: po.projectName,
            poDate: po.poDate,
            poApproved: po.poApproved,
            amountAfterTds: po.amountAfterTds,
            tdsAmount: po.tdsAmount,
            tdsPercentage: po.tdsPercentage,
            tdsSection: po.tdsSection,
            grandTotal: round2(totalWithGst + chargesGrandTotal),
            totalGst: round2(totalGst + chargesGst),
            extraCharges,
            totalPaymentDone,
            totalTdsDeducted,
            totalPaidAfterTds,
            totalPiAmount,
            closedAt: po.closedAt,
            closedBy: po.closedBy,
            closedByName,
            closureNote: po.closureNote,
            paymentRequests: [
                ...paymentRequestsData,
                ...paidCheques.map(cheque => ({
                    id: cheque.id,
                    requestNo: `CHQ-${cheque.id}`,
                    partyName: cheque.partyName,
                    amount: cheque.amount,
                    status: "payment_done",
                    paymentMode: "CHEQUE",
                    paymentAgainst: cheque.paymentAgainst,
                    utrNumber: cheque.utrNumber,
                    actualTdsDeducted: "0",
                    createdAt: cheque.createdAt,
                })),
            ],
            purchaseInvoices: purchaseInvoicesData,
        };
    }

    async bulkCreatePaymentRequests(id: number, items: any[], userId: number) {
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");

        const created: any[] = [];
        for (const item of items) {
            const requestNo = await this.generatePaymentRequestNumber(po.projectName ?? undefined);
            const pr = (
                await this.db
                    .insert(paymentRequests)
                    .values({
                        projectId: po.projectId,
                        source: "po",
                        sourceId: id,
                        requestNo,
                        partyName: item.accountName ?? po.sellerName ?? null,
                        accountNumber: item.accountNumber,
                        ifsc: item.ifsc,
                        amount: item.amount?.toString(),
                        paymentAgainst: "po",
                        paymentMode: "BANK_TRANSFER",
                        utrNumber: item.utr,
                        billFiles: [],
                        uploadInvoice: [],
                        uploadPI: [],
                        status: "payment_done",
                        requestedBy: userId,
                        createdAt: item.paymentDate ? new Date(item.paymentDate) : undefined,
                    })
                    .returning()
            )[0];
            created.push(pr);
        }

        this.logger.info(`Bulk created ${created.length} payment requests against PO #${id}`);
        return withLegacyPaymentRequestLinksList(created);
    }

    async bulkCreatePurchaseInvoices(id: number, items: any[], userId: number) {
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");

        const created: any[] = [];
        await this.db.transaction(async tx => {
            for (const item of items) {
                const invoiceNo = (item.invoiceNo ?? "").toString().trim();
                if (!invoiceNo) {
                    throw new BadRequestException("Invoice number is required for every purchase invoice");
                }
                const invoiceDate = (item.invoiceDate ?? "").toString().trim();
                if (!invoiceDate) {
                    throw new BadRequestException("Invoice date is required for every purchase invoice");
                }

                const pi = (
                    await tx
                        .insert(purchaseInvoices)
                        .values({
                            projectId: po.projectId,
                            purchaseOrderId: id,
                            invoiceNo,
                            category: item.category ?? po.category ?? null,
                            partyName: item.partyName ?? po.sellerName ?? null,
                            valuePreGst: item.valuePreGst?.toString(),
                            gstAmount: item.gstAmount?.toString(),
                            invoiceDate,
                            invoiceFile: Array.isArray(item.invoiceFile) ? item.invoiceFile[0] : item.invoiceFile,
                            uploadedBy: userId,
                            approvalStatus: "pending",
                        })
                        .returning()
                )[0];

                const valuePreGst = Number(pi.valuePreGst ?? 0);
                const gstAmount = Number(pi.gstAmount ?? 0);
                const totalAmount = valuePreGst + gstAmount;

                await this.cashFlowService.createInTransaction(tx, {
                    projectId: pi.projectId,
                    eventType: "invoice_uploaded",
                    amount: totalAmount.toFixed(2),
                    direction: "outflow",
                    referenceType: "purchase_invoice",
                    referenceId: pi.id,
                    referenceNo: invoiceNo,
                    gstAmount: gstAmount.toFixed(2),
                    remark: `Purchase invoice uploaded: ${invoiceNo}`,
                    createdBy: userId,
                });

                if (gstAmount > 0) {
                    await this.cashFlowService.createInTransaction(tx, {
                        projectId: pi.projectId,
                        eventType: "gst_booked",
                        amount: gstAmount.toFixed(2),
                        direction: "adjustment",
                        referenceType: "purchase_invoice",
                        referenceId: pi.id,
                        referenceNo: invoiceNo,
                        gstAmount: gstAmount.toFixed(2),
                        remark: `GST @ 18% booked on invoice ${invoiceNo}`,
                        createdBy: userId,
                    });
                }

                created.push(pi);
            }
        });

        this.logger.info(`Bulk created ${created.length} purchase invoices for PO #${id}`);
        return created;
    }

    async updatePaymentRequest(
        poId: number,
        prId: number,
        data: Partial<{
            partyName: string;
            accountNumber: string;
            ifsc: string;
            amount: string | number;
            paymentMode: string;
            utrNumber: string;
            status: string;
            paymentAgainst: string;
        }>,
        userId: number
    ) {
        const pr = await this.db
            .select()
            .from(paymentRequests)
            .where(and(eq(paymentRequests.id, prId), eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, poId)))
            .then(rows => rows[0]);
        if (!pr) throw new NotFoundException("Payment request not found");

        const [updated] = await this.db
            .update(paymentRequests)
            .set({
                ...data,
                amount: data.amount?.toString(),
                updatedAt: new Date(),
            })
            .where(eq(paymentRequests.id, prId))
            .returning();
        this.logger.info(`Payment request updated: ${prId} for PO #${poId}`);
        return updated;
    }

    async deletePaymentRequest(poId: number, prId: number, userId: number) {
        const pr = await this.db
            .select()
            .from(paymentRequests)
            .where(and(eq(paymentRequests.id, prId), eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, poId)))
            .then(rows => rows[0]);
        if (!pr) throw new NotFoundException("Payment request not found");

        await this.db.delete(paymentRequests).where(eq(paymentRequests.id, prId));
        this.logger.info(`Payment request deleted: ${prId} for PO #${poId}`);
        return { success: true };
    }

    async updatePurchaseInvoice(
        poId: number,
        piId: number,
        data: Partial<{
            category: string;
            partyName: string;
            valuePreGst: string | number;
            gstAmount: string | number;
            invoiceDate: string;
            invoiceFile: string;
        }>,
        userId: number
    ) {
        const pi = await this.db
            .select()
            .from(purchaseInvoices)
            .where(and(eq(purchaseInvoices.id, piId), eq(purchaseInvoices.purchaseOrderId, poId)))
            .then(rows => rows[0]);
        if (!pi) throw new NotFoundException("Purchase invoice not found");
        if (pi.approvalStatus !== "approved") {
            throw new BadRequestException("Purchase invoice must be approved before it can be edited");
        }

        const [updated] = await this.db
            .update(purchaseInvoices)
            .set({
                ...data,
                valuePreGst: data.valuePreGst?.toString(),
                gstAmount: data.gstAmount?.toString(),
                invoiceFile: data.invoiceFile ?? pi.invoiceFile,
                updatedAt: new Date(),
            })
            .where(eq(purchaseInvoices.id, piId))
            .returning();
        this.logger.info(`Purchase invoice updated: ${piId} for PO #${poId}`);
        return updated;
    }

    async deletePurchaseInvoice(poId: number, piId: number, userId: number) {
        const pi = await this.db
            .select()
            .from(purchaseInvoices)
            .where(and(eq(purchaseInvoices.id, piId), eq(purchaseInvoices.purchaseOrderId, poId)))
            .then(rows => rows[0]);
        if (!pi) throw new NotFoundException("Purchase invoice not found");
        if (pi.approvalStatus !== "approved") {
            throw new BadRequestException("Purchase invoice must be approved before it can be deleted");
        }

        await this.db.transaction(async tx => {
            await assertPoInvoiceRemovable(tx, poId, piId);
            await tx.delete(purchaseInvoices).where(eq(purchaseInvoices.id, piId));

            // Delete associated GST 2B reconciliation record
            await tx
                .delete(gst2bReco)
                .where(eq(gst2bReco.invoiceId, piId))
                .catch(err => this.logger.warn(`GST 2B reconciliation deletion failed for invoice #${piId}: ${err}`));
        });
        this.logger.info(`Purchase invoice deleted: ${piId} for PO #${poId}`);
        return { success: true };
    }

    private async generatePaymentRequestNumber(projectName?: string) {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const from = month >= 4 ? year.toString().slice(-2) : (year - 1).toString().slice(-2);
        const to = ((Number.parseInt(from) + 1) % 100).toString().padStart(2, "0");
        const fy = `${from}${to}`;

        const sanitizedName = projectName ? this.sanitizeProjectName(projectName) : "PROJECT";
        const prefix = `VE/${sanitizedName}/${fy}`;

        const last = await this.db
            .select({ id: paymentRequests.id, requestNo: paymentRequests.requestNo })
            .from(paymentRequests)
            .where(like(paymentRequests.requestNo, `VE/%/${fy}/PR%`))
            .orderBy(desc(paymentRequests.id));

        let next = 1;
        if (last[0]?.requestNo) {
            const match = /PR(\d{4})$/.exec(last[0].requestNo);
            if (match) next = parseInt(match[1]) + 1;
        }

        return `${prefix}/PR${next.toString().padStart(4, "0")}`;
    }

    // Regenerates the latest PO PDF (items + extra charges) after the PI form
    // has altered the order. Fire-and-forget from the invoice service.
    async regeneratePdf(id: number) {
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");
        const products = await this.db.select().from(purchaseOrderProducts).where(eq(purchaseOrderProducts.purchaseOrderId, id));
        return this.generatePdfForPO(po, products);
    }

    async retryPdfGeneration(id: number) {
        const po = (await this.db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)))[0];
        if (!po) throw new NotFoundException("Purchase Order not found");
        const products = await this.db.select().from(purchaseOrderProducts).where(eq(purchaseOrderProducts.purchaseOrderId, id));

        try {
            const result = await this.generatePdfForPO(po, products);
            return {
                status: result.generated ? "generated" : "unchanged",
                version: result.version,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`PDF generation retry failed for PO ${id}: ${message}`);
            if (error instanceof BadRequestException) throw error;
            throw new InternalServerErrorException("Purchase Order PDF generation failed. Please retry.");
        }
    }

    async listParties(type?: string) {
        const conditions = [eq(projectParties.isActive, true)];
        if (type) {
            conditions.push(eq(projectParties.type, type));
        }

        const partyRows = await this.db
            .select()
            .from(projectParties)
            .where(and(...conditions))
            .orderBy(desc(projectParties.createdAt));

        if (type && type !== "seller") {
            return partyRows.map(p => ({ ...p, source: "party" as const }));
        }

        const orgRows = await this.db
            .select({
                id: vendorOrganizations.id,
                name: vendorOrganizations.name,
                gstNo: vendorGsts.gstNo,
                msme: vendorOrganizations.msme,
                pan: vendorOrganizations.pan,
                address: vendorOrganizations.address,
                email: vendors.email,
                mobile: vendors.mobile,
                contactPerson: vendors.name,
                isActive: vendorOrganizations.status,
                createdAt: vendorOrganizations.createdAt,
            })
            .from(vendorOrganizations)
            .leftJoin(vendorGsts, eq(vendorGsts.orgId, vendorOrganizations.id))
            .leftJoin(vendors, eq(vendors.orgId, vendorOrganizations.id))
            .where(eq(vendorOrganizations.status, true))
            .orderBy(desc(vendorOrganizations.createdAt));

        type OrgRow = (typeof orgRows)[number] & { type: string; source: string };
        const orgMap = new Map<number, OrgRow>();
        for (const row of orgRows) {
            const existing = orgMap.get(row.id);
            if (existing) {
                if (!existing.gstNo && row.gstNo) existing.gstNo = row.gstNo;
                if (!existing.email && row.email) existing.email = row.email;
                if (!existing.mobile && row.mobile) existing.mobile = row.mobile;
                if (!existing.contactPerson && row.contactPerson) existing.contactPerson = row.contactPerson;
            } else {
                orgMap.set(row.id, {
                    ...row,
                    type: "seller",
                    source: "vendor_org",
                });
            }
        }

        const sellerOrgs = [...orgMap.values()];
        // Sellers exist only in vendor master now, so project_parties contributes
        // nothing here beyond ship-to addresses and other non-seller beneficiaries.
        const otherParties = partyRows.filter(p => p.type !== "seller").map(p => ({ ...p, source: "party" as const }));

        return [...sellerOrgs, ...otherParties];
    }

    // Seller picker reads vendor_organizations only - project_parties never
    // contributes here (it is ship-to only since migration 0146).
    // Organization-level only: `vendors` is 1:N per org, so joining it here and
    // keeping the first row picked an arbitrary contact person with no ORDER BY
    // to stabilise it. Persons come from listSellerPersons once a seller is chosen.
    //
    // The dropdown never needs the whole table, so this pages itself: it returns
    // `limit` rows matching `q` plus any row in `ids`. Passing the ids of rows
    // the form already has selected keeps the current selection in the response
    // even when it does not match the query - without that the picker would lose
    // its own label the moment the user types.
    async listSellerOptions(q?: string, ids?: number[], limit = 20) {
        const pattern = q?.trim() ? `%${q.trim()}%` : undefined;
        // Mirrors the columns vendor-master already searches, so a GSTIN typed
        // into the picker behaves like a GSTIN typed into the vendor list.
        const matches = pattern
            ? sql`(
                ${vendorOrganizations.name} ILIKE ${pattern} OR
                ${vendorOrganizations.pan} ILIKE ${pattern} OR
                ${vendorOrganizations.msme} ILIKE ${pattern} OR
                ${vendorOrganizations.address} ILIKE ${pattern} OR
                exists (
                    select 1 from ${vendorGsts}
                    where ${vendorGsts.orgId} = ${vendorOrganizations.id}
                      and ${vendorGsts.gstNo} ILIKE ${pattern}
                )
            )`
            : undefined;
        // The dropdown must never be limited to the currently selected row when
        // there is no search query. Always return a normal first page, then pin
        // the selected row separately if it falls outside that page.
        const conditions: SQL<unknown>[] = [eq(vendorOrganizations.status, true)];
        if (matches) conditions.push(matches);

        const selectFields = {
            id: vendorOrganizations.id,
            name: vendorOrganizations.name,
            // vendor_gsts is 1:N (one org holds 43 rows), so a join fans 482
            // orgs out to 1251 rows and duplicate ids reach the picker. A
            // correlated subquery keeps exactly one row per org instead.
            // NOTE: `${vendorOrganizations}.id` (table + "." + column) is
            // deliberate. Drizzle renders `${vendorOrganizations.id}` inside a
            // select-list sql chunk as a bare `"id"`, which the inner FROM
            // resolves to g.id - so every row returned the same first GST.
            gstNo: sql<string | null>`(
                SELECT g.gst_no FROM ${vendorGsts} g
                WHERE g.org_id = ${vendorOrganizations}.id
                ORDER BY g.id LIMIT 1
            )`,
            msme: vendorOrganizations.msme,
            pan: vendorOrganizations.pan,
            address: vendorOrganizations.address,
        };

        const rows = await this.db
            .select(selectFields)
            .from(vendorOrganizations)
            .where(and(...conditions))
            .orderBy(asc(vendorOrganizations.name), asc(vendorOrganizations.id))
            .limit(limit);

        if (!ids?.length) return rows;

        const missingIds = ids.filter(id => !rows.some(row => row.id === id));
        if (missingIds.length === 0) return rows;

        const pinnedRows = await this.db
            .select(selectFields)
            .from(vendorOrganizations)
            .where(
                and(
                    eq(vendorOrganizations.status, true),
                    inArray(vendorOrganizations.id, missingIds),
                ),
            )
            .orderBy(asc(vendorOrganizations.name), asc(vendorOrganizations.id));

        return [...pinnedRows, ...rows];
    }

    // Contact persons for one seller org. Ordered so the same person is always
    // first; the form auto-selects that row.
    async listSellerPersons(orgId: number) {
        return this.db
            .select({
                id: vendors.id,
                name: vendors.name,
                email: vendors.email,
                mobile: vendors.mobile,
            })
            .from(vendors)
            .where(eq(vendors.orgId, orgId))
            .orderBy(asc(vendors.id));
    }

    async createSellerPerson(
        orgId: number,
        body: { name?: string; mobile?: string; email?: string },
    ) {
        const name = (body.name || "").trim();
        const mobile = (body.mobile || "").trim();
        const email = (body.email || "").trim();

        if (!name) {
            throw new BadRequestException("Contact name is required");
        }
        if (!mobile && !email) {
            throw new BadRequestException("Either phone or email is required");
        }

        const org = (
            await this.db
                .select({ id: vendorOrganizations.id })
                .from(vendorOrganizations)
                .where(eq(vendorOrganizations.id, orgId))
                .limit(1)
        )[0];
        if (!org) {
            throw new NotFoundException(`Seller organization with ID ${orgId} not found`);
        }

        const duplicateConditions: SQL<unknown>[] = [];
        if (mobile) {
            duplicateConditions.push(sql`trim(${vendors.mobile}) = ${mobile}`);
        }
        if (email) {
            duplicateConditions.push(sql`lower(trim(${vendors.email})) = ${email.toLowerCase()}`);
        }

        if (duplicateConditions.length > 0) {
            const duplicate = (
                await this.db
                    .select({ id: vendors.id })
                    .from(vendors)
                    .where(and(eq(vendors.orgId, orgId), or(...duplicateConditions)))
                    .limit(1)
            )[0];
            if (duplicate) {
                throw new ConflictException("A contact with this phone or email already exists for this seller");
            }
        }

        const [created] = await this.db
            .insert(vendors)
            .values({
                orgId,
                name,
                mobile: mobile || null,
                email: email || null,
            })
            .returning();

        await this.clientDirectorySyncService.syncToClientDirectory([
            {
                name,
                email: created.email,
                phone: created.mobile,
                org: null,
            },
        ]);

        return {
            id: created.id,
            name: created.name,
            email: created.email,
            mobile: created.mobile,
        };
    }

    // GST registrations for one seller org, used by the PO/VWO seller cascade.
    // Kept on this controller (rather than /vendor-gsts) so operations users do
    // not need the vendor-master permission to open a PO/VWO form.
    async listSellerGsts(orgId: number) {
        return this.db
            .select({
                id: vendorGsts.id,
                gstNo: vendorGsts.gstNo,
                gstState: vendorGsts.gstState,
                address: sql<string | null>`COALESCE(${vendorGsts.address}, ${vendorOrganizations.address})`,
            })
            .from(vendorGsts)
            .leftJoin(vendorOrganizations, eq(vendorGsts.orgId, vendorOrganizations.id))
            .where(eq(vendorGsts.orgId, orgId))
            .orderBy(asc(vendorGsts.id));
    }

    // Ship-to picker reads project_parties only - vendor_organizations never
    // contributes here, so ids from the two tables cannot cross-wire.
    // Paged the same way listSellerOptions is: `q` rows plus whatever `ids`
    // the form already holds, so the client never downloads all 129 rows.
    async listShipToOptions(q?: string, ids?: number[], limit = 20) {
        const pattern = q?.trim() ? `%${q.trim()}%` : undefined;
        const matches = pattern
            ? sql`(
                ${projectParties.name} ILIKE ${pattern} OR
                ${projectParties.alias} ILIKE ${pattern} OR
                ${projectParties.gstNo} ILIKE ${pattern} OR
                ${projectParties.pan} ILIKE ${pattern} OR
                ${projectParties.address} ILIKE ${pattern}
            )`
            : undefined;
        // Same paging rule as the seller picker: return the normal first page,
        // then pin the selected row separately when it falls outside the page.
        const conditions: SQL<unknown>[] = [eq(projectParties.type, "ship_to"), eq(projectParties.isActive, true)];
        if (matches) conditions.push(matches);

        const selectFields = {
            id: projectParties.id,
            name: projectParties.name,
            alias: projectParties.alias,
            address: projectParties.address,
            gstNo: projectParties.gstNo,
            pan: projectParties.pan,
            contactPerson: projectParties.contactPerson,
            mobileNumber: projectParties.mobileNumber,
            email: projectParties.email,
        };

        const rows = await this.db
            .select(selectFields)
            .from(projectParties)
            .where(and(...conditions))
            .orderBy(asc(projectParties.name), asc(projectParties.id))
            .limit(limit);

        if (!ids?.length) return rows;

        const missingIds = ids.filter(id => !rows.some(row => row.id === id));
        if (missingIds.length === 0) return rows;

        const pinnedRows = await this.db
            .select(selectFields)
            .from(projectParties)
            .where(
                and(
                    eq(projectParties.type, "ship_to"),
                    eq(projectParties.isActive, true),
                    inArray(projectParties.id, missingIds),
                ),
            )
            .orderBy(asc(projectParties.name), asc(projectParties.id));

        return [...pinnedRows, ...rows];
    }

    async activateParty(id: number, source?: string) {
        if (source === "vendor_org") {
            const rows = await this.db.update(vendorOrganizations).set({ status: true, updatedAt: new Date() }).where(eq(vendorOrganizations.id, id)).returning();
            if (!rows[0]) throw new NotFoundException(`Vendor organization with ID ${id} not found`);
            return { ...rows[0], type: "seller", source: "vendor_org", isActive: true };
        }

        const rows = await this.db.update(projectParties).set({ isActive: true, updatedAt: new Date() }).where(eq(projectParties.id, id)).returning();

        if (!rows[0]) {
            throw new NotFoundException(`Party with ID ${id} not found`);
        }
        return { ...rows[0], source: "party" };
    }

    async deactivateParty(id: number, source?: string) {
        if (source === "vendor_org") {
            const rows = await this.db.update(vendorOrganizations).set({ status: false, updatedAt: new Date() }).where(eq(vendorOrganizations.id, id)).returning();
            if (!rows[0]) throw new NotFoundException(`Vendor organization with ID ${id} not found`);
            return { ...rows[0], type: "seller", source: "vendor_org", isActive: false };
        }

        const rows = await this.db.update(projectParties).set({ isActive: false, updatedAt: new Date() }).where(eq(projectParties.id, id)).returning();

        if (!rows[0]) {
            throw new NotFoundException(`Party with ID ${id} not found`);
        }
        return { ...rows[0], source: "party" };
    }

    async updateParty(id: number, body: any) {
        const source = body?.source;

        if (source === "vendor_org") {
            const name = body.name === undefined ? undefined : normalizeVendorName(body.name);
            if (name !== undefined && !name) {
                throw new BadRequestException("Seller name is required");
            }
            try {
                const rows = await this.db
                    .update(vendorOrganizations)
                    .set({
                        name: name ?? undefined,
                        msme: body.msme ?? undefined,
                        pan: body.pan ?? undefined,
                        address: body.address ?? undefined,
                        updatedAt: new Date(),
                    })
                    .where(eq(vendorOrganizations.id, id))
                    .returning();
                if (!rows[0]) throw new NotFoundException(`Vendor organization with ID ${id} not found`);

                return { ...rows[0], type: "seller", source: "vendor_org", isActive: rows[0].status };
            } catch (error) {
                if (isUniqueViolation(error)) {
                    throw new ConflictException(`A seller named "${name}" already exists`);
                }
                throw error;
            }
        }

        const [existing] = await this.db.select().from(projectParties).where(eq(projectParties.id, id)).limit(1);

        if (!existing) {
            throw new NotFoundException(`Party with ID ${id} not found`);
        }

        const rows = await this.db
            .update(projectParties)
            .set({
                name: body.name ?? undefined,
                alias: body.alias ?? undefined,
                email: body.email ?? undefined,
                address: body.address ?? undefined,
                gstNo: body.gstNo ?? undefined,
                pan: body.pan ?? undefined,
                msme: body.msme ?? undefined,
                type: body.type ?? undefined,
                contactPerson: body.contact_person ?? undefined,
                mobileNumber: body.mobile_number ?? undefined,
                updatedAt: new Date(),
            })
            .where(eq(projectParties.id, id))
            .returning();

        if (!rows[0]) {
            throw new NotFoundException(`Party with ID ${id} not found`);
        }

        if (rows[0].name) {
            await this.clientDirectorySyncService.syncToClientDirectory([
                {
                    name: rows[0].name,
                    email: rows[0].email,
                    phone: rows[0].mobileNumber || null,
                    org: null,
                },
            ]);
        }

        return { ...rows[0], source: "party" as const };
    }
}
