import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { purchaseInvoiceItems } from "@/db/schemas/operations/purchase-invoice-items.schema";
import { projects } from "@/db/schemas/master/projects.schema";
import { users } from "@/db/schemas";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { vendorWorkOrderItems } from "@/db/schemas/operations/vendor-work-order-items.schema";
import { orderExtraCharges } from "@/db/schemas/operations/order-extra-charges.schema";
import { gst2bReco } from "@/db/schemas/operations/gst2b-reco.schema";
import { tryMaterializePoInventory, assertPoInvoiceRemovable } from "@/modules/operations/inventory/inventory.materialize";
import { CashFlowService } from "@/modules/operations/cash-flows/cash-flow.service";
import { PurchaseOrderService } from "@/modules/operations/purchase-orders/purchase-order.service";
import { VendorWorkOrderService } from "@/modules/operations/vendor-work-orders/vendor-work-order.service";
import { round2 } from "@/utils/money.util";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";

@Injectable()
export class PurchaseInvoiceService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        private readonly cashFlowService: CashFlowService,
        private readonly purchaseOrderService: PurchaseOrderService,
        private readonly vendorWorkOrderService: VendorWorkOrderService
    ) {}

    async create(body: any, userId: number) {
        const invoiceNo = (body.invoiceNo ?? "").toString().trim();
        if (!invoiceNo) {
            throw new BadRequestException("Invoice number is required");
        }

        const projectId = Number(body.projectId);
        const isPoInvoice = !!body.purchaseOrderId && !body.vendorWorkOrderId;
        const isVwoInvoice = !!body.vendorWorkOrderId && !body.purchaseOrderId;
        if (!isPoInvoice && !isVwoInvoice) {
            throw new BadRequestException("Purchase invoice must be linked to exactly one Purchase Order or Vendor Work Order");
        }

        const duplicate = await this.db
            .select({ id: purchaseInvoices.id })
            .from(purchaseInvoices)
            .where(
                and(
                    eq(purchaseInvoices.projectId, projectId),
                    eq(purchaseInvoices.invoiceNo, invoiceNo),
                    ne(purchaseInvoices.approvalStatus, "rejected"),
                ),
            )
            .limit(1)
            .then(rows => rows[0]);
        if (duplicate) {
            throw new BadRequestException(`Invoice number "${invoiceNo}" already exists for this project`);
        }

        const pi = await this.db.transaction(async tx => {
            let partyName = (body.partyName ?? "").toString().trim();
            let category = (body.category ?? "").toString().trim();

            let itemsTaxable = 0;
            let itemsGst = 0;
            let itemsGrand = 0;
            let invoiceItems: any[] = [];

            if (isPoInvoice) {
                const poId = Number(body.purchaseOrderId);
                const po = await tx
                    .select()
                    .from(purchaseOrders)
                    .where(eq(purchaseOrders.id, poId))
                    .then(rows => rows[0]);
                if (!po) throw new NotFoundException("Purchase Order not found");

                if (!partyName) partyName = po.sellerName ?? "";
                if (!category) category = po.category ?? "";

                if (Array.isArray(body.items)) {
                    invoiceItems = await this.resolveInvoiceItems(tx, {
                        kind: "po",
                        sourceId: poId,
                        rawItems: body.items,
                    });
                }

                if (Array.isArray(body.extraCharges)) {
                    await tx.delete(orderExtraCharges).where(eq(orderExtraCharges.purchaseOrderId, poId));
                    await this.insertExtraCharges(tx, { projectId, purchaseOrderId: poId }, body.extraCharges);
                }

                const items = await tx.select().from(purchaseOrderProducts).where(eq(purchaseOrderProducts.purchaseOrderId, poId));
                itemsTaxable = items.reduce((s, it) => s + Number(it.taxableAmount ?? 0), 0);
                itemsGst = items.reduce((s, it) => s + Number(it.gstAmount ?? 0), 0);
                itemsGrand = items.reduce((s, it) => s + Number(it.totalAmount ?? 0), 0);

                if (po.tdsPercentage != null) {
                    const charges = await tx.select().from(orderExtraCharges).where(eq(orderExtraCharges.purchaseOrderId, poId));
                    const chargesGrand = charges.reduce((s, c) => s + Number(c.totalAmount ?? 0), 0);
                    // TDS base stays the item subtotal; extra charges land on top.
                    const tdsAmt = (itemsTaxable * Number(po.tdsPercentage)) / 100;
                    const amountAfterTds = itemsGrand + chargesGrand - tdsAmt;
                    await tx
                        .update(purchaseOrders)
                        .set({
                            tdsAmount: round2(tdsAmt).toFixed(2),
                            amountAfterTds: round2(amountAfterTds).toFixed(2),
                            updatedAt: new Date(),
                        })
                        .where(eq(purchaseOrders.id, poId));
                }
            } else {
                const woId = Number(body.vendorWorkOrderId);
                const wo = await tx
                    .select()
                    .from(vendorWorkOrders)
                    .where(eq(vendorWorkOrders.id, woId))
                    .then(rows => rows[0]);
                if (!wo) throw new NotFoundException("Vendor Work Order not found");

                if (!partyName) partyName = wo.sellerName ?? "";
                if (!category) category = wo.category ?? "";

                if (Array.isArray(body.items)) {
                    invoiceItems = await this.resolveInvoiceItems(tx, {
                        kind: "vwo",
                        sourceId: woId,
                        rawItems: body.items,
                    });
                }

                if (Array.isArray(body.extraCharges)) {
                    await tx.delete(orderExtraCharges).where(eq(orderExtraCharges.vendorWorkOrderId, woId));
                    await this.insertExtraCharges(tx, { projectId, vendorWorkOrderId: woId }, body.extraCharges);
                }

                const items = await tx.select().from(vendorWorkOrderItems).where(eq(vendorWorkOrderItems.vendorWorkOrderId, woId));
                itemsTaxable = items.reduce((s, it) => s + Number(it.taxableAmount ?? 0), 0);
                itemsGst = items.reduce((s, it) => s + Number(it.gstAmount ?? 0), 0);
                itemsGrand = items.reduce((s, it) => s + Number(it.totalAmount ?? 0), 0);

                if (wo.tdsPercentage != null) {
                    const charges = await tx.select().from(orderExtraCharges).where(eq(orderExtraCharges.vendorWorkOrderId, woId));
                    const chargesGrand = charges.reduce((s, c) => s + Number(c.totalAmount ?? 0), 0);
                    const tdsAmt = (itemsTaxable * Number(wo.tdsPercentage)) / 100;
                    const amountAfterTds = itemsGrand + chargesGrand - tdsAmt;
                    await tx
                        .update(vendorWorkOrders)
                        .set({
                            tdsAmount: round2(tdsAmt).toFixed(2),
                            amountAfterTds: round2(amountAfterTds).toFixed(2),
                            updatedAt: new Date(),
                        })
                        .where(eq(vendorWorkOrders.id, woId));
                }
            }

            const charges = await this.dbExtraCharges(tx, isPoInvoice, isPoInvoice ? Number(body.purchaseOrderId) : Number(body.vendorWorkOrderId));
            const chargesTaxable = charges.reduce((s, c) => s + Number(c.taxableAmount ?? 0), 0);
            const chargesGst = charges.reduce((s, c) => s + Number(c.gstAmount ?? 0), 0);

            const defaultValuePreGst = itemsTaxable + chargesTaxable;
            const defaultGstAmount = itemsGst + chargesGst;
            const valuePreGst = body.valuePreGst != null ? Number(body.valuePreGst) : defaultValuePreGst;
            const gstAmount = body.gstAmount != null ? Number(body.gstAmount) : defaultGstAmount;

            const [row] = await tx
                .insert(purchaseInvoices)
                .values({
                    projectId,
                    invoiceNo,
                    category: category || null,
                    partyName: partyName || null,
                    valuePreGst: round2(valuePreGst).toFixed(2),
                    gstAmount: round2(gstAmount).toFixed(2),
                    invoiceDate: body.invoiceDate,
                    uploadedBy: userId,
                    invoiceFile: body.invoiceFile,
                    purchaseOrderId: isPoInvoice ? Number(body.purchaseOrderId) : null,
                    vendorWorkOrderId: isVwoInvoice ? Number(body.vendorWorkOrderId) : null,
                    approvalStatus: "pending",
                })
                .returning();

            if (invoiceItems.length > 0) {
                await tx.insert(purchaseInvoiceItems).values(
                    invoiceItems.map(item => ({
                        ...item,
                        purchaseInvoiceId: row.id,
                    })),
                );
            }

            return row;
        });

        this.logger.info(`Purchase Invoice created: ${invoiceNo}`);

        const changed = Array.isArray(body.items) || Array.isArray(body.extraCharges);
        if (changed) {
            if (isPoInvoice) {
                this.purchaseOrderService.regeneratePdf(Number(body.purchaseOrderId)).catch(err => {
                    this.logger.warn(`PO PDF regeneration failed after invoice #${pi.id}: ${err}`);
                });
            } else {
                this.vendorWorkOrderService.regeneratePdf(Number(body.vendorWorkOrderId)).catch(err => {
                    this.logger.warn(`VWO PDF regeneration failed after invoice #${pi.id}: ${err}`);
                });
            }
        }

        const valuePreGst = Number(pi.valuePreGst ?? 0);
        const gstAmount = Number(pi.gstAmount ?? 0);
        const totalAmount = valuePreGst + gstAmount;

        if (pi.projectId) {
            await this.cashFlowService
                .create({
                    projectId: pi.projectId,
                    eventType: "invoice_uploaded",
                    amount: totalAmount.toString(),
                    direction: "outflow",
                    referenceType: "purchase_invoice",
                    referenceId: pi.id,
                    referenceNo: invoiceNo,
                    gstAmount: gstAmount.toString(),
                    remark: `Purchase invoice uploaded: ${invoiceNo}`,
                    createdBy: userId,
                })
                .catch(err => this.logger.warn(`Cash flow creation failed for invoice #${pi.id}: ${err}`));

            if (gstAmount > 0) {
                await this.cashFlowService
                    .create({
                        projectId: pi.projectId,
                        eventType: "gst_booked",
                        amount: gstAmount.toString(),
                        direction: "adjustment",
                        referenceType: "purchase_invoice",
                        referenceId: pi.id,
                        referenceNo: invoiceNo,
                        gstAmount: gstAmount.toString(),
                        remark: `GST @ 18% booked on invoice ${invoiceNo}`,
                        createdBy: userId,
                    })
                    .catch(err => this.logger.warn(`Cash flow creation failed for GST booked invoice #${pi.id}: ${err}`));
            }
        }

        return pi;
    }

    async update(id: number, body: any, userId?: number) {
        const existing = await this.db
            .select()
            .from(purchaseInvoices)
            .where(eq(purchaseInvoices.id, id))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Purchase Invoice not found");
        if (existing.approvalStatus !== "approved") {
            throw new BadRequestException("Purchase invoice must be approved before it can be edited");
        }

        const invoiceNo = body.invoiceNo != null ? (body.invoiceNo ?? "").toString().trim() : (existing.invoiceNo ?? "");
        if (!invoiceNo) {
            throw new BadRequestException("Invoice number is required");
        }

        const duplicate = await this.db
            .select({ id: purchaseInvoices.id })
            .from(purchaseInvoices)
            .where(
                and(
                    eq(purchaseInvoices.projectId, existing.projectId),
                    eq(purchaseInvoices.invoiceNo, invoiceNo),
                    ne(purchaseInvoices.approvalStatus, "rejected"),
                ),
            )
            .limit(1)
            .then(rows => rows[0]);
        if (duplicate && duplicate.id !== id) {
            throw new BadRequestException(`Invoice number "${invoiceNo}" already exists for this project`);
        }

        const purchaseOrderId = body.purchaseOrderId ?? existing.purchaseOrderId ?? null;
        const vendorWorkOrderId = body.vendorWorkOrderId ?? existing.vendorWorkOrderId ?? null;
        const poUnlinked = !!existing.purchaseOrderId && Number(existing.purchaseOrderId) !== Number(purchaseOrderId ?? null);

        const updated = await this.db.transaction(async tx => {
            if (poUnlinked) {
                await assertPoInvoiceRemovable(tx, Number(existing.purchaseOrderId), id);
            }

            const [row] = await tx
                .update(purchaseInvoices)
                .set({
                    invoiceNo,
                    category: body.category ?? existing.category ?? null,
                    partyName: body.partyName ?? existing.partyName ?? null,
                    valuePreGst: body.valuePreGst != null ? body.valuePreGst.toString() : existing.valuePreGst,
                    gstAmount: body.gstAmount != null ? body.gstAmount.toString() : existing.gstAmount,
                    invoiceDate: body.invoiceDate ?? existing.invoiceDate,
                    invoiceFile: body.invoiceFile ?? existing.invoiceFile,
                    purchaseOrderId,
                    vendorWorkOrderId,
                    updatedAt: new Date(),
                })
                .where(eq(purchaseInvoices.id, id))
                .returning();

            if (Array.isArray(body.items)) {
                const kind = row.vendorWorkOrderId != null ? "vwo" : "po";
                const sourceId =
                    kind === "po" ? Number(row.purchaseOrderId ?? 0) : Number(row.vendorWorkOrderId ?? 0);
                const invoiceItems = await this.resolveInvoiceItems(tx, {
                    kind,
                    sourceId,
                    rawItems: body.items,
                    excludeInvoiceId: id,
                });
                await tx.delete(purchaseInvoiceItems).where(eq(purchaseInvoiceItems.purchaseInvoiceId, id));
                if (invoiceItems.length > 0) {
                    await tx.insert(purchaseInvoiceItems).values(
                        invoiceItems.map(item => ({
                            ...item,
                            purchaseInvoiceId: id,
                        })),
                    );
                }
            }

            // Update or create GST 2B reconciliation record
            // Convert gstAmount to string matching create-method pattern: gstAmount.toFixed(2)
            const gstAmountNumeric = Number(row.gstAmount ?? 0);
            const formattedGstAmount = gstAmountNumeric.toFixed(2);
            const poId = row.purchaseOrderId;
            const vwoId = row.vendorWorkOrderId;
            const source = vwoId != null ? "vwo" : "po";
            const sourceId = vwoId ?? poId;

            // Always check for existing gst2b_reco record
            const existingGst2b = await tx
                .select()
                .from(gst2bReco)
                .where(eq(gst2bReco.invoiceId, row.id))
                .limit(1)
                .then(rows => rows[0]);

            if (gstAmountNumeric > 0) {
                if (existingGst2b) {
                    // Update existing record if the linked document or gstAmount/invoiceDate changed
                    const sourceChanged = existingGst2b.source !== source || existingGst2b.sourceId !== sourceId;
                    const gstChanged = existingGst2b.gstAmount !== row.gstAmount;
                    // Check if invoiceDate actually changed from original
                    const dateChanged = existing.invoiceDate !== row.invoiceDate;

                    if (sourceChanged || gstChanged || dateChanged) {
                        await tx
                            .update(gst2bReco)
                            .set({
                                source,
                                sourceId: sourceId as number,
                                gstAmount: formattedGstAmount,
                                invoiceUploadedAt: new Date(), // set to new timestamp on update
                            })
                            .where(eq(gst2bReco.id, existingGst2b.id));
                    }
                } else {
                    // Create new GST 2B reconciliation record
                    await tx
                        .insert(gst2bReco)
                        .values({
                            projectId: row.projectId,
                            source,
                            sourceId: sourceId as number,
                            invoiceId: row.id,
                            invoiceDate: String(row.invoiceDate),
                            invoiceUploadedAt: new Date(),
                            gstAmount: formattedGstAmount,
                        })
                        .catch(err => this.logger.warn(`GST 2B reconciliation creation failed for invoice #${row.id}: ${err}`));
                }
            } else if (existingGst2b) {
                // If gstAmount is now 0 but a gst2b_reco exists, delete it
                await tx
                    .delete(gst2bReco)
                    .where(eq(gst2bReco.invoiceId, row.id))
                    .catch(err => this.logger.warn(`GST 2B reconciliation deletion failed for invoice #${row.id}: ${err}`));
            }

            if (purchaseOrderId) {
                await tryMaterializePoInventory(tx, Number(purchaseOrderId), userId ?? existing.uploadedBy ?? null);
            }

            return row;
        });

        return updated;
    }

    async setApproval(id: number, body: { approve?: boolean; remark?: string }, userId: number) {
        if (typeof body?.approve !== "boolean") {
            throw new BadRequestException("An approval decision is required");
        }
        const approve = body.approve;
        const remark = (body.remark ?? "").toString().trim();
        if (!approve && !remark) {
            throw new BadRequestException("A rejection remark is required");
        }

        const updated = await this.db.transaction(async tx => {
            const [existing] = await tx
                .select()
                .from(purchaseInvoices)
                .where(eq(purchaseInvoices.id, id))
                .for("update");
            if (!existing) throw new NotFoundException("Purchase Invoice not found");
            if (existing.approvalStatus !== "pending") {
                throw new BadRequestException(`Purchase invoice is already ${existing.approvalStatus}`);
            }

            const [row] = await tx
                .update(purchaseInvoices)
                .set({
                    approvalStatus: approve ? "approved" : "rejected",
                    approvedBy: userId,
                    approvedAt: new Date(),
                    approvalRemark: remark || null,
                    updatedAt: new Date(),
                })
                .where(eq(purchaseInvoices.id, id))
                .returning();

            if (!approve) return row;

            const invoiceDate = row.invoiceDate;
            if (!invoiceDate) {
                throw new BadRequestException("Purchase invoice date is required before approval");
            }

            const gstAmount = Number(row.gstAmount ?? 0);
            const vwoId = row.vendorWorkOrderId;
            const poId = row.purchaseOrderId;
            const source = vwoId != null ? "vwo" : "po";
            const sourceId = vwoId ?? poId;

            if (gstAmount > 0 && sourceId != null) {
                const existingGst2b = await tx
                    .select()
                    .from(gst2bReco)
                    .where(eq(gst2bReco.invoiceId, row.id))
                    .limit(1)
                    .then(rows => rows[0]);

                if (existingGst2b) {
                    await tx
                        .update(gst2bReco)
                        .set({
                            source,
                            sourceId: Number(sourceId),
                            gstAmount: gstAmount.toFixed(2),
                            invoiceDate,
                        })
                        .where(eq(gst2bReco.id, existingGst2b.id));
                } else {
                    await tx.insert(gst2bReco).values({
                        projectId: row.projectId,
                        source,
                        sourceId: Number(sourceId),
                        invoiceId: row.id,
                        invoiceDate,
                        invoiceUploadedAt: new Date(),
                        gstAmount: gstAmount.toFixed(2),
                    });
                }
            }

            if (poId != null) {
                await tryMaterializePoInventory(tx, Number(poId), userId, row.id);
            }

            return row;
        });

        this.logger.info(`Purchase Invoice #${id} ${approve ? "approved" : "rejected"} by user #${userId}`);
        return updated;
    }

    async getById(id: number) {
        const pi = await this.db
            .select({
                id: purchaseInvoices.id,
                projectId: purchaseInvoices.projectId,
                invoiceNo: purchaseInvoices.invoiceNo,
                category: purchaseInvoices.category,
                partyName: purchaseInvoices.partyName,
                valuePreGst: purchaseInvoices.valuePreGst,
                gstAmount: purchaseInvoices.gstAmount,
                invoiceDate: purchaseInvoices.invoiceDate,
                uploadedBy: purchaseInvoices.uploadedBy,
                invoiceFile: purchaseInvoices.invoiceFile,
                purchaseOrderId: purchaseInvoices.purchaseOrderId,
                poNumber: sql<string>`COALESCE((SELECT po_number FROM purchase_orders WHERE id = ${purchaseInvoices.purchaseOrderId}), '')`,
                vendorWorkOrderId: purchaseInvoices.vendorWorkOrderId,
                woNumber: sql<string>`COALESCE((SELECT wo_number FROM vendor_work_orders WHERE id = ${purchaseInvoices.vendorWorkOrderId}), '')`,
                approvalStatus: purchaseInvoices.approvalStatus,
                approvedBy: purchaseInvoices.approvedBy,
                approvedAt: purchaseInvoices.approvedAt,
                approvalRemark: purchaseInvoices.approvalRemark,
                createdAt: purchaseInvoices.createdAt,
                updatedAt: purchaseInvoices.updatedAt,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                uploadedByName: users.name,
                approvedByName: sql<string>`COALESCE((SELECT name FROM users WHERE id = ${purchaseInvoices.approvedBy}), '')`,
            })
            .from(purchaseInvoices)
            .leftJoin(projects, eq(projects.id, purchaseInvoices.projectId))
            .leftJoin(users, eq(users.id, purchaseInvoices.uploadedBy))
            .where(eq(purchaseInvoices.id, id))
            .then(rows => rows[0]);
        if (!pi) throw new NotFoundException("Purchase Invoice not found");
        const items = await this.db
            .select()
            .from(purchaseInvoiceItems)
            .where(eq(purchaseInvoiceItems.purchaseInvoiceId, id))
            .orderBy(purchaseInvoiceItems.id);
        return { ...pi, items };
    }

    async getAll(status?: string) {
        const validStatus = ["pending", "approved", "rejected"].includes(status ?? "") ? status : undefined;
        const base = this.db
            .select({
                id: purchaseInvoices.id,
                projectId: purchaseInvoices.projectId,
                projectName: projects.projectName,
                projectCode: projects.projectCode,
                invoiceNo: purchaseInvoices.invoiceNo,
                category: purchaseInvoices.category,
                partyName: purchaseInvoices.partyName,
                valuePreGst: purchaseInvoices.valuePreGst,
                gstAmount: purchaseInvoices.gstAmount,
                invoiceDate: purchaseInvoices.invoiceDate,
                uploadedBy: purchaseInvoices.uploadedBy,
                uploadedByName: users.name,
                invoiceFile: purchaseInvoices.invoiceFile,
                purchaseOrderId: purchaseInvoices.purchaseOrderId,
                poNumber: sql<string>`COALESCE((SELECT po_number FROM purchase_orders WHERE id = ${purchaseInvoices.purchaseOrderId}), '')`,
                vendorWorkOrderId: purchaseInvoices.vendorWorkOrderId,
                woNumber: sql<string>`COALESCE((SELECT wo_number FROM vendor_work_orders WHERE id = ${purchaseInvoices.vendorWorkOrderId}), '')`,
                approvalStatus: purchaseInvoices.approvalStatus,
                approvedBy: purchaseInvoices.approvedBy,
                approvedAt: purchaseInvoices.approvedAt,
                approvalRemark: purchaseInvoices.approvalRemark,
                createdAt: purchaseInvoices.createdAt,
                updatedAt: purchaseInvoices.updatedAt,
            })
            .from(purchaseInvoices)
            .leftJoin(projects, eq(projects.id, purchaseInvoices.projectId))
            .leftJoin(users, eq(users.id, purchaseInvoices.uploadedBy));

        if (validStatus) {
            return base.where(eq(purchaseInvoices.approvalStatus, validStatus)).orderBy(sql`${purchaseInvoices.id} DESC`);
        }
        return base.orderBy(sql`${purchaseInvoices.id} DESC`);
    }

    async getTabCounts() {
        const rows = await this.db
            .select({
                status: purchaseInvoices.approvalStatus,
                count: sql<number>`count(*)::int`,
            })
            .from(purchaseInvoices)
            .groupBy(purchaseInvoices.approvalStatus);
        const counts = { pending: 0, approved: 0, rejected: 0 };
        for (const row of rows) {
            if (row.status in counts) {
                counts[row.status as keyof typeof counts] = Number(row.count);
            }
        }
        return counts;
    }

    async getByProject(projectId: number) {
        return this.db
            .select({
                id: purchaseInvoices.id,
                projectId: purchaseInvoices.projectId,
                invoiceNo: purchaseInvoices.invoiceNo,
                category: purchaseInvoices.category,
                partyName: purchaseInvoices.partyName,
                valuePreGst: purchaseInvoices.valuePreGst,
                gstAmount: purchaseInvoices.gstAmount,
                invoiceDate: purchaseInvoices.invoiceDate,
                uploadedBy: purchaseInvoices.uploadedBy,
                invoiceFile: purchaseInvoices.invoiceFile,
                purchaseOrderId: purchaseInvoices.purchaseOrderId,
                poNumber: sql<string>`COALESCE((SELECT po_number FROM purchase_orders WHERE id = ${purchaseInvoices.purchaseOrderId}), '')`,
                vendorWorkOrderId: purchaseInvoices.vendorWorkOrderId,
                woNumber: sql<string>`COALESCE((SELECT wo_number FROM vendor_work_orders WHERE id = ${purchaseInvoices.vendorWorkOrderId}), '')`,
                approvalStatus: purchaseInvoices.approvalStatus,
                approvedBy: purchaseInvoices.approvedBy,
                approvedAt: purchaseInvoices.approvedAt,
                approvalRemark: purchaseInvoices.approvalRemark,
                createdAt: purchaseInvoices.createdAt,
                updatedAt: purchaseInvoices.updatedAt,
            })
            .from(purchaseInvoices)
            .where(eq(purchaseInvoices.projectId, projectId))
            .orderBy(sql`${purchaseInvoices.id} DESC`);
    }

    private async resolveInvoiceItems(
        tx: DbInstance,
        opts: {
            kind: "po" | "vwo";
            sourceId: number;
            rawItems: any[];
            excludeInvoiceId?: number;
        },
    ) {
        const { kind, sourceId, rawItems, excludeInvoiceId } = opts;
        const parsed = (Array.isArray(rawItems) ? rawItems : [])
            .map(item => ({
                sourceId: Number(
                    kind === "po"
                        ? item.purchaseOrderProductId ?? item.sourceLineId ?? item.id
                        : item.vendorWorkOrderItemId ?? item.sourceLineId ?? item.id,
                ),
                description: String(item.description ?? "").trim(),
                hsnSac: item.hsnSac ? String(item.hsnSac).trim() : null,
                unit: item.unit ? String(item.unit).trim().toUpperCase() : null,
                qty: Number(item.qtyReceived ?? item.qty ?? 0),
                rate: Number(item.rate ?? 0),
                gstRate: Number(item.gstRate ?? 0),
            }))
            .filter(item => item.sourceId > 0 && Number.isFinite(item.qty) && item.qty > 0);

        if (parsed.length === 0) return [];

        const sourceRows: any[] =
            kind === "po"
                ? await tx.select().from(purchaseOrderProducts).where(eq(purchaseOrderProducts.purchaseOrderId, sourceId))
                : await tx.select().from(vendorWorkOrderItems).where(eq(vendorWorkOrderItems.vendorWorkOrderId, sourceId));
        const sourceById = new Map<number, any>();
        for (const row of sourceRows) {
            sourceById.set(Number(row.id), row);
        }

        const sourceColumn =
            kind === "po" ? purchaseInvoiceItems.purchaseOrderProductId : purchaseInvoiceItems.vendorWorkOrderItemId;
        const sourceIds = [...new Set(parsed.map(item => item.sourceId))];
        const receivedRows = await tx
            .select({
                sourceId: sourceColumn,
                receivedQty: sql<string>`COALESCE(SUM(${purchaseInvoiceItems.qtyReceived}::numeric), 0)`,
            })
            .from(purchaseInvoiceItems)
            .where(
                excludeInvoiceId
                    ? and(inArray(sourceColumn, sourceIds), ne(purchaseInvoiceItems.purchaseInvoiceId, excludeInvoiceId))
                    : inArray(sourceColumn, sourceIds),
            )
            .groupBy(sourceColumn);
        const receivedMap = new Map<number, number>();
        for (const row of receivedRows) {
            if (row.sourceId != null) {
                receivedMap.set(Number(row.sourceId), Number(row.receivedQty ?? 0));
            }
        }

        return parsed.map(item => {
            const source = sourceById.get(item.sourceId);
            if (!source) {
                throw new BadRequestException(
                    `Item #${item.sourceId} does not belong to this ${kind === "po" ? "Purchase Order" : "Vendor Work Order"}`,
                );
            }

            const orderedQty = Number(source.qty ?? 0);
            const alreadyReceived = receivedMap.get(item.sourceId) ?? 0;
            const remaining = Math.max(0, orderedQty - alreadyReceived);
            if (item.qty > remaining + 0.0001) {
                throw new BadRequestException(
                    `Received quantity for "${source.description ?? `Item #${item.sourceId}`}" cannot exceed remaining quantity (${round2(remaining)})`,
                );
            }

            const qty = round2(item.qty);
            const rate = item.rate > 0 ? item.rate : Number(source.rate ?? 0);
            const gstRate = item.gstRate || Number(source.gstRate ?? 0);
            const taxableAmount = round2(qty * rate);
            const gstAmount = round2((taxableAmount * gstRate) / 100);
            const totalAmount = round2(taxableAmount + gstAmount);

            return {
                purchaseOrderProductId: kind === "po" ? item.sourceId : null,
                vendorWorkOrderItemId: kind === "vwo" ? item.sourceId : null,
                description: item.description || String(source.description ?? ""),
                hsnSac: item.hsnSac ?? (source.hsnSac ? String(source.hsnSac) : null),
                unit: item.unit ?? (source.unit ? String(source.unit) : null),
                qtyReceived: qty.toFixed(2),
                rate: rate.toFixed(2),
                gstRate: gstRate.toFixed(2),
                taxableAmount: taxableAmount.toFixed(2),
                gstAmount: gstAmount.toFixed(2),
                totalAmount: totalAmount.toFixed(2),
            };
        });
    }

    private async dbExtraCharges(tx: DbInstance, isPo: boolean, docId: number) {
        if (isPo) {
            return tx.select().from(orderExtraCharges).where(eq(orderExtraCharges.purchaseOrderId, docId));
        }
        return tx.select().from(orderExtraCharges).where(eq(orderExtraCharges.vendorWorkOrderId, docId));
    }

    private async insertExtraCharges(tx: DbInstance, ref: { projectId: number; purchaseOrderId?: number; vendorWorkOrderId?: number }, charges: any[]) {
        for (const c of charges) {
            const taxableAmount = Number(c.amount ?? 0);
            const gstRate = Number(c.gstRate ?? 0);
            const gstAmount = (taxableAmount * gstRate) / 100;
            await tx.insert(orderExtraCharges).values({
                projectId: ref.projectId,
                purchaseOrderId: ref.purchaseOrderId ?? null,
                vendorWorkOrderId: ref.vendorWorkOrderId ?? null,
                label: (c.label ?? "").toString().trim() || "Extra Charge",
                gstRate: gstRate.toString(),
                taxableAmount: taxableAmount.toString(),
                gstAmount: round2(gstAmount).toFixed(2),
                totalAmount: round2(taxableAmount + gstAmount).toFixed(2),
            });
        }
    }
}
