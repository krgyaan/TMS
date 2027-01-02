import { parseSandboxEnv } from "@/config/sandbox.config";
import { SandboxValidationError } from "../../errors/sandbox.errors";
import { assertEwayBillReady } from "./ewaybill-validator";
import type { EwayBillInput } from "./ewaybill.types";

const config = parseSandboxEnv({
    SANDBOX_ENABLED: "true",
    SANDBOX_TEST_API_KEY: "key_test_example",
    SANDBOX_TEST_API_SECRET: "secret_test_example",
    SANDBOX_EWAYBILL_ENABLED: "true",
    SANDBOX_EWAYBILL_GSTIN: "29AAACQ3770E1ZF",
    SANDBOX_EWAYBILL_USERNAME: "eway-user",
    SANDBOX_EWAYBILL_PASSWORD: "eway-password",
    SANDBOX_EWAYBILL_SELLER_LEGAL_NAME: "Acme Private Limited",
    SANDBOX_EWAYBILL_SELLER_ADDRESS1: "5th block",
    SANDBOX_EWAYBILL_SELLER_LOCATION: "Bengaluru",
    SANDBOX_EWAYBILL_SELLER_PIN: "560091",
    SANDBOX_EWAYBILL_THRESHOLD: "50000",
});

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
            discountAmount: 0,
            taxableAmount: 1000,
            gstRate: 5,
            igstAmount: 0,
            cgstAmount: 25,
            sgstAmount: 25,
            totalAmount: 1050,
        },
    ],
    totals: {
        taxableAmount: 1000,
        igstAmount: 0,
        cgstAmount: 25,
        sgstAmount: 25,
        cessAmount: 0,
        otherCharges: 0,
        roundOff: 0,
        invoiceTotal: 1050,
    },
    transport: {
        mode: "1",
        vehicleNumber: "KA01AB1234",
        vehicleType: "R",
        transporterGstin: null,
        transporterName: null,
        distanceKm: 120,
        lrNumber: null,
        lrDate: null,
    },
    supplyType: "O",
    subSupplyType: "1",
    transactionType: "1",
};

describe("assertEwayBillReady", () => {
    it("rejects below-threshold consignments unless override is confirmed", () => {
        expect(() => assertEwayBillReady(input, config)).toThrow(SandboxValidationError);
        expect(() => assertEwayBillReady({ ...input, overrideThreshold: true }, config)).not.toThrow();
    });

    it("accepts above-threshold consignments without override", () => {
        const item = {
            ...input.items[0],
            taxableAmount: 60000,
            cgstAmount: 1500,
            sgstAmount: 1500,
            totalAmount: 63000,
        };
        const aboveThreshold: EwayBillInput = {
            ...input,
            items: [item],
            totals: { ...input.totals, taxableAmount: 60000, cgstAmount: 1500, sgstAmount: 1500, invoiceTotal: 63000 },
        };

        expect(() => assertEwayBillReady(aboveThreshold, config)).not.toThrow();
    });

    it("requires vehicle number and distance for road transport", () => {
        const invalid: EwayBillInput = {
            ...input,
            overrideThreshold: true,
            transport: { ...input.transport, vehicleNumber: null, distanceKm: null },
        };

        expect(() => assertEwayBillReady(invalid, config)).toThrow(/Vehicle number is required/);
    });

    it("validates the delivery challan number format for CHL documents", () => {
        const invalid: EwayBillInput = {
            ...input,
            overrideThreshold: true,
            docType: "CHL",
            docNumber: "VE/DC/26-27/0001",
        };

        expect(() => assertEwayBillReady(invalid, config)).not.toThrow();
        expect(() => assertEwayBillReady({ ...input, overrideThreshold: true, docType: "CHL", docNumber: "BAD-NUMBER" }, config)).toThrow(/Delivery challan number/);
    });
});
