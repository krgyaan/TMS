export const SALE_INVOICE_NUMBER_PREFIX = "VE/T";

/**
 * Sale invoice number shared with the GST e-invoice document number.
 * Format: VE/T/{FY}/{3+ digit sequence}, e.g. VE/T/2627/001.
 */
export function formatSaleInvoiceNumber(fyString: string, sequence: number): string {
    return `${SALE_INVOICE_NUMBER_PREFIX}/${fyString}/${String(sequence).padStart(3, "0")}`;
}
