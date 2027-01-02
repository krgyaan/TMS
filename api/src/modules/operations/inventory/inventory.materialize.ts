import { and, eq, ne, isNull, like, sql, inArray } from "drizzle-orm";
import { BadRequestException } from "@nestjs/common";
import type { DbInstance } from "@/db";
import { hoInOut, hoItem } from "@/db/schemas/shared/ho-item.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { HO_PROJECT_ID, resolveEntryWarehouseId } from "@/modules/operations/inventory/inventory.warehouses";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";

export type ApprovalLine = {
    id: number;
    inventoryItemId?: number | null;
    itemCode?: string | null;
    description: string | null;
    hsnSac: string | null;
    unit?: string | null;
    gstRate?: string | number | null;
    qty: string | number;
    rate: string | number;
};

export type MaterializeOptions = {
    docType: "po" | "vwo";
    projectId: number;
    warehouseId: number;
    referenceId: number;
    purchaseInvoiceId?: number | null;
    lines: ApprovalLine[];
    createdBy?: number | null;
};

export type MaterializeResult = {
    skipped: boolean;
    inserted: number;
    updated: number;
    movements: number;
};

export async function hasApprovalMovements(tx: DbInstance, docType: "po" | "vwo", referenceId: number): Promise<boolean> {
    const prefix = docType === "po" ? `po_approval:${referenceId}:%` : `vwo_approval:${referenceId}:%`;
    const existing = await tx
        .select({ id: hoInOut.id })
        .from(hoInOut)
        .where(like(hoInOut.remark, prefix));
    return existing.length > 0;
}

export async function materializeApprovalLines(tx: DbInstance, opts: MaterializeOptions): Promise<MaterializeResult> {
    const { docType, projectId, warehouseId, referenceId, lines, createdBy = null } = opts;
    if (!projectId || !warehouseId || lines.length === 0) return { skipped: false, inserted: 0, updated: 0, movements: 0 };

    const movementPrefix = docType === "po" ? "po_approval" : "vwo_approval";

    if (await hasApprovalMovements(tx, docType, referenceId)) {
        return { skipped: true, inserted: 0, updated: 0, movements: 0 };
    }

    const isHoCentral = projectId === HO_PROJECT_ID || warehouseId === 1;
    const targetWarehouse = isHoCentral ? "HO" : "Project";
    const targetProjectId = isHoCentral ? null : projectId;

    let inserted = 0;
    let updated = 0;
    let movements = 0;

    for (const line of lines) {
        const itemName = (line.description ?? "Unnamed item").trim().slice(0, 500) || "Unnamed item";
        const hsn = line.hsnSac?.trim() || null;
        const unit = line.unit?.trim() || null;
        const price = Number(line.rate ?? 0);
        const gstRate = Number(line.gstRate ?? 0);
        const qty = Number(line.qty ?? 0);
        if (!Number.isFinite(qty) || qty <= 0) continue;

        const priceStr = price.toFixed(2);
        const qtyStr = qty.toFixed(2);
        const taxable = Math.round(qty * price * 100) / 100;
        const gstAmt = Math.round(((taxable * gstRate) / 100) * 100) / 100;
        const total = Math.round((taxable + gstAmt) * 100) / 100;

        const matchConditions = [
            eq(hoItem.warehouse, targetWarehouse),
            targetProjectId === null ? isNull(hoItem.projectId) : eq(hoItem.projectId, targetProjectId),
            line.inventoryItemId != null
                ? eq(hoItem.itemCode, line.inventoryItemId)
                : and(isNull(hoItem.itemCode), eq(hoItem.itemDescription, itemName)),
            eq(hoItem.price, priceStr),
        ];

        const existingRows = await tx
            .select({ id: hoItem.id })
            .from(hoItem)
            .where(and(...matchConditions));

        let hoItemId: number;
        if (existingRows.length > 0) {
            hoItemId = Number(existingRows[0].id);
            await tx
                .update(hoItem)
                .set({ updatedBy: createdBy ?? null, updatedAt: new Date() })
                .where(eq(hoItem.id, hoItemId));
            updated++;
        } else {
            const insertedRows = await tx
                .insert(hoItem)
                .values({
                    itemCode: line.inventoryItemId ?? null,
                    itemDescription: itemName,
                    legacyItemName: line.inventoryItemId != null ? null : itemName,
                    legacyHsn: hsn,
                    warehouse: targetWarehouse,
                    projectId: targetProjectId,
                    price: priceStr,
                    createdBy: createdBy ?? null,
                    updatedBy: createdBy ?? null,
                })
                .returning({ id: hoItem.id });
            hoItemId = Number(insertedRows[0].id);
            inserted++;
        }

        await tx.insert(hoInOut).values({
            hoItemId,
            movementType: "IN",
            qty: qtyStr,
            price: total.toFixed(2),
            hsnSac: hsn,
            unit,
            rate: priceStr,
            gstPercent: gstRate.toFixed(2),
            taxableAmount: taxable.toFixed(2),
            gstAmount: gstAmt.toFixed(2),
            totalAmount: total.toFixed(2),
            remark: `${movementPrefix}:${referenceId}:${line.id}`,
            createdBy: createdBy ?? null,
        });
        movements++;
    }

    return { skipped: false, inserted, updated, movements };
}

export async function poHasPurchaseInvoice(tx: DbInstance, poId: number): Promise<boolean> {
    const existing = await tx
        .select({ id: purchaseInvoices.id })
        .from(purchaseInvoices)
        .where(and(eq(purchaseInvoices.purchaseOrderId, poId), isNull(purchaseInvoices.vendorWorkOrderId)))
        .then(rows => rows[0]);
    return !!existing;
}

export function invoiceRemovalLeavesBareStock(remainingInvoiceCount: number, hasPoApprovalMovements: boolean): boolean {
    return remainingInvoiceCount === 0 && hasPoApprovalMovements;
}

export async function assertPoInvoiceRemovable(tx: DbInstance, poId: number, invoiceId: number): Promise<void> {
    const remaining = await tx
        .select({ id: purchaseInvoices.id })
        .from(purchaseInvoices)
        .where(and(eq(purchaseInvoices.purchaseOrderId, poId), ne(purchaseInvoices.id, invoiceId)));

    if (!invoiceRemovalLeavesBareStock(remaining.length, await hasApprovalMovements(tx, "po", poId))) return;

    throw new BadRequestException(
        "Cannot remove the last purchase invoice against this PO — its items are already in inventory. Upload a replacement invoice first."
    );
}

export async function getFirstApprovedPoPurchaseInvoiceId(tx: DbInstance, poId: number): Promise<number | null> {
    const existing = await tx
        .select({ id: purchaseInvoices.id })
        .from(purchaseInvoices)
        .where(
            and(
                eq(purchaseInvoices.purchaseOrderId, poId),
                isNull(purchaseInvoices.vendorWorkOrderId),
                eq(purchaseInvoices.approvalStatus, "approved"),
            ),
        )
        .then(rows => rows[0]);
    return existing?.id ?? null;
}

export async function tryMaterializePoInventory(
    tx: DbInstance,
    poId: number,
    createdBy?: number | null,
    purchaseInvoiceId?: number | null,
): Promise<MaterializeResult> {
    const po = await tx
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.id, poId))
        .then(rows => rows[0]);
    if (!po || po.poApproved !== true || !po.projectId) return { skipped: true, inserted: 0, updated: 0, movements: 0 };

    const resolvedInvoiceId = purchaseInvoiceId != null
        ? await tx
              .select({ id: purchaseInvoices.id })
              .from(purchaseInvoices)
              .where(
                  and(
                      eq(purchaseInvoices.id, purchaseInvoiceId),
                      eq(purchaseInvoices.approvalStatus, "approved"),
                  ),
              )
              .then(rows => rows[0]?.id ?? null)
        : await getFirstApprovedPoPurchaseInvoiceId(tx, poId);
    if (!resolvedInvoiceId) return { skipped: true, inserted: 0, updated: 0, movements: 0 };

    if (await hasApprovalMovements(tx, "po", poId)) {
        return { skipped: true, inserted: 0, updated: 0, movements: 0 };
    }

    const products = await tx
        .select()
        .from(purchaseOrderProducts)
        .where(eq(purchaseOrderProducts.purchaseOrderId, poId));
    if (products.length === 0) return { skipped: true, inserted: 0, updated: 0, movements: 0 };

    const masterIds = [
        ...new Set(
            products
                .map((product) => product.inventoryItemId)
                .filter((id): id is number => id != null),
        ),
    ];
    const masterItems = masterIds.length > 0
        ? await tx
            .select({ id: inventoryItems.id, itemCode: inventoryItems.itemCode, unit: inventoryItems.unit })
            .from(inventoryItems)
            .where(inArray(inventoryItems.id, masterIds))
        : [];
    const masterById = new Map(masterItems.map((item) => [item.id, item]));
    const lines = products.map((product) => {
        const master = product.inventoryItemId != null ? masterById.get(product.inventoryItemId) : undefined;
        return {
            ...product,
            itemCode: master?.itemCode || product.itemCode,
            unit: master?.unit || product.unit,
        };
    });

    const warehouseId = await resolveEntryWarehouseId(tx, po.projectId, {
        shippingAddress: po.shippingAddress,
        shipToName: po.shipToName,
        shipToGst: po.shipToGst,
    });

    return materializeApprovalLines(tx, {
        docType: "po",
        projectId: po.projectId,
        warehouseId,
        referenceId: po.id,
        purchaseInvoiceId: resolvedInvoiceId,
        lines,
        createdBy: createdBy ?? po.poRaisedBy,
    });
}