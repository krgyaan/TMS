import { pgTable, bigint, bigserial, varchar, timestamp } from "drizzle-orm/pg-core";

export const vendors = pgTable("vendors", {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    orgId: bigint("org_id", { mode: "number" }),
    name: varchar("name", { length: 255 }),
    email: varchar("email", { length: 255 }),
    mobile: varchar("mobile", { length: 22 }),
    address: varchar("address", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
});

export type Vendor = typeof vendors.$inferSelect;
export type NewVendor = typeof vendors.$inferInsert;
