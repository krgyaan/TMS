// Run with: npm run test:unit
//
// BOQ-based sale invoice rows must be priced from the mapped quantity at the
// BOQ rate, so partial mapping bills only the mapped quantity.
import { test } from "node:test";
import assert from "node:assert/strict";

import { calculateSaleInvoice } from "../src/modules/operations/sale-invoices/helpers/saleInvoice.calculations.ts";

const boqRows = [
    {
        id: 1,
        woDetailId: 1,
        srNo: 7,
        itemDescription: "BOQ line",
        quantity: "10",
        rate: "100",
        amount: "1000",
        gstRate: "18",
    },
];

test("bills a partially mapped BOQ line from the mapped quantity", () => {
    const { rowCalcs, lines, totals } = calculateSaleInvoice(
        [{ lineItemSrNo: 7, qty: 4, rate: 100, gstRate: 18, discountPercent: 10 }],
        boqRows,
    );

    assert.deepEqual(rowCalcs.get(0), {
        qty: 4,
        gross: 400,
        discount: 40,
        taxable: 360,
        gst: 64.8,
        total: 424.8,
    });
    assert.equal(lines.get(7)?.gross, 400);
    assert.equal(lines.get(7)?.quantity, 10);
    assert.equal(totals.gross, 400);
    assert.equal(totals.subtotal, 360);
    assert.equal(totals.totalGst, 64.8);
    assert.equal(totals.total, 424.8);
});

test("sums multiple mapped rows of one BOQ line", () => {
    const { rowCalcs, totals } = calculateSaleInvoice(
        [
            { lineItemSrNo: 7, qty: 4, rate: 100, gstRate: 18, discountPercent: 0 },
            { lineItemSrNo: 7, qty: 3, rate: 100, gstRate: 18, discountPercent: 0 },
        ],
        boqRows,
    );

    assert.equal(rowCalcs.get(0)?.gross, 400);
    assert.equal(rowCalcs.get(1)?.gross, 300);
    assert.equal(totals.gross, 700);
    assert.equal(totals.totalGst, 126);
    assert.equal(totals.total, 826);
});

test("line-level figures used by the BOQ tables follow the mapped quantity", () => {
    const { lines } = calculateSaleInvoice(
        [{ lineItemSrNo: 7, qty: 4, rate: 100, gstRate: 18, discountPercent: 0 }],
        boqRows,
    );

    const line = lines.get(7);
    assert.equal(line?.quantity, 10);
    assert.equal(line?.qty, 4);
    assert.equal(line?.rate, 100);
    assert.equal(line?.gross, 400);
    assert.equal(line?.gst, 72);
    assert.equal(line?.total, 472);
    assert.notEqual(line?.total, 1180);
});
