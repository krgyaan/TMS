import { z } from "zod";

export const SALE_INVOICE_TABS = [
    "draft",
    "tlPending",
    "accountsPending",
    "approved",
    "e_invoiced",
    "rejected",
    "cancelled",
] as const;

export type SaleInvoiceTab = (typeof SALE_INVOICE_TABS)[number];

export const saleInvoiceListQuerySchema = z.object({
    section: z.enum(["operations", "accounts"]).optional(),
    tab: z.enum(SALE_INVOICE_TABS).optional(),
});

export const saleInvoiceTabCountsQuerySchema = z.object({
    section: z.enum(["operations", "accounts"]).optional(),
});

export type SaleInvoiceListQuery = z.infer<typeof saleInvoiceListQuerySchema>;
export type SaleInvoiceTabCountsQuery = z.infer<typeof saleInvoiceTabCountsQuerySchema>;
