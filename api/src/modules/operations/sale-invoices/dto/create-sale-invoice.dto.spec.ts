import { createSaleInvoiceSchema } from "./create-sale-invoice.dto";

const baseDraftPayload = {
    projectId: 1,
    invoiceDate: "2026-12-29",
    projectManagerName: "Project Manager",
    billingCustomerName: "Buyer",
    billingAddress: "Buyer address",
    billingGst: "29ABCDE1234F1ZW",
    billingPin: "560001",
    billingStateName: "Karnataka",
    billingContactPerson: "Buyer Contact",
    shippingCustomerName: "Consignee",
    shippingAddress: "Consignee address",
    shippingGst: "29ABCDE1234F1ZW",
    shippingPin: "560001",
    shippingStateName: "Karnataka",
    shippingContactPerson: "Consignee Contact",
};

describe("createSaleInvoiceSchema", () => {
    it("allows a draft sale invoice without items", () => {
        const parsed = createSaleInvoiceSchema.parse({ ...baseDraftPayload, asDraft: true });
        expect(parsed.asDraft).toBe(true);
        expect(parsed.items).toEqual([]);
    });

    it("requires at least one item for a non-draft sale invoice", () => {
        expect(() => createSaleInvoiceSchema.parse(baseDraftPayload)).toThrow("At least one item is required");
    });
});
