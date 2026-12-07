import { z } from 'zod';
import { SuretyBondSchema } from '@/modules/tendering/emds-tenderfees/helpers/payment-request.schema';

/**
 * Old surety bond entry:
 * - tender is mandatory and drives the default EMD amount
 * - purpose is always EMD
 * - the bond is already issued, so Bond No. and the start/end dates are required
 */
export const SuretyBondOldEntrySchema = z
    .object({
        tenderId: z.coerce.number({ message: 'Tender is required' }).int().positive('Tender is required'),
        purpose: z.literal('EMD'),
        EMD: z.object({
            mode: z.literal('SURETY_BOND'),
            details: SuretyBondSchema,
        }),
    })
    .superRefine((data, ctx) => {
        const details: any = data.EMD?.details;
        if (!details) return;

        if (!details.bondNo || String(details.bondNo).trim() === '') {
            ctx.addIssue({
                code: 'custom',
                message: 'Bond No. is required',
                path: ['EMD', 'details', 'bondNo'],
            });
        }

        if (!details.bondStartDate) {
            ctx.addIssue({
                code: 'custom',
                message: 'Bond Start Date is required',
                path: ['EMD', 'details', 'bondStartDate'],
            });
        }

        if (!details.bondEndDate) {
            ctx.addIssue({
                code: 'custom',
                message: 'Bond End Date is required',
                path: ['EMD', 'details', 'bondEndDate'],
            });
        }

        if (details.bondType === 'ONLINE' && (!details.paymentLink || String(details.paymentLink).trim() === '')) {
            ctx.addIssue({
                code: 'custom',
                message: 'Payment Link is required for online bonds',
                path: ['EMD', 'details', 'paymentLink'],
            });
        }

        const amount = Number(details.sbAmount);
        if (!Number.isFinite(amount) || amount <= 0) {
            ctx.addIssue({
                code: 'custom',
                message: 'Amount must be greater than 0',
                path: ['EMD', 'details', 'sbAmount'],
            });
        }
    });

export type SuretyBondOldEntryFormValues = z.infer<typeof SuretyBondOldEntrySchema>;
