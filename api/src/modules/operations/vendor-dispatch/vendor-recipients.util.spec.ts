/// <reference types="jest" />
import { BadRequestException } from "@nestjs/common";

import {
    clearAccountAdditions,
    emptyRecipientStore,
    mergeAccountEmails,
    mergeAccountNumbers,
    normalizeVendorAdditions,
    readRecipientStore,
    recipientEmails,
    recipientNumbers,
} from "./vendor-recipients.util";

describe("vendor-recipients.util", () => {
    it("reads the legacy flat array as the Team Leader group", () => {
        expect(readRecipientStore(["a@x.com", 3, "", "b@x.com"])).toEqual({
            tl: ["a@x.com", "b@x.com"],
            accounts: [],
        });
    });

    it("reads the grouped object and ignores malformed groups", () => {
        expect(readRecipientStore({ tl: ["a@x.com"], accounts: ["b@x.com"] })).toEqual({
            tl: ["a@x.com"],
            accounts: ["b@x.com"],
        });
        expect(readRecipientStore({ tl: "nope", accounts: ["b@x.com"] })).toEqual({
            tl: [],
            accounts: ["b@x.com"],
        });
        expect(readRecipientStore(null)).toEqual({ tl: [], accounts: [] });
    });

    it("returns a fresh empty store each time", () => {
        const first = emptyRecipientStore();
        first.tl.push("x@x.com");
        expect(emptyRecipientStore()).toEqual({ tl: [], accounts: [] });
    });

    it("flattens both groups with case-insensitive email de-duplication", () => {
        const store = { tl: ["A@x.com"], accounts: ["a@x.com", "b@x.com"] };
        expect(recipientEmails(store)).toEqual(["a@x.com", "b@x.com"]);
        expect(recipientNumbers({ tl: ["91"], accounts: ["91", "92"] })).toEqual(["91", "92"]);
    });

    it("adds Accounts emails without duplicating the Team Leader or itself", () => {
        const store = { tl: ["tl@x.com"], accounts: ["old@x.com"] };
        expect(mergeAccountEmails(store, ["NEW@x.com", "old@x.com", "TL@x.com"])).toEqual({
            tl: ["tl@x.com"],
            accounts: ["old@x.com", "new@x.com"],
        });
    });

    it("adds Accounts numbers without duplicating the Team Leader or itself", () => {
        const store = { tl: ["919000000001"], accounts: [] };
        expect(mergeAccountNumbers(store, ["919000000002", "919000000002", "919000000001"])).toEqual({
            tl: ["919000000001"],
            accounts: ["919000000002"],
        });
    });

    it("clears only the Accounts group", () => {
        expect(clearAccountAdditions({ tl: ["tl@x.com"], accounts: ["a@x.com"] })).toEqual({
            tl: ["tl@x.com"],
            accounts: [],
        });
    });

    it("validates the Stage 2 additions payload", () => {
        expect(normalizeVendorAdditions(undefined)).toEqual({ emails: [], numbers: [] });
        expect(
            normalizeVendorAdditions({ emails: ["V@X.com"], numbers: ["9876543210"] }),
        ).toEqual({ emails: ["v@x.com"], numbers: ["919876543210"] });
        expect(() => normalizeVendorAdditions({ emails: ["nope"] })).toThrow(BadRequestException);
        expect(() => normalizeVendorAdditions({ numbers: ["123"] })).toThrow(BadRequestException);
    });
});
