import { normalizeLedgerName } from "../ledgers/ledger-name";
import type { VoucherProblemCode, VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import { decodeTallyText, escapeTallyText } from "../xml/voucher-xml.builder";

export type PreflightProblemCode = "MISSING_TALLY_LEDGER" | "INACTIVE_TALLY_LEDGER" | "TALLY_DISABLED" | VoucherProblemCode;

export interface PreflightProblem {
    code: PreflightProblemCode;
    message: string;
    imprestId?: number;
}

export interface PreflightLedgerCheck {
    name: string;
    status: "ok" | "missing" | "inactive";
}

export interface TallyVoucherPreflightResult {
    voucherId: number;
    voucherCode: string;
    ready: boolean;
    problems: PreflightProblem[];
    ledgers: PreflightLedgerCheck[];
}

export interface LedgerLookupRow {
    name: string;
    isActive: boolean;
}

/** Key used to match a snapshot ledger name against `tally_ledgers`. */
export function ledgerNameKey(raw: string): string {
    return normalizeLedgerName(decodeTallyText(raw));
}

/**
 * Master rows keep the XML-escaped spelling (`Food &amp; Meals`) while posting
 * snapshots may be escaped or already decoded. Query every normalised form so
 * either storage form matches.
 */
export function ledgerLookupKeys(raw: string): string[] {
    return [...new Set([ledgerNameKey(raw), normalizeLedgerName(raw), normalizeLedgerName(escapeTallyText(raw))])];
}

export function collectLedgerNames(snapshot: VoucherSnapshot): string[] {
    return [...new Set([snapshot.creditLedger, ...snapshot.lines.map(line => line.ledger)].filter((value): value is string => Boolean(value)))];
}

/**
 * Pure preflight: snapshot problems + existence/active checks for the final
 * posting ledgers against the synced `tally_ledgers` master.
 */
export function evaluatePreflight(snapshot: VoucherSnapshot, ledgerRows: LedgerLookupRow[]): TallyVoucherPreflightResult {
    const problems: PreflightProblem[] = snapshot.problems.map(problem => ({
        code: problem.code,
        message: problem.message,
        imprestId: problem.imprestId,
    }));

    const rowsByKey = new Map<string, LedgerLookupRow>();

    for (const row of ledgerRows) {
        const key = ledgerNameKey(row.name);
        const current = rowsByKey.get(key);

        if (!current || (!current.isActive && row.isActive)) {
            rowsByKey.set(key, row);
        }
    }

    const ledgers: PreflightLedgerCheck[] = [];

    for (const rawName of collectLedgerNames(snapshot)) {
        const name = decodeTallyText(rawName);
        const row = rowsByKey.get(ledgerNameKey(rawName));

        if (!row) {
            ledgers.push({ name, status: "missing" });
            problems.push({ code: "MISSING_TALLY_LEDGER", message: `Ledger "${name}" does not exist in Tally` });
            continue;
        }

        if (!row.isActive) {
            ledgers.push({ name, status: "inactive" });
            problems.push({ code: "INACTIVE_TALLY_LEDGER", message: `Ledger "${name}" is inactive in Tally` });
            continue;
        }

        ledgers.push({ name, status: "ok" });
    }

    return {
        voucherId: snapshot.voucherId,
        voucherCode: snapshot.voucherCode,
        ready: problems.length === 0,
        problems,
        ledgers,
    };
}
