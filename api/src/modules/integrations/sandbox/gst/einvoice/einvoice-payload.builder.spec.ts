import { buildEInvoicePayload, normalizeUqc, toNicDate } from "./einvoice-payload.builder";
import type { EInvoiceInput } from "./einvoice.types";

const input: EInvoiceInput = {
    saleInvoiceId: 1,
    invoiceNumber: "SI/ACME/2526/SI0001",
    invoiceDate: "2026-04-01",
    seller: {
        gstin: "29AAACQ3770E1Z0",
        legalName: "Acme Industries Private Limited",
        tradeName: "Acme",
        address1: "5th block",
        address2: null,
        location: "Bengaluru",
        pin: "560091",
        stateCode: "29",
    },
    buyer: {
        gstin: "29AWGPV7107B1Z1",
        legalName: "XYZ company pvt ltd",
        tradeName: "XYZ",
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
        otherCharges: 10,
        roundOff: -0.5,
        invoiceTotal: 1007,
        invoiceTaxable: 950,
        invoiceIgst: 0,
        invoiceCgst: 23.75,
        invoiceSgst: 23.75,
    },
};

describe("buildEInvoicePayload", () => {
    it("builds a NIC 1.1 B2B payload", () => {
        const payload = buildEInvoicePayload(input);

        expect(payload.Version).toBe("1.1");
        expect(payload.TranDtls).toEqual({ TaxSch: "GST", SupTyp: "B2B", RegRev: "N", IgstOnIntra: "N" });
        expect(payload.DocDtls).toEqual({ Typ: "INV", No: "SI/ACME/2526/SI0001", Dt: "01/04/2026" });
        expect(payload.SellerDtls.Gstin).toBe("29AAACQ3770E1Z0");
        expect(payload.BuyerDtls.Pos).toBe("29");
        expect(payload.ItemList[0]).toMatchObject({ SlNo: "1", HsnCd: "1006", Unit: "KGS", IsServc: "N", AssAmt: 950 });
        expect(payload.ValDtls).toMatchObject({ AssVal: 950, CgstVal: 23.75, SgstVal: 23.75, IgstVal: 0, OthChrg: 10, RndOffAmt: -0.5 });
        expect(payload.ValDtls.TotInvVal).toBe(1007);
    });
});

describe("toNicDate", () => {
    it("converts ISO to DD/MM/YYYY", () => {
        expect(toNicDate("2026-12-13")).toBe("13/12/2026");
    });

    it("rejects invalid dates", () => {
        expect(() => toNicDate("13/12/2026")).toThrow(/Invalid ISO date/);
    });
});

describe("normalizeUqc", () => {
    it("maps common units and falls back to NOS", () => {
        expect(normalizeUqc("kgs")).toBe("KGS");
        expect(normalizeUqc("Boxes")).toBe("BOX");
        expect(normalizeUqc("unknown-unit")).toBe("NOS");
        expect(normalizeUqc(null)).toBe("NOS");
    });
});
