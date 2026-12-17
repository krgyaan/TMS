export const SALE_INVOICE_NUMBER_PREFIX = "VE/T";
export const SALE_INVOICE_PENDING_PREFIX = "SI/PENDING";

/**
 * Sale invoice number shared with the GST e-invoice document number.
 * Format: VE/T/{FY}/{3+ digit sequence}, e.g. VE/T/2627/001.
 */
export function formatSaleInvoiceNumber(fyString: string, sequence: number): string {
    return `${SALE_INVOICE_NUMBER_PREFIX}/${fyString}/${String(sequence).padStart(3, "0")}`;
}

/** Temporary number shown until the e-invoice document number is assigned. */
export function formatPendingSaleInvoiceNumber(randomDigits: number): string {
    const value = Math.min(99999, Math.max(0, Math.floor(randomDigits)));
    return `${SALE_INVOICE_PENDING_PREFIX}/${String(value).padStart(5, "0")}`;
}

export function isFinalSaleInvoiceNumber(value: string | null | undefined): boolean {
    return /^VE\/T\/\d{4}\/\d+$/.test((value ?? "").trim());
}

export function isPendingSaleInvoiceNumber(value: string | null | undefined): boolean {
    return (value ?? "").trim().startsWith(`${SALE_INVOICE_PENDING_PREFIX}/`);
}
