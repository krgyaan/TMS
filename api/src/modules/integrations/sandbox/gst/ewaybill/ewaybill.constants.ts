/**
 * Sandbox GST E-Way Bill endpoint paths.
 *
 * Kept in one place so the contract can be updated without touching service
 * logic if Sandbox renames an endpoint. The paths mirror the e-Invoice API
 * layout (`/gst/compliance/.../tax-payer/...`).
 */
export const EWAYBILL_PATHS = {
    authenticate: "/gst/compliance/e-way-bill/tax-payer/authenticate",
    generate: "/gst/compliance/e-way-bill/tax-payer/generate",
    getByNumber: (ewayBillNo: string) => `/gst/compliance/e-way-bill/tax-payer/${encodeURIComponent(ewayBillNo)}`,
    getByDocument: "/gst/compliance/e-way-bill/tax-payer/document",
    cancel: (ewayBillNo: string) => `/gst/compliance/e-way-bill/tax-payer/${encodeURIComponent(ewayBillNo)}/cancel`,
} as const;

export const EWAYBILL_STATUSES = ["pending", "generated", "cancelled", "failed"] as const;
export type EwayBillStatus = (typeof EWAYBILL_STATUSES)[number];

export const EWAYBILL_CANCEL_REASON_CODES = ["1", "2", "3", "4"] as const;
export type EwayBillCancelReasonCode = (typeof EWAYBILL_CANCEL_REASON_CODES)[number];
