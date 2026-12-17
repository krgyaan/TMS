import 'dotenv/config';
import * as fs from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import { readMigrationFiles } from 'drizzle-orm/migrator';

/**
 * Marks the Option B baseline migration as already applied on an existing
 * database without executing its SQL.
 *
 * Usage:
 *   tsx scripts/stamp-baseline.ts            # dry run (prints what would happen)
 *   tsx scripts/stamp-baseline.ts --apply    # insert the baseline ledger row
 *
 * SAFETY: Only run --apply against a database whose schema already matches
 * the current Drizzle schema. Back up drizzle.__drizzle_migrations first.
 */
async function main() {
    const apply = process.argv.includes('--apply');
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
        console.error('DATABASE_URL is not set.');
        process.exit(1);
    }

    const migrationsFolder = path.resolve(__dirname, '../drizzle');
    const journalPath = path.join(migrationsFolder, 'meta/_journal.json');
    if (!fs.existsSync(journalPath)) {
        console.error(`Journal not found at ${journalPath}`);
        process.exit(1);
    }
    const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
    const baselineTag = journal.entries?.find((e: any) => e.tag === '0000_baseline')?.tag;
    if (!baselineTag) {
        console.error('No 0000_baseline entry found in meta/_journal.json. Aborting.');
        process.exit(1);
    }

    const migrations = readMigrationFiles({ migrationsFolder });
    const baseline = migrations.find((m) => m.folderMillis === journal.entries.find((e: any) => e.tag === baselineTag).when);
    if (!baseline) {
        console.error('Could not resolve the baseline migration hash. Aborting.');
        process.exit(1);
    }

    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    try {
        const tableCheck = await client.query(
            `SELECT to_regclass('drizzle.__drizzle_migrations') AS table_name`
        );
        if (!tableCheck.rows[0]?.table_name) {
            console.error('Table drizzle.__drizzle_migrations does not exist. This is not an existing Drizzle-managed DB.');
            process.exit(1);
        }

        const existing = await client.query(
            `SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id ASC`
        );
        const alreadyStamped = existing.rows.find(
            (r) => String(r.created_at) === String(baseline.folderMillis) || r.hash === baseline.hash
        );
        const maxCreatedAt = existing.rows.reduce(
            (max, r) => Math.max(max, Number(r.created_at ?? 0)),
            0
        );

        console.log(`Baseline tag:       ${baselineTag}`);
        console.log(`Baseline when:      ${baseline.folderMillis}`);
        console.log(`Baseline hash:      ${baseline.hash}`);
        console.log(`Existing ledger rows: ${existing.rows.length}`);
        console.log(`Existing max created_at: ${maxCreatedAt}`);
        console.log(`Already stamped:    ${alreadyStamped ? 'YES (id ' + alreadyStamped.id + ')' : 'NO'}`);

        if (alreadyStamped) {
            console.log('Nothing to do.');
            return;
        }

        if (!apply) {
            console.log('\nDRY RUN. Re-run with --apply to insert the baseline ledger row.');
            return;
        }

        const inserted = await client.query(
            `INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2) RETURNING id`,
            [baseline.hash, baseline.folderMillis]
        );
        console.log(`Inserted baseline ledger row id=${inserted.rows[0].id}.`);
    } finally {
        await client.end();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
