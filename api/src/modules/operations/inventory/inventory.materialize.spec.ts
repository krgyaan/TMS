import { invoiceRemovalLeavesBareStock, materializeApprovalLines } from "./inventory.materialize";

type FakeTxOptions = {
    selectResults: unknown[][];
    insertedHoItems?: unknown[][];
};

function makeFakeTx({ selectResults, insertedHoItems = [] }: FakeTxOptions) {
    const selects = [...selectResults];
    const inserts = [...insertedHoItems];
    const log: string[] = [];
    const tx = {
        select: () => ({
            from: () => ({
                where: () => Promise.resolve(selects.shift() ?? []),
            }),
        }),
        update: () => ({
            set: (values: unknown) => ({
                where: () => {
                    log.push(`update:${JSON.stringify(values)}`);
                    return Promise.resolve([{ id: 900 }]);
                },
            }),
        }),
        insert: () => ({
            values: (values: unknown) => {
                const isHoItem = values && typeof values === "object" && "warehouse" in (values as object);
                if (!isHoItem) {
                    log.push(`movement:${JSON.stringify(values)}`);
                    return Promise.resolve([]);
                }
                log.push(`insert:${JSON.stringify(values)}`);
                const rows = inserts.shift() ?? [];
                return {
                    returning: async () => rows,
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
    it("merges into an existing ho_item row and records an IN ledger entry", async () => {
        const tx = makeFakeTx({
            selectResults: [
                [], // no approval movements yet
                [{ id: 123 }], // existing ho_item match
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
        expect(tx._log.some(entry => entry.startsWith("update:"))).toBe(true);
        expect(tx._log.some(entry => entry.startsWith("movement:") && entry.includes('"hoItemId":123'))).toBe(true);
        expect(tx._log.some(entry => entry.startsWith("insert:"))).toBe(false);
    });

    it("inserts a new ho_item row when none matches and records an IN ledger entry", async () => {
        const tx = makeFakeTx({
            selectResults: [[], []],
            insertedHoItems: [[{ id: 200 }]],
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
        expect(tx._log.some(entry => entry.startsWith("insert:") && entry.includes('"warehouse":"Project"'))).toBe(true);
        expect(tx._log.some(entry => entry.startsWith("movement:") && entry.includes('"hoItemId":200'))).toBe(true);
    });

    it("skips materialization when approval movements already exist", async () => {
        const tx = makeFakeTx({
            selectResults: [[{ id: 55 }]],
        });

        const result = await materializeApprovalLines(tx as never, {
            docType: "po",
            projectId: 556,
            warehouseId: 279,
            referenceId: 747,
            purchaseInvoiceId: 962,
            lines: [baseLine],
        });

        expect(result).toEqual({ skipped: true, inserted: 0, updated: 0, movements: 0 });
    });
});

describe("invoiceRemovalLeavesBareStock", () => {
    it("blocks removing the last invoice when approval movements exist", () => {
        expect(invoiceRemovalLeavesBareStock(0, true)).toBe(true);
        expect(invoiceRemovalLeavesBareStock(1, true)).toBe(false);
        expect(invoiceRemovalLeavesBareStock(0, false)).toBe(false);
    });
});
