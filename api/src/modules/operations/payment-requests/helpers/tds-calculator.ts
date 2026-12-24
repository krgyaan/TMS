export function calculateTds(amount: number, tdsPercentage: number): { tdsAmount: number; netPayable: number } {
    const tdsAmount = Math.round(((amount * tdsPercentage) / 100) * 100) / 100;
    const netPayable = Math.round((amount - tdsAmount) * 100) / 100;
    return { tdsAmount, netPayable };
}

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Compute the TDS to deduct for a single payment request against a document's
 * (PO/VWO) TDS amount. The deduction is cumulative: the target is the document
 * cap or the percentage applied to total payments to date (previous completed
 * requests plus this one), whichever is lower. Anything already deducted on
 * earlier requests is subtracted, so a request absorbs any TDS shortfall left
 * by previous requests (e.g. an earlier payment that deducted 0).
 */
export function computeTdsDeducted(
    amount: number,
    poTdsPct: number,
    poTdsAmount: number,
    alreadyDeducted: number,
    alreadyPaid: number = 0
): number {
    if (poTdsAmount <= 0 || amount <= 0 || poTdsPct <= 0) return 0;
    const cumulativePaid = Math.max(0, alreadyPaid) + amount;
    const targetTds = Math.min(poTdsAmount, round2((cumulativePaid * poTdsPct) / 100));
    return round2(Math.max(0, targetTds - alreadyDeducted));
}
