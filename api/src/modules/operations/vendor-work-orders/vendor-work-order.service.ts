import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, InternalServerErrorException, NotFoundException } from "@nestjs/common";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { and, eq, like, desc, asc, sql, inArray, isNull, isNotNull, ne, notInArray, or, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { rename, readFile } from "node:fs/promises";

import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";
import { PdfGeneratorService } from "@/modules/pdf/pdf-generator.service";
import { CashFlowService } from "@/modules/operations/cash-flows/cash-flow.service";

import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import { projects } from "@/db/schemas/master/projects.schema";
import { vendorWorkOrderItems } from "@/db/schemas/operations/vendor-work-order-items.schema";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { purchaseInvoiceItems } from "@/db/schemas/operations/purchase-invoice-items.schema";
import { gst2bReco } from "@/db/schemas/operations/gst2b-reco.schema";
import { orderExtraCharges } from "@/db/schemas/operations/order-extra-charges.schema";
import { paymentRequests } from "@/db/schemas/operations";
import { instrumentChequeDetails, paymentInstruments, paymentRequests as biPaymentRequests } from "@/db/schemas/tendering/payment-requests.schema";
import { withLegacyPaymentRequestLinksList } from "@/modules/operations/payment-requests/helpers/payment-request-link";
import { projectParties } from "@/db/schemas/operations/project-parties.schema";
import { vendorOrganizations } from "@/db/schemas/vendors/vendor-organizations.schema";
import { vendors } from "@/db/schemas/vendors/vendors.schema";
import { vendorGsts } from "@/db/schemas/vendors/vendor-gsts.schema";
import { normalizeVendorName, isUniqueViolation } from "@/modules/master/vendor-master/vendor-name.util";
import { woBasicDetails } from "@/db/schemas/operations/work-order.schema";
import { users } from "@/db/schemas";

import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { OperationNotificationService } from "@/modules/operations/operation-notification.service";
import { round2, CLOSURE_TOLERANCE } from "@/utils/money.util";
import { getGstStateNameFromGstin, normalizeGstin } from "@/utils/gst.util";
import { computeVendorWorkOrderContentHash } from "@/modules/operations/vendor-dispatch/vendor-document-hash.util";

import { evaluateStage1Approval } from "@/modules/operations/purchase-orders/stage1-approval.policy";

@Injectable()
export class VendorWorkOrderService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        private readonly pdfGenerator: PdfGeneratorService,
        private readonly notifications: OperationNotificationService,
        private readonly cashFlowService: CashFlowService
    ) {}

    async generateWONumber(projectName?: string) {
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
                id: vendorWorkOrders.id,
                woNumber: vendorWorkOrders.woNumber,
            })
            .from(vendorWorkOrders)
            .where(like(vendorWorkOrders.woNumber, `VE/%/${fy}/WO%`))
            .orderBy(desc(vendorWorkOrders.id));

        let next = 1;
        if (last[0]?.woNumber) {
            const match = last[0].woNumber.match(/WO(\d{4})$/);
            if (match) next = parseInt(match[1]) + 1;
        }

        return `${prefix}/WO${next.toString().padStart(4, "0")}`;
    }

    private normalizeInventoryItemId(value: unknown): number | null {
        const id = Number(value);
        return Number.isInteger(id) && id > 0 ? id : null;
    }

    /**
     * Item code and HSN are snapshotted from Item Master for linked items, mirroring the PO flow.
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

    async create(body: any, userId: number) {
        const woNumber = await this.generateWONumber(body.projectName);

        const tenderId = body.tenderId ?? null;
        // Tenderless orders are supported. Only look up the WO team when a
        // tender is actually supplied.
        const [woBasic] = tenderId !== null
            ? await this.db.select({ team: woBasicDetails.team }).from(woBasicDetails).where(eq(woBasicDetails.tenderId, tenderId)).limit(1)
            : [];

        const wo = (
            await this.db
                .insert(vendorWorkOrders)
                .values({
                    tenderId,
                    woNumber,
                    woDate: body.woDate,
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
                    category: body.category,

                    termsAndConditions: body.termsAndConditions
                        ? typeof body.termsAndConditions === "string"
                            ? JSON.parse(body.termsAndConditions)
                            : body.termsAndConditions
                        : [],
                    scopeOfWork: body.scopeOfWork,
                    accessoriesPackagingListAttachments: body.accessoriesPackagingListAttachments,
                    remarks: body.remarks,
                    certRecipient: body.certRecipient,
                    certRecipients: body.certRecipients ?? [],
                    woRaisedBy: userId,
                    team: woBasic?.team,
                    projectId: body.projectId,
                })
                .returning()
        )[0];

        await this.syncParty(body);

        if (body.products && body.products.length > 0) {
            const inventoryMeta = await this.resolveInventoryMeta(body.products);
            for (const product of body.products) {
                const qty = Number(product.qty);
                const rate = Number(product.rate);
                const gstRate = Number(product.gstRate);
                const taxableAmount = Number((qty * rate).toFixed(2));
                const gstAmount = Number(((taxableAmount * gstRate) / 100).toFixed(2));
                const totalAmount = Number((taxableAmount + gstAmount).toFixed(2));
                const inventoryItemId = this.normalizeInventoryItemId(product.inventoryItemId);
                const meta = inventoryItemId ? inventoryMeta.get(inventoryItemId) : undefined;
                const itemCodeInput = typeof product.itemCode === "string" ? product.itemCode.trim() : "";
                const hsnSacInput = typeof product.hsnSac === "string" ? product.hsnSac.trim() : "";

                await this.db.insert(vendorWorkOrderItems).values({
                    vendorWorkOrderId: wo.id,
                    inventoryItemId,
                    itemCode: meta?.itemCode ?? (itemCodeInput || null),
                    description: product.description,
                    hsnSac: hsnSacInput || meta?.hsnCode || null,
                    qty: qty.toFixed(2),
                    rate: rate.toFixed(2),
                    taxableAmount: taxableAmount.toFixed(2),
                    gstRate: gstRate.toFixed(2),
                    gstAmount: gstAmount.toFixed(2),
                    totalAmount: totalAmount.toFixed(2),
                });
            }
        }

        this.logger.info(`Vendor Work Order created: ${woNumber}`);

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
            .notifyVwoCreated({
                vendorWorkOrderId: wo.id,
                woNumber,
                sellerName: normalizeVendorName(body.sellerName),
                grandTotal: grandTotal.toFixed(2),
                projectName: body.projectName,
                teamId: wo.team ?? null,
                createdBy: userId,
            })
            .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));

        this.generatePdfForWO(wo, body.products).catch(err => {
            this.logger.error(`Failed to generate VWO PDF: ${err.message}`);
        });

        if (wo.projectId) {
            await this.cashFlowService
                .create({
                    projectId: wo.projectId,
                    eventType: "vwo_created",
                    amount: grandTotal.toString(),
                    direction: "outflow",
                    referenceType: "vendor_work_order",
                    referenceId: wo.id,
                    referenceNo: woNumber ?? `VWO #${wo.id}`,
                    remark: `VWO created: ${woNumber}`,
                    createdBy: userId,
                })
                .catch(err => this.logger.warn(`Cash flow creation failed for VWO #${wo.id}: ${err}`));
        }

        return this.getById(wo.id);
    }

    async update(id: number, body: any, userId: number) {
        const existing = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Vendor Work Order not found");

        // if (existing.woApproved === true) {
        //     throw new BadRequestException("Cannot edit an approved Vendor Work Order. Only rejected or pending VWOs can be updated.");
        // }

        const wasRejected = existing.woApproved === false;
        const isUnapproved = existing.woApproved !== true;

        const updated = (
            await this.db
                .update(vendorWorkOrders)
                .set({
                    woDate: body.woDate,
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
                    category: body.category,
                    termsAndConditions: body.termsAndConditions
                        ? typeof body.termsAndConditions === "string"
                            ? JSON.parse(body.termsAndConditions)
                            : body.termsAndConditions
                        : [],
                    scopeOfWork: body.scopeOfWork,
                    accessoriesPackagingListAttachments: body.accessoriesPackagingListAttachments,
                    remarks: body.remarks,
                    certRecipient: body.certRecipient,
                    certRecipients: body.certRecipients ?? [],
                    ...(isUnapproved && {
                        tlStatus: 0,
                        tlComment: null,
                        tlFeedback: null,
                    }),
                    ...(wasRejected && {
                        woApproved: null,
                        tdsSection: null,
                        tdsPercentage: null,
                        tdsAmount: null,
                        amountAfterTds: null,
                        woApprovalRemark: null,
                    }),
                    updatedAt: sql`now()`,
                })
                .where(eq(vendorWorkOrders.id, id))
                .returning()
        )[0];

        await this.syncParty(body);

        await this.db.delete(vendorWorkOrderItems).where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));

        if (body.products && body.products.length > 0) {
            const inventoryMeta = await this.resolveInventoryMeta(body.products);
            for (const product of body.products) {
                const qty = Number(product.qty);
                const rate = Number(product.rate);
                const gstRate = Number(product.gstRate);
                const taxableAmount = Number((qty * rate).toFixed(2));
                const gstAmount = Number(((taxableAmount * gstRate) / 100).toFixed(2));
                const totalAmount = Number((taxableAmount + gstAmount).toFixed(2));
                const inventoryItemId = this.normalizeInventoryItemId(product.inventoryItemId);
                const meta = inventoryItemId ? inventoryMeta.get(inventoryItemId) : undefined;
                const itemCodeInput = typeof product.itemCode === "string" ? product.itemCode.trim() : "";
                const hsnSacInput = typeof product.hsnSac === "string" ? product.hsnSac.trim() : "";

                await this.db.insert(vendorWorkOrderItems).values({
                    vendorWorkOrderId: id,
                    inventoryItemId,
                    itemCode: meta?.itemCode ?? (itemCodeInput || null),
                    description: product.description,
                    hsnSac: hsnSacInput || meta?.hsnCode || null,
                    qty: qty.toFixed(2),
                    rate: rate.toFixed(2),
                    taxableAmount: taxableAmount.toFixed(2),
                    gstRate: gstRate.toFixed(2),
                    gstAmount: gstAmount.toFixed(2),
                    totalAmount: totalAmount.toFixed(2),
                });
            }
        }

        this.logger.info(`Vendor Work Order updated: ${existing.woNumber}`);

        const updatedGrandTotal = (body.products || []).reduce((sum: number, p: any) => {
            const qty = Number(p.qty);
            const rate = Number(p.rate);
            const gstRate = Number(p.gstRate);
            const taxable = qty * rate;
            const gst = (taxable * gstRate) / 100;
            return sum + taxable + gst;
        }, 0);

        this.notifications
            .notifyVwoUpdated({
                vendorWorkOrderId: id,
                woNumber: existing.woNumber ?? `#${id}`,
                sellerName: normalizeVendorName(body.sellerName),
                projectName: existing.projectName,
                grandTotal: updatedGrandTotal.toFixed(2),
                teamId: existing.team ?? null,
                updatedBy: userId,
            })
            .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));

        this.generatePdfForWO(updated, body.products).catch(err => {
            this.logger.error(`Failed to regenerate VWO PDF: ${err.message}`);
        });

        return this.getById(id);
    }

    async getById(id: number, actor?: ValidatedUser) {
        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        if (!wo) throw new NotFoundException("Vendor Work Order not found");

        const items = await this.db.select().from(vendorWorkOrderItems).where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));

        const rawTotal = items.reduce(
            (acc, item) => ({
                totalAmount: acc.totalAmount + Number(item.taxableAmount),
                totalGstAmt: acc.totalGstAmt + Number(item.gstAmount),
                grandTotal: acc.grandTotal + Number(item.totalAmount),
            }),
            { totalAmount: 0, totalGstAmt: 0, grandTotal: 0 }
        );

        const extraCharges = await this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.vendorWorkOrderId, id)).orderBy(asc(orderExtraCharges.id));

        const extraChargesTotals = extraCharges.reduce(
            (acc, c) => {
                acc.total += Number(c.taxableAmount ?? 0);
                acc.totalGst += Number(c.gstAmount ?? 0);
                acc.totalWithGst += Number(c.totalAmount ?? 0);
                return acc;
            },
            { total: 0, totalGst: 0, totalWithGst: 0 }
        );

        const itemTotals = {
            total: rawTotal.totalAmount,
            totalGst: rawTotal.totalGstAmt,
            totalWithGst: rawTotal.grandTotal,
        };

        const total = {
            total: rawTotal.totalAmount + extraChargesTotals.total,
            totalGst: rawTotal.totalGstAmt + extraChargesTotals.totalGst,
            totalWithGst: rawTotal.grandTotal + extraChargesTotals.totalWithGst,
            // Explicit breakdown so Stage 2 TDS uses the item base, not charges.
            itemsTaxable: itemTotals.total,
            itemsGst: itemTotals.totalGst,
            extraChargesTaxable: extraChargesTotals.total,
            extraChargesGst: extraChargesTotals.totalGst,
        };

        const receivedByItem = new Map<number, number>();
        if (items.length > 0) {
            const receivedRows = await this.db
                .select({
                    sourceId: purchaseInvoiceItems.vendorWorkOrderItemId,
                    receivedQty: sql<string>`COALESCE(SUM(${purchaseInvoiceItems.qtyReceived}::numeric), 0)`,
                })
                .from(purchaseInvoiceItems)
                .where(inArray(purchaseInvoiceItems.vendorWorkOrderItemId, items.map(item => item.id)))
                .groupBy(purchaseInvoiceItems.vendorWorkOrderItemId);
            for (const row of receivedRows) {
                if (row.sourceId != null) receivedByItem.set(Number(row.sourceId), Number(row.receivedQty ?? 0));
            }
        }

        const enrichedProducts = items.map(product => {
            const itemTotal = Number(product.rate) * Number(product.qty);
            const itemTotalGst = (itemTotal * Number(product.gstRate)) / 100;
            const itemTotalWithGst = itemTotal + itemTotalGst;
            const orderedQty = Number(product.qty);
            const receivedQty = receivedByItem.get(Number(product.id)) ?? 0;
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
        let creatorTeamId: number | null = wo.team != null ? Number(wo.team) : null;
        let raiserRoleId: number | null = null;
        if (wo.woRaisedBy) {
            const [raisedByUser] = await this.db
                .select({
                    name: users.name,
                    primaryTeamId: users.primaryTeamId,
                    team: users.team,
                    roleId: users.roleId,
                })
                .from(users)
                .where(eq(users.id, wo.woRaisedBy));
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
            .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id)))
            .orderBy(desc(paymentRequests.createdAt));

        // BI payment cheques raised from Operations > Raise Payment are not
        // stored in operations.payment_requests; surface them alongside the
        // maker entries in the VWO's Payment Requests section.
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
                eq(instrumentChequeDetails.vendorWorkOrderId, id),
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
            .where(eq(purchaseInvoices.vendorWorkOrderId, id))
            .orderBy(desc(purchaseInvoices.createdAt));

        return {
            ...wo,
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
                          raisedById: wo.woRaisedBy,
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

    async getAll(status?: string, section?: string, user?: any) {
        const conditions: any[] = [];
        if (section === "operations" && user && user.dataScope !== "all") {
            if (user.teamId) {
                conditions.push(eq(vendorWorkOrders.team, user.teamId));
            }
        }

        const effectiveAmount = sql`COALESCE(${vendorWorkOrders.amountAfterTds}::numeric, (SELECT SUM(total_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0))`;
        const paymentDoneTotal = sql`(SELECT COALESCE(SUM(amount::numeric), 0) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status = 'payment_done') + (SELECT COALESCE(SUM(pi.amount::numeric), 0) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED'))`;
        const piTotal = sql`(SELECT COALESCE(SUM(value_pre_gst::numeric + gst_amount::numeric), 0) FROM project_purchase_invoices WHERE vendor_work_order_id = ${vendorWorkOrders.id})`;
        const closureGrossTotal = sql`ROUND((
            CASE
                WHEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}) > 0
                THEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id})
                    + (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id})
                ELSE COALESCE(${vendorWorkOrders.amountAfterTds}::numeric, 0) + COALESCE(${vendorWorkOrders.tdsAmount}::numeric, 0)
            END
        ), 2)`;
        const readyToCloseCondition = sql`
            ${vendorWorkOrders.woApproved} = true
            AND ${vendorWorkOrders.closedAt} IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM project_payment_requests
                WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status <> 'payment_done'
            )
            AND NOT EXISTS (
                SELECT 1 FROM payment_instruments pi
                JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id
                WHERE pi.instrument_type = 'Cheque'
                  AND pi.maker_request_id IS NULL
                  AND icd.vendor_work_order_id = ${vendorWorkOrders.id}
                  AND pi.status = 'PENDING'
            )
            AND ABS(${closureGrossTotal} - ROUND(${paymentDoneTotal}, 2)) < ${CLOSURE_TOLERANCE}
            AND ABS(${closureGrossTotal} - ROUND(${piTotal}, 2)) < ${CLOSURE_TOLERANCE}
        `;

        if (status === "pending") {
            conditions.push(isNull(vendorWorkOrders.woApproved));
        } else if (status === "tl-pending") {
            conditions.push(sql`${vendorWorkOrders.woApproved} IS NULL AND ${vendorWorkOrders.tlStatus} <> 1`);
        } else if (status === "accounts-pending") {
            conditions.push(sql`${vendorWorkOrders.woApproved} IS NULL AND ${vendorWorkOrders.tlStatus} = 1`);
        } else if (status === "approved") {
            // approved but not yet closed: payment progress no longer separates
            // these two tabs, `closed_at` does (see closeVendorWorkOrder).
            conditions.push(sql`${vendorWorkOrders.woApproved} = true AND ${vendorWorkOrders.closedAt} IS NULL`);
        } else if (status === "rejected") {
            conditions.push(eq(vendorWorkOrders.woApproved, false));
        } else if (status === "new") {
            conditions.push(sql`${vendorWorkOrders.woApproved} IS NOT FALSE`);
        } else if (status === "closed") {
            conditions.push(isNotNull(vendorWorkOrders.closedAt));
        } else if (status === "invoice-pending") {
            conditions.push(
                sql`${vendorWorkOrders.woApproved} = true AND ${vendorWorkOrders.closedAt} IS NULL AND ${paymentDoneTotal} >= ${effectiveAmount} AND ${piTotal} < ${effectiveAmount}`
            );
        } else if (status === "ready-to-close") {
            // Mirrors checkClosure() / closeVendorWorkOrder(): approved and not
            // closed, all payment requests settled, no pending cheques, and
            // gross value reconciled with both payments and invoices.
            conditions.push(readyToCloseCondition);
        }

        const rows = await this.db
            .select({
                id: vendorWorkOrders.id,
                projectId: vendorWorkOrders.projectId,
                projectName: vendorWorkOrders.projectName,
                projectCode: projects.projectCode,
                woNumber: vendorWorkOrders.woNumber,
                sellerName: vendorWorkOrders.sellerName,
                sellerGstNo: vendorWorkOrders.sellerGstNo,
                vendorContactPersonName: vendorWorkOrders.vendorContactPersonName,
                vendorContactPersonPhone: vendorWorkOrders.vendorContactPersonPhone,
                vendorContactPersonEmail: vendorWorkOrders.vendorContactPersonEmail,
                shipToName: vendorWorkOrders.shipToName,
                shippingAddress: vendorWorkOrders.shippingAddress,
                shipToGst: vendorWorkOrders.shipToGst,
                shipToPan: vendorWorkOrders.shipToPan,
                woDate: vendorWorkOrders.woDate,
                woRaisedBy: users.name,
                creatorTeamId: sql<number | null>`COALESCE(${users.primaryTeamId}, ${users.team}, ${vendorWorkOrders.team})`,
                createdAt: vendorWorkOrders.createdAt,
                tdsPercentage: vendorWorkOrders.tdsPercentage,
                tdsSection: vendorWorkOrders.tdsSection,
                tdsAmount: vendorWorkOrders.tdsAmount,
                amountAfterTds: vendorWorkOrders.amountAfterTds,
                tlStatus: vendorWorkOrders.tlStatus,
                tlComment: vendorWorkOrders.tlComment,
                tlFeedback: vendorWorkOrders.tlFeedback,
                woApproved: vendorWorkOrders.woApproved,
                woApprovalRemark: vendorWorkOrders.woApprovalRemark,
                closedAt: vendorWorkOrders.closedAt,
                totalAmount: sql<number>`COALESCE((SELECT SUM(CAST(taxable_amount AS numeric)) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(CAST(taxable_amount AS numeric)) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                totalGstAmt: sql<number>`COALESCE((SELECT SUM(CAST(gst_amount AS numeric)) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(CAST(gst_amount AS numeric)) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                grandTotal: sql<number>`COALESCE((SELECT SUM(CAST(total_amount AS numeric)) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(CAST(total_amount AS numeric)) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                extraChargesTaxable: sql<number>`COALESCE((SELECT SUM(CAST(taxable_amount AS numeric)) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                extraChargesGst: sql<number>`COALESCE((SELECT SUM(CAST(gst_amount AS numeric)) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                extraChargesTotal: sql<number>`COALESCE((SELECT SUM(CAST(total_amount AS numeric)) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                totalVwiAmount: sql<number>`COALESCE((SELECT SUM(value_pre_gst::numeric + gst_amount::numeric) FROM project_purchase_invoices WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                totalVwiCount: sql<number>`COALESCE((SELECT COUNT(*) FROM project_purchase_invoices WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                totalPaymentRequested: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status != 'rejected'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                totalPaymentDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status = 'payment_done'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                generatedPdfVersions: vendorWorkOrders.generatedPdfVersions,
            })
            .from(vendorWorkOrders)
            .leftJoin(users, eq(vendorWorkOrders.woRaisedBy, users.id))
            .leftJoin(projects, eq(projects.id, vendorWorkOrders.projectId))
            .where(conditions.length > 0 ? and(...conditions) : undefined)
            .orderBy(desc(vendorWorkOrders.id));

        return rows;
    }

    async getApprovalCounts(section?: string, user?: any) {
        const teamCondition = section === "operations" && user && user.dataScope !== "all" && user.teamId ? eq(vendorWorkOrders.team, user.teamId) : undefined;

        const baseQuery = () => this.db.select({ id: vendorWorkOrders.id }).from(vendorWorkOrders).leftJoin(users, eq(users.id, vendorWorkOrders.woRaisedBy));

        const buildCount = async (condition: any) => {
            const q = baseQuery().where(teamCondition ? and(teamCondition, condition) : condition);
            const rows = await q;
            return rows.length;
        };

        const effectiveAmount = sql`COALESCE(${vendorWorkOrders.amountAfterTds}::numeric, (SELECT SUM(total_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0))`;
        const paymentDoneTotal = sql`(SELECT COALESCE(SUM(amount::numeric), 0) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status = 'payment_done') + (SELECT COALESCE(SUM(pi.amount::numeric), 0) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED'))`;
        const piTotal = sql`(SELECT COALESCE(SUM(value_pre_gst::numeric + gst_amount::numeric), 0) FROM project_purchase_invoices WHERE vendor_work_order_id = ${vendorWorkOrders.id})`;
        const closureGrossTotal = sql`ROUND((
            CASE
                WHEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}) > 0
                THEN (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id})
                    + (SELECT COALESCE(SUM(total_amount::numeric), 0) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id})
                ELSE COALESCE(${vendorWorkOrders.amountAfterTds}::numeric, 0) + COALESCE(${vendorWorkOrders.tdsAmount}::numeric, 0)
            END
        ), 2)`;
        const readyToCloseCondition = sql`
            ${vendorWorkOrders.woApproved} = true
            AND ${vendorWorkOrders.closedAt} IS NULL
            AND NOT EXISTS (
                SELECT 1 FROM project_payment_requests
                WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status <> 'payment_done'
            )
            AND NOT EXISTS (
                SELECT 1 FROM payment_instruments pi
                JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id
                WHERE pi.instrument_type = 'Cheque'
                  AND pi.maker_request_id IS NULL
                  AND icd.vendor_work_order_id = ${vendorWorkOrders.id}
                  AND pi.status = 'PENDING'
            )
            AND ABS(${closureGrossTotal} - ROUND(${paymentDoneTotal}, 2)) < ${CLOSURE_TOLERANCE}
            AND ABS(${closureGrossTotal} - ROUND(${piTotal}, 2)) < ${CLOSURE_TOLERANCE}
        `;

        const [pending, tlPending, accountsPending, approved, newCount, rejected, closedCount, invoicePendingCount, readyToCloseCount] = await Promise.all([
            buildCount(isNull(vendorWorkOrders.woApproved)),
            buildCount(sql`${vendorWorkOrders.woApproved} IS NULL AND ${vendorWorkOrders.tlStatus} <> 1`),
            buildCount(sql`${vendorWorkOrders.woApproved} IS NULL AND ${vendorWorkOrders.tlStatus} = 1`),
            buildCount(sql`${vendorWorkOrders.woApproved} = true AND ${vendorWorkOrders.closedAt} IS NULL`),
            buildCount(sql`${vendorWorkOrders.woApproved} IS NOT FALSE`),
            buildCount(eq(vendorWorkOrders.woApproved, false)),
            buildCount(isNotNull(vendorWorkOrders.closedAt)),
            buildCount(
                sql`${vendorWorkOrders.woApproved} = true AND ${vendorWorkOrders.closedAt} IS NULL AND ${paymentDoneTotal} >= ${effectiveAmount} AND ${piTotal} < ${effectiveAmount}`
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

    async getByProject(projectId: number) {
        const rows = await this.db
            .select({
                id: vendorWorkOrders.id,
                projectId: vendorWorkOrders.projectId,
                projectName: vendorWorkOrders.projectName,
                projectCode: projects.projectCode,
                woNumber: vendorWorkOrders.woNumber,
                woDate: vendorWorkOrders.woDate,
                sellerName: vendorWorkOrders.sellerName,
                sellerGstNo: vendorWorkOrders.sellerGstNo,
                vendorContactPersonName: vendorWorkOrders.vendorContactPersonName,
                vendorContactPersonPhone: vendorWorkOrders.vendorContactPersonPhone,
                vendorContactPersonEmail: vendorWorkOrders.vendorContactPersonEmail,
                shipToName: vendorWorkOrders.shipToName,
                shippingAddress: vendorWorkOrders.shippingAddress,
                shipToGst: vendorWorkOrders.shipToGst,
                shipToPan: vendorWorkOrders.shipToPan,
                woRaisedBy: vendorWorkOrders.woRaisedBy,
                team: vendorWorkOrders.team,
                tdsPercentage: vendorWorkOrders.tdsPercentage,
                tdsSection: vendorWorkOrders.tdsSection,
                tdsAmount: vendorWorkOrders.tdsAmount,
                amountAfterTds: vendorWorkOrders.amountAfterTds,
                tlStatus: vendorWorkOrders.tlStatus,
                tlComment: vendorWorkOrders.tlComment,
                tlFeedback: vendorWorkOrders.tlFeedback,
                woApproved: vendorWorkOrders.woApproved,
                woApprovalRemark: vendorWorkOrders.woApprovalRemark,
                closedAt: vendorWorkOrders.closedAt,
                generatedPdfVersions: vendorWorkOrders.generatedPdfVersions,
            })
            .from(vendorWorkOrders)
            .leftJoin(projects, eq(projects.id, vendorWorkOrders.projectId))
            .where(eq(vendorWorkOrders.projectId, projectId))
            .orderBy(desc(vendorWorkOrders.id));

        const enriched = await Promise.all(
            rows.map(async wo => {
                const items = await this.db.select().from(vendorWorkOrderItems).where(eq(vendorWorkOrderItems.vendorWorkOrderId, wo.id));

                const charges = await this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.vendorWorkOrderId, wo.id));
                const chargesTotals = charges.reduce(
                    (acc, c) => ({
                        taxable: acc.taxable + Number(c.taxableAmount),
                        gst: acc.gst + Number(c.gstAmount),
                        total: acc.total + Number(c.totalAmount),
                    }),
                    { taxable: 0, gst: 0, total: 0 }
                );

                const totals = items.reduce(
                    (acc, item) => ({
                        totalAmount: acc.totalAmount + Number(item.taxableAmount),
                        totalGstAmt: acc.totalGstAmt + Number(item.gstAmount),
                        grandTotal: acc.grandTotal + Number(item.totalAmount),
                    }),
                    { totalAmount: 0, totalGstAmt: 0, grandTotal: 0 }
                );
                totals.totalAmount += chargesTotals.taxable;
                totals.totalGstAmt += chargesTotals.gst;
                totals.grandTotal += chargesTotals.total;

                const [invoiceTotals] = await this.db
                    .select({
                        totalVwiAmount: sql<number>`COALESCE(SUM(value_pre_gst::numeric + gst_amount::numeric), 0)`,
                        totalVwiCount: sql<number>`COUNT(*)`,
                    })
                    .from(purchaseInvoices)
                    .where(eq(purchaseInvoices.vendorWorkOrderId, wo.id));

                const [paymentTotals] = await this.db
                    .select({
                        totalPaymentRequested: sql<number>`COALESCE(SUM(amount::numeric), 0)`,
                        totalPaymentDone: sql<number>`COALESCE(SUM(CASE WHEN status = 'payment_done' THEN amount::numeric END), 0)`,
                    })
                    .from(paymentRequests)
                    .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, wo.id), ne(paymentRequests.status, "rejected")));

                const [chequeTotals] = await this.db
                    .select({
                        totalRequested: sql<number>`COALESCE(SUM(${paymentInstruments.amount}::numeric) FILTER (WHERE ${paymentInstruments.status} NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                        totalDone: sql<number>`COALESCE(SUM(${paymentInstruments.amount}::numeric) FILTER (WHERE ${paymentInstruments.status} NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                    })
                    .from(paymentInstruments)
                    .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
                    .where(
                        and(
                            eq(paymentInstruments.instrumentType, "Cheque"),
                            isNull(paymentInstruments.makerRequestId),
                            eq(instrumentChequeDetails.vendorWorkOrderId, wo.id),
                        ),
                    );

                const [raisedByUser] = wo.woRaisedBy
                    ? await this.db
                          .select({
                              name: users.name,
                              primaryTeamId: users.primaryTeamId,
                              team: users.team,
                          })
                          .from(users)
                          .where(eq(users.id, wo.woRaisedBy))
                    : [];

                const creatorTeamId =
                    raisedByUser?.primaryTeamId != null
                        ? Number(raisedByUser.primaryTeamId)
                        : raisedByUser?.team != null
                          ? Number(raisedByUser.team)
                          : wo.team != null
                            ? Number(wo.team)
                            : null;

                return {
                    ...wo,
                    creatorTeamId,
                    products: items,
                    ...totals,
                    totalVwiAmount: invoiceTotals?.totalVwiAmount || 0,
                    totalVwiCount: invoiceTotals?.totalVwiCount || 0,
                    totalPaymentRequested: Number(paymentTotals?.totalPaymentRequested || 0) + Number(chequeTotals?.totalRequested || 0),
                    totalPaymentDone: Number(paymentTotals?.totalPaymentDone || 0) + Number(chequeTotals?.totalDone || 0),
                    woRaisedBy: raisedByUser?.name || "—",
                };
            })
        );

        return enriched;
    }

    async checkClosure(id: number) {
        const wo = (await this.db.select().from(vendorWorkOrders).where(eq(vendorWorkOrders.id, id)))[0];
        if (!wo) throw new NotFoundException("Vendor Work Order not found");

        const paymentRequestsData = await this.db
            .select({
                id: paymentRequests.id,
                requestNo: paymentRequests.requestNo,
                amount: paymentRequests.amount,
                status: paymentRequests.status,
                paymentAgainst: paymentRequests.paymentAgainst,
            })
            .from(paymentRequests)
            .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id), ne(paymentRequests.status, "payment_done")))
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
                    eq(instrumentChequeDetails.vendorWorkOrderId, id),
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
            .where(eq(purchaseInvoices.vendorWorkOrderId, id))
            .orderBy(desc(purchaseInvoices.createdAt));

        const advancePaid = paymentRequestsData.some(pr => pr.paymentAgainst?.toLowerCase().includes("advance"));

        // Sums are computed in SQL (exact numeric) instead of JS floats so the
        // API gate can never disagree with the closure page's rounded values.
        // NOTE: drizzle renders a column reference inside a raw `sql` subquery as a
        // bare column name (e.g. `"id"`), so correlated references to the outer
        // table would bind to the subquery's own table and always return 0. The id
        // is therefore bound as a parameter instead:
        const [itemTotals] = await this.db
            .select({
                total: sql<string>`COALESCE(SUM(${vendorWorkOrderItems.totalAmount}::numeric), 0)`,
            })
            .from(vendorWorkOrderItems)
            .where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));

        const [chargesTotals] = await this.db
            .select({
                total: sql<string>`COALESCE(SUM(${orderExtraCharges.totalAmount}::numeric), 0)`,
            })
            .from(orderExtraCharges)
            .where(eq(orderExtraCharges.vendorWorkOrderId, id));

        const [paymentTotals] = await this.db
            .select({
                gross: sql<string>`COALESCE(SUM(${paymentRequests.amount}::numeric), 0)`,
                tds: sql<string>`COALESCE(SUM(${paymentRequests.actualTdsDeducted}::numeric), 0)`,
            })
            .from(paymentRequests)
            .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id), eq(paymentRequests.status, "payment_done")));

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
                    eq(instrumentChequeDetails.vendorWorkOrderId, id),
                    notInArray(paymentInstruments.status, ["PENDING", "ACCOUNTS_FORM_REJECTED", "CANCELLED_TORN", "CANCELLED"]),
                ),
            );

        const [invoiceTotals] = await this.db
            .select({
                invoiced: sql<string>`COALESCE(SUM(${purchaseInvoices.valuePreGst}::numeric + ${purchaseInvoices.gstAmount}::numeric), 0)`,
            })
            .from(purchaseInvoices)
            .where(eq(purchaseInvoices.vendorWorkOrderId, id));

        // Closure reconciles against the GROSS VWO value (items incl. GST);
        // for VWOs without item rows, fall back to amountAfterTds + tdsAmount.
        const grandTotal = round2(
            Number(itemTotals.total) > 0 ? Number(itemTotals.total) + Number(chargesTotals.total) : Number(wo.amountAfterTds ?? 0) + Number(wo.tdsAmount ?? 0)
        );
        const totalPaymentDone = round2(Number(paymentTotals.gross) + Number(chequePaymentTotals.gross));
        const totalTdsDeducted = round2(paymentTotals.tds);
        const totalPaidAfterTds = round2(totalPaymentDone - totalTdsDeducted);
        const totalPiAmount = round2(invoiceTotals.invoiced);
        const effectiveAmount = round2(wo.amountAfterTds ?? grandTotal);
        const remainingToPay = round2(grandTotal - totalPaymentDone);
        const remainingInvoice = round2(grandTotal - totalPiAmount);

        // Symmetric settlement: invoices must cover the VWO value AND payments must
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

    async closeVendorWorkOrder(id: number, closureNote?: string, userId?: number) {
        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);

        if (!wo) throw new NotFoundException("Vendor Work Order not found");
        if (wo.closedAt) {
            throw new BadRequestException("Vendor Work Order is already closed");
        }
        if (wo.woApproved !== true) {
            throw new BadRequestException("Only approved Vendor Work Orders can be closed");
        }

        const note = closureNote?.trim();
        if (!note) {
            throw new BadRequestException("Closure note is required");
        }

        const closureStatus = await this.checkClosure(id);
        if (!closureStatus.canClose) {
            throw new BadRequestException(
                `Vendor Work Order cannot be closed until invoices cover the VWO value and payments match the invoices (each difference under ₹${CLOSURE_TOLERANCE}).`
            );
        }

        const [updated] = await this.db
            .update(vendorWorkOrders)
            .set({
                closedAt: new Date(),
                closedBy: userId ?? null,
                closureNote: note,
                updatedAt: new Date(),
            })
            .where(eq(vendorWorkOrders.id, id))
            .returning();

        this.logger.info(`Vendor Work Order closed #${id} by user #${userId ?? "unknown"}`);
        return updated ?? wo;
    }

    async getVendorWorkOrderClosure(id: number) {
        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        if (!wo) throw new NotFoundException("Vendor Work Order not found");

        const items = await this.db
            .select({
                taxableAmount: vendorWorkOrderItems.taxableAmount,
                gstAmount: vendorWorkOrderItems.gstAmount,
                totalAmount: vendorWorkOrderItems.totalAmount,
            })
            .from(vendorWorkOrderItems)
            .where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));

        const grandTotal = round2(items.reduce((sum, item) => sum + Number(item.totalAmount), 0));
        const totalGst = round2(items.reduce((sum, item) => sum + Number(item.gstAmount), 0));

        const extraCharges = await this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.vendorWorkOrderId, id)).orderBy(asc(orderExtraCharges.id));
        const extraChargesGrandTotal = round2(extraCharges.reduce((sum, c) => sum + Number(c.totalAmount ?? 0), 0));
        const extraChargesGst = round2(extraCharges.reduce((sum, c) => sum + Number(c.gstAmount ?? 0), 0));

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
            .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id)))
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
            .where(eq(purchaseInvoices.vendorWorkOrderId, id))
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
                    eq(instrumentChequeDetails.vendorWorkOrderId, id),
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

        const closedByName = wo.closedBy ? ((await this.db.select({ name: users.name }).from(users).where(eq(users.id, wo.closedBy)))[0]?.name ?? null) : null;

        return {
            id: wo.id,
            projectId: wo.projectId,
            woNumber: wo.woNumber,
            sellerName: wo.sellerName,
            projectName: wo.projectName,
            woDate: wo.woDate,
            woApproved: wo.woApproved,
            amountAfterTds: wo.amountAfterTds,
            tdsAmount: wo.tdsAmount,
            tdsPercentage: wo.tdsPercentage,
            tdsSection: wo.tdsSection,
            grandTotal: round2(grandTotal + extraChargesGrandTotal),
            totalGst: round2(totalGst + extraChargesGst),
            extraCharges,
            totalPaymentDone,
            totalTdsDeducted,
            totalPaidAfterTds,
            totalPiAmount,
            closedAt: wo.closedAt,
            closedBy: wo.closedBy,
            closedByName,
            closureNote: wo.closureNote,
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
        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        if (!wo) throw new NotFoundException("Vendor Work Order not found");

        const created: any[] = [];
        for (const item of items) {
            const requestNo = await this.generatePaymentRequestNumber(wo.projectName ?? undefined);
            const pr = (
                await this.db
                    .insert(paymentRequests)
                    .values({
                        projectId: wo.projectId,
                        source: "vwo",
                        sourceId: id,
                        requestNo,
                        partyName: item.accountName ?? wo.sellerName ?? null,
                        accountNumber: item.accountNumber,
                        ifsc: item.ifsc,
                        amount: item.amount?.toString(),
                        paymentAgainst: "vwo",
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

        this.logger.info(`Bulk created ${created.length} payment requests against VWO #${id}`);
        return withLegacyPaymentRequestLinksList(created);
    }

    async bulkCreatePurchaseInvoices(id: number, items: any[], userId: number) {
        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        if (!wo) throw new NotFoundException("Vendor Work Order not found");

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
                            projectId: wo.projectId,
                            vendorWorkOrderId: id,
                            invoiceNo,
                            category: item.category ?? wo.category ?? null,
                            partyName: item.partyName ?? wo.sellerName ?? null,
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

        this.logger.info(`Bulk created ${created.length} purchase invoices for VWO #${id}`);
        return created;
    }

    async updatePaymentRequest(
        vwoId: number,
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
            .where(and(eq(paymentRequests.id, prId), eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vwoId)))
            .then(rows => rows[0]);
        if (!pr) throw new NotFoundException("Payment request not found");

        const [updated] = await this.db
            .update(paymentRequests)
            .set({
                ...data,
                amount: data.amount?.toString(),
                updatedAt: sql`now()`,
            })
            .where(eq(paymentRequests.id, prId))
            .returning();
        this.logger.info(`Payment request updated: ${prId} for VWO #${vwoId}`);
        return updated;
    }

    async deletePaymentRequest(vwoId: number, prId: number, userId: number) {
        const pr = await this.db
            .select()
            .from(paymentRequests)
            .where(and(eq(paymentRequests.id, prId), eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vwoId)))
            .then(rows => rows[0]);
        if (!pr) throw new NotFoundException("Payment request not found");

        await this.db.delete(paymentRequests).where(eq(paymentRequests.id, prId));
        this.logger.info(`Payment request deleted: ${prId} for VWO #${vwoId}`);
        return { success: true };
    }

    async updatePurchaseInvoice(
        vwoId: number,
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
            .where(and(eq(purchaseInvoices.id, piId), eq(purchaseInvoices.vendorWorkOrderId, vwoId)))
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
                updatedAt: sql`now()`,
            })
            .where(eq(purchaseInvoices.id, piId))
            .returning();
        // Update associated GST 2B reconciliation record
        const gstAmount = Number(pi.gstAmount ?? 0);
        let existingGst2b: any = null;
        if (gstAmount > 0) {
            existingGst2b = await this.db
                .select()
                .from(gst2bReco)
                .where(eq(gst2bReco.invoiceId, piId))
                .limit(1)
                .then(rows => rows[0]);
        }


        const recoInvoiceDate = data.invoiceDate ?? pi.invoiceDate;

        if (gstAmount > 0) {
            if (existingGst2b) {
                await this.db
                    .update(gst2bReco)
                    .set({
                        source: "vwo",
                        sourceId: vwoId,
                        gstAmount: gstAmount.toFixed(2),
                        invoiceDate: recoInvoiceDate ?? existingGst2b.invoiceDate,
                        invoiceUploadedAt: existingGst2b?.invoiceUploadedAt,
                    })
                    .where(eq(gst2bReco.id, existingGst2b?.id))
                    .catch(err => this.logger.warn(`GST 2B reconciliation update failed for invoice #${piId}: ${err}`));
            } else if (recoInvoiceDate) {
                await this.db
                    .insert(gst2bReco)
                    .values({
                        projectId: pi.projectId,
                        source: "vwo",
                        sourceId: vwoId,
                        invoiceId: piId,
                        invoiceDate: recoInvoiceDate,
                        invoiceUploadedAt: new Date(),
                        gstAmount: gstAmount.toFixed(2),
                    })
                    .catch(err => this.logger.warn(`GST 2B reconciliation creation failed for invoice #${piId}: ${err}`));
            }
        } else if (existingGst2b) {
            await this.db
                .delete(gst2bReco)
                .where(eq(gst2bReco.invoiceId, piId))
                .catch(err => this.logger.warn(`GST 2B reconciliation deletion failed for invoice #${piId}: ${err}`));
        }

        this.logger.info(`Purchase invoice updated: ${piId} for VWO #${vwoId}`);
        return updated;
    }

    async deletePurchaseInvoice(vwoId: number, piId: number, userId: number) {
        const pi = await this.db
            .select()
            .from(purchaseInvoices)
            .where(and(eq(purchaseInvoices.id, piId), eq(purchaseInvoices.vendorWorkOrderId, vwoId)))
            .then(rows => rows[0]);
        if (!pi) throw new NotFoundException("Purchase invoice not found");
        if (pi.approvalStatus !== "approved") {
            throw new BadRequestException("Purchase invoice must be approved before it can be deleted");
        }

        await this.db.transaction(async tx => {
            await tx.delete(purchaseInvoices).where(eq(purchaseInvoices.id, piId));

            // Delete associated GST 2B reconciliation record
            await tx
                .delete(gst2bReco)
                .where(eq(gst2bReco.invoiceId, piId))
                .catch(err => this.logger.warn(`GST 2B reconciliation deletion failed for invoice #${piId}: ${err}`));
        });
        this.logger.info(`Purchase invoice deleted: ${piId} for VWO #${vwoId}`);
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

    // Regenerates the latest VWO PDF (items + extra charges) after the PI form
    // has altered the order. Fire-and-forget from the invoice service.
    async regeneratePdf(id: number) {
        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        if (!wo) throw new NotFoundException("Vendor Work Order not found");
        const items = await this.db.select().from(vendorWorkOrderItems).where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));
        return this.generatePdfForWO(wo, items);
    }

    async retryPdfGeneration(id: number) {
        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        if (!wo) throw new NotFoundException("Vendor Work Order not found");
        const items = await this.db.select().from(vendorWorkOrderItems).where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));

        try {
            const result = await this.generatePdfForWO(wo, items);
            return {
                status: result.generated ? "generated" : "unchanged",
                version: result.version,
            };
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`PDF generation retry failed for VWO ${id}: ${message}`);
            if (error instanceof BadRequestException) throw error;
            throw new InternalServerErrorException("Vendor Work Order PDF generation failed. Please retry.");
        }
    }

    async listParties(type?: string) {
        const conditions = type ? [eq(projectParties.type, type)] : [];

        const partyQuery = this.db.select().from(projectParties);

        if (conditions.length > 0) {
            partyQuery.where(and(...conditions));
        }

        const partyRows = await partyQuery.orderBy(desc(projectParties.id));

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
            // vendors.id keeps the 1:N fan-out stable: without it the "first"
            // person per org in the merge below was whatever Postgres returned.
            .orderBy(desc(vendorOrganizations.createdAt), asc(vendors.id));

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

    // See PurchaseOrderService.findSellerOrgByName: seller orgs are unique on
    // lower(btrim(name)) and the "Add new seller" dialog reused to create
    // case/space duplicates, so reuse any existing row instead of colliding.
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

                    await tx.insert(vendorGsts).values({
                        orgId: created.id,
                        gstState: body.gstState || null,
                        gstNo: body.gstNo || null,
                    });

                    return created;
                });

                this.logger.info(`Seller created as vendor org: ${org.name} (ID: ${org.id})`);
                return { ...org, type: "seller", source: "vendor_org" };
            } catch (error) {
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

        return (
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
        return { ...rows[0], source: "party" as const };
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
        return { ...rows[0], source: "party" as const };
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
        return { ...rows[0], source: "party" as const };
    }

    async getPdf(id: number, version?: string) {
        try {
            const wo = await this.db
                .select({
                    generatedPdfVersions: vendorWorkOrders.generatedPdfVersions,
                    woNumber: vendorWorkOrders.woNumber,
                })
                .from(vendorWorkOrders)
                .where(eq(vendorWorkOrders.id, id))
                .then(rows => rows[0]);
            if (!wo) throw new NotFoundException("Vendor Work Order not found");

            const versions = (wo.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;

            if (version) {
                const v = versions[version];
                if (!v) throw new NotFoundException(`PDF version ${version} not found`);
                return { path: v.path, filename: `${wo.woNumber}_${version}.pdf` };
            }

            // No version specified → return latest
            const sorted = Object.entries(versions).sort((a, b) => this.parseLabelDate(b[0]).getTime() - this.parseLabelDate(a[0]).getTime());
            if (sorted.length === 0) throw new NotFoundException("No PDF versions found for this Vendor Work Order");
            const [latestLabel, latestEntry] = sorted[0];
            return {
                path: latestEntry.path,
                filename: `${wo.woNumber}_${latestLabel}.pdf`,
            };
        } catch (error) {
            this.logger.error(`Failed to get VWO PDF: ${error instanceof Error ? error.message : String(error)}`);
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

    async getPdfVersions(id: number) {
        const wo = await this.db
            .select({ generatedPdfVersions: vendorWorkOrders.generatedPdfVersions })
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);
        return (wo?.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
    }

    async deletePdfVersion(id: number, version: string) {
        try {
            const wo = await this.db
                .select({ generatedPdfVersions: vendorWorkOrders.generatedPdfVersions })
                .from(vendorWorkOrders)
                .where(eq(vendorWorkOrders.id, id))
                .then(rows => rows[0]);
            if (!wo) throw new NotFoundException("Vendor Work Order not found");

            const versions = { ...(wo.generatedPdfVersions as Record<string, { path: string; hash: string }>) };
            if (!versions[version]) throw new NotFoundException(`PDF version "${version}" not found`);
            delete versions[version];

            await this.db.update(vendorWorkOrders).set({ generatedPdfVersions: versions }).where(eq(vendorWorkOrders.id, id));
        } catch (error) {
            this.logger.error(`Failed to delete VWO PDF version: ${error instanceof Error ? error.message : String(error)}`);
            throw error;
        }
    }

    private async syncParty(body: { sellerName?: string | null; sellerOrganizationId?: number | null; [key: string]: any }) {
        if (!body.sellerName) return;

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
        } else {
            // Sellers live only in vendor master; without an org id there is
            // nothing to write to rather than recreating a party row.
            this.logger.warn(`No sellerOrganizationId for "${body.sellerName}" - seller not synced`);
        }

        if (body.shipToName) {
            // Prefer the selected id so an edited ship-to name updates the same
            // party instead of inserting a duplicate. Fall back to a name match
            // for older documents that have no id stored yet.
            const shipToPartyId = Number(body.shipToPartyId) || null;
            let shipExisting = shipToPartyId
                ? await this.db
                      .select()
                      .from(projectParties)
                      .where(eq(projectParties.id, shipToPartyId))
                      .then(rows => rows[0])
                : null;

            if (!shipExisting) {
                shipExisting = await this.db
                    .select()
                    .from(projectParties)
                    .where(eq(projectParties.name, body.shipToName))
                    .then(rows => rows[0]);
            }

            if (shipExisting) {
                await this.db
                    .update(projectParties)
                    .set({
                        name: body.shipToName,
                        address: body.shippingAddress || null,
                        gstNo: body.shipToGst || null,
                        pan: body.shipToPan || null,
                    })
                    .where(eq(projectParties.id, shipExisting.id));
            } else {
                await this.db.insert(projectParties).values({
                    name: body.shipToName,
                    address: body.shippingAddress,
                    gstNo: body.shipToGst,
                    pan: body.shipToPan,
                    type: "ship_to",
                });
            }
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

    private computeWOHash(wo: any, products: any[], extraCharges: any[] = []): string {
        return computeVendorWorkOrderContentHash(wo, products, extraCharges);
    }

    private async generatePdfForWO(wo: any, products: any[]): Promise<{ generated: boolean; version?: string }> {
        const extraCharges = await this.db.select().from(orderExtraCharges).where(eq(orderExtraCharges.vendorWorkOrderId, wo.id)).orderBy(asc(orderExtraCharges.id));
        const contentHash = this.computeWOHash(wo, products, extraCharges);

        const versions = (wo.generatedPdfVersions ?? {}) as Record<string, { path: string; hash: string }>;
        const existingEntry = Object.entries(versions).find(([, v]) => v.hash === contentHash);
        if (existingEntry) {
            this.logger.info(`VWO ${wo.id}: no changes detected, reusing existing PDF`);
            return { generated: false, version: existingEntry[0] };
        }

        const items = (products || []).map((p: any, i: number) => {
            const qty = Number(p.qty);
            const rate = Number(p.rate);
            const gstRate = Number(p.gstRate);
            const amount = qty * rate;
            const gstAmount = (amount * gstRate) / 100;
            const total = amount + gstAmount;
            return {
                description: p.description || "",
                quantity: qty,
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

        // Determine signature image based on creator's team
        const [creatorUser] = await this.db.select({ team: users.team }).from(users).where(eq(users.id, wo.woRaisedBy)).limit(1);
        const team = creatorUser?.team;
        const isProd = process.env.NODE_ENV === "production";
        const rootDir = isProd ? "dist" : "src";
        const assetsPath = join(process.cwd(), rootDir, "modules", "pdf", "assets");
        const signFile = team === 1 ? "arju-boi.png" : "sign-po.jpg";
        const signBuffer = await readFile(join(assetsPath, signFile));
        const img_sign_po_base64 = signBuffer.toString("base64");

        const termsAndConditions = (Array.isArray(wo.termsAndConditions) ? wo.termsAndConditions : [])
            .filter((term: any) => typeof term?.value === "string" && term.value.trim().length > 0);
        const shipToContact = await this.getShipToContact(wo.shipToPartyId);

        const data = {
            img_sign_po_base64,
            wo_date: wo.woDate || "",
            wo_number: wo.woNumber || "",
            project_name: wo.projectName || "",
            oe_name: wo.contactPersonName || "",
            oe_number: wo.contactPersonPhone || "",
            oe_email: wo.contactPersonEmail || "",
            vendor_contact_name: wo.vendorContactPersonName || "",
            vendor_contact_phone: wo.vendorContactPersonPhone || "",
            vendor_contact_email: wo.vendorContactPersonEmail || "",
            seller_name: wo.sellerName || "",
            seller_address: wo.sellerAddress || "",
            seller_pan: wo.sellerPanNo || "",
            seller_gst: wo.sellerGstNo || "",
            seller_msme: wo.sellerMsmeNo || "",
            shipping_to_name: wo.shipToName || "",
            shipping_to_address: wo.shippingAddress || "",
            shipping_to_contact_person: shipToContact.shipToContactPerson || "",
            shipping_to_contact_phone: shipToContact.shipToContactPhone || "",
            shipping_to_contact_email: shipToContact.shipToContactEmail || "",
            shipping_to_pan: wo.shipToPan || "",
            shipping_to_gst: wo.shipToGst || "",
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
            test_certificate_email: await this.resolveCertRecipientEmails(wo),
        };

        try {
            const pdfPaths = await this.pdfGenerator.generatePdfs("vwo", data, wo.id, "VWO");
            if (pdfPaths.length === 0) {
                return { generated: false };
            }

            // Rename PDF to use WO sequence number instead of timestamp (avoids Date.now() race)
            const woSeq = wo.woNumber?.split("/").pop() || `WO${wo.id}`;
            const rand = randomUUID().split("-")[0];
            const newFileName = `${woSeq}-${rand}.pdf`;
            const storageDir = "operations/vwo";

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
                .update(vendorWorkOrders)
                .set({
                    generatedPdfVersions: updatedVersions,
                })
                .where(eq(vendorWorkOrders.id, wo.id));

            return { generated: true, version: label };
        } catch (error) {
            this.logger.error(`PDF generation failed for VWO ${wo.id}: ${error instanceof Error ? error.message : String(error)}`);
            throw error;
        }
    }

    private numberToWords(num: number): string {
        if (num === 0) return "Zero Only";
        const ones = [
            "",
            "One",
            "Two",
            "Three",
            "Four",
            "Five",
            "Six",
            "Seven",
            "Eight",
            "Nine",
            "Ten",
            "Eleven",
            "Twelve",
            "Thirteen",
            "Fourteen",
            "Fifteen",
            "Sixteen",
            "Seventeen",
            "Eighteen",
            "Nineteen",
        ];
        const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

        const convert = (n: number): string => {
            if (n === 0) return "";
            if (n < 20) return ones[n];
            if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? " " + ones[n % 10] : "");
            return ones[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " + convert(n % 100) : "");
        };

        const wholePart = Math.floor(num);
        const decimalPart = Math.round((num - wholePart) * 100);

        const crore = Math.floor(wholePart / 10000000);
        const lakh = Math.floor((wholePart % 10000000) / 100000);
        const thousand = Math.floor((wholePart % 100000) / 1000);
        const remainder = wholePart % 1000;

        let result = "";
        if (crore) result += convert(crore) + " Crore ";
        if (lakh) result += convert(lakh) + " Lakh ";
        if (thousand) result += convert(thousand) + " Thousand ";
        if (remainder) result += convert(remainder);

        if (decimalPart > 0) {
            result += " and " + convert(decimalPart) + " Paise";
        }

        return result.trim() + " Only";
    }

    private async resolveCertRecipientEmails(wo: any): Promise<string> {
        const ids: number[] = Array.isArray(wo.certRecipients) && wo.certRecipients.length > 0 ? wo.certRecipients : wo.certRecipient ? [wo.certRecipient] : [];
        if (ids.length === 0) return "goyal@volksenergie.in";
        const users_data = await this.db.select({ email: users.email }).from(users).where(inArray(users.id, ids));
        return users_data
            .map(u => u.email)
            .filter(Boolean)
            .join(", ");
    }

    private sanitizeProjectName(name: string): string {
        return name
            .replace(/[^a-zA-Z0-9\s-]/g, "")
            .trim()
            .replace(/[\s-]+/g, "_");
    }
}
