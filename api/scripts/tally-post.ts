import "dotenv/config";
import { parseTallyEnv } from "../src/config/tally.config";
import { createDb, createPool } from "../src/db";
import { TallyClient, type TallyLogger } from "../src/modules/integrations/tally/client/tally.client";
import { formatTallyAmount } from "../src/modules/integrations/tally/money/paise";
import { TallySyncLedgerStore } from "../src/modules/integrations/tally/posting/tally-sync-ledger.store";
import { TallyVoucherPostingService, type TallyVoucherPostResult } from "../src/modules/integrations/tally/posting/tally-voucher-posting.service";
import { ImprestVoucherSource } from "../src/modules/integrations/tally/sources/imprest-voucher.source";
import { toIstIsoDate } from "../src/modules/integrations/tally/dates/ist-date";
import { createNodeTallyRequester } from "../src/modules/integrations/tally/transport/tally-http.transport";
import { RateLimiter } from "../src/modules/integrations/tally/transport/rate-limiter";
import { buildVoucherMessage } from "../src/modules/integrations/tally/xml/voucher-xml.builder";

const USAGE = `Usage:
  pnpm tally:post --from=YYYY-MM-DD --to=YYYY-MM-DD [--dry-run] [--yes] [--xml]
  pnpm tally:post --voucher=ID [--dry-run] [--yes] [--xml]

Posts accounts-signed imprest vouchers to TallyPrime.
  --dry-run  Print the plan (and optionally the XML) without calling Tally
  --yes      Required for a real post
  --xml      Include the generated voucher XML in dry-run output`;

const consoleLogger: TallyLogger = {
    info: (message, meta) => console.log(`[info] ${message}`, meta ?? ""),
    warn: (message, meta) => console.warn(`[warn] ${message}`, meta ?? ""),
    error: (message, meta) => console.error(`[error] ${message}`, meta ?? ""),
};

function fail(message: string): never {
    console.error(message);
    process.exit(2);
}

function parseDateArg(name: string, value: string | undefined): string {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        fail(`${name} must be a date in YYYY-MM-DD form`);
    }

    const parsed = new Date(`${value}T00:00:00.000+05:30`);

    if (Number.isNaN(parsed.getTime()) || toIstIsoDate(parsed) !== value) {
        fail(`${name} is not a valid calendar date`);
    }

    return value;
}

interface ParsedArgs {
    from?: string;
    to?: string;
    voucher?: number;
    dryRun: boolean;
    yes: boolean;
    xml: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
    const values = new Map<string, string>();
    const flags = new Set<string>();

    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];

        if (arg === "--help" || arg === "-h") {
            console.log(USAGE);
            process.exit(0);
        }

        if (!arg.startsWith("--")) {
            fail(`Unexpected argument: ${arg}`);
        }

        const [key, inline] = arg.slice(2).split("=", 2);
        const isFlag = key === "dry-run" || key === "yes" || key === "xml";

        // Flags are bare switches. Accepting "--dry-run=true" here would leave
        // dryRun false and turn a real post into an accident.
        if (isFlag && inline !== undefined) {
            fail(`--${key} does not take a value`);
        }

        if (inline !== undefined) {
            values.set(key, inline);
            continue;
        }

        if (isFlag) {
            flags.add(key);
            continue;
        }

        const next = argv[index + 1];

        if (next === undefined || next.startsWith("--")) {
            fail(`Missing value for --${key}`);
        }

        values.set(key, next);
        index += 1;
    }

    const voucherRaw = values.get("voucher");
    const voucher = voucherRaw === undefined ? undefined : Number(voucherRaw);

    if (voucher !== undefined && (!Number.isInteger(voucher) || voucher <= 0)) {
        fail("--voucher must be a positive integer");
    }

    if (voucher === undefined) {
        const from = parseDateArg("--from", values.get("from"));
        const to = parseDateArg("--to", values.get("to"));

        if (from > to) {
            fail("--from must be on or before --to");
        }

        return { from, to, dryRun: flags.has("dry-run"), yes: flags.has("yes"), xml: flags.has("xml") };
    }

    return { voucher, dryRun: flags.has("dry-run"), yes: flags.has("yes"), xml: flags.has("xml") };
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    const config = parseTallyEnv(process.env);

    if (!args.dryRun && !config.enabled) {
        fail("Tally integration is disabled. Set TALLY_ENABLED=true and the required TALLY_* variables.");
    }

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
        fail("DATABASE_URL is not set");
    }

    const pool = createPool(databaseUrl);
    const db = createDb(pool);

    try {
        const source = new ImprestVoucherSource(db);

        if (args.dryRun) {
            const snapshots = args.voucher
                ? [await source.getSnapshot(args.voucher)].filter((snapshot): snapshot is NonNullable<typeof snapshot> => snapshot !== null)
                : await source.listSnapshots({
                      from: new Date(`${args.from}T00:00:00.000+05:30`),
                      to: new Date(`${args.to}T23:59:59.999+05:30`),
                  });

            if (snapshots.length === 0) {
                console.log(JSON.stringify({ dryRun: true, count: 0, vouchers: [] }, null, 2));
                return;
            }

            const vouchers = snapshots.map(snapshot => ({
                voucherId: snapshot.voucherId,
                voucherCode: snapshot.voucherCode,
                employee: snapshot.employeeName ?? snapshot.employeeId,
                total: formatTallyAmount(snapshot.totalPaise),
                creditLedger: snapshot.creditLedger,
                postable: snapshot.postable,
                optional: config.voucherOptional,
                problems: snapshot.problems,
                xml: args.xml && snapshot.postable ? buildVoucherMessage(snapshot, { optional: config.voucherOptional }) : undefined,
            }));

            const blocked = vouchers.filter(voucher => !voucher.postable).length;

            console.log(JSON.stringify({ dryRun: true, count: vouchers.length, postable: vouchers.length - blocked, blocked, vouchers }, null, 2));

            if (blocked > 0) {
                process.exitCode = 1;
            }

            return;
        }

        if (!args.yes) {
            fail("Refusing to post without --yes. Re-run with --yes to send vouchers to Tally.");
        }

        if (!config.enabled || !config.company) {
            fail("Tally must be enabled with TALLY_COMPANY set.");
        }

        const limiter = new RateLimiter({ rps: config.rateLimitRps, maxConcurrency: config.maxConcurrency });
        const send = createNodeTallyRequester({ ca: config.caCertificate ?? undefined });
        const client = new TallyClient(config, request => limiter.schedule(() => send(request)), consoleLogger);

        await client.assertCompanyLoaded();

        const store = new TallySyncLedgerStore(db);
        const posting = new TallyVoucherPostingService(source, client, store, config, consoleLogger);
        const voucherIds = args.voucher
            ? [args.voucher]
            : (
                  await source.listSnapshots({
                      from: new Date(`${args.from}T00:00:00.000+05:30`),
                      to: new Date(`${args.to}T23:59:59.999+05:30`),
                  })
              ).map(snapshot => snapshot.voucherId);

        const results: TallyVoucherPostResult[] = [];

        for (const voucherId of voucherIds) {
            results.push(await posting.postVoucher(voucherId));
        }

        const summary = {
            count: results.length,
            posted: results.filter(result => result.status === "posted").length,
            postedOptional: results.filter(result => result.status === "posted_optional").length,
            skipped: results.filter(result => result.status === "skipped").length,
            refused: results.filter(result => result.status === "refused").length,
            blocked: results.filter(result => result.status === "blocked").length,
            failed: results.filter(result => result.status === "failed").length,
            unknownOutcome: results.filter(result => result.status === "unknown_outcome").length,
        };

        console.log(JSON.stringify({ summary, results }, null, 2));

        if (summary.refused + summary.blocked + summary.failed + summary.unknownOutcome > 0) {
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
