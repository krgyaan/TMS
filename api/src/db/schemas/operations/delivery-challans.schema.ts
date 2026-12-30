import { bigint, bigserial, boolean, date, index, integer, jsonb, numeric, pgTable, smallint, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { purchaseOrderProducts } from "./purchase-order-products.schema";
import { woBillingAddresses, woShippingAddresses } from "./work-order.schema";
import { transporters } from "../master/transporters.schema";
import { ActionLogEntry } from "./sale-invoices.schema";

export const deliveryChallans = pgTable("delivery_challans", {
    id: bigserial("id", { mode: "number" }).primaryKey(),

    projectId: bigint("project_id", { mode: "number" }).notNull(),
    tenderId: bigint("tender_id", { mode: "number" }),
    woDetailId: bigint("wo_detail_id", { mode: "number" }),

    invoiceNumber: varchar("invoice_number", { length: 255 }),
    invoiceDate: date("invoice_date"),
    projectManagerName: varchar("project_manager_name", { length: 255 }),
    projectManagerPhone: varchar("project_manager_phone", { length: 50 }),
    projectManagerEmail: varchar("project_manager_email", { length: 255 }),

    billingCustomerName: varchar("billing_customer_name", { length: 255 }),
    billingAddress: text("billing_address"),
    billingGst: varchar("billing_gst", { length: 15 }),
    billingPin: varchar("billing_pin", { length: 10 }),
    billingStateName: varchar("billing_state_name", { length: 100 }),
    billingPlaceOfSupply: varchar("billing_place_of_supply", { length: 100 }),
    billingContactPerson: varchar("billing_contact_person", { length: 255 }),
    billingPhone: varchar("billing_phone", { length: 50 }),
    billingEmail: varchar("billing_email", { length: 255 }),
    billingPanNo: varchar("billing_pan_no", { length: 50 }),
    billingAddressId: bigint("billing_address_id", { mode: "number" })
        .references(() => woBillingAddresses.id, { onDelete: "set null" }),

    shippingCustomerName: varchar("shipping_customer_name", { length: 255 }),
    shippingAddress: text("shipping_address"),
    shippingGst: varchar("shipping_gst", { length: 15 }),
    shippingPin: varchar("shipping_pin", { length: 10 }),
    shippingStateName: varchar("shipping_state_name", { length: 100 }),
    shippingPlaceOfSupply: varchar("shipping_place_of_supply", { length: 100 }),
    shippingContactPerson: varchar("shipping_contact_person", { length: 255 }),
    shippingPhone: varchar("shipping_phone", { length: 50 }),
    shippingPanNo: varchar("shipping_pan_no", { length: 50 }),
    shippingAddressId: bigint("shipping_address_id", { mode: "number" })
        .references(() => woShippingAddresses.id, { onDelete: "set null" }),

    transporterId: bigint("transporter_id", { mode: "number" })
        .references(() => transporters.id, { onDelete: "set null" }),
    transporterDetails: jsonb("transporter_details")
        .$type<{ name?: string; phone?: string; gstNo?: string; address?: string } | null>(),
    transportVia: varchar("transport_via", { length: 100 }),
    dispatchFromName: varchar("dispatch_from_name", { length: 255 }),
    dispatchFromAddress: text("dispatch_from_address"),
    dispatchFromGst: varchar("dispatch_from_gst", { length: 15 }),
    dispatchVehicleNo: varchar("dispatch_vehicle_no", { length: 50 }),
    dispatchLrNo: varchar("dispatch_lr_no", { length: 100 }),
    purpose: varchar("purpose", { length: 50 }).default("sale_on_approval"),
    purposeRemarks: text("purpose_remarks"),
    ewayBillNo: varchar("eway_bill_no", { length: 100 }),
    linkedSaleInvoiceId: bigint("linked_sale_invoice_id", { mode: "number" }),

    totalPreGst: numeric("total_pre_gst", { precision: 20, scale: 2 }),
    totalGst: numeric("total_gst", { precision: 20, scale: 2 }),
    freight: numeric("freight", { precision: 20, scale: 2 }).default("0"),
    otherCharges: numeric("other_charges", { precision: 20, scale: 2 }).default("0"),
    roundOff: numeric("round_off", { precision: 20, scale: 2 }).default("0"),
    grandTotal: numeric("grand_total", { precision: 20, scale: 2 }),

    invoiceTaxableAmount: numeric("invoice_taxable_amount", { precision: 20, scale: 2 }),
    invoiceIgst: numeric("invoice_igst", { precision: 14, scale: 2 }),
    invoiceCgst: numeric("invoice_cgst", { precision: 14, scale: 2 }),
    invoiceSgst: numeric("invoice_sgst", { precision: 14, scale: 2 }),
    invoiceTotal: numeric("invoice_total", { precision: 20, scale: 2 }),
    invoiceDocPaths: jsonb("invoice_doc_paths").$type<string[]>().default([]),

    // Delivery Challan status flow mirrors Sale Invoice:
    // tl_pending -> accounts_pending -> draft -> dispatched (plus changes_requested, rejected, cancelled).
    status: varchar("status", { length: 50 }).default("tl_pending"),

    // Stage 1 TL approval: 0 = Pending, 1 = Approved, 2 = Rejected, 3 = Edit Requested
    tlStatus: smallint("tl_status").notNull().default(0),
    tlComment: text("tl_comment"),
    tlFeedback: jsonb("tl_feedback"),
    accountsApprovalRemark: text("accounts_approval_remark"),

    raisedBy: bigint("raised_by", { mode: "number" }),
    team: bigint("team", { mode: "number" }),
    remarks: text("remarks"),

    approvedBy: bigint("approved_by", { mode: "number" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    changesRemark: text("changes_remark"),

    // Customer copy recipients: jsonb groups chosen by the TL and (Stage 2) Accounts.
    vendorSendEmails: jsonb("vendor_send_emails")
        .$type<{ tl: string[]; accounts: string[] }>()
        .notNull()
        .default({ tl: [], accounts: [] }),
    vendorSendNumbers: jsonb("vendor_send_numbers")
        .$type<{ tl: string[]; accounts: string[] }>()
        .notNull()
        .default({ tl: [], accounts: [] }),
    vendorCopySentAt: timestamp("vendor_copy_sent_at", { withTimezone: true }),

    generatedPdfVersions: jsonb("generated_pdf_versions").notNull().default({}),

    actionLogs: jsonb("action_logs").$type<ActionLogEntry[]>().default([]),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
    uniqueIndex("idx_delivery_challans_invoice_number_unique").on(table.invoiceNumber),
]);

export const deliveryChallanItems = pgTable("delivery_challan_items", {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deliveryChallanId: bigint("delivery_challan_id", { mode: "number" }).notNull()
        .references(() => deliveryChallans.id, { onDelete: "cascade" }),
    purchaseOrderProductId: bigint("purchase_order_product_id", { mode: "number" })
        .references(() => purchaseOrderProducts.id, { onDelete: "set null" }),
    inventoryId: bigint("inventory_id", { mode: "number" }),
    lineItemSrNo: integer("line_item_sr_no"),
    unit: varchar("unit", { length: 20 }),
    inventoryUnit: varchar("inventory_unit", { length: 20 }),
    conversionFactor: numeric("conversion_factor", { precision: 20, scale: 6 }).notNull().default("1"),
    isBillable: boolean("is_billable").notNull().default(true),
    hsnSac: varchar("hsn_sac", { length: 100 }),

    srNo: integer("sr_no"),
    itemDescription: text("item_description"),
    quantity: numeric("quantity", { precision: 20, scale: 2 }),
    inventoryQuantity: numeric("inventory_quantity", { precision: 20, scale: 2 }),
    reservationActive: boolean("reservation_active").notNull().default(true),
    rate: numeric("rate", { precision: 20, scale: 2 }),
    amount: numeric("amount", { precision: 20, scale: 2 }),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }).notNull().default("0"),
    discountAmount: numeric("discount_amount", { precision: 20, scale: 2 }).notNull().default("0"),
    purchaseRate: numeric("purchase_rate", { precision: 12, scale: 2 }),
    purchaseAmount: numeric("purchase_amount", { precision: 20, scale: 2 }),
    gstRate: numeric("gst_rate", { precision: 5, scale: 2 }),
    gstAmount: numeric("gst_amount", { precision: 14, scale: 2 }),
    totalAmount: numeric("total_amount", { precision: 14, scale: 2 }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
},
(table) => [
    index("idx_dci_purchase_order_product_id").on(table.purchaseOrderProductId),
]);
export const deliveryChallanNumberCounters = pgTable("delivery_challan_number_counters", {
    financialYear: varchar("financial_year", { length: 10 }).primaryKey(),
    lastNumber: integer("last_number").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type DeliveryChallan = typeof deliveryChallans.$inferSelect;
export type NewDeliveryChallan = typeof deliveryChallans.$inferInsert;
export type DeliveryChallanItem = typeof deliveryChallanItems.$inferSelect;
export type NewDeliveryChallanItem = typeof deliveryChallanItems.$inferInsert;