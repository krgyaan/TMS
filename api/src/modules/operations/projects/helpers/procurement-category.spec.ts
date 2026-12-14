import { addDecimalAmounts, buildApprovedProcurementBreakdown, normaliseProcurementCategory, PROCUREMENT_CATEGORY_KEYS, type ApprovedProcurementRow } from "./procurement-category";

describe("normaliseProcurementCategory", () => {
    it.each([
        ["Supply", "supply"],
        ["Service", "service"],
        ["Freight", "freight"],
        ["Admin/Misc.", "admin"],
        ["Admin/Misc", "admin"],
        ["Buyback/Sale", "buybackSale"],
        ["Buyback/Sales", "buybackSale"],
    ])("maps %p to %p", (raw, expected) => {
        expect(normaliseProcurementCategory(raw)).toBe(expected);
    });

    it.each([
        ["  Supply  ", "supply"],
        ["supply", "supply"],
        ["SERVICE", "service"],
        [" admin/misc. ", "admin"],
    ])("normalises trimming and case for %p", (raw, expected) => {
        expect(normaliseProcurementCategory(raw)).toBe(expected);
    });

    it.each([[null], [undefined], [""], ["   "], ["GEM Charges"], ["GEM"], ["Warranty"], ["Supply Chain"], ["SITC"]])("maps unrecognised value %p to uncategorised", raw => {
        expect(normaliseProcurementCategory(raw)).toBe("uncategorised");
    });

    it("does not fuzzy-match near misses", () => {
        expect(normaliseProcurementCategory("Admin")).toBe("uncategorised");
        expect(normaliseProcurementCategory("Buyback")).toBe("uncategorised");
        expect(normaliseProcurementCategory("Freight ")).toBe("freight");
    });
});

describe("addDecimalAmounts", () => {
    it("adds money without floating point residue", () => {
        expect(addDecimalAmounts(["528344.85", "95102.07"])).toBe("623446.92");
    });

    it("preserves explicit zero", () => {
        expect(addDecimalAmounts(["0.00", "0.00"])).toBe("0.00");
        expect(addDecimalAmounts([])).toBe("0.00");
    });

    it("handles mixed scale and large values", () => {
        expect(addDecimalAmounts(["100000000.5", "0.25"])).toBe("100000000.75");
        expect(addDecimalAmounts(["123456789012.34", "0.66"])).toBe("123456789013.00");
    });

    it("handles negative values exactly", () => {
        expect(addDecimalAmounts(["100.00", "-25.50"])).toBe("74.50");
    });

    it("rejects non-numeric input instead of silently treating it as zero", () => {
        expect(() => addDecimalAmounts(["not-a-number"])).toThrow();
    });
});

function row(category: string | null, preGst: string, gst: string, total: string, approvedOrderCount = 1): ApprovedProcurementRow {
    return { category, preGst, gst, total, approvedOrderCount };
}

describe("buildApprovedProcurementBreakdown", () => {
    it("always returns every canonical category as a zero aggregate", () => {
        const breakdown = buildApprovedProcurementBreakdown([]);

        for (const key of PROCUREMENT_CATEGORY_KEYS) {
            expect(breakdown.byCategory[key]).toEqual({
                preGst: "0.00",
                gst: "0.00",
                total: "0.00",
                approvedOrderCount: 0,
            });
        }
        expect(breakdown.totals).toEqual({
            preGst: "0.00",
            gst: "0.00",
            total: "0.00",
        });
    });

    it("groups raw categories into canonical keys and sums exactly", () => {
        const breakdown = buildApprovedProcurementBreakdown([
            row("Supply", "100000.00", "18000.00", "118000.00"),
            row("supply ", "5000.00", "900.00", "5900.00"),
            row("Service", "3000.00", "540.00", "3540.00"),
        ]);

        expect(breakdown.byCategory.supply).toEqual({
            preGst: "105000.00",
            gst: "18900.00",
            total: "123900.00",
            approvedOrderCount: 2,
        });
        expect(breakdown.byCategory.service.preGst).toBe("3000.00");
        expect(breakdown.byCategory.freight.total).toBe("0.00");
    });

    it("keeps Buyback/Sales positive and never subtracts it", () => {
        const breakdown = buildApprovedProcurementBreakdown([row("Buyback/Sale", "2500.00", "450.00", "2950.00")]);

        expect(breakdown.byCategory.buybackSale.preGst).toBe("2500.00");
        expect(breakdown.byCategory.buybackSale.total).toBe("2950.00");
        expect(breakdown.totals.preGst).toBe("2500.00");
    });

    it("routes missing, empty and unknown categories to uncategorised without dropping money", () => {
        const breakdown = buildApprovedProcurementBreakdown([
            row(null, "1000.00", "180.00", "1180.00"),
            row("", "200.00", "36.00", "236.00"),
            row("GEM Charges", "500.00", "90.00", "590.00"),
            row("Warranty", "50.00", "9.00", "59.00"),
        ]);

        expect(breakdown.byCategory.uncategorised).toEqual({
            preGst: "1750.00",
            gst: "315.00",
            total: "2065.00",
            approvedOrderCount: 4,
        });
    });

    it("keeps an uncategorised order that has zero monetary value", () => {
        const breakdown = buildApprovedProcurementBreakdown([row("Unknown", "0.00", "0.00", "0.00")]);

        expect(breakdown.byCategory.uncategorised.approvedOrderCount).toBe(1);
        expect(breakdown.byCategory.uncategorised.total).toBe("0.00");
    });

    it("reconciles category sums with the overall totals", () => {
        const breakdown = buildApprovedProcurementBreakdown([
            row("Supply", "105000.00", "18900.00", "123900.00"),
            row("Service", "5150.00", "927.00", "6077.00"),
            row("Admin/Misc.", "2000.00", "360.00", "2360.00"),
            row("GEM Charges", "500.00", "90.00", "590.00"),
            row("Buyback/Sale", "2500.00", "450.00", "2950.00"),
        ]);

        const categoryKeys = PROCUREMENT_CATEGORY_KEYS;
        const summedPreGst = addDecimalAmounts(categoryKeys.map(key => breakdown.byCategory[key].preGst));
        const summedGst = addDecimalAmounts(categoryKeys.map(key => breakdown.byCategory[key].gst));
        const summedTotal = addDecimalAmounts(categoryKeys.map(key => breakdown.byCategory[key].total));

        expect(summedPreGst).toBe(breakdown.totals.preGst);
        expect(summedGst).toBe(breakdown.totals.gst);
        expect(summedTotal).toBe(breakdown.totals.total);
        expect(addDecimalAmounts([summedPreGst, summedGst])).toBe(summedTotal);
        expect(breakdown.totals.total).toBe("135877.00");
    });
});
