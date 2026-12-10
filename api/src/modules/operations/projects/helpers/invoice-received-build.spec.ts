import { buildInvoiceReceivedBreakdown, type InvoiceClassificationRow } from "./invoice-received";

function row(
    bucket: InvoiceClassificationRow["bucket"],
    category: string | null,
    preGst: string | null,
    gst: string | null,
    invoiceCount = 1,
    missingPreGst = 0,
    missingGst = 0
): InvoiceClassificationRow {
    return {
        bucket,
        category,
        preGst,
        gst,
        invoiceCount,
        missingPreGst,
        missingGst,
    };
}

describe("buildInvoiceReceivedBreakdown", () => {
    it("returns zero aggregates and unavailable imprest invoices when empty", () => {
        const breakdown = buildInvoiceReceivedBreakdown([]);

        expect(breakdown.byCategory.supply).toEqual({
            preGst: "0.00",
            gst: "0.00",
            total: "0.00",
            invoiceCount: 0,
        });
        expect(breakdown.totals).toEqual({
            preGst: "0.00",
            gst: "0.00",
            total: "0.00",
            invoiceCount: 0,
        });
        expect(breakdown.employeeImprestInvoices).toEqual({
            availability: "unavailable",
            amounts: null,
        });
    });

    it("allocates invoices through the shared parent-category normaliser", () => {
        const breakdown = buildInvoiceReceivedBreakdown([
            row("valid", "Supply", "30000.00", "5400.00"),
            row("valid", "supply ", "20000.00", "3600.00"),
            row("valid", "buyback/sale", "2500.00", "450.00"),
            row("valid", "Unknown", "1000.00", "180.00"),
            row("valid", null, "500.00", "90.00"),
        ]);

        expect(breakdown.byCategory.supply).toEqual({
            preGst: "50000.00",
            gst: "9000.00",
            total: "59000.00",
            invoiceCount: 2,
        });
        expect(breakdown.byCategory.buybackSale.total).toBe("2950.00");
        expect(breakdown.byCategory.uncategorised).toEqual({
            preGst: "1500.00",
            gst: "270.00",
            total: "1770.00",
            invoiceCount: 2,
        });
    });

    it("keeps zero-GST invoices as valid zero GST", () => {
        const breakdown = buildInvoiceReceivedBreakdown([row("valid", "Freight", "2000.00", "0.00")]);

        expect(breakdown.byCategory.freight).toEqual({
            preGst: "2000.00",
            gst: "0.00",
            total: "2000.00",
            invoiceCount: 1,
        });
    });

    it("preserves negative historical recorded amounts without ABS conversion", () => {
        const breakdown = buildInvoiceReceivedBreakdown([row("valid", "Supply", "-1000.00", "-180.00")]);

        expect(breakdown.byCategory.supply.preGst).toBe("-1000.00");
        expect(breakdown.byCategory.supply.total).toBe("-1180.00");
    });

    it("marks a category unavailable when an eligible invoice lacks a component", () => {
        const breakdown = buildInvoiceReceivedBreakdown([row("valid", "Supply", "1000.00", "180.00"), row("valid", "Supply", "300.00", null, 1, 0, 1)]);

        expect(breakdown.byCategory.supply.preGst).toBe("1300.00");
        expect(breakdown.byCategory.supply.gst).toBeNull();
        expect(breakdown.byCategory.supply.total).toBeNull();
        expect(breakdown.totals.gst).toBeNull();
        expect(breakdown.totals.total).toBeNull();
        expect(breakdown.totals.invoiceCount).toBe(2);
    });

    it("does not let an incomplete excluded invoice invalidate complete included totals", () => {
        const breakdown = buildInvoiceReceivedBreakdown([row("valid", "Supply", "1000.00", "180.00"), row("unresolved", null, null, null, 1, 1, 1)]);

        expect(breakdown.totals).toEqual({
            preGst: "1000.00",
            gst: "180.00",
            total: "1180.00",
            invoiceCount: 1,
        });
        expect(breakdown.excluded.unresolvedAssociations).toEqual({
            preGst: null,
            gst: null,
            total: null,
            invoiceCount: 1,
        });
    });

    it("keeps unresolved associations out of categories and totals", () => {
        const breakdown = buildInvoiceReceivedBreakdown([row("valid", "Service", "5000.00", "900.00"), row("unresolved", null, "1200.00", "216.00")]);

        expect(breakdown.byCategory.service.total).toBe("5900.00");
        expect(breakdown.totals.total).toBe("5900.00");
        expect(breakdown.excluded.unresolvedAssociations).toEqual({
            preGst: "1200.00",
            gst: "216.00",
            total: "1416.00",
            invoiceCount: 1,
        });
    });

    it("uses exact decimal addition for large values", () => {
        const breakdown = buildInvoiceReceivedBreakdown([row("valid", "Supply", "528344.85", "95102.07"), row("valid", "Supply", "100000000.15", "18000000.03")]);

        expect(breakdown.byCategory.supply.preGst).toBe("100528345.00");
        expect(breakdown.byCategory.supply.gst).toBe("18095102.10");
    });
});
