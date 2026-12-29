import { resolveDeliveryChallanItems } from "./delivery-challan.service";

const item = {
    lineItemSrNo: 0,
    purchaseOrderProductId: 10,
    qty: 1,
    rate: 100,
    gstRate: 18,
    itemDescription: "Battery",
    hsnSac: "111111",
};

describe("resolveDeliveryChallanItems HSN precedence", () => {
    it("prefers the Item Master HSN over the PO snapshot and client value", () => {
        const products = new Map([[10, { rate: 80, unit: "NOS", hsnSac: "222222", masterHsnSac: "85076000" }]]);
        const [resolved] = resolveDeliveryChallanItems([item], new Map(), products);

        expect(resolved.hsnSac).toBe("85076000");
    });

    it("falls back to the client/PO HSN when the Item Master has none", () => {
        const products = new Map([[10, { rate: 80, unit: "NOS", hsnSac: "222222", masterHsnSac: null }]]);
        const [clientFallback] = resolveDeliveryChallanItems([item], new Map(), products);
        expect(clientFallback.hsnSac).toBe("111111");

        const [poFallback] = resolveDeliveryChallanItems([{ ...item, hsnSac: null }], new Map(), products);
        expect(poFallback.hsnSac).toBe("222222");
    });

    it("uses the Item Master HSN for BOQ-based invoices", () => {
        const boq = new Map([[0, { itemDescription: "BOQ Battery", quantity: 1, rate: 100, gstRate: 18 }]]);
        const products = new Map([[10, { rate: 80, unit: "NOS", hsnSac: "222222", masterHsnSac: "85076000" }]]);
        const [resolved] = resolveDeliveryChallanItems([item], boq, products);

        expect(resolved.hsnSac).toBe("85076000");
    });

    it("falls back to the BOQ HSN when PO and client HSN values are absent", () => {
        const boq = new Map([[0, { itemDescription: "BOQ Battery", quantity: 1, rate: 100, gstRate: 18, hsnSac: "85072000" }]]);
        const products = new Map([[10, { rate: 80, unit: "NOS", hsnSac: null, masterHsnSac: null }]]);
        const [resolved] = resolveDeliveryChallanItems([{ ...item, hsnSac: null }], boq, products);

        expect(resolved.hsnSac).toBe("85072000");
    });
});
