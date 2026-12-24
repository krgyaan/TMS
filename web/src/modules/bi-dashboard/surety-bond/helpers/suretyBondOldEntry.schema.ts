import { z } from 'zod';
import { SuretyBondBaseSchema } from '@/modules/tendering/emds-tenderfees/helpers/payment-request.schema';

/**
 * Old surety bond entry:
 * - tender is mandatory and drives the default EMD amount
 * - purpose is always EMD
 * - only Bond No., Amount, Bond Type, Net Premium Amount and the Surety Bond Copy are required
 * - dates and Payment Link are optional (the bond may have been issued long ago)
 */
export const SuretyBondOldEntrySchema = z
    .object({
        tenderId: z.coerce.number({ message: 'Tender is required' }).int().positive('Tender is required'),
        purpose: z.literal('EMD'),
        EMD: z.object({
            mode: z.literal('SURETY_BOND'),
            details: SuretyBondBaseSchema,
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

        if (!details.bondType) {
            ctx.addIssue({
                code: 'custom',
                message: 'Bond Type is required',
                path: ['EMD', 'details', 'bondType'],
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

        const totalCharges = Number(details.totalCharges);
        if (details.totalCharges === undefined || details.totalCharges === null || Number.isNaN(totalCharges)) {
            ctx.addIssue({
                code: 'custom',
                message: 'Net Premium Amount is required',
                path: ['EMD', 'details', 'totalCharges'],
            });
        } else if (totalCharges < 0) {
            ctx.addIssue({
                code: 'custom',
                message: 'Net Premium Amount cannot be negative',
                path: ['EMD', 'details', 'totalCharges'],
            });
        }

        if (!Array.isArray(details.suretyBond) || details.suretyBond.length === 0) {
            ctx.addIssue({
                code: 'custom',
                message: 'Surety Bond Copy is required',
                path: ['EMD', 'details', 'suretyBond'],
            });
        }
    });

export type SuretyBondOldEntryFormValues = z.infer<typeof SuretyBondOldEntrySchema>;
