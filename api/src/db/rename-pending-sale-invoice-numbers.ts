/**
 * Rename legacy pending sale invoice numbers (VE/T/YY-YY/xxxx) to unique
 * SI/PENDING/YY-YY/NNNN placeholders.
 *
 * Usage:
 *   pnpm tsx src/db/rename-pending-sale-invoice-numbers.ts --dry-run
 *   pnpm tsx src/db/rename-pending-sale-invoice-numbers.ts --apply
 */
import "dotenv/config";
import { asc, eq, like } from "drizzle-orm";
import { createPool, createDb } from "@/db";
import { saleInvoices } from "@/db/schemas/operations/sale-invoices.schema";
import { formatPendingSaleInvoiceNumber } from "@/modules/operations/sale-invoices/sale-invoice-number.util";

const APPLY = process.argv.includes("--apply");

async function main() {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) throw new Error("DATABASE_URL is not configured");
    const pool = createPool(dbUrl, 4, process.env.PGSSL === "true");
    const db = createDb(pool);

    const legacy = await db
        .select({ id: saleInvoices.id, invoiceNumber: saleInvoices.invoiceNumber, createdAt: saleInvoices.createdAt })
        .from(saleInvoices)
        .where(like(saleInvoices.invoiceNumber, "VE/T/%-/xxxx"))
        .orderBy(asc(saleInvoices.createdAt), asc(saleInvoices.id));

    const sequences = new Map<string, number>();
    const plan: Array<{ id: number; from: string; to: string }> = [];
    for (const row of legacy) {
        const match = /^VE\/T\/(\d{2}-\d{2})\/xxxx$/.exec(row.invoiceNumber ?? "");
        if (!match) continue;
        const fy = match[1];
        const next = (sequences.get(fy) ?? 0) + 1;
        sequences.set(fy, next);
        plan.push({ id: row.id, from: row.invoiceNumber!, to: formatPendingSaleInvoiceNumber(fy, next) });
    }

    console.log(`Rename pending sale invoice numbers (${APPLY ? "APPLY" : "DRY RUN"})`);
    console.table(plan);

    if (APPLY) {
        await db.transaction(async (tx) => {
            for (const entry of plan) {
                await tx
                    .update(saleInvoices)
                    .set({ invoiceNumber: entry.to, updatedAt: new Date() })
                    .where(eq(saleInvoices.id, entry.id));
            }
        });
    }

    await pool.end();
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
