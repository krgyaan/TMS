import { buildPaymentDoneBreakdown, type ImprestAggregateRow, type PaymentClassificationRow } from "./payment-done";

function row(bucket: PaymentClassificationRow["bucket"], category: string | null, amount: string, paymentRequestCount = 1, missingAmounts = 0): PaymentClassificationRow {
    return { bucket, category, amount, paymentRequestCount, missingAmounts };
}

const noImprests: ImprestAggregateRow = {
    amount: "0.00",
    approvedImprestCount: 0,
    missingAmounts: 0,
};

describe("buildPaymentDoneBreakdown", () => {
    it("returns every category as a zero aggregate when there is no activity", () => {
        const breakdown = buildPaymentDoneBreakdown([], noImprests);

        expect(breakdown.byCategory.supply).toEqual({
            amount: "0.00",
            paymentRequestCount: 0,
        });
        expect(breakdown.byCategory.gemCharges.amount).toBe("0.00");
        expect(breakdown.totals).toEqual({
            includedPaymentRequests: "0.00",
            approvedImprests: "0.00",
            amount: "0.00",
        });
    });

    it("maps order categories through the shared normaliser", () => {
        const breakdown = buildPaymentDoneBreakdown(
            [
                row("order", "Supply", "1000.00"),
                row("order", "supply ", "500.00"),
                row("order", "buyback/sale", "250.00"),
                row("order", "Unknown", "100.00"),
                row("order", null, "50.00"),
            ],
            noImprests
        );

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

    it("classifies each payment bucket exactly once", () => {
        const breakdown = buildPaymentDoneBreakdown(
            [
                row("order", "Service", "10000.00"),
                row("gem", null, "9999.00"),
                row("imprestRepresented", null, "5000.00"),
                row("nonOrder", null, "12500.00"),
                row("unresolved", null, "2500.00"),
            ],
            { amount: "5000.00", approvedImprestCount: 1, missingAmounts: 0 }
        );

        expect(breakdown.totals.includedPaymentRequests).toBe("19999.00");
        expect(breakdown.totals.approvedImprests).toBe("5000.00");
        expect(breakdown.totals.amount).toBe("24999.00");
        expect(breakdown.excluded.nonOrderPayments.amount).toBe("12500.00");
        expect(breakdown.excluded.unresolvedAssociations.amount).toBe("2500.00");
        expect(breakdown.alreadyRepresented.imprestSettlementPayments.amount).toBe("5000.00");
        // The disclosed exclusions are never added back into the total.
        expect(breakdown.totals.amount).not.toBe("37499.00");
    });

    it("does not subtract TDS from a gross payment amount", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "80000.00", 2)], noImprests);

        expect(breakdown.byCategory.supply.amount).toBe("80000.00");
        expect(breakdown.totals.amount).toBe("80000.00");
    });

    it("uses exact decimal addition for large and partial payments", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "528344.85", 1), row("order", "Supply", "95102.07", 1)], noImprests);

        expect(breakdown.byCategory.supply.amount).toBe("623446.92");
    });

    it("marks amounts unavailable when an eligible monetary value is missing", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "0", 2, 1)], noImprests);

        expect(breakdown.byCategory.supply.amount).toBeNull();
        expect(breakdown.totals.includedPaymentRequests).toBeNull();
        expect(breakdown.totals.amount).toBeNull();
        // Counts remain visible so the user can see records exist.
        expect(breakdown.byCategory.supply.paymentRequestCount).toBe(2);
    });

    it("marks the total unavailable when an approved imprest amount is missing", () => {
        const breakdown = buildPaymentDoneBreakdown([row("order", "Supply", "1000.00")], { amount: "0", approvedImprestCount: 1, missingAmounts: 1 });

        expect(breakdown.approvedImprests.amount).toBeNull();
        expect(breakdown.totals.approvedImprests).toBeNull();
        expect(breakdown.totals.amount).toBeNull();
        expect(breakdown.approvedImprests.approvedImprestCount).toBe(1);
    });
});
