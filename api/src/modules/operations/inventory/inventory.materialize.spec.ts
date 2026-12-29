import { invoiceRemovalLeavesBareStock, materializeApprovalLines } from "./inventory.materialize";

type FakeTxOptions = {
    selectResults: unknown[][];
    insertedInventory?: unknown[][];
};

function makeFakeTx({ selectResults, insertedInventory = [] }: FakeTxOptions) {
    const selects = [...selectResults];
    const inserts = [...insertedInventory];
    const log: string[] = [];
    const tx = {
        select: () => ({
            from: () => ({
                where: () => Promise.resolve(selects.shift() ?? []),
            }),
        }),
        update: () => ({
            set: (values: unknown) => ({
                where: () => ({
                    returning: async () => {
                        log.push(`update:${JSON.stringify(values)}`);
                        return [{ id: 900 }];
                    },
                }),
            }),
        }),
        insert: () => ({
            values: (values: unknown) => {
                const isInventory = values && typeof values === "object" && "sourcePoId" in (values as object);
                if (!isInventory) {
                    log.push("movement");
                    return Promise.resolve([]);
                }
                log.push(`insert:${JSON.stringify(values)}`);
                const rows = inserts.shift() ?? [];
                const returning = async () => rows;
                const result = Promise.resolve(rows) as Promise<unknown[]> & {
                    returning: () => Promise<unknown[]>;
                };
                result.returning = returning;
                return {
                    returning,
                    onConflictDoNothing: () => ({ returning }),
                    then: result.then.bind(result),
                };
            },
        }),
        _log: log,
    };
    return tx;
}

const baseLine = {
    id: 3897,
    inventoryItemId: 101,
    itemCode: "CU/Pipe/S/21/9",
    description: "Copper",
    hsnSac: "74111000",
    unit: "Kg",
    gstRate: 18,
    qty: 22,
    rate: 500,
};

describe("materializeApprovalLines", () => {
    it("merges into an existing row with the same index key even if unit/inventoryItemId differ", async () => {
        const tx = makeFakeTx({
            selectResults: [
                [], // no approval movements yet
                [{ id: 123, qty: "10", remainingQty: "10", unit: "Nos", inventoryItemId: null }],
            ],
        });

        const result = await materializeApprovalLines(tx as never, {
            docType: "po",
            projectId: 556,
            warehouseId: 279,
            referenceId: 747,
            purchaseInvoiceId: 962,
            lines: [baseLine],
        });

        expect(result).toEqual({ skipped: false, inserted: 0, updated: 1, movements: 1 });
        const updateEntry = tx._log.find(entry => entry.startsWith("update:"));
        expect(updateEntry).toContain('"qty":"32"');
        expect(updateEntry).toContain('"remainingQty":"32"');
        expect(tx._log.some(entry => entry.startsWith("insert:"))).toBe(false);
    });

    it("re-reads and updates when the insert loses a race to a concurrent transaction", async () => {
        const tx = makeFakeTx({
            selectResults: [
                [], // no approval movements yet
                [], // lookup missed
                [{ id: 124, qty: "5", remainingQty: "5", unit: "Kg", inventoryItemId: 101 }], // conflict re-read
            ],
            insertedInventory: [[]], // DO NOTHING -> no row
        });

        const result = await materializeApprovalLines(tx as never, {
            docType: "po",
            projectId: 556,
            warehouseId: 279,
            referenceId: 747,
            purchaseInvoiceId: 962,
            lines: [baseLine],
        });

        expect(result).toEqual({ skipped: false, inserted: 0, updated: 1, movements: 1 });
        const updateEntry = tx._log.find(entry => entry.startsWith("update:"));
        expect(updateEntry).toContain('"qty":"27"');
        expect(updateEntry).toContain('"remainingQty":"27"');
    });

    it("inserts a new stock row when none matches the unique index key", async () => {
        const tx = makeFakeTx({
            selectResults: [[], []],
            insertedInventory: [[{ id: 200 }]],
        });

        const result = await materializeApprovalLines(tx as never, {
            docType: "po",
            projectId: 556,
            warehouseId: 279,
            referenceId: 747,
            purchaseInvoiceId: 962,
            lines: [baseLine],
        });

        expect(result).toEqual({ skipped: false, inserted: 1, updated: 0, movements: 1 });
        expect(tx._log.some(entry => entry.startsWith("insert:"))).toBe(true);
        expect(tx._log.some(entry => entry.startsWith("update:"))).toBe(false);
    });
});

describe("invoiceRemovalLeavesBareStock", () => {
    it("is unsafe when the last invoice of a materialized PO is removed", () => {
        expect(invoiceRemovalLeavesBareStock(0, true)).toBe(true);
    });

    it("is safe when other invoices remain against the PO", () => {
        expect(invoiceRemovalLeavesBareStock(1, true)).toBe(false);
    });

    it("is safe when the PO never materialized stock", () => {
        expect(invoiceRemovalLeavesBareStock(0, false)).toBe(false);
    });
});
