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
        applicationNo: varchar('application_no', { length: 100 }).notNull(),
        bondNo: varchar('bond_no', { length: 100 }).notNull(),
        bondType: suretyBondTypeEnum('bond_type').notNull(),

        // Charges
        totalCharges: decimal('total_charges', { precision: 15, scale: 2 }).notNull(),
        stampCharges: decimal('stamp_charges', { precision: 15, scale: 2 }).notNull(),
        premiumCharges: decimal('premium_charges', { precision: 15, scale: 2 }).notNull(),
        processingCharges: decimal('processing_charges', { precision: 15, scale: 2 }).notNull(),

        // Validity
        bondDate: date('bond_date').notNull(),
        bondStartDate: date('bond_start_date').notNull(),
        bondEndDate: date('bond_end_date').notNull(),

        // Documents (multi-file paths)
        nbiDocument: jsonb('nbi_document').$type<string[]>().notNull(),
        indemnityAgreement: jsonb('indemnity_agreement').$type<string[]>().notNull(),
        suretyAuthorizationLetter: jsonb('surety_authorization_letter').$type<string[]>().notNull(),
        suretyProposal: jsonb('surety_proposal').$type<string[]>().notNull(),
        suretyBond: jsonb('surety_bond').$type<string[]>().notNull(),

        createdAt: timestamp('created_at').defaultNow(),
        updatedAt: timestamp('updated_at').defaultNow().$onUpdate(() => new Date()),
    },
    (table) => [
        uniqueIndex('instrument_surety_bond_details_instrument_unique').on(table.instrumentId),
    ],
);

export type InstrumentSuretyBondDetail = typeof instrumentSuretyBondDetails.$inferSelect;
export type NewInstrumentSuretyBondDetail = typeof instrumentSuretyBondDetails.$inferInsert;
