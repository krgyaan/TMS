import { z } from "zod";

export const PAYMENT_REQUEST_TABS = ["po_approval_pending", "pending", "maker_done", "payment_done", "rejected"] as const;
export type PaymentRequestTab = (typeof PAYMENT_REQUEST_TABS)[number];

export const PAYMENT_REQUEST_SORT_FIELDS = [
    "requestNo",
    "projectName",
    "partyName",
    "paymentAgainst",
    "paymentMode",
    "status",
    "requestedByName",
    "createdAt",
] as const;
export type PaymentRequestSortField = (typeof PAYMENT_REQUEST_SORT_FIELDS)[number];

const listFilterBaseSchema = z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(50),
    search: z.string().trim().optional(),
    status: z.enum(PAYMENT_REQUEST_TABS).optional(),
    section: z.enum(["operations", "accounts"]).optional(),
    type: z.enum(["project", "maker"]).optional(),
    teamId: z.coerce.number().int().positive().optional(),
});

export const paymentRequestListQuerySchema = listFilterBaseSchema.extend({
    sortBy: z.enum(PAYMENT_REQUEST_SORT_FIELDS).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

export const paymentRequestCountsQuerySchema = listFilterBaseSchema.omit({ page: true, limit: true, status: true });

export type PaymentRequestListQuery = z.infer<typeof paymentRequestListQuerySchema>;
export type PaymentRequestCountsQuery = z.infer<typeof paymentRequestCountsQuerySchema>;
