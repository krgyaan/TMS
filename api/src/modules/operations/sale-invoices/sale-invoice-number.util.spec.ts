import {
    formatPendingSaleInvoiceNumber,
    formatSaleInvoiceNumber,
    getSaleInvoiceFinancialYear,
    isFinalSaleInvoiceNumber,
    isPendingSaleInvoiceNumber,
} from "./sale-invoice-number.util";

describe("sale invoice number utils", () => {
    it("formats the financial year label", () => {
        expect(getSaleInvoiceFinancialYear("2026-04-01")).toBe("26-27");
        expect(getSaleInvoiceFinancialYear("2027-03-31")).toBe("26-27");
        expect(getSaleInvoiceFinancialYear("2026-03-31")).toBe("25-26");
    });

    it("formats the final VE/T sequence", () => {
        expect(formatSaleInvoiceNumber("26-27", 1)).toBe("VE/T/26-27/0001");
        expect(formatSaleInvoiceNumber("26-27", 123)).toBe("VE/T/26-27/0123");
    });

    it("formats the pending SI/PENDING sequence", () => {
        expect(formatPendingSaleInvoiceNumber("26-27", 1)).toBe("SI/PENDING/26-27/0001");
        expect(formatPendingSaleInvoiceNumber("26-27", 123)).toBe("SI/PENDING/26-27/0123");
    });

    it("distinguishes final and pending numbers", () => {
        expect(isFinalSaleInvoiceNumber("VE/T/26-27/0001")).toBe(true);
        expect(isFinalSaleInvoiceNumber("VE/T/26-27/xxxx")).toBe(false);
        expect(isPendingSaleInvoiceNumber("SI/PENDING/26-27/0001")).toBe(true);
        expect(isPendingSaleInvoiceNumber("VE/T/26-27/xxxx")).toBe(true);
        expect(isPendingSaleInvoiceNumber("VE/T/26-27/0001")).toBe(false);
    });
});
