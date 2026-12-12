/// <reference types="jest" />
import { BadRequestException } from "@nestjs/common";

import {
    normalizeVendorEmails,
    normalizeVendorNumber,
    normalizeVendorNumbers,
    parseVendorDocType,
    parseVendorSendInput,
} from "./vendor-contacts.util";

describe("vendor-contacts.util", () => {
    it("accepts only po and vwo document types", () => {
        expect(parseVendorDocType("po")).toBe("po");
        expect(parseVendorDocType("vwo")).toBe("vwo");
        expect(() => parseVendorDocType("invoice")).toThrow(BadRequestException);
    });

    it("normalizes emails, removes duplicates and rejects invalid addresses", () => {
        expect(normalizeVendorEmails(["  Vendor@Example.COM ", "vendor@example.com", ""])).toEqual(["vendor@example.com"]);
        expect(() => normalizeVendorEmails(["not-an-email"])).toThrow(BadRequestException);
        expect(normalizeVendorEmails("vendor@example.com")).toEqual([]);
    });

    it("prefixes Indian mobiles with 91 and keeps other country codes", () => {
        expect(normalizeVendorNumber("98765 43210")).toBe("919876543210");
        expect(normalizeVendorNumber("+91 98765 43210")).toBe("919876543210");
        expect(normalizeVendorNumber("+1 415 555 0100")).toBe("14155550100");
        expect(normalizeVendorNumber("12345")).toBeNull();
    });

    it("normalizes numbers, removes duplicates and rejects invalid numbers", () => {
        expect(normalizeVendorNumbers(["9876543210", "919876543210", ""])).toEqual(["919876543210"]);
        expect(() => normalizeVendorNumbers(["12345"])).toThrow(BadRequestException);
    });

    it("saves no recipients unless the TL chose to send", () => {
        expect(parseVendorSendInput(undefined)).toEqual({ emails: [], numbers: [] });
        expect(parseVendorSendInput({ sendCopy: false, emails: ["v@x.com"], numbers: ["9876543210"] })).toEqual({
            emails: [],
            numbers: [],
        });
    });

    it("saves the selected recipients when the TL chose to send", () => {
        expect(
            parseVendorSendInput({
                sendCopy: true,
                emails: ["V@X.com", "v@x.com"],
                numbers: ["9876543210"],
            }),
        ).toEqual({ emails: ["v@x.com"], numbers: ["919876543210"] });
    });

    it("rejects a Yes with no contacts", () => {
        expect(() => parseVendorSendInput({ sendCopy: true, emails: [], numbers: [] })).toThrow(BadRequestException);
    });
});
