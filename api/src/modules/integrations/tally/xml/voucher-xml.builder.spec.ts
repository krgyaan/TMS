import type { VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import { buildJournalEntries, buildVoucherImportRequest, buildVoucherLookupRequest, buildVoucherMessage } from "./voucher-xml.builder";

const snapshot = (overrides: Partial<VoucherSnapshot> = {}): VoucherSnapshot => ({
    voucherId: 1470,
    voucherCode: "VE/26/V581",
    employeeId: 23,
    employeeName: "Sarfaraz",
    creditLedger: "Sarfaraz Imprest",
    creditGroup: "Sundry Creditors",
    voucherDate: "20261123",
    validFrom: "2026-11-23",
    validTo: "2026-11-29",
    lines: [
        {
            imprestId: 12566,
            ledger: "Consumable Stores & Tools",
            ledgerGroup: "PROJECT EXPENSES",
            costCentre: "AAI Darbhanga AMC",
            amountPaise: 28000,
        },
        {
            imprestId: 12568,
            ledger: "Travelling Expenses",
            ledgerGroup: "PROJECT EXPENSES",
            costCentre: "HO/2526/VEPL/OE",
            amountPaise: 69200,
        },
    ],
    totalPaise: 97200,
    storedAmountPaise: 97200,
    fingerprint: "test-fingerprint",
    legacyFingerprint: "test-fingerprint-legacy",
    postable: true,
    problems: [],
    ...overrides,
});

describe("buildVoucherMessage", () => {
    it("builds a Journal voucher with debit, credit and cost centre lines", () => {
        const xml = buildVoucherMessage(snapshot());

        expect(xml).toContain('<VOUCHER VCHTYPE="Journal" ACTION="Create">');
        expect(xml).not.toContain("OBJVIEW");
        expect(xml).toContain("<DATE>20261123</DATE>");
        expect(xml).not.toContain("<VOUCHERNUMBER>");
        expect(xml).toContain("<REFERENCE>VE/26/V581</REFERENCE>");
        expect(xml).toContain("<NARRATION>Being imprest booked from 23-11-2026 to 29-11-2026</NARRATION>");

        // debit line: negative amount, positive side = Yes
        expect(xml).toContain("<LEDGERNAME>Consumable Stores &amp; Tools</LEDGERNAME>");
        expect(xml).toContain("<ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>");
        expect(xml).toContain("<AMOUNT>-280.00</AMOUNT>");
        expect(xml).toContain("<COSTCENTREALLOCATIONS.LIST><NAME>AAI Darbhanga AMC</NAME><AMOUNT>-280.00</AMOUNT></COSTCENTREALLOCATIONS.LIST>");

        // credit line: positive amount, positive side = No
        expect(xml).toContain("<LEDGERNAME>Sarfaraz Imprest</LEDGERNAME>");
        expect(xml).toContain("<ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>");
        expect(xml).toContain("<AMOUNT>972.00</AMOUNT>");
    });

    it("escapes ledger, narration and cost centre text", () => {
        const xml = buildVoucherMessage(
            snapshot({
                creditLedger: `R&D "Payable"`,
                lines: [
                    {
                        imprestId: 1,
                        ledger: `<Expense>`,
                        ledgerGroup: "X",
                        costCentre: `A & B`,
                        amountPaise: 100,
                    },
                ],
                totalPaise: 100,
                storedAmountPaise: 100,
            })
        );

        expect(xml).toContain("<LEDGERNAME>&lt;Expense&gt;</LEDGERNAME>");
        expect(xml).toContain("<NAME>A &amp; B</NAME>");
        expect(xml).toContain("<LEDGERNAME>R&amp;D &quot;Payable&quot;</LEDGERNAME>");
        expect(xml).not.toContain("<Expense>");
    });

    it("combines multiple lines for the same ledger into one debit entry", () => {
        const xml = buildVoucherMessage(
            snapshot({
                lines: [
                    { imprestId: 1, ledger: "Fuel Expenses", ledgerGroup: "X", costCentre: "AAI", amountPaise: 10000 },
                    { imprestId: 2, ledger: "fuel expenses", ledgerGroup: "X", costCentre: "AAI", amountPaise: 25000 },
                ],
                totalPaise: 35000,
                storedAmountPaise: 35000,
            })
        );

        expect(xml.match(/<LEDGERNAME>Fuel Expenses<\/LEDGERNAME>/gi)).toHaveLength(1);
        expect(xml.match(/<ALLLEDGERENTRIES\.LIST>/g)).toHaveLength(2);
        expect(xml).toContain("<AMOUNT>-350.00</AMOUNT>");
        expect(xml.match(/<COSTCENTREALLOCATIONS\.LIST>/g)).toHaveLength(1);
    });

    it("keeps separate cost-centre allocations under one combined ledger entry", () => {
        const xml = buildVoucherMessage(
            snapshot({
                lines: [
                    { imprestId: 1, ledger: "Fuel Expenses", ledgerGroup: "X", costCentre: "AAI", amountPaise: 10000 },
                    { imprestId: 2, ledger: "Fuel Expenses", ledgerGroup: "X", costCentre: "HO", amountPaise: 25000 },
                ],
                totalPaise: 35000,
                storedAmountPaise: 35000,
            })
        );

        expect(xml.match(/<LEDGERNAME>Fuel Expenses<\/LEDGERNAME>/g)).toHaveLength(1);
        expect(xml.match(/<COSTCENTREALLOCATIONS\.LIST>/g)).toHaveLength(2);
        expect(xml).toContain("<NAME>AAI</NAME><AMOUNT>-100.00</AMOUNT>");
        expect(xml).toContain("<NAME>HO</NAME><AMOUNT>-250.00</AMOUNT>");
        expect(xml).toContain("<AMOUNT>-350.00</AMOUNT>");
    });

    it("decodes one Tally entity layer before escaping", () => {
        const encoded = snapshot({
            creditLedger: "Employee &amp; Co",
            lines: [{ imprestId: 1, ledger: "Food &amp; Meals Exp.", ledgerGroup: "X", costCentre: "A &amp; B", amountPaise: 100 }],
            totalPaise: 100,
            storedAmountPaise: 100,
        });
        const xml = buildVoucherMessage(encoded);

        expect(xml).toContain("<LEDGERNAME>Food &amp; Meals Exp.</LEDGERNAME>");
        expect(xml).toContain("<NAME>A &amp; B</NAME>");
        expect(xml).toContain("<LEDGERNAME>Employee &amp; Co</LEDGERNAME>");
        expect(xml).not.toContain("&amp;amp;");

        const entries = buildJournalEntries(encoded);
        expect(entries.find(entry => entry.side === "debit")?.ledger).toBe("Food & Meals Exp.");
        expect(entries.find(entry => entry.side === "debit")?.costCentres[0]?.name).toBe("A & B");
        expect(entries.find(entry => entry.side === "credit")?.ledger).toBe("Employee & Co");
    });

    it("decodes only one entity layer per character", () => {
        const encoded = snapshot({
            creditLedger: "Employee &amp;amp; Co",
            totalPaise: 97200,
            storedAmountPaise: 97200,
        });
        const xml = buildVoucherMessage(encoded);

        // "&amp;amp;" is one literal ampersand plus "amp;", not a nested entity.
        expect(xml).toContain("<LEDGERNAME>Employee &amp;amp; Co</LEDGERNAME>");
    });

    it("creates an optional voucher when requested", () => {
        const xml = buildVoucherMessage(snapshot(), { optional: true });

        expect(xml).toContain("<ISOPTIONAL>Yes</ISOPTIONAL>");
    });

    it("does not mark regular vouchers as optional", () => {
        expect(buildVoucherMessage(snapshot())).not.toContain("<ISOPTIONAL>");
    });

    it("uses a custom voucher type and narration", () => {
        const xml = buildVoucherMessage(snapshot(), { voucherType: "Payment", narration: "Custom narration" });

        expect(xml).toContain('VCHTYPE="Payment"');
        expect(xml).toContain("<VOUCHERTYPENAME>Payment</VOUCHERTYPENAME>");
        expect(xml).toContain("<NARRATION>Custom narration</NARRATION>");
    });

    it("refuses a snapshot with blocking problems", () => {
        expect(() =>
            buildVoucherMessage(
                snapshot({
                    postable: false,
                    problems: [{ code: "UNMAPPED_CATEGORY", message: "no ledger" }],
                })
            )
        ).toThrow(/not postable: UNMAPPED_CATEGORY/);
    });

    it("refuses a missing credit ledger", () => {
        expect(() => buildVoucherMessage(snapshot({ creditLedger: null }))).toThrow(/no employee credit ledger/);
    });

    it("refuses a missing voucher date", () => {
        expect(() => buildVoucherMessage(snapshot({ voucherDate: null }))).toThrow(/no voucher date/);
    });

    it("refuses unbalanced lines", () => {
        expect(() => buildVoucherMessage(snapshot({ totalPaise: 97000 }))).toThrow(/does not balance/);
    });

    it("refuses a non-positive total", () => {
        expect(() =>
            buildVoucherMessage(
                snapshot({
                    lines: [{ imprestId: 1, ledger: "X", ledgerGroup: "Y", costCentre: "Z", amountPaise: 0 }],
                    totalPaise: 0,
                })
            )
        ).toThrow(/must be positive/);
    });
});

describe("buildJournalEntries", () => {
    it("returns the same aggregated Dr./Cr. shape used by the XML", () => {
        const entries = buildJournalEntries(
            snapshot({
                lines: [
                    { imprestId: 1, ledger: "Fuel Expenses", ledgerGroup: "X", costCentre: "AAI", amountPaise: 10000 },
                    { imprestId: 2, ledger: "fuel expenses", ledgerGroup: "X", costCentre: "HO", amountPaise: 25000 },
                ],
                totalPaise: 35000,
                storedAmountPaise: 35000,
            })
        );

        expect(entries).toEqual([
            {
                ledger: "Fuel Expenses",
                side: "debit",
                amountPaise: 35000,
                costCentres: [
                    { name: "AAI", amountPaise: 10000 },
                    { name: "HO", amountPaise: 25000 },
                ],
            },
            { ledger: "Sarfaraz Imprest", side: "credit", amountPaise: 35000, costCentres: [] },
        ]);
    });
});

describe("buildVoucherImportRequest", () => {
    it("wraps messages in the DESC/DATA voucher import envelope", () => {
        const xml = buildVoucherImportRequest(["<VOUCHER />"], { company: "VEPL 2025-26" });

        expect(xml).toContain("<TALLYREQUEST>Import</TALLYREQUEST>");
        expect(xml).toContain("<TYPE>Data</TYPE>");
        expect(xml).toContain("<ID>Vouchers</ID>");
        expect(xml).toContain("<DESC>");
        expect(xml).toContain("<DATA>");
        expect(xml).not.toContain("<IMPORTDATA>");
        expect(xml).not.toContain("<REQUESTDESC>");
        expect(xml).toContain("<SVCURRENTCOMPANY>VEPL 2025-26</SVCURRENTCOMPANY>");
        expect(xml).toContain("<VOUCHER />");
    });
});

describe("buildVoucherLookupRequest", () => {
    it("requests one voucher for the day with a TDL reference filter", () => {
        const xml = buildVoucherLookupRequest({ company: "VEPL 2025-26", fromDate: "20261123", toDate: "20261123", reference: "VE/26/V571" });

        expect(xml).toContain("<TALLYREQUEST>Export</TALLYREQUEST>");
        expect(xml).toContain("<TYPE>Collection</TYPE>");
        expect(xml).toContain("<TYPE>Voucher</TYPE>");
        expect(xml).toContain("<NATIVEMETHOD>VoucherNumber</NATIVEMETHOD>");
        expect(xml).toContain("<NATIVEMETHOD>REFERENCE</NATIVEMETHOD>");
        expect(xml).toContain("<FILTER>TMSVoucherFilter</FILTER>");
        expect(xml).toContain("$Reference");
        expect(xml).toContain("VE/26/V571");
        expect(xml).toContain("<SVFROMDATE>20261123</SVFROMDATE>");
        expect(xml).toContain("<SVTODATE>20261123</SVTODATE>");
        expect(xml).toContain("<SVCURRENTCOMPANY>VEPL 2025-26</SVCURRENTCOMPANY>");
    });

    it("can fall back to a voucher-number filter", () => {
        const xml = buildVoucherLookupRequest({ company: "VEPL 2025-26", fromDate: "20261123", toDate: "20261123", voucherNumber: "VCH-1" });

        expect(xml).toContain("$VoucherNumber");
        expect(xml).toContain("VCH-1");
    });
});
