import { parseSandboxEnv } from "@/config/sandbox.config";
import { assertEInvoiceReady, isValidGstin } from "./einvoice-validator";
import type { EInvoiceInput } from "./einvoice.types";

const config = parseSandboxEnv({
    SANDBOX_ENABLED: "true",
    SANDBOX_TEST_API_KEY: "key_test_example",
    SANDBOX_TEST_API_SECRET: "secret_test_example",
    SANDBOX_EINVOICE_ENABLED: "true",
    SANDBOX_EINVOICE_GSTIN: "29AAACQ3770E1Z0",
    SANDBOX_EINVOICE_USERNAME: "user",
    SANDBOX_EINVOICE_PASSWORD: "pass",
    SANDBOX_EINVOICE_SELLER_LEGAL_NAME: "Acme",
    SANDBOX_EINVOICE_SELLER_ADDRESS1: "5th block",
    SANDBOX_EINVOICE_SELLER_LOCATION: "Bengaluru",
    SANDBOX_EINVOICE_SELLER_PIN: "560091",
});

const validInput: EInvoiceInput = {
    saleInvoiceId: 1,
    invoiceNumber: "VE/T/26-27/0001",
    invoiceDate: "2026-04-01",
    seller: config.einvoice.seller!,
    buyer: {
        gstin: "29AWGPV7107B1Z1",
        legalName: "XYZ",
        tradeName: null,
        address: "7th block",
        location: "Bengaluru",
        pin: "562160",
        stateCode: "29",
        phone: null,
        email: null,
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
        otherCharges: 0,
        roundOff: 0,
        invoiceTotal: 1050,
        invoiceTaxable: 1000,
        invoiceIgst: 0,
        invoiceCgst: 25,
        invoiceSgst: 25,
    },
};

describe("isValidGstin", () => {
    it("accepts a valid GSTIN and rejects malformed values", () => {
        expect(isValidGstin("29AAACQ3770E1Z0")).toBe(true);
        expect(isValidGstin("29AAAGA0049J1DV")).toBe(true);
        expect(isValidGstin("29AAACQ3770E00")).toBe(false);
        expect(isValidGstin(null)).toBe(false);
    });
});

describe("assertEInvoiceReady", () => {
    it("accepts a valid B2B invoice", () => {
        expect(() => assertEInvoiceReady(validInput, config)).not.toThrow();
    });

    it("requires a buyer GSTIN", () => {
        expect(() => assertEInvoiceReady({ ...validInput, buyer: { ...validInput.buyer, gstin: "" } }, config)).toThrow(/Buyer GSTIN/);
    });

    it("rejects invoice dates before 01/04/2025", () => {
        expect(() => assertEInvoiceReady({ ...validInput, invoiceDate: "2025-03-31" }, config)).toThrow(/on or after/);
    });

    it("rejects totals that do not match the items", () => {
        expect(() => assertEInvoiceReady({ ...validInput, totals: { ...validInput.totals, invoiceTaxable: 900 } }, config)).toThrow(/taxable amount/);
    });

    it("rejects HSN codes shorter than four digits", () => {
        expect(() => assertEInvoiceReady({ ...validInput, items: [{ ...validInput.items[0], hsn: "10" }] }, config)).toThrow(/HSN/);
    });

    it("rejects HSN codes that are not 4, 6 or 8 digits", () => {
        expect(() => assertEInvoiceReady({ ...validInput, items: [{ ...validInput.items[0], hsn: "12345" }] }, config)).toThrow(/HSN/);
    });

    it("rejects missing buyer PIN", () => {
        expect(() => assertEInvoiceReady({ ...validInput, buyer: { ...validInput.buyer, pin: "" } }, config)).toThrow(/Buyer PIN/);
    });

    it("rejects legacy long invoice numbers", () => {
        expect(() => assertEInvoiceReady({ ...validInput, invoiceNumber: "SI/ACME/2526/SI0001" }, config)).toThrow(/Invoice number must/);
    });

    it("rejects an invoice number that starts with zero", () => {
        expect(() => assertEInvoiceReady({ ...validInput, invoiceNumber: "0VE/T/2626/001" }, config)).toThrow(/Invoice number must/);
    });

    it("rejects over-long item descriptions", () => {
        expect(() => assertEInvoiceReady({ ...validInput, items: [{ ...validInput.items[0], description: "x".repeat(301) }] }, config)).toThrow(/description must be 3 to 300/);
    });
});
