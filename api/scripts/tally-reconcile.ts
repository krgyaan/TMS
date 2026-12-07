import "dotenv/config";
import { parseTallyEnv } from "../src/config/tally.config";
import { createDb, createPool } from "../src/db";
import { TallyClient, type TallyLogger } from "../src/modules/integrations/tally/client/tally.client";
import { TallySyncLedgerStore } from "../src/modules/integrations/tally/posting/tally-sync-ledger.store";
import { TallyVoucherReconciler } from "../src/modules/integrations/tally/posting/tally-voucher-reconciler";
import { ImprestVoucherSource } from "../src/modules/integrations/tally/sources/imprest-voucher.source";
import { createNodeTallyRequester } from "../src/modules/integrations/tally/transport/tally-http.transport";
import { RateLimiter } from "../src/modules/integrations/tally/transport/rate-limiter";

const USAGE = `Usage: pnpm tally:reconcile [--dry-run]

Checks vouchers left in tally_sync_ledger.unknown_outcome against Tally.
  --dry-run  Show what would change without writing to the database`;

const consoleLogger: TallyLogger = {
    info: (message, meta) => console.log(`[info] ${message}`, meta ?? ""),
    warn: (message, meta) => console.warn(`[warn] ${message}`, meta ?? ""),
    error: (message, meta) => console.error(`[error] ${message}`, meta ?? ""),
};

function fail(message: string): never {
    console.error(message);
    process.exit(2);
}

async function main(): Promise<void> {
    const argv = process.argv.slice(2);

    if (argv.includes("--help") || argv.includes("-h")) {
        console.log(USAGE);
        return;
    }

    const unknown = argv.filter(arg => arg !== "--dry-run");

    if (unknown.length > 0) {
        fail(`Unexpected argument: ${unknown[0]}`);
    }

    const dryRun = argv.includes("--dry-run");
    const config = parseTallyEnv(process.env);

    if (!config.enabled || !config.company) {
        fail("Tally must be enabled with TALLY_COMPANY set.");
    }

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
        fail("DATABASE_URL is not set");
    }

    const limiter = new RateLimiter({ rps: config.rateLimitRps, maxConcurrency: config.maxConcurrency });
    const send = createNodeTallyRequester({ ca: config.caCertificate ?? undefined });
    const client = new TallyClient(config, request => limiter.schedule(() => send(request)), consoleLogger);
    const pool = createPool(databaseUrl);
    const db = createDb(pool);

    try {
        await client.assertCompanyLoaded();

        const source = new ImprestVoucherSource(db);
        const store = new TallySyncLedgerStore(db);
        const reconciler = new TallyVoucherReconciler(source, client, store, config, consoleLogger);
        const results = await reconciler.reconcileUnknownOutcomes({ dryRun });

        console.log(JSON.stringify({ dryRun, count: results.length, results }, null, 2));

        if (results.some(result => result.status === "failed")) {
            process.exitCode = 1;
        }
    } finally {
        await pool.end();
    }
}

void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
