import {
    pgTable,
    serial,
    integer,
    varchar,
    date,
    decimal,
    timestamp,
    jsonb,
    pgEnum,
    uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * Type of surety bond application.
 * OFFLINE: physical/offline bond
 * ONLINE: bond issued online
 */
export const suretyBondTypeEnum = pgEnum('surety_bond_type', [
    'OFFLINE',
    'ONLINE',
]);

/**
 * Surety Bond instrument details.
 * Links one-to-one with payment_instruments.id (instrument_type = 'Surety Bond').
 * The bond purpose is stored on payment_instruments.purpose, not here.
 */
export const instrumentSuretyBondDetails = pgTable(
    'instrument_surety_bond_details',
    {
        id: serial('id').primaryKey(),
        instrumentId: integer('instrument_id').notNull(),

        // Identification
        applicationNo: varchar('application_no', { length: 100 }),
        bondNo: varchar('bond_no', { length: 100 }),
        bondType: suretyBondTypeEnum('bond_type').notNull(),
        paymentLink: varchar('payment_link', { length: 500 }),

        // Charges
        totalCharges: decimal('total_charges', { precision: 15, scale: 2 }).notNull(),
        stampCharges: decimal('stamp_charges', { precision: 15, scale: 2 }),
        premiumCharges: decimal('premium_charges', { precision: 15, scale: 2 }),
        processingCharges: decimal('processing_charges', { precision: 15, scale: 2 }),

        // Validity
        bondDate: date('bond_date'),
        bondStartDate: date('bond_start_date'),
        bondEndDate: date('bond_end_date'),
        bondValidity: integer('bond_validity'),
        paymentDateTime: timestamp('payment_date_time'),

        // Documents (multi-file paths)
        nbiDocument: jsonb('nbi_document').$type<string[]>(),
        indemnityAgreement: jsonb('indemnity_agreement').$type<string[]>(),
        suretyAuthorizationLetter: jsonb('surety_authorization_letter').$type<string[]>(),
        suretyProposal: jsonb('surety_proposal').$type<string[]>(),
        suretyBond: jsonb('surety_bond').$type<string[]>(),

        createdAt: timestamp('created_at').defaultNow(),
        updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()),
    },
    (table) => [
        uniqueIndex('instrument_surety_bond_details_instrument_unique').on(table.instrumentId),
    ],
);

export type InstrumentSuretyBondDetail = typeof instrumentSuretyBondDetails.$inferSelect;
export type NewInstrumentSuretyBondDetail = typeof instrumentSuretyBondDetails.$inferInsert;
