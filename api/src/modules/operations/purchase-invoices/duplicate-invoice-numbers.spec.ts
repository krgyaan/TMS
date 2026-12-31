/// <reference types="jest" />
import { BadRequestException } from "@nestjs/common";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import { PurchaseOrderService } from "../purchase-orders/purchase-order.service";
import { VendorWorkOrderService } from "../vendor-work-orders/vendor-work-order.service";
import { PurchaseInvoiceService } from "./purchase-invoice.service";

const invoiceNo = "INV-001";
const projectId = 10;
const invoiceDate = "2026-12-01";
const orderId = 11;
const userId = 5;

function fixture(approvalStatus = "approved") {
    const existing = {
        id: 20,
        projectId,
        invoiceNo: "OLD-001",
        approvalStatus,
        purchaseOrderId: null,
        vendorWorkOrderId: orderId,
        gstAmount: "0",
        valuePreGst: "100",
        invoiceDate,
    };
    const duplicate = { ...existing, id: 21, invoiceNo, approvalStatus: "approved" };
    const order = { id: orderId, projectId, sellerName: "Test vendor", category: "material", tdsPercentage: null };

    // The duplicate-number lookup returns an already uploaded invoice. Selecting
    // the invoice by its record ID (edit) instead returns the original record.
    const select = jest.fn((fields?: unknown) => ({
        from: (table: unknown) => {
            const rows = table === purchaseInvoices ? (fields ? [duplicate] : [existing]) : table === purchaseOrders || table === vendorWorkOrders ? [order] : [];
            return {
                where: () =>
                    Object.assign(Promise.resolve(rows), {
                        limit: () => Promise.resolve(rows),
                    }),
            };
        },
    }));
    const inserted: Record<string, unknown>[] = [];
    const insert = jest.fn((table: unknown) => {
        if (table !== purchaseInvoices) throw new Error("Unexpected insert");
        return {
            values: (values: Record<string, unknown>) => {
                const row = { ...values, id: 30 + inserted.length };
                inserted.push(row);
                return { returning: async () => [row] };
            },
        };
    });
    const updateValues = jest.fn((values: Record<string, unknown>) => ({
        where: () => ({ returning: async () => [{ ...existing, ...values }] }),
    }));
    const update = jest.fn(() => ({ set: updateValues }));
    const tx = { select, insert, update };
    const db = { ...tx, transaction: async (cb: (transaction: typeof tx) => unknown) => cb(tx) };
    const logger = { info: jest.fn(), warn: jest.fn() };
    const cashFlow = { create: jest.fn().mockResolvedValue(undefined), createInTransaction: jest.fn().mockResolvedValue(undefined) };
    const po = new PurchaseOrderService(db as any, logger as any, {} as any, {} as any, {} as any, cashFlow as any);
    const vwo = new VendorWorkOrderService(db as any, logger as any, {} as any, {} as any, cashFlow as any);
    const service = new PurchaseInvoiceService(db as any, logger as any, cashFlow as any, po, vwo);

    return { service, po, vwo, duplicate, inserted, updateValues, cashFlow };
}

describe("Duplicate purchase invoice numbers", () => {
    it.each(["purchaseOrderId", "vendorWorkOrderId"])("allows duplicate invoice numbers when creating for %s", async link => {
        const { service, duplicate, inserted, cashFlow } = fixture();
        const body = { projectId, [link]: orderId, invoiceNo: duplicate.invoiceNo, invoiceDate, valuePreGst: 100, gstAmount: 0 };

        const first = await service.create(body, userId);
        const second = await service.create(body, userId);

        expect(first.id).not.toBe(second.id);
        expect(inserted).toHaveLength(2);
        expect(inserted).toEqual([
            expect.objectContaining({ projectId, invoiceNo, approvalStatus: "pending" }),
            expect.objectContaining({ projectId, invoiceNo, approvalStatus: "pending" }),
        ]);
        expect(cashFlow.create).toHaveBeenCalledWith(expect.objectContaining({ referenceId: first.id, referenceNo: invoiceNo }));
        expect(cashFlow.create).toHaveBeenCalledWith(expect.objectContaining({ referenceId: second.id, referenceNo: invoiceNo }));
    });

    it("allows an approved invoice to be edited to a number already in use", async () => {
        const { service, updateValues } = fixture();
        const result = await service.update(20, { invoiceNo }, userId);

        expect(result).toMatchObject({ id: 20, invoiceNo, approvalStatus: "approved" });
        expect(updateValues).toHaveBeenCalledWith(expect.objectContaining({ invoiceNo }));
    });

    it.each(["po", "vwo"] as const)("allows repeated numbers in the %s closure bulk upload", async kind => {
        const f = fixture();
        const body = { invoiceNo, invoiceDate, valuePreGst: 100, gstAmount: 0 };
        const rows = await f[kind].bulkCreatePurchaseInvoices(orderId, [body, body], userId);

        expect(rows).toHaveLength(2);
        expect(rows[0].id).not.toBe(rows[1].id);
        expect(f.inserted).toEqual([
            expect.objectContaining({ projectId, invoiceNo, approvalStatus: "pending" }),
            expect.objectContaining({ projectId, invoiceNo, approvalStatus: "pending" }),
        ]);
    });

    it("still rejects a blank invoice number on create and edit", async () => {
        const { service, inserted, updateValues } = fixture();
        await expect(service.create({ projectId, purchaseOrderId: orderId, invoiceNo: " " }, userId)).rejects.toThrow(BadRequestException);
        await expect(service.update(20, { invoiceNo: " " }, userId)).rejects.toThrow(BadRequestException);
        expect(inserted).toHaveLength(0);
        expect(updateValues).not.toHaveBeenCalled();
    });

    it.each(["pending", "rejected"])("still prevents editing a %s invoice", async status => {
        const { service, updateValues } = fixture(status);
        await expect(service.update(20, { invoiceNo }, userId)).rejects.toThrow("Purchase invoice must be approved before it can be edited");
        expect(updateValues).not.toHaveBeenCalled();
    });

    it.each(["po", "vwo"] as const)("still requires a number and date for %s bulk upload", async kind => {
        const f = fixture();
        await expect(f[kind].bulkCreatePurchaseInvoices(orderId, [{ invoiceNo: " ", invoiceDate }], userId)).rejects.toThrow("Invoice number is required");
        await expect(f[kind].bulkCreatePurchaseInvoices(orderId, [{ invoiceNo, invoiceDate: " " }], userId)).rejects.toThrow("Invoice date is required");
        expect(f.inserted).toHaveLength(0);
    });
});
