import {
    formatPendingSaleInvoiceNumber,
    formatSaleInvoiceNumber,
    isFinalSaleInvoiceNumber,
    isPendingSaleInvoiceNumber,
} from "./sale-invoice-number.util";

describe("sale invoice number utils", () => {
    it("formats the final VE/T sequence", () => {
        expect(formatSaleInvoiceNumber("2627", 1)).toBe("VE/T/2627/001");
        expect(formatSaleInvoiceNumber("2627", 123)).toBe("VE/T/2627/123");
    });

    it("formats a five-digit pending placeholder", () => {
        expect(formatPendingSaleInvoiceNumber(7)).toBe("SI/PENDING/00007");
        expect(formatPendingSaleInvoiceNumber(48291)).toBe("SI/PENDING/48291");
    });

    it("distinguishes final and pending numbers", () => {
        expect(isFinalSaleInvoiceNumber("VE/T/2627/001")).toBe(true);
        expect(isFinalSaleInvoiceNumber("SI/PENDING/48291")).toBe(false);
        expect(isPendingSaleInvoiceNumber("SI/PENDING/48291")).toBe(true);
        expect(isPendingSaleInvoiceNumber("VE/T/2627/001")).toBe(false);
    });
});
