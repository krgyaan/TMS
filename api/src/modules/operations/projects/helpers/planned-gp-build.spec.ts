import { buildPlannedGp, calculatePlannedGpAmount, type PlannedGpSelectionInput } from "./planned-gp";

describe("calculatePlannedGpAmount", () => {
    it("derives the gross profit from the recorded revenue and margin", () => {
        expect(calculatePlannedGpAmount("5000000.00", "16.0000")).toBe("800000.00");
    });

    it("keeps the full stored margin precision before rounding the amount", () => {
        expect(calculatePlannedGpAmount("1234567.89", "12.3456")).toBe("152414.81");
    });

    it("handles large values without floating-point drift", () => {
        expect(calculatePlannedGpAmount("987654321.98", "18.7550")).toBe("185234568.09");
    });

    it("treats a zero margin on zero revenue as a valid zero amount", () => {
        expect(calculatePlannedGpAmount("0.00", "0.0000")).toBe("0.00");
    });

    it("marks a non-zero margin on zero revenue as unavailable", () => {
        expect(calculatePlannedGpAmount("0.00", "10.0000")).toBeNull();
    });

    it("preserves a negative planned margin", () => {
        expect(calculatePlannedGpAmount("1000000.00", "-5.0000")).toBe("-50000.00");
    });

    it("returns unavailable for missing or invalid components", () => {
        expect(calculatePlannedGpAmount(null, "10.00")).toBeNull();
        expect(calculatePlannedGpAmount("1000.00", null)).toBeNull();
        expect(calculatePlannedGpAmount("not-a-number", "10.00")).toBeNull();
        expect(calculatePlannedGpAmount("1000.00", "abc")).toBeNull();
    });
});

function input(overrides: Partial<PlannedGpSelectionInput> = {}): PlannedGpSelectionInput {
    return {
        hasLinkedTender: true,
        approvedCostingDetailCount: 1,
        approvedCostingMargin: "16.0000",
        approvedCostingRevenue: "5000000.00",
        woGrossMargin: "5.00",
        woReceiptPreGst: "4000000.00",
        woFallbackIssue: null,
        ...overrides,
    };
}

describe("buildPlannedGp", () => {
    it("uses the approved costing detail when exactly one is approved", () => {
        const result = buildPlannedGp(input());

        expect(result).toEqual({
            source: "approvedCostingSheet",
            amount: "800000.00",
            marginPercentage: "16.0000",
            revenueBase: "5000000.00",
            approvedCostingDetailCount: 1,
            fallbackReason: null,
            unavailableReason: null,
        });
    });

    it("falls back to the stored WO margin when multiple details are approved", () => {
        const result = buildPlannedGp(
            input({
                approvedCostingDetailCount: 2,
                approvedCostingMargin: null,
                approvedCostingRevenue: null,
                woGrossMargin: "14.00",
                woReceiptPreGst: "4000000.00",
            })
        );

        expect(result.source).toBe("woBasicDetails");
        expect(result.marginPercentage).toBe("14.00");
        expect(result.amount).toBe("560000.00");
        expect(result.fallbackReason).toBe("multipleApprovedCostingDetails");
    });

    it("does not average multiple approved margins", () => {
        const result = buildPlannedGp(
            input({
                approvedCostingDetailCount: 2,
                woGrossMargin: "14.00",
            })
        );

        expect(result.marginPercentage).toBe("14.00");
        expect(result.marginPercentage).not.toBe("10.00");
        expect(result.marginPercentage).not.toBe("20.00");
    });

    it("falls back when no costing details are approved", () => {
        const result = buildPlannedGp(
            input({
                approvedCostingDetailCount: 0,
                approvedCostingMargin: null,
                approvedCostingRevenue: null,
                woGrossMargin: "12.50",
                woReceiptPreGst: "4000000.00",
            })
        );

        expect(result.source).toBe("woBasicDetails");
        expect(result.amount).toBe("500000.00");
        expect(result.fallbackReason).toBe("noApprovedCostingDetails");
    });

    it("uses the WO fallback for projects without a linked tender", () => {
        const result = buildPlannedGp(
            input({
                hasLinkedTender: false,
                approvedCostingDetailCount: 0,
                woGrossMargin: "10.00",
                woReceiptPreGst: "2000000.00",
            })
        );

        expect(result.source).toBe("woBasicDetails");
        expect(result.amount).toBe("200000.00");
        expect(result.fallbackReason).toBe("noLinkedTender");
    });

    it("keeps an approved source whose margin is missing instead of falling back", () => {
        const result = buildPlannedGp(
            input({
                approvedCostingMargin: null,
                woGrossMargin: "14.00",
            })
        );

        expect(result.source).toBe("approvedCostingSheet");
        expect(result.marginPercentage).toBeNull();
        expect(result.amount).toBeNull();
    });

    it("returns unavailable when the stored fallback margin is missing", () => {
        const result = buildPlannedGp(
            input({
                approvedCostingDetailCount: 0,
                woGrossMargin: null,
            })
        );

        expect(result.source).toBe("unavailable");
        expect(result.amount).toBeNull();
        expect(result.unavailableReason).toBe("missingWoMargin");
    });

    it("returns unavailable when the WO association is ambiguous", () => {
        const result = buildPlannedGp(
            input({
                approvedCostingDetailCount: 2,
                woFallbackIssue: "ambiguousWoAssociation",
            })
        );

        expect(result.source).toBe("unavailable");
        expect(result.unavailableReason).toBe("ambiguousWoAssociation");
        expect(result.fallbackReason).toBe("multipleApprovedCostingDetails");
    });

    it("keeps zero and negative stored fallback margins as valid data", () => {
        const zero = buildPlannedGp(
            input({
                approvedCostingDetailCount: 0,
                woGrossMargin: "0.00",
                woReceiptPreGst: "1000000.00",
            })
        );
        const negative = buildPlannedGp(
            input({
                approvedCostingDetailCount: 0,
                woGrossMargin: "-5.00",
                woReceiptPreGst: "1000000.00",
            })
        );

        expect(zero.amount).toBe("0.00");
        expect(zero.marginPercentage).toBe("0.00");
        expect(negative.amount).toBe("-50000.00");
        expect(negative.marginPercentage).toBe("-5.00");
    });

    it("shows a valid percentage without an amount when the revenue base is missing", () => {
        const result = buildPlannedGp(
            input({
                approvedCostingMargin: "15.0000",
                approvedCostingRevenue: null,
            })
        );

        expect(result.source).toBe("approvedCostingSheet");
        expect(result.marginPercentage).toBe("15.0000");
        expect(result.amount).toBeNull();
        expect(result.revenueBase).toBeNull();
    });
});
