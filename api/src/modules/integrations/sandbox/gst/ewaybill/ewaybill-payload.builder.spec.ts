import { buildEwayBillPayload } from "./ewaybill-payload.builder";
import type { EwayBillInput } from "./ewaybill.types";

const input: EwayBillInput = {
    sourceType: "sale_invoice",
    sourceId: 1,
    projectId: 7,
    docType: "INV",
    docNumber: "VE/T/26-27/0001",
    docDate: "2026-04-01",
    seller: {
        gstin: "29AAACQ3770E1ZF",
        name: "Acme Industries Private Limited",
        address: "5th block",
        location: "Bengaluru",
        pin: "560091",
        stateCode: "29",
        phone: null,
        email: null,
    },
    buyer: {
        gstin: "29AWGPV7107B1ZF",
        name: "XYZ company pvt ltd",
        address: "7th block, Bengaluru",
        location: "Bengaluru",
        pin: "562160",
        stateCode: "29",
        phone: "9000000000",
        email: "xyz@example.com",
    },
    items: [
        {
            slNo: 1,
            description: "Rice",
            hsn: "1006",
            isService: false,
            quantity: 10,
            unit: "KGS",
            unitPrice: 100,
            grossAmount: 1000,
            discountAmount: 50,
            taxableAmount: 950,
            gstRate: 5,
            igstAmount: 0,
            cgstAmount: 23.75,
            sgstAmount: 23.75,
            totalAmount: 997.5,
        },
    ],
    totals: {
        taxableAmount: 950,
        igstAmount: 0,
        cgstAmount: 23.75,
        sgstAmount: 23.75,
        cessAmount: 0,
        otherCharges: 10,
        roundOff: -0.5,
        invoiceTotal: 1007,
    },
    transport: {
        mode: "1",
        vehicleNumber: "ka 01 ab 1234",
        vehicleType: "R",
        transporterGstin: "29AAACQ3770E1ZF",
        transporterName: "Fast Movers",
        distanceKm: 120,
        lrNumber: "LR-1",
        lrDate: "2026-04-01",
    },
    supplyType: "O",
    subSupplyType: "1",
    transactionType: "1",
};

describe("buildEwayBillPayload", () => {
    it("builds a road-transport E-Way Bill payload with NIC date and intra-state tax split", () => {
        const payload = buildEwayBillPayload(input);

        expect(payload).toMatchObject({
            supplyType: "O",
            subSupplyType: "1",
            docType: "INV",
            docNo: "VE/T/26-27/0001",
            docDate: "01/04/2026",
            fromGstin: "29AAACQ3770E1ZF",
            toGstin: "29AWGPV7107B1ZF",
            transMode: "1",
            transDistance: 120,
            vehicleNo: "KA01AB1234",
            vehicleType: "R",
            transDocNo: "LR-1",
            transDocDate: "01/04/2026",
            transactionType: "1",
        });
        expect(payload.totalValue).toBe(950);
        expect(payload.cgstValue).toBe(23.75);
        expect(payload.sgstValue).toBe(23.75);
        expect(payload.igstValue).toBe(0);
        expect(payload.totInvValue).toBe(1007);
        expect(payload.itemList[0]).toMatchObject({
            itemNo: 1,
            hsnCode: "1006",
            qtyUnit: "KGS",
            cgstRate: 2.5,
            sgstRate: 2.5,
            igstRate: 0,
            taxableAmount: 950,
        });
    });

    it("uses IGST rates for inter-state movements", () => {
        const payload = buildEwayBillPayload({
            ...input,
            buyer: { ...input.buyer, gstin: "27AWGPV7107B1ZJ", stateCode: "27" },
        });

        expect(payload.cgstValue).toBe(0);
        expect(payload.sgstValue).toBe(0);
        expect(payload.igstValue).toBe(47.5);
        expect(payload.itemList[0]).toMatchObject({ cgstRate: 0, sgstRate: 0, igstRate: 5 });
    });
});
