import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';

/**
 * Read-only comparison of the live database schema against the baseline
 * Drizzle snapshot. Use before stamping an existing DB with --apply.
 */
async function main() {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
        console.error('DATABASE_URL is not set.');
        process.exit(1);
    }

    const snapshotPath = path.resolve(__dirname, '../drizzle/meta/0000_snapshot.json');
    const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));

    const expectedTables = new Map<string, Set<string>>();
    for (const key of Object.keys(snapshot.tables || {})) {
        const entry = snapshot.tables[key];
        const tableName = entry.name || key.replace(/^public\./, '');
        expectedTables.set(tableName, new Set(Object.keys(entry.columns || {})));
    }

    const expectedIndexes = new Set<string>();
    for (const entry of Object.values<any>(snapshot.tables || {})) {
        for (const idx of Object.values<any>(entry.indexes || {})) {
            if (idx?.name) expectedIndexes.add(idx.name);
        }
    }

    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    try {
        const colRes = await client.query(
            `SELECT table_name, column_name
             FROM information_schema.columns
             WHERE table_schema = 'public'
             ORDER BY table_name, column_name`
        );
        const actualTables = new Map<string, Set<string>>();
        for (const row of colRes.rows) {
            if (!actualTables.has(row.table_name)) actualTables.set(row.table_name, new Set());
            actualTables.get(row.table_name)!.add(row.column_name);
        }

        const idxRes = await client.query(
            `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`
        );
        const actualIndexes = new Set<string>(idxRes.rows.map((r) => r.indexname));

        const missingTables: string[] = [];
        const extraTables: string[] = [];
        const missingColumns: string[] = [];
        const extraColumns: string[] = [];
        const missingIndexes: string[] = [];

        for (const [table, expectedCols] of expectedTables) {
            const actualCols = actualTables.get(table);
            if (!actualCols) {
                missingTables.push(table);
                continue;
            }
            for (const col of expectedCols) {
                if (!actualCols.has(col)) missingColumns.push(`${table}.${col}`);
            }
            for (const col of actualCols) {
                if (!expectedCols.has(col)) extraColumns.push(`${table}.${col}`);
            }
        }

        for (const table of actualTables.keys()) {
            if (!expectedTables.has(table)) extraTables.push(table);
        }
        for (const idx of expectedIndexes) {
            if (!actualIndexes.has(idx)) missingIndexes.push(idx);
        }

        console.log(`Expected tables: ${expectedTables.size} | Actual public tables: ${actualTables.size}`);
        console.log(`Expected indexes: ${expectedIndexes.size} | Actual indexes: ${actualIndexes.size}`);
        console.log('');

        const section = (label: string, items: string[]) => {
            console.log(`${label}: ${items.length}`);
            items.forEach((i) => console.log(`  - ${i}`));
            if (items.length) console.log('');
        };
        section('MISSING TABLES (in baseline, not in DB)', missingTables);
        section('MISSING COLUMNS (in baseline table, not in DB)', missingColumns);
        section('EXTRA COLUMNS (in DB baseline table, not in baseline)', extraColumns);
        section('MISSING INDEXES (in baseline, not in DB)', missingIndexes);
        section('EXTRA TABLES (in DB, not in baseline)', extraTables);

        // Extra legacy columns/tables and missing indexes are warnings; the blocking
        // condition for stamping is missing tables/columns that application code expects.
        const structuralMismatch = missingTables.length + missingColumns.length > 0;
        if (structuralMismatch) {
            console.log('RESULT: NOT SAFE to stamp yet — DB is missing tables/columns required by the baseline.');
            process.exitCode = 1;
        } else {
            console.log('RESULT: Core table/column schema matches baseline. Review warnings above (extra legacy objects / missing indexes), then stamp.');
        }
    } finally {
        await client.end();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
