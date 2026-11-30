import { TallyValidationError } from "../errors/tally.errors";
import { normalizeMasterName } from "../masters/name.util";
import { sumPaise, formatTallyAmount } from "../money/paise";
import type { VoucherPostingLine, VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import { buildCollectionExportRequest, escapeXml, type TallyStaticVariables } from "./xml-builder";

export const DEFAULT_VOUCHER_TYPE = "Journal";

/**
 * Tally master exports arrive XML-escaped (e.g. "Food &amp; Meals"). The ledger
 * sync stores that text as-is, so decode one entity layer before re-escaping to
 * avoid sending "&amp;amp;" back to Tally.
 */
const TALLY_ENTITY_LAYERS: ReadonlyArray<readonly [RegExp, string]> = [
    [/&amp;/gi, "&"],
    [/&lt;/gi, "<"],
    [/&gt;/gi, ">"],
    [/&quot;/gi, '"'],
    [/&apos;/gi, "'"],
];

export function decodeTallyText(value: string | null | undefined): string {
    let decoded = String(value ?? "");

    for (const [pattern, replacement] of TALLY_ENTITY_LAYERS) {
        decoded = decoded.replace(pattern, replacement);
    }

    return decoded;
}

export function escapeTallyText(value: string | null | undefined): string {
    return escapeXml(decodeTallyText(value));
}

export interface VoucherMessageOptions {
    /** Tally voucher type; defaults to Journal. */
    voucherType?: string;
    /** Overrides the generated narration. */
    narration?: string;
}

function buildNarration(snapshot: VoucherSnapshot): string {
    const period = snapshot.validFrom && snapshot.validTo ? ` (${snapshot.validFrom} to ${snapshot.validTo})` : "";

    return `Imprest voucher ${snapshot.voucherCode}${period}`;
}

export interface JournalCostCentre {
    name: string;
    amountPaise: number;
}

export interface JournalEntry {
    ledger: string;
    side: "debit" | "credit";
    amountPaise: number;
    costCentres: JournalCostCentre[];
}

interface LedgerAggregate {
    ledger: string;
    amountPaise: number;
    costCentres: Map<string, { name: string; amountPaise: number }>;
}

/**
 * Groups expense lines by ledger so a voucher never contains two entries for
 * the same ledger name. Cost centres are summed per ledger so the allocation
 * block still carries every project the ledger was used on.
 */
function aggregateDebitLines(lines: VoucherPostingLine[]): LedgerAggregate[] {
    const byLedger = new Map<string, LedgerAggregate>();

    for (const line of lines) {
        const ledger = decodeTallyText(line.ledger.trim());

        if (ledger === "") {
            throw new TallyValidationError("A posting line has an empty ledger name");
        }

        const key = normalizeMasterName(ledger).toLowerCase() || ledger;
        let aggregate = byLedger.get(key);

        if (!aggregate) {
            aggregate = { ledger, amountPaise: 0, costCentres: new Map() };
            byLedger.set(key, aggregate);
        }

        aggregate.amountPaise += line.amountPaise;

        const costCentre = decodeTallyText(line.costCentre?.trim());

        if (costCentre) {
            const centreKey = normalizeMasterName(costCentre).toLowerCase() || costCentre;
            const existing = aggregate.costCentres.get(centreKey);

            if (existing) {
                existing.amountPaise += line.amountPaise;
            } else {
                aggregate.costCentres.set(centreKey, { name: costCentre, amountPaise: line.amountPaise });
            }
        }
    }

    return [...byLedger.values()];
}

/**
 * The single journal shape shared by the JSON preview and the Tally XML.
 * Debit expense lines are aggregated by ledger; the employee payable is the
 * credit at the voucher total.
 */
export function buildJournalEntries(snapshot: VoucherSnapshot): JournalEntry[] {
    const debits: JournalEntry[] = aggregateDebitLines(snapshot.lines).map(aggregate => ({
        ledger: aggregate.ledger,
        side: "debit",
        amountPaise: aggregate.amountPaise,
        costCentres: [...aggregate.costCentres.values()],
    }));

    if (snapshot.creditLedger === null || snapshot.creditLedger.trim() === "") {
        return debits;
    }

    return [
        ...debits,
        {
            ledger: decodeTallyText(snapshot.creditLedger),
            side: "credit",
            amountPaise: Math.abs(snapshot.totalPaise),
            costCentres: [],
        },
    ];
}

function buildDebitLine(entry: JournalEntry): string {
    const amount = -Math.abs(entry.amountPaise);
    const costCentres = entry.costCentres
        .map(
            centre =>
                `<COSTCENTREALLOCATIONS.LIST><NAME>${escapeTallyText(centre.name)}</NAME><AMOUNT>${formatTallyAmount(-Math.abs(centre.amountPaise))}</AMOUNT></COSTCENTREALLOCATIONS.LIST>`
        )
        .join("");

    return [
        "<ALLLEDGERENTRIES.LIST>",
        `<LEDGERNAME>${escapeTallyText(entry.ledger)}</LEDGERNAME>`,
        "<ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>",
        `<AMOUNT>${formatTallyAmount(amount)}</AMOUNT>`,
        costCentres,
        "</ALLLEDGERENTRIES.LIST>",
    ].join("");
}

function buildCreditLine(entry: JournalEntry): string {
    return [
        "<ALLLEDGERENTRIES.LIST>",
        `<LEDGERNAME>${escapeTallyText(entry.ledger)}</LEDGERNAME>`,
        "<ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>",
        `<AMOUNT>${formatTallyAmount(Math.abs(entry.amountPaise))}</AMOUNT>`,
        "</ALLLEDGERENTRIES.LIST>",
    ].join("");
}

/**
 * Builds a single Tally Journal voucher import fragment.
 *
 * Tally's sign convention: debit (expense) entries are negative and marked
 * ISDEEMEDPOSITIVE=Yes; the employee payable credit is positive and
 * ISDEEMEDPOSITIVE=No. The builder refuses snapshots that are not postable or
 * whose lines do not balance to the credited total.
 */
export function buildVoucherMessage(snapshot: VoucherSnapshot, options: VoucherMessageOptions = {}): string {
    if (!snapshot.postable) {
        const detail = snapshot.problems.map(problem => problem.code).join(", ");

        throw new TallyValidationError(`Voucher ${snapshot.voucherCode} is not postable${detail ? `: ${detail}` : ""}`);
    }

    if (snapshot.creditLedger === null || snapshot.creditLedger.trim() === "") {
        throw new TallyValidationError(`Voucher ${snapshot.voucherCode} has no employee credit ledger`);
    }

    if (snapshot.voucherDate === null || snapshot.voucherDate.trim() === "") {
        throw new TallyValidationError(`Voucher ${snapshot.voucherCode} has no voucher date`);
    }

    if (snapshot.lines.length === 0) {
        throw new TallyValidationError(`Voucher ${snapshot.voucherCode} has no posting lines`);
    }

    const debitTotal = sumPaise(snapshot.lines.map(line => line.amountPaise));
    const creditTotal = snapshot.totalPaise;

    if (debitTotal !== creditTotal) {
        throw new TallyValidationError(`Voucher ${snapshot.voucherCode} does not balance: debit ${debitTotal} paise, credit ${creditTotal} paise`);
    }

    if (creditTotal <= 0) {
        throw new TallyValidationError(`Voucher ${snapshot.voucherCode} total must be positive`);
    }

    const voucherType = options.voucherType?.trim() || DEFAULT_VOUCHER_TYPE;
    const narration = options.narration?.trim() || buildNarration(snapshot);

    return [
        `<VOUCHER VCHTYPE="${escapeXml(voucherType)}" ACTION="Create">`,
        `<DATE>${escapeXml(snapshot.voucherDate)}</DATE>`,
        `<NARRATION>${escapeXml(narration)}</NARRATION>`,
        `<VOUCHERTYPENAME>${escapeXml(voucherType)}</VOUCHERTYPENAME>`,
        `<VOUCHERNUMBER>${escapeXml(snapshot.voucherCode)}</VOUCHERNUMBER>`,
        ...buildJournalEntries(snapshot).map(entry => (entry.side === "debit" ? buildDebitLine(entry) : buildCreditLine(entry))),
        "</VOUCHER>",
    ].join("");
}

/**
 * Import request for journal vouchers.
 *
 * Tally accepts voucher imports only with the `DESC` + `DATA` envelope and the
 * export-style header (`Import` + `TYPE=Data` + `ID=Vouchers`). The masters
 * style (`IMPORTDATA`/`REQUESTDESC`) returns `DESC not found` for vouchers.
 */
export function buildVoucherImportRequest(messages: string[], variables?: TallyStaticVariables): string {
    if (messages.length === 0) {
        throw new Error("At least one voucher message is required");
    }

    const company = variables?.company;
    const staticVariables = `<STATICVARIABLES>${company ? `<SVCURRENTCOMPANY>${escapeXml(company)}</SVCURRENTCOMPANY>` : ""}</STATICVARIABLES>`;
    const header = ["<VERSION>1</VERSION>", "<TALLYREQUEST>Import</TALLYREQUEST>", "<TYPE>Data</TYPE>", "<ID>Vouchers</ID>"].join("");
    const body = ["<DESC>", staticVariables, "</DESC>", "<DATA>", '<TALLYMESSAGE xmlns:UDF="TallyUDF">', messages.join(""), "</TALLYMESSAGE>", "</DATA>"].join("");

    return `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><HEADER>${header}</HEADER><BODY>${body}</BODY></ENVELOPE>`;
}

/**
 * Export request used to confirm whether a voucher already exists. A TDL
 * filter on `$VoucherNumber` keeps the response small (one voucher) instead of
 * exporting the whole day with all nested ledger entries.
 */
export function buildVoucherLookupRequest(params: { company?: string; fromDate: string; toDate: string; voucherNumber: string }): string {
    return buildCollectionExportRequest({
        collectionName: "TMS Voucher Lookup",
        objectType: "Voucher",
        nativeMethods: ["Date", "VoucherNumber", "VoucherTypeName", "GUID"],
        variables: {
            company: params.company,
            fromDate: params.fromDate,
            toDate: params.toDate,
        },
        filter: {
            name: "TMSVoucherFilter",
            formula: `$$IsEqual:$VoucherNumber:"${params.voucherNumber}"`,
        },
    });
}
