export const SALE_INVOICE_NUMBER_PREFIX = "VE/T";
export const SALE_INVOICE_PENDING_PREFIX = "SI/PENDING";
export const SALE_INVOICE_PENDING_SUFFIX = "xxxx";

/**
 * Financial year label used in sale invoice numbers: YY-YY (e.g. 26-27).
 * The Indian financial year starts on 1 April.
 */
export function getSaleInvoiceFinancialYear(date: Date | string = new Date()): string {
    let year: number;
    let month: number;

    if (typeof date === "string") {
        const match = /^(\d{4})-(\d{2})/.exec(date.trim());
        if (match) {
            year = Number(match[1]);
            month = Number(match[2]);
        } else {
            const parsed = new Date(date);
            year = parsed.getFullYear();
            month = parsed.getMonth() + 1;
        }
    } else {
        year = date.getFullYear();
        month = date.getMonth() + 1;
    }

    const startYear = month >= 4 ? year : year - 1;
    return `${String(startYear % 100).padStart(2, "0")}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

/**
 * Sale invoice number shared with the GST e-invoice document number.
 * Format: VE/T/{YY-YY}/{4+ digit sequence}, e.g. VE/T/26-27/0001.
 */
export function formatSaleInvoiceNumber(fyString: string, sequence: number): string {
    return `${SALE_INVOICE_NUMBER_PREFIX}/${fyString}/${String(sequence).padStart(4, "0")}`;
}

/** Provisional number shown until Accounts enters the final number at e-invoicing. */
export function formatPendingSaleInvoiceNumber(fyString: string, sequence: number): string {
    return `${SALE_INVOICE_PENDING_PREFIX}/${fyString}/${String(sequence).padStart(4, "0")}`;
}

export function isFinalSaleInvoiceNumber(value: string | null | undefined): boolean {
    return /^VE\/T\/\d{2}-\d{2}\/\d{4,}$/.test((value ?? "").trim());
}

export function isPendingSaleInvoiceNumber(value: string | null | undefined): boolean {
    const normalized = (value ?? "").trim();
    return /^SI\/PENDING\/\d{2}-\d{2}\/\d{4,}$/.test(normalized) || /^VE\/T\/\d{2}-\d{2}\/xxxx$/.test(normalized);
}
