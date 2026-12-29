import { PaymentRequestService } from "./payment-request.service";
import { paymentRequests } from "@/db/schemas/operations/payment-requests.schema";
import { tdsReturns } from "@/db/schemas/operations/tds-returns.schema";

/**
 * Minimal stand-in for the Drizzle query builder used by these code paths. The
 * chain is awaitable and terminates through `.limit()` / `.for()`, always
 * resolving to the rows the caller supplied.
 */
function selectChain(rows: any[]) {
    return () => ({
        from: () => ({
            where: () => ({
                then: (onFulfilled: (resolved: any[]) => unknown) => Promise.resolve(rows).then(onFulfilled),
                limit: () => Promise.resolve(rows),
                for: () => Promise.resolve(rows),
            }),
        }),
    });
}

describe("PaymentRequestService status rules", () => {
    function setup(options: { status: string; paymentAgainst?: string; purchaseOrderId?: number | null }) {
        const dbSetPayloads: any[] = [];
        const txSetPayloads: any[] = [];
        const deletedTables: any[] = [];

        const existing = {
            id: 42,
            projectId: 1,
            status: options.status,
            requestNo: "VE/PROJECT/2526/PR0001",
            amount: "10000.00",
            partyName: "Acme",
            portalLink: null,
            requestedBy: 1,
            paymentAgainst: options.paymentAgainst ?? "po",
            purchaseOrderId: options.purchaseOrderId ?? null,
            vendorWorkOrderId: null,
            source: options.purchaseOrderId != null ? "po" : null,
            sourceId: options.purchaseOrderId ?? null,
            beneficiaryId: 5,
        };

        const updateBuilder = (sink: any[]) => (table: any) => ({
            set: (values: any) => ({
                where: () => ({
                    returning: () => {
                        if (table === paymentRequests) sink.push(values);
                        return Promise.resolve([{ ...existing, ...values, updatedAt: new Date() }]);
                    },
                }),
            }),
        });

        const tx = {
            update: updateBuilder(txSetPayloads),
            delete: (table: any) => ({
                where: () => {
                    deletedTables.push(table);
                    return Promise.resolve();
                },
            }),
            select: selectChain([]),
            insert: () => ({
                values: () => ({
                    onConflictDoUpdate: () => Promise.resolve(),
                    onConflictDoNothing: () => Promise.resolve(),
                }),
            }),
        };

        const db = {
            select: selectChain([existing]),
            update: updateBuilder(dbSetPayloads),
            transaction: (cb: (trx: any) => unknown) => cb(tx),
        };

        const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), log: jest.fn(), debug: jest.fn() };
        const notifications = {
            notifyPaymentDone: jest.fn().mockResolvedValue(undefined),
            notifyRejection: jest.fn().mockResolvedValue(undefined),
            notifyMakerDone: jest.fn().mockResolvedValue(undefined),
        };
        const cashFlowService = {
            create: jest.fn().mockResolvedValue(undefined),
            createInTransaction: jest.fn().mockResolvedValue(undefined),
        };

        const service = new PaymentRequestService(db as any, logger as any, {} as any, notifications as any, cashFlowService as any);

        return { service, dbSetPayloads, txSetPayloads, deletedTables };
    }

    describe("update", () => {
        it("refuses to edit a request that is already maker/payment done", async () => {
            const { service, dbSetPayloads } = setup({ status: "payment_done" });

            await expect(service.update(42, { amount: 500 })).rejects.toThrow(/Revert it to Pending/);
            expect(dbSetPayloads).toHaveLength(0);
        });

        it("keeps the beneficiary link when the client omits it", async () => {
            const { service, dbSetPayloads } = setup({ status: "pending" });

            await service.update(42, { amount: 500, partyName: "Acme" });

            expect(dbSetPayloads[0]).not.toHaveProperty("beneficiaryId");
        });

        it("clears the beneficiary link only when it is explicitly null", async () => {
            const { service, dbSetPayloads } = setup({ status: "pending" });

            await service.update(42, { amount: 500, beneficiaryId: null });

            expect((dbSetPayloads[0] as Record<string, unknown>).beneficiaryId).toBeNull();
        });
    });

    describe("updateStatus", () => {
        it("rejects a forward jump from pending straight to payment_done", async () => {
            const { service } = setup({ status: "pending" });

            await expect(service.updateStatus(42, { status: "payment_done" }, 1)).rejects.toThrow(/Cannot transition/);
        });

        it("reopens a rejected request to pending", async () => {
            const { service, txSetPayloads } = setup({ status: "rejected" });

            await expect(service.updateStatus(42, { status: "pending" }, 1)).resolves.toBeDefined();
            expect(txSetPayloads[0]).toMatchObject({ status: "pending" });
        });
    });

    describe("revertStatus", () => {
        it("refuses a no-op revert to the current status", async () => {
            const { service } = setup({ status: "payment_done" });

            await expect(service.revertStatus(42, { status: "payment_done", remark: "x" }, 1)).rejects.toThrow(/Allowed: maker_done, pending/);
        });

        it("refuses a forward revert from maker_done to payment_done", async () => {
            const { service } = setup({ status: "maker_done" });

            await expect(service.revertStatus(42, { status: "payment_done", remark: "x" }, 1)).rejects.toThrow(/Allowed: pending/);
        });

        it("reverting a paid PO request clears the payment data and its TDS entry", async () => {
            const { service, txSetPayloads, deletedTables } = setup({ status: "payment_done", purchaseOrderId: 1 });

            await service.revertStatus(42, { status: "pending", remark: "wrong amount" }, 1);

            expect(txSetPayloads[0]).toMatchObject({
                status: "pending",
                utrNumber: null,
                actualTdsDeducted: "0.00",
            });
            expect(deletedTables).toContain(tdsReturns);
        });

        it("reverting a maker_done request leaves the TDS register alone", async () => {
            const { service, deletedTables } = setup({ status: "maker_done" });

            await service.revertStatus(42, { status: "pending", remark: "back" }, 1);

            expect(deletedTables).not.toContain(tdsReturns);
        });
    });
});
