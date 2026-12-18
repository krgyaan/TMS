import type { VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import { collectLedgerNames, evaluatePreflight, ledgerLookupKeys, ledgerNameKey } from "./preflight.plan";

function snapshot(overrides: Partial<VoucherSnapshot> = {}): VoucherSnapshot {
    return {
        voucherId: 12,
        voucherCode: "VE/26/V012",
        employeeId: 5,
        employeeName: "Test Employee",
        creditLedger: "Test Employee (VEP005) Imprest",
        creditGroup: "Current Liabilities",
        voucherDate: "20261129",
        validFrom: "2026-11-23",
        validTo: "2026-11-29",
        lines: [
            { imprestId: 1, ledger: "Site Expenses", ledgerGroup: "Direct Expenses", costCentre: "HO/2526/VEPL/OE", amountPaise: 50_000 },
            { imprestId: 2, ledger: "Travel Expenses", ledgerGroup: "Indirect Expenses", costCentre: "HO/2526/VEPL/OE", amountPaise: 25_000 },
        ],
        totalPaise: 75_000,
        storedAmountPaise: 75_000,
        fingerprint: "fingerprint",
        legacyFingerprint: "legacy",
        postable: true,
        problems: [],
        ...overrides,
    };
}

describe("ledgerNameKey", () => {
    it("matches escaped Tally names case-insensitively", () => {
        expect(ledgerNameKey("Food &amp; Meals")).toBe(ledgerNameKey("  food   &  meals "));
    });
});

describe("ledgerLookupKeys", () => {
    it("returns both the stored escaped form and the decoded form", () => {
        expect(ledgerLookupKeys("Food &amp; Meals")).toEqual(["food & meals", "food &amp; meals"]);
    });

    it("also escapes a plain ampersand for the stored form", () => {
        expect(ledgerLookupKeys("Food & Meals")).toEqual(["food & meals", "food &amp; meals"]);
    });

    it("returns one key when the name has no entities", () => {
        expect(ledgerLookupKeys("Site Expenses")).toEqual(["site expenses"]);
    });
});

describe("collectLedgerNames", () => {
    it("returns the credit ledger and every posting ledger once", () => {
        const names = collectLedgerNames(
            snapshot({
                lines: [
                    { imprestId: 1, ledger: "Site Expenses", ledgerGroup: "Direct Expenses", costCentre: "C", amountPaise: 1 },
                    { imprestId: 2, ledger: "Site Expenses", ledgerGroup: "Direct Expenses", costCentre: "C", amountPaise: 2 },
                ],
            })
        );

        expect(names).toHaveLength(2);
        expect(names).toContain("Test Employee (VEP005) Imprest");
        expect(names).toContain("Site Expenses");
    });
});

describe("evaluatePreflight", () => {
    const activeRows = [
        { name: "Test Employee (VEP005) Imprest", isActive: true },
        { name: "Site Expenses", isActive: true },
        { name: "Travel Expenses", isActive: true },
    ];

    it("is ready when every ledger exists and is active", () => {
        const result = evaluatePreflight(snapshot(), activeRows);

        expect(result.ready).toBe(true);
        expect(result.problems).toEqual([]);
        expect(result.ledgers.every(ledger => ledger.status === "ok")).toBe(true);
    });

    it("reports a missing ledger", () => {
        const result = evaluatePreflight(
            snapshot(),
            activeRows.filter(row => row.name !== "Travel Expenses")
        );

        expect(result.ready).toBe(false);
        expect(result.problems).toEqual([{ code: "MISSING_TALLY_LEDGER", message: 'Ledger "Travel Expenses" does not exist in Tally' }]);
        expect(result.ledgers.find(ledger => ledger.name === "Travel Expenses")?.status).toBe("missing");
    });

    it("reports an inactive ledger", () => {
        const result = evaluatePreflight(
            snapshot(),
            activeRows.map(row => (row.name === "Site Expenses" ? { ...row, isActive: false } : row))
        );

        expect(result.ready).toBe(false);
        expect(result.problems).toEqual([{ code: "INACTIVE_TALLY_LEDGER", message: 'Ledger "Site Expenses" is inactive in Tally' }]);
        expect(result.ledgers.find(ledger => ledger.name === "Site Expenses")?.status).toBe("inactive");
    });

    it("keeps snapshot problems even when the ledgers are valid", () => {
        const result = evaluatePreflight(
            snapshot({
                postable: false,
                problems: [{ code: "MISSING_COST_CENTRE", message: "Imprest #3 has no project code", imprestId: 3 }],
            }),
            activeRows
        );

        expect(result.ready).toBe(false);
        expect(result.problems).toEqual([{ code: "MISSING_COST_CENTRE", message: "Imprest #3 has no project code", imprestId: 3 }]);
    });

    it("matches escaped ledger names from the master export", () => {
        const result = evaluatePreflight(
            snapshot({
                lines: [{ imprestId: 1, ledger: "Food &amp; Meals", ledgerGroup: "Direct Expenses", costCentre: "C", amountPaise: 1 }],
            }),
            [...activeRows, { name: "Food &amp; Meals", isActive: true }]
        );

        expect(result.ready).toBe(true);
        expect(result.ledgers.find(ledger => ledger.name === "Food & Meals")?.status).toBe("ok");
    });

    it("prefers an active alias over a later inactive row with the same key", () => {
        const result = evaluatePreflight(
            snapshot({
                lines: [{ imprestId: 1, ledger: "Food & Meals", ledgerGroup: "Direct Expenses", costCentre: "C", amountPaise: 1 }],
            }),
            [...activeRows, { name: "Food & Meals", isActive: true }, { name: "Food &amp; Meals", isActive: false }]
        );

        expect(result.ready).toBe(true);
        expect(result.problems).toEqual([]);
        expect(result.ledgers.find(ledger => ledger.name === "Food & Meals")?.status).toBe("ok");
    });
});
