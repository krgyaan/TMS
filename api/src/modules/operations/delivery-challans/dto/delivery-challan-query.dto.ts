import { z } from "zod";

export const DELIVERY_CHALLAN_TABS = ["tlPending", "accountsPending", "draft", "e_invoiced", "rejected", "cancelled"] as const;

export type DeliveryChallanTab = (typeof DELIVERY_CHALLAN_TABS)[number];

export const deliveryChallanListQuerySchema = z.object({
    section: z.enum(["operations", "accounts"]).optional(),
    tab: z.enum(DELIVERY_CHALLAN_TABS).optional(),
});

export const deliveryChallanTabCountsQuerySchema = z.object({
    section: z.enum(["operations", "accounts"]).optional(),
});

export type DeliveryChallanListQuery = z.infer<typeof deliveryChallanListQuerySchema>;
export type DeliveryChallanTabCountsQuery = z.infer<typeof deliveryChallanTabCountsQuerySchema>;
