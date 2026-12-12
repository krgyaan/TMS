import { z } from "zod";

/** Manual vendor-copy send / resend body. */
export const VendorCopyRequestSchema = z.object({
    emails: z.array(z.string().email()).optional(),
    numbers: z.array(z.string()).optional(),
});

/** Payment-details send body. */
export const VendorPaymentDetailsRequestSchema = VendorCopyRequestSchema.extend({
    paymentRequestId: z.number().int(),
});

export type VendorCopyRequestDto = z.infer<typeof VendorCopyRequestSchema>;
export type VendorPaymentDetailsRequestDto = z.infer<typeof VendorPaymentDetailsRequestSchema>;
