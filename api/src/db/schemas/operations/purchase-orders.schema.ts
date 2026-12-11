import { pgTable, bigserial, bigint, smallint, varchar, text, date, timestamp, jsonb, index, numeric, boolean } from "drizzle-orm/pg-core";
import { vendorOrganizations } from "@/db/schemas/vendors/vendor-organizations.schema";
import { vendorGsts } from "@/db/schemas/vendors/vendor-gsts.schema";
import { vendors } from "@/db/schemas/vendors/vendors.schema";
import { projectParties } from "@/db/schemas/operations/project-parties.schema";
import type { VendorRecipientStore } from "@/modules/operations/vendor-dispatch/vendor-dispatch.types";

export const purchaseOrders = pgTable(
    "purchase_orders",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        shipToName: varchar("ship_to_name", { length: 255 }),
        shippingAddress: text("shipping_address"),
        shipToGst: varchar("ship_to_gst", { length: 50 }),
        shipToPan: varchar("ship_to_pan", { length: 50 }),
        projectName: varchar("project_name", { length: 255 }),
        // Our-side contact (the PO owner). Matches the `oe_*` PDF vars.
        contactPersonName: varchar("contact_person_name", { length: 255 }),
        contactPersonPhone: varchar("contact_person_phone", { length: 20 }),
        contactPersonEmail: varchar("contact_person_email", { length: 255 }),
        // Vendor-side contact: a person belonging to the seller organization.
        vendorContactPersonName: varchar("vendor_contact_person_name", { length: 255 }),
        vendorContactPersonPhone: varchar("vendor_contact_person_phone", { length: 20 }),
        vendorContactPersonEmail: varchar("vendor_contact_person_email", { length: 255 }),
        sellerOrganizationId: bigint("seller_organization_id", { mode: "number" }).references(() => vendorOrganizations.id),
        sellerGstId: bigint("seller_gst_id", { mode: "number" }).references(() => vendorGsts.id, { onDelete: "set null" }),
        vendorPersonId: bigint("vendor_person_id", { mode: "number" }).references(() => vendors.id, { onDelete: "set null" }),
        shipToPartyId: bigint("ship_to_party_id", { mode: "number" }).references(() => projectParties.id, { onDelete: "set null" }),
        sellerName: varchar("seller_name", { length: 255 }),
        sellerAddress: text("seller_address"),
        sellerEmail: varchar("seller_email", { length: 255 }),
        sellerGstNo: varchar("seller_gst_no", { length: 50 }),
        sellerPanNo: varchar("seller_pan_no", { length: 50 }),
        sellerCinNo: varchar("seller_cin_no", { length: 50 }),
        sellerMsmeNo: varchar("seller_msme_no", { length: 50 }),
        quotationNo: varchar("quotation_no", { length: 100 }),
        quotationDate: date("quotation_date"),
        poType: varchar("po_type", { length: 20 }).notNull().default("new"),
        piAttachments: text("pi_attachments"),
        category: varchar("category", { length: 100 }),
        poDate: date("po_date"),
        poNumber: varchar("po_number", { length: 255 }),
        termsAndConditions: jsonb("terms_and_conditions").notNull().default("[]"),
        poRaisedBy: bigint("po_raised_by", { mode: "number" }),
        certRecipient: bigint("cert_recipient", { mode: "number" }),
        certRecipients: jsonb("cert_recipients").notNull().default([]),
        remarks: text("remarks"),
        technicalSpecsAttachments: text("technical_specs_attachments"),
        accessoriesPackagingListAttachments: text("accessories_packaging_list_attachments"),
        team: bigint("team", { mode: "number" }),
        tenderId: bigint("tender_id", { mode: "number" }),
        projectId: bigint("project_id", { mode: "number" }).notNull(),
        tdsPercentage: numeric("tds_percentage", { precision: 5, scale: 2 }),
        tdsSection: varchar("tds_section", { length: 20 }),
        tdsAmount: numeric("tds_amount", { precision: 14, scale: 2 }),
        amountAfterTds: numeric("amount_after_tds", { precision: 14, scale: 2 }),
        // TL Approval: 0 = Pending, 1 = Approved, 2 = Rejected, 3 = Edit Requested
        tlStatus: smallint("tl_status").notNull().default(0),
        tlComment: text("tl_comment"),
        tlFeedback: jsonb("tl_feedback"),
        poApproved: boolean("po_approved"),
        poApprovalRemark: text("po_approval_remark"),
        closedAt: timestamp("closed_at", { withTimezone: true }),
        closedBy: bigint("closed_by", { mode: "number" }),
        closureNote: text("closure_note"),
        // Vendor copy recipients: jsonb groups chosen by the TL and (Stage 2) Accounts.
        vendorSendEmails: jsonb("vendor_send_emails").$type<VendorRecipientStore>().notNull().default({ tl: [], accounts: [] }),
        vendorSendNumbers: jsonb("vendor_send_numbers").$type<VendorRecipientStore>().notNull().default({ tl: [], accounts: [] }),
        vendorCopySentAt: timestamp("vendor_copy_sent_at", { withTimezone: true }),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        generatedPdfVersions: jsonb("generated_pdf_versions").notNull().default({}),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_po_number").on(table.poNumber),
        index("idx_po_tender_id").on(table.tenderId),
        index("idx_po_date").on(table.poDate),
        index("idx_po_seller_name").on(table.sellerName),
        index("idx_po_seller_organization_id").on(table.sellerOrganizationId),
        index("idx_po_seller_gst_id").on(table.sellerGstId),
        index("idx_po_vendor_person_id").on(table.vendorPersonId),
        index("idx_po_ship_to_party_id").on(table.shipToPartyId),
    ]
);

// Types
export type PurchaseOrder = typeof purchaseOrders.$inferSelect;
export type NewPurchaseOrder = typeof purchaseOrders.$inferInsert;
