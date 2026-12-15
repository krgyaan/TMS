import { formatSaleInvoiceNumber, SALE_INVOICE_NUMBER_PREFIX } from "./sale-invoice-number.util";

describe("formatSaleInvoiceNumber", () => {
    it("formats the company tax invoice number", () => {
        expect(SALE_INVOICE_NUMBER_PREFIX).toBe("VE/T");
        expect(formatSaleInvoiceNumber("2627", 1)).toBe("VE/T/2627/001");
        expect(formatSaleInvoiceNumber("2627", 42)).toBe("VE/T/2627/042");
        expect(formatSaleInvoiceNumber("2627", 1000)).toBe("VE/T/2627/1000");
    });

    it("stays within the NIC 16-character document number limit", () => {
        expect(formatSaleInvoiceNumber("2627", 999999).length).toBeLessThanOrEqual(16);
    });
});
