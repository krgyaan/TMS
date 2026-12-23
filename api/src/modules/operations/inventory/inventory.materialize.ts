import { and, eq, ne, isNull, sql } from "drizzle-orm";
import { BadRequestException } from "@nestjs/common";
import type { DbInstance } from "@/db";
import { inventory } from "@/db/schemas/operations/inventory.schema";
import { inventoryMovements } from "@/db/schemas/operations/inventory-movements.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { resolveEntryWarehouseId } from "@/modules/operations/inventory/inventory.warehouses";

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
    const existing = await tx
        .select({ id: inventoryMovements.id })
        .from(inventoryMovements)
        .where(
            docType === "po"
                ? and(eq(inventoryMovements.movementType, "po_approval"), eq(inventoryMovements.poId, referenceId))
                : and(eq(inventoryMovements.movementType, "vwo_approval"), eq(inventoryMovements.referenceId, referenceId), isNull(inventoryMovements.poId))
        );
    return existing.length > 0;
}

export async function materializeApprovalLines(tx: DbInstance, opts: MaterializeOptions): Promise<MaterializeResult> {
    const { docType, projectId, warehouseId, referenceId, purchaseInvoiceId = null, lines, createdBy = null } = opts;
    if (!projectId || !warehouseId || lines.length === 0) return { skipped: false, inserted: 0, updated: 0, movements: 0 };

    const movementType = docType === "po" ? "po_approval" : "vwo_approval";
    const poId = docType === "po" ? referenceId : null;

    if (await hasApprovalMovements(tx, docType, referenceId)) {
        return { skipped: true, inserted: 0, updated: 0, movements: 0 };
    }

    let inserted = 0;
    let updated = 0;
    let movements = 0;

    for (const line of lines) {
        const itemName = (line.description ?? "Unnamed item").slice(0, 255);
        const itemCode = line.itemCode?.trim() || null;
        const hsn = line.hsnSac ?? "";
        const unit = line.unit?.trim() || null;
        const price = Number(line.rate);
        const gstRate = Number(line.gstRate ?? 0);
        const qty = Number(line.qty);

        const existingRows = await tx
            .select()
            .from(inventory)
            .where(
                and(
                    eq(inventory.projectId, projectId),
                    eq(inventory.warehouseId, warehouseId),
                    line.inventoryItemId
                        ? eq(inventory.inventoryItemId, line.inventoryItemId)
                        : eq(inventory.itemName, itemName),
                    sql`COALESCE(${inventory.hsn}, '') = COALESCE(${hsn}, '')`,
                    eq(inventory.price, price.toString()),
                    sql`COALESCE(${inventory.unit}, '') = COALESCE(${unit ?? ""}, '')`,
                )
            )
            .then(rows => rows[0]);

        let inventoryId: number;
        let balanceAfter: string;
        if (existingRows) {
            const nextQty = Number(existingRows.remainingQty) + qty;
            const updatedRows = await tx
                .update(inventory)
                .set({
                    qty: (Number(existingRows.qty) + qty).toString(),
                    remainingQty: nextQty.toString(),
                    updatedAt: new Date(),
                })
                .where(eq(inventory.id, existingRows.id))
                .returning();
            inventoryId = updatedRows[0].id;
            balanceAfter = nextQty.toString();
            updated++;
        } else {
            const insertedRows = await tx
                .insert(inventory)
                .values({
                    projectId,
                    warehouseId,
                    inventoryItemId: line.inventoryItemId ?? null,
                    itemCode,
                    itemName,
                    hsn,
                    unit,
                    price: price.toString(),
                    gstRate: gstRate.toFixed(2),
                    qty: qty.toString(),
                    remainingQty: qty.toString(),
                    reservedQty: "0",
                    sourcePoId: poId,
                    sourcePoProductId: docType === "po" ? line.id : null,
                    sourcePurchaseInvoiceId: purchaseInvoiceId,
                    lineItem: line.id,
                })
                .returning();
            inventoryId = insertedRows[0].id;
            balanceAfter = qty.toString();
            inserted++;
        }

        await tx.insert(inventoryMovements).values({
            inventoryId,
            projectId,
            warehouseId,
            movementType,
            direction: "in",
            referenceType: docType === "po" ? "po_receipt" : "vwo_receipt",
            referenceId,
            referenceLineId: line.id,
            idempotencyKey: `${movementType}:${referenceId}:${line.id}`,
            poId,
            fromProjectId: null,
            toProjectId: null,
            fromWarehouseId: null,
            toWarehouseId: null,
            qty: qty.toString(),
            balanceAfter,
            price: price.toString(),
            itemCode,
            itemName,
            hsn,
            unit,
            remarks: docType === "po" ? "PO items received on first purchase invoice" : "VWO items received",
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

/**
 * Removing/relinking the last invoice of a PO whose items already sit in inventory
 * would leave un-invoiced stock — block it.
 */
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

/**
 * Materialize a PO's line items into inventory, but only when the PO is approved AND no
 * approval movements exist yet (idempotent). Warehouse is derived from the PO shipping address.
 */
export async function getFirstPoPurchaseInvoiceId(tx: DbInstance, poId: number): Promise<number | null> {
    const existing = await tx
        .select({ id: purchaseInvoices.id })
        .from(purchaseInvoices)
        .where(and(eq(purchaseInvoices.purchaseOrderId, poId), isNull(purchaseInvoices.vendorWorkOrderId)))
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

    if (await hasApprovalMovements(tx, "po", poId)) {
        return { skipped: true, inserted: 0, updated: 0, movements: 0 };
    }

    const products = await tx
        .select()
        .from(purchaseOrderProducts)
        .where(eq(purchaseOrderProducts.purchaseOrderId, poId));
    if (products.length === 0) return { skipped: true, inserted: 0, updated: 0, movements: 0 };

    const warehouseId = await resolveEntryWarehouseId(tx, po.projectId, {
        shippingAddress: po.shippingAddress,
        shipToName: po.shipToName,
        shipToGst: po.shipToGst,
    });

    const resolvedInvoiceId = purchaseInvoiceId ?? (await getFirstPoPurchaseInvoiceId(tx, poId));
    if (resolvedInvoiceId) {
        await tx
            .update(inventory)
            .set({ sourcePurchaseInvoiceId: resolvedInvoiceId })
            .where(and(eq(inventory.sourcePoId, poId), isNull(inventory.sourcePurchaseInvoiceId)));
    }

    return materializeApprovalLines(tx, {
        docType: "po",
        projectId: po.projectId,
        warehouseId,
        referenceId: po.id,
        purchaseInvoiceId: resolvedInvoiceId,
        lines: products,
        createdBy: createdBy ?? po.poRaisedBy,
    });
}