import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { createDb, createPool } from "../src/db";
import { tallyLedgers } from "../src/db/schemas";
import { toIstIsoDate } from "../src/modules/integrations/tally/dates/ist-date";
import { collectLedgerNames, evaluatePreflight, ledgerLookupKeys } from "../src/modules/integrations/tally/preflight/preflight.plan";
import { ImprestVoucherSource } from "../src/modules/integrations/tally/sources/imprest-voucher.source";
import type { VoucherSnapshot } from "../src/modules/integrations/tally/sources/voucher-snapshot.builder";

const USAGE = `Usage:
  pnpm tally:preflight --from=YYYY-MM-DD --to=YYYY-MM-DD
  pnpm tally:preflight --voucher=ID

Read-only ledger checkpoint for imprest vouchers. It checks the snapshot problems
and verifies that every final posting ledger exists and is active in the synced
tally_ledgers master. It never calls TallyPrime.

Exits non-zero when any voucher is not ready.`;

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
}

function parseArgs(argv: string[]): ParsedArgs {
    const values = new Map<string, string>();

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

        if (inline !== undefined) {
            values.set(key, inline);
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

    if (voucher !== undefined) {
        if (!Number.isInteger(voucher) || voucher <= 0) {
            fail("--voucher must be a positive integer");
        }

        return { voucher };
    }

    const from = parseDateArg("--from", values.get("from"));
    const to = parseDateArg("--to", values.get("to"));

    if (from > to) {
        fail("--from must be on or before --to");
    }

    return { from, to };
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    const company = process.env.TALLY_COMPANY?.trim() || null;

    if (!company) {
        fail("TALLY_COMPANY is required so ledgers can be matched against the synced master.");
    }

    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
        fail("DATABASE_URL is not set");
    }

    const pool = createPool(databaseUrl);
    const db = createDb(pool);

    try {
        const source = new ImprestVoucherSource(db);
        const voucherId = args.voucher;
        let snapshots: VoucherSnapshot[];

        if (voucherId !== undefined) {
            const snapshot = await source.getSnapshot(voucherId);

            if (!snapshot) {
                throw new Error(`Voucher ${voucherId} not found`);
            }

            snapshots = [snapshot];
        } else {
            snapshots = await source.listSnapshots({
                from: new Date(`${args.from}T00:00:00.000+05:30`),
                to: new Date(`${args.to}T23:59:59.999+05:30`),
            });
        }

        const keys = [...new Set(snapshots.flatMap(collectLedgerNames).flatMap(ledgerLookupKeys))];
        const ledgerRows =
            keys.length > 0
                ? await db
                      .select({ name: tallyLedgers.name, isActive: tallyLedgers.isActive })
                      .from(tallyLedgers)
                      .where(and(eq(tallyLedgers.company, company), inArray(tallyLedgers.nameNormalized, keys)))
                : [];

        const vouchers = snapshots.map(snapshot => {
            const preflight = evaluatePreflight(snapshot, ledgerRows);

            return {
                voucherId: snapshot.voucherId,
                voucherCode: snapshot.voucherCode,
                employee: snapshot.employeeName ?? snapshot.employeeId,
                postable: snapshot.postable,
                ready: preflight.ready,
                problems: preflight.problems.map(problem => ({
                    code: problem.code,
                    imprestId: problem.imprestId ?? null,
                    message: problem.message,
                })),
                ledgers: preflight.ledgers,
            };
        });

        const ready = vouchers.filter(voucher => voucher.ready);
        const snapshotBlocked = vouchers.filter(voucher => !voucher.postable);
        const ledgerBlocked = vouchers.filter(voucher => voucher.postable && !voucher.ready);

        console.log(
            JSON.stringify(
                {
                    company,
                    from: args.from ?? null,
                    to: args.to ?? null,
                    voucher: args.voucher ?? null,
                    count: vouchers.length,
                    ready: ready.length,
                    snapshotBlocked: snapshotBlocked.length,
                    ledgerBlocked: ledgerBlocked.length,
                    vouchers,
                },
                null,
                2
            )
        );

        if (ready.length < vouchers.length) {
            console.error(
                `${vouchers.length - ready.length} voucher(s) are not ready. Fix the snapshot problems and run pnpm tally:sync-ledgers for missing/inactive Tally ledgers.`
            );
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
