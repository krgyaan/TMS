/**
 * One-time reconciliation for sale invoices created before inventory reservations
 * and issue movements were introduced.
 *
 * Usage:
 *   pnpm tsx src/db/reconcile-sale-invoice-inventory.ts --dry-run
 *   pnpm tsx src/db/reconcile-sale-invoice-inventory.ts --apply
 */
import "dotenv/config";
import { and, eq, sql } from "drizzle-orm";
import { createPool, createDb } from "@/db";
import { inventory } from "@/db/schemas/operations/inventory.schema";
import { inventoryMovements } from "@/db/schemas/operations/inventory-movements.schema";
import { saleInvoices, saleInvoiceItems } from "@/db/schemas/operations/sale-invoices.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { inventoryItems } from "@/db/schemas/accounts/inventory-items.schema";

const APPLY = process.argv.includes("--apply");
const PENDING_STATUSES = new Set(["tl_pending", "accounts_pending", "changes_requested"]);
const ISSUED_STATUSES = new Set(["approved", "e_invoiced", "payment_received", "completed"]);

async function main() {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) throw new Error("DATABASE_URL is not configured");
    const pool = createPool(dbUrl, 4, process.env.PGSSL === "true");
    const db = createDb(pool);

    const [invoices, allItems, inventoryRows, poProducts, masterItems] = await Promise.all([
        db.select().from(saleInvoices),
        db.select().from(saleInvoiceItems),
        db.select().from(inventory),
        db.select().from(purchaseOrderProducts),
        db.select().from(inventoryItems),
    ]);

    const poProductById = new Map(poProducts.map((row) => [row.id, row]));
    const masterById = new Map(masterItems.map((row) => [row.id, row]));

    let inventoryUpdates = 0;
    const stockByKey = new Map<string, typeof inventory.$inferSelect>();
    for (const row of inventoryRows) {
        const poProduct = poProductById.get(Number(row.sourcePoProductId ?? row.lineItem));
        const masterId = row.inventoryItemId ?? poProduct?.inventoryItemId ?? null;
        const master = masterId != null ? masterById.get(Number(masterId)) : undefined;
        const next = {
            inventoryItemId: masterId ?? row.inventoryItemId,
            itemCode: row.itemCode || master?.itemCode || poProduct?.itemCode || null,
            unit: row.unit || master?.unit || poProduct?.unit || null,
            gstRate: Number(row.gstRate ?? 0) === 0 && poProduct?.gstRate ? String(poProduct.gstRate) : row.gstRate,
            sourcePoId: row.sourcePoId ?? poProduct?.purchaseOrderId ?? null,
            sourcePoProductId: row.sourcePoProductId ?? poProduct?.id ?? row.lineItem ?? null,
            reservedQty: row.reservedQty ?? "0",
        };
        if (
            next.inventoryItemId !== row.inventoryItemId ||
            next.itemCode !== row.itemCode ||
            next.unit !== row.unit ||
            next.gstRate !== row.gstRate ||
            next.sourcePoId !== row.sourcePoId ||
            next.sourcePoProductId !== row.sourcePoProductId
        ) {
            inventoryUpdates++;
            if (APPLY) {
                await db.update(inventory).set(next).where(eq(inventory.id, row.id));
            }
        }
        stockByKey.set(`${row.projectId}:${Number(next.sourcePoProductId ?? row.sourcePoProductId ?? row.lineItem)}`, {
            ...row,
            ...next,
        } as typeof inventory.$inferSelect);
    }

    const itemsByInvoice = new Map<number, typeof allItems>();
    for (const item of allItems) {
        const list = itemsByInvoice.get(item.saleInvoiceId) ?? [];
        list.push(item);
        itemsByInvoice.set(item.saleInvoiceId, list);
    }

    const plan: Array<{
        invoiceId: number;
        invoiceNumber: string | null;
        status: string;
        action: string;
        itemId: number;
        description: string;
        qty: number;
        inventoryId: number | null;
        warning?: string;
    }> = [];

    for (const invoice of invoices) {
        const status = invoice.status ?? "tl_pending";
        if (!PENDING_STATUSES.has(status) && !ISSUED_STATUSES.has(status)) continue;
        const items = itemsByInvoice.get(invoice.id) ?? [];
        if (items.length === 0) continue;

        if (APPLY) {
            await db.transaction(async (tx) => {
                for (const item of items) {
                    const existingIssue = await tx
                        .select({ id: inventoryMovements.id })
                        .from(inventoryMovements)
                        .where(
                            and(
                                eq(inventoryMovements.referenceType, "sale_invoice"),
                                eq(inventoryMovements.referenceId, invoice.id),
                                eq(inventoryMovements.referenceLineId, item.id),
                                eq(inventoryMovements.movementType, "sale_issue"),
                            ),
                        )
                        .limit(1);
                    const wasLinked = item.inventoryId != null;
                    let lot = item.inventoryId != null
                        ? inventoryRows.find((row) => row.id === Number(item.inventoryId))
                        : stockByKey.get(`${invoice.projectId}:${Number(item.purchaseOrderProductId)}`);
                    if (!lot && item.purchaseOrderProductId != null) {
                        lot = inventoryRows.find(
                            (row) =>
                                row.projectId === invoice.projectId &&
                                Number(row.sourcePoProductId ?? row.lineItem) === Number(item.purchaseOrderProductId),
                        );
                    }
                    if (!lot) {
                        plan.push({
                            invoiceId: invoice.id,
                            invoiceNumber: invoice.invoiceNumber,
                            status,
                            action: "skip",
                            itemId: item.id,
                            description: item.itemDescription || "",
                            qty: Number(item.quantity ?? 0),
                            inventoryId: null,
                            warning: "No matching inventory lot found",
                        });
                        continue;
                    }

                    const inventoryQty = Number(item.inventoryQuantity ?? item.quantity ?? 0);
                    const purchaseRate = Number(item.purchaseRate ?? lot.price ?? 0);

                    if (PENDING_STATUSES.has(status) && !wasLinked && inventoryQty > 0) {
                        const reserved = await tx
                            .update(inventory)
                            .set({ reservedQty: sql`${inventory.reservedQty} + ${inventoryQty}`, updatedAt: new Date() })
                            .where(
                                and(
                                    eq(inventory.id, lot.id),
                                    sql`${inventory.remainingQty} - ${inventory.reservedQty} >= ${inventoryQty}`,
                                ),
                            )
                            .returning({ id: inventory.id });
                        if (reserved.length === 0) {
                            plan.push({
                                invoiceId: invoice.id,
                                invoiceNumber: invoice.invoiceNumber,
                                status,
                                action: "skip",
                                itemId: item.id,
                                description: item.itemDescription || "",
                                qty: inventoryQty,
                                inventoryId: lot.id,
                                warning: "Insufficient available stock to reserve",
                            });
                            continue;
                        }
                        plan.push({
                            invoiceId: invoice.id,
                            invoiceNumber: invoice.invoiceNumber,
                            status,
                            action: "reserve",
                            itemId: item.id,
                            description: item.itemDescription || "",
                            qty: inventoryQty,
                            inventoryId: lot.id,
                        });
                    } else if (ISSUED_STATUSES.has(status) && existingIssue.length === 0 && inventoryQty > 0) {
                        const [updatedStock] = await tx
                            .update(inventory)
                            .set({
                                remainingQty: sql`${inventory.remainingQty} - ${inventoryQty}`,
                                updatedAt: new Date(),
                            })
                            .where(and(eq(inventory.id, lot.id), sql`${inventory.remainingQty} >= ${inventoryQty}`))
                            .returning();
                        if (!updatedStock) {
                            plan.push({
                                invoiceId: invoice.id,
                                invoiceNumber: invoice.invoiceNumber,
                                status,
                                action: "skip",
                                itemId: item.id,
                                description: item.itemDescription || "",
                                qty: inventoryQty,
                                inventoryId: lot.id,
                                warning: "Insufficient remaining stock to issue",
                            });
                            continue;
                        }
                        await tx.insert(inventoryMovements).values({
                            inventoryId: updatedStock.id,
                            projectId: updatedStock.projectId,
                            warehouseId: updatedStock.warehouseId,
                            movementType: "sale_issue",
                            direction: "out",
                            referenceType: "sale_invoice",
                            referenceId: invoice.id,
                            referenceLineId: item.id,
                            idempotencyKey: `sale_issue:${invoice.id}:${item.id}`,
                            qty: inventoryQty.toString(),
                            balanceAfter: updatedStock.remainingQty,
                            price: purchaseRate.toString(),
                            itemCode: updatedStock.itemCode,
                            itemName: updatedStock.itemName,
                            hsn: updatedStock.hsn,
                            unit: updatedStock.unit,
                            remarks: `Backfilled issue for existing sale invoice #${invoice.id}`,
                        });
                        plan.push({
                            invoiceId: invoice.id,
                            invoiceNumber: invoice.invoiceNumber,
                            status,
                            action: "issue",
                            itemId: item.id,
                            description: item.itemDescription || "",
                            qty: inventoryQty,
                            inventoryId: lot.id,
                        });
                    } else {
                        plan.push({
                            invoiceId: invoice.id,
                            invoiceNumber: invoice.invoiceNumber,
                            status,
                            action: existingIssue.length > 0 || wasLinked ? "already" : "none",
                            itemId: item.id,
                            description: item.itemDescription || "",
                            qty: inventoryQty,
                            inventoryId: lot.id,
                        });
                    }

                    await tx
                        .update(saleInvoiceItems)
                        .set({
                            inventoryId: lot.id,
                            inventoryQuantity: inventoryQty.toString(),
                            inventoryUnit: item.inventoryUnit || lot.unit || item.unit || null,
                            conversionFactor: item.conversionFactor ?? "1",
                            purchaseRate: purchaseRate.toString(),
                            purchaseAmount: (inventoryQty * purchaseRate).toFixed(2),
                        })
                        .where(eq(saleInvoiceItems.id, item.id));
                }
            });
        } else {
            for (const item of items) {
                const lot = item.inventoryId != null
                    ? inventoryRows.find((row) => row.id === Number(item.inventoryId))
                    : inventoryRows.find(
                          (row) =>
                              row.projectId === invoice.projectId &&
                              Number(row.sourcePoProductId ?? row.lineItem) === Number(item.purchaseOrderProductId),
                      );
                const inventoryQty = Number(item.inventoryQuantity ?? item.quantity ?? 0);
                const action = !lot
                    ? "skip"
                    : PENDING_STATUSES.has(status) && item.inventoryId == null
                      ? "reserve"
                      : ISSUED_STATUSES.has(status)
                        ? "issue"
                        : "none";
                plan.push({
                    invoiceId: invoice.id,
                    invoiceNumber: invoice.invoiceNumber,
                    status,
                    action,
                    itemId: item.id,
                    description: item.itemDescription || "",
                    qty: inventoryQty,
                    inventoryId: lot?.id ?? null,
                    ...(!lot ? { warning: "No matching inventory lot found" } : {}),
                });
            }
        }
    }

    console.log(`\nReconcile sale invoice inventory (${APPLY ? "APPLY" : "DRY RUN"})`);
    console.log(`Inventory rows to backfill: ${inventoryUpdates}`);
    console.table(plan);
    const warnings = plan.filter((entry) => entry.warning);
    if (warnings.length > 0) {
        console.log("\nWarnings:");
        for (const warning of warnings) console.log(`- Invoice #${warning.invoiceId} item #${warning.itemId}: ${warning.warning}`);
    }
    await pool.end();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
