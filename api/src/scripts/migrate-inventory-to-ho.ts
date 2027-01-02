import "dotenv/config";
import { Client } from "pg";

const SCALE = 100;
const LEGACY_MARKER_PREFIX = "legacy_inventory_id:";

interface LegacyInventoryRow {
    id: string;
    project_id: string | null;
    warehouse_id: string | null;
    warehouse_type: string | null;
    warehouse_name: string | null;
    item_name: string;
    hsn: string | null;
    price: string;
    qty: string;
    remaining_qty: string;
    line_item: number | null;
    created_at: Date;
    updated_at: Date;
}

interface MasterItemRow {
    id: string;
    item_code: string;
    item_name: string;
    unit: string | null;
}

function toHundredths(value: number | string | null | undefined): number {
    const num = Number(value ?? 0);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * SCALE);
}

function formatHundredths(units: number): string {
    return (units / SCALE).toFixed(2);
}

function normalizeKey(value: string | null | undefined): string {
    return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function parseMode(argv: string[]): "dry-run" | "apply" {
    if (argv.includes("--apply")) return "apply";
    return "dry-run";
}

async function main(): Promise<void> {
    const mode = parseMode(process.argv.slice(2));
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
        throw new Error("DATABASE_URL environment variable is not set");
    }

    const client = new Client({ connectionString });
    await client.connect();

    try {
        console.log(`\n=== Legacy inventory + warehouses -> HO Warehouse Migration (${mode.toUpperCase()}) ===`);

        // 1. Load legacy inventory rows joined with warehouses (single query)
        const invResult = await client.query<LegacyInventoryRow>(`
            SELECT i.id,
                   i.project_id,
                   i.warehouse_id,
                   w.type AS warehouse_type,
                   w.name AS warehouse_name,
                   i.item_name,
                   i.hsn,
                   i.price,
                   i.qty,
                   i.remaining_qty,
                   i.line_item,
                   i.created_at,
                   i.updated_at
            FROM inventory i
            LEFT JOIN warehouses w ON w.id = i.warehouse_id
            ORDER BY i.id ASC
        `);
        const legacyRows = invResult.rows;

        // 2. Load active Item Master catalog for FK matching (ho_item.item_code -> inventory_items.id)
        const masterResult = await client.query<MasterItemRow>(`
            SELECT id, item_code, item_name, unit
            FROM inventory_items
            WHERE deleted_at IS NULL
        `);
        const byItemName = new Map<string, MasterItemRow>();
        const byItemCode = new Map<string, MasterItemRow>();
        for (const m of masterResult.rows) {
            const nameKey = normalizeKey(m.item_name);
            const codeKey = normalizeKey(m.item_code);
            if (nameKey && !byItemName.has(nameKey)) byItemName.set(nameKey, m);
            if (codeKey && !byItemCode.has(codeKey)) byItemCode.set(codeKey, m);
        }

        // 3. Load already-migrated legacy inventory IDs for idempotency (single query)
        const existingMarkers = await client.query<{ remark: string }>(`
            SELECT remark
            FROM ho_in_out
            WHERE remark LIKE '${LEGACY_MARKER_PREFIX}%'
        `);
        const migratedIds = new Set<number>();
        for (const row of existingMarkers.rows) {
            const match = row.remark.match(/legacy_inventory_id:(\d+)/);
            if (match) migratedIds.add(Number(match[1]));
        }

        // 4. Classify rows
        let alreadyMigratedCount = 0;
        let missingWarehouseCount = 0;
        let missingProjectForSubCount = 0;
        let partialUsedCount = 0;
        let zeroOrNegativeQtyCount = 0;
        let hoCentralCount = 0;
        let hoProjectCount = 0;
        let totalQtyUnits = 0;
        let totalRemUnits = 0;

        const readyToMigrate: Array<{
            legacy: LegacyInventoryRow;
            master: MasterItemRow | null;
            targetWarehouse: "HO" | "Project";
            targetProjectId: number | null;
            qtyUnits: number;
            priceUnits: number;
        }> = [];
        let matchedMasterCount = 0;
        let unmappedLegacyCount = 0;

        for (const row of legacyRows) {
            const idNum = Number(row.id);
            const qtyUnits = toHundredths(row.qty);
            const remUnits = toHundredths(row.remaining_qty);
            totalQtyUnits += qtyUnits;
            totalRemUnits += remUnits;

            if (remUnits !== qtyUnits) partialUsedCount += 1;
            if (!row.warehouse_id || !row.warehouse_type) {
                missingWarehouseCount += 1;
                continue;
            }
            if (migratedIds.has(idNum)) {
                alreadyMigratedCount += 1;
                continue;
            }

            const targetWarehouse: "HO" | "Project" = row.warehouse_type === "ho_main" ? "HO" : "Project";
            if (targetWarehouse === "Project" && !row.project_id) {
                missingProjectForSubCount += 1;
                continue;
            }
            if (remUnits <= 0) {
                zeroOrNegativeQtyCount += 1;
                continue;
            }

            const normalizedName = normalizeKey(row.item_name);
            const master = byItemName.get(normalizedName) ?? byItemCode.get(normalizedName) ?? null;
            if (master) matchedMasterCount += 1;
            else unmappedLegacyCount += 1;

            if (targetWarehouse === "HO") hoCentralCount += 1;
            else hoProjectCount += 1;

            readyToMigrate.push({
                legacy: row,
                master,
                targetWarehouse,
                targetProjectId: targetWarehouse === "HO" ? null : Number(row.project_id),
                qtyUnits: remUnits,
                priceUnits: toHundredths(row.price),
            });
        }

        // 5. Apply inside single transaction when --apply is passed
        let insertedCount = 0;
        if (mode === "apply" && readyToMigrate.length > 0) {
            await client.query("BEGIN");
            try {
                for (const item of readyToMigrate) {
                    const priceStr = formatHundredths(item.priceUnits);
                    const qtyStr = formatHundredths(item.qtyUnits);
                    const totalUnits = Math.round((item.qtyUnits / SCALE) * (item.priceUnits / SCALE) * SCALE);
                    const totalStr = formatHundredths(totalUnits);
                    const marker = `${LEGACY_MARKER_PREFIX}${item.legacy.id}`;

                    const insertedHo = await client.query<{ id: string }>(
                        `INSERT INTO ho_item (
                            item_code, item_description, legacy_item_name, legacy_hsn, warehouse, project_id, price, created_at, updated_at
                        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                        RETURNING id`,
                        [
                            item.master ? Number(item.master.id) : null,
                            item.legacy.item_name.trim().slice(0, 500),
                            item.master ? null : item.legacy.item_name.trim(),
                            item.legacy.hsn?.trim() || null,
                            item.targetWarehouse,
                            item.targetProjectId,
                            priceStr,
                            item.legacy.created_at,
                            item.legacy.updated_at,
                        ]
                    );

                    const hoItemId = Number(insertedHo.rows[0].id);
                    await client.query(
                        `INSERT INTO ho_in_out (
                            ho_item_id, movement_type, qty, price, hsn_sac, unit, rate,
                            gst_percent, taxable_amount, gst_amount, total_amount, remark, created_at
                        ) VALUES ($1, 'IN', $2, $3, $4, $5, $6, '0.00', $7, '0.00', $7, $8, $9)`,
                        [
                            hoItemId,
                            qtyStr,
                            totalStr,
                            item.legacy.hsn?.trim() || null,
                            item.master?.unit?.trim() || null,
                            priceStr,
                            totalStr,
                            marker,
                            item.legacy.created_at,
                        ]
                    );
                    insertedCount += 1;
                }
                await client.query("COMMIT");
            } catch (err) {
                await client.query("ROLLBACK");
                throw err;
            }
        }

        // 6. Audit Summary Report
        console.log("\n--- Audit Summary ---");
        console.table([
            { metric: "Total legacy inventory rows", count: legacyRows.length },
            { metric: "Total legacy qty (sum)", count: formatHundredths(totalQtyUnits) },
            { metric: "Total legacy remaining_qty (sum)", count: formatHundredths(totalRemUnits) },
            { metric: "Rows with remaining_qty != qty", count: partialUsedCount },
            { metric: "Rows missing warehouse_id / type", count: missingWarehouseCount },
            { metric: "Project rows missing project_id", count: missingProjectForSubCount },
            { metric: "Rows with remaining_qty <= 0 (skipped)", count: zeroOrNegativeQtyCount },
            { metric: "Already migrated (idempotent skip)", count: alreadyMigratedCount },
            { metric: "Matched to inventory_items FK", count: matchedMasterCount },
            { metric: "Unmapped (item_code = NULL, legacy_item_name set)", count: unmappedLegacyCount },
            { metric: "Ready -> HO Central WH (ho_main)", count: hoCentralCount },
            { metric: "Ready -> HO Project WH (ho_sub + project_location)", count: hoProjectCount },
            { metric: "Total ready to migrate", count: readyToMigrate.length },
            { metric: mode === "apply" ? "Inserted this run" : "Would insert (--apply)", count: mode === "apply" ? insertedCount : readyToMigrate.length },
        ]);

        if (mode === "dry-run") {
            console.log("\nDry-run complete. Zero rows were written. Re-run with --apply when ready.\n");
        } else {
            console.log(`\nApply complete. Committed ${insertedCount} ho_item + ho_in_out rows inside a single transaction.\n`);
        }
    } finally {
        await client.end();
    }
}

main().catch(err => {
    console.error("Migration script failed:", err instanceof Error ? err.message : err);
    process.exit(1);
});
