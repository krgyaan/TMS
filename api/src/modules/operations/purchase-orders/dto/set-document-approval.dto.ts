import { z } from "zod";

/** Optional Accounts-stage recipient additions. Scalars are rejected, not ignored. */
export const VendorAdditionsSchema = z.object({
    emails: z.array(z.string().email()).optional(),
    numbers: z.array(z.string()).optional(),
});

/** Shared body for the PO/VWO Accounts approval routes. */
export const SetDocumentApprovalSchema = z.object({
    approve: z.boolean(),
    tdsPercentage: z.number().optional(),
    tdsSection: z.string().optional(),
    remark: z.string().optional(),
    vendorAdditions: VendorAdditionsSchema.optional(),
    // Admin-only escape hatch for the "payment done / invoice received" rejection
    // block. Ignored by the services unless the caller is an Admin.
    overrideReject: z.boolean().optional(),
});

export type SetDocumentApprovalDto = z.infer<typeof SetDocumentApprovalSchema>;
