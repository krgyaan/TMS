import { buildPaymentDoneBreakdown, type PaymentClassificationRow } from "./payment-done";

function row(bucket: PaymentClassificationRow["bucket"], category: string | null, amount: string, paymentRequestCount = 1, missingAmounts = 0): PaymentClassificationRow {
    return {
        bucket,
        category,
        amount,
        paymentRequestCount,
        missingAmounts,
    };
}

describe("buildPaymentDoneBreakdown", () => {
    it("returns every category as a zero aggregate when there is no activity", () => {
        const breakdown = buildPaymentDoneBreakdown([]);

        expect(breakdown.byCategory.supply).toEqual({
            amount: "0.00",
            paymentRequestCount: 0,
        });
        expect(breakdown.byCategory.gemCharges.amount).toBe("0.00");
        expect(breakdown.totals).toEqual({
            includedPaymentRequests: "0.00",
            amount: "0.00",
        });
    });

    it("maps order categories through the shared normaliser", () => {
        const breakdown = buildPaymentDoneBreakdown([
            row("order", "Supply", "1000.00"),
            row("order", "supply ", "500.00"),
            row("order", "buyback/sale", "250.00"),
            row("order", "Unknown", "100.00"),
            row("order", null, "50.00"),
        ]);

        expect(breakdown.byCategory.supply).toEqual({
            amount: "1500.00",
            paymentRequestCount: 2,
        });
        expect(breakdown.byCategory.buybackSale.amount).toBe("250.00");
        expect(breakdown.byCategory.uncategorised).toEqual({
            amount: "150.00",
            paymentRequestCount: 2,
        });
    });

    it("classifies each payment bucket exactly once and excludes it from the total", () => {
        const breakdown = buildPaymentDoneBreakdown([
            row("order", "Service", "10000.00"),
            row("gem", null, "9999.00"),
            row("imprestRelated", null, "5000.00"),
            row("nonOrder", null, "12500.00"),
            row("unresolved", null, "2500.00"),
        ]);

        // Payment-only total: order categories + GeM only.
        expect(breakdown.totals.includedPaymentRequests).toBe("19999.00");
        expect(breakdown.totals.amount).toBe("19999.00");
        expect(breakdown.totals.amount).not.toBe("37499.00");

        expect(breakdown.excluded.nonOrderPayments.amount).toBe("12500.00");
        expect(breakdown.excluded.unresolvedAssociations.amount).toBe("2500.00");
        expect(breakdown.excluded.imprestRelatedPayments.amount).toBe("5000.00");
    });

    it("does not subtract TDS from a gross payment amount", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "80000.00", 2)]);

        expect(breakdown.byCategory.supply.amount).toBe("80000.00");
        expect(breakdown.totals.amount).toBe("80000.00");
    });

    it("uses exact decimal addition for large and partial payments", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "528344.85", 1), row("order", "Supply", "95102.07", 1)]);

        expect(breakdown.byCategory.supply.amount).toBe("623446.92");
    });

    it("marks amounts unavailable when an eligible monetary value is missing", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "0", 2, 1)]);

        expect(breakdown.byCategory.supply.amount).toBeNull();
        expect(breakdown.totals.includedPaymentRequests).toBeNull();
        expect(breakdown.totals.amount).toBeNull();
        // Counts remain visible so the user can see records exist.
        expect(breakdown.byCategory.supply.paymentRequestCount).toBe(2);
    });

    it("does not let an incomplete excluded record invalidate a complete included total", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "1000.00"), row("nonOrder", null, "0", 1, 1)]);

        expect(breakdown.totals.amount).toBe("1000.00");
        expect(breakdown.excluded.nonOrderPayments.amount).toBeNull();
    });
});
