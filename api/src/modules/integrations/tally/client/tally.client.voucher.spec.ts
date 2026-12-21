import type { TallyConfig } from "../../../../config/tally.config";
import type { TallyHttpRequest, TallyHttpResponse, TallyRequester } from "../transport/tally-http.transport";
import { TallyClient } from "./tally.client";

const baseConfig: TallyConfig = {
    enabled: true,
    baseUrl: "https://tally.example.com:25989",
    authToken: "secret-token-value",
    company: "VEPL 2025-26",
    caCertificate: null,
    connectTimeoutMs: 1000,
    httpTimeoutMs: 2000,
    rateLimitRps: 2,
    maxConcurrency: 1,
    maxRetries: 3,
    retryBaseDelayMs: 500,
    voucherOptional: true,
    voucherQueueEnabled: false,
};

const envelope = (body: string, status = "1"): string => `<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>${status}</STATUS></HEADER><BODY>${body}</BODY></ENVELOPE>`;

const importResponse = (options: { created?: number; errors?: number; exceptions?: number; voucherNumber?: string; lineError?: string } = {}): TallyHttpResponse => ({
    statusCode: 200,
    headers: { "content-type": "text/xml" },
    body: envelope(
        `<DATA><IMPORTRESULT><CREATED>${options.created ?? 1}</CREATED><ALTERED>0</ALTERED><IGNORED>0</IGNORED><ERRORS>${
            options.errors ?? 0
        }</ERRORS><CANCELLED>0</CANCELLED><EXCEPTIONS>${options.exceptions ?? 0}</EXCEPTIONS><VCHNUMBER>${
            options.voucherNumber ?? ""
        }</VCHNUMBER></IMPORTRESULT></DATA>${options.lineError ? `<LINEERROR>${options.lineError}</LINEERROR>` : ""}`
    ),
});

const lookupResponse = (vouchers: Array<{ number: string; type: string; guid: string; optional?: boolean; reference?: string; narration?: string }>): TallyHttpResponse => ({
    statusCode: 200,
    headers: { "content-type": "text/xml" },
    body: envelope(
        `<DATA><COLLECTION>${vouchers
            .map(
                voucher =>
                    `<VOUCHER><DATE>20261123</DATE><VOUCHERNUMBER>${voucher.number}</VOUCHERNUMBER><VOUCHERTYPENAME>${voucher.type}</VOUCHERTYPENAME><GUID>${voucher.guid}</GUID><ISOPTIONAL>${
                        voucher.optional ? "Yes" : "No"
                    }</ISOPTIONAL><REFERENCE>${voucher.reference ?? ""}</REFERENCE><NARRATION>${voucher.narration ?? ""}</NARRATION></VOUCHER>`
            )
            .join("")}</COLLECTION></DATA>`
    ),
});

function buildClient(responses: TallyHttpResponse[]) {
    const calls: TallyHttpRequest[] = [];
    const queue = [...responses];
    const requester: TallyRequester = request => {
        calls.push(request);
        const next = queue.shift();

        if (!next) {
            return Promise.reject(new Error("No fake response queued"));
        }

        return Promise.resolve(next);
    };

    return { client: new TallyClient(baseConfig, requester, { info: () => {}, warn: () => {}, error: () => {} }), calls };
}

describe("TallyClient vouchers", () => {
    it("posts voucher messages through the DESC/DATA import envelope", async () => {
        const { client, calls } = buildClient([importResponse({ created: 1, voucherNumber: "VE/26/V581" })]);

        await expect(client.postVouchers(["<VOUCHER />"])).resolves.toMatchObject({ created: 1, errors: 0, voucherNumber: "VE/26/V581" });
        expect(calls).toHaveLength(1);
        expect(calls[0].body).toContain("<ID>Vouchers</ID>");
        expect(calls[0].body).toContain("<DESC>");
        expect(calls[0].body).toContain("<DATA>");
        expect(calls[0].body).not.toContain("<IMPORTDATA>");
        expect(calls[0].body).toContain("<VOUCHER />");
        expect(calls[0].body).toContain("<SVCURRENTCOMPANY>VEPL 2025-26</SVCURRENTCOMPANY>");
    });

    it("treats an already-exists line error as success", async () => {
        const { client } = buildClient([importResponse({ created: 0, errors: 1, lineError: "Voucher already exists" })]);

        await expect(client.postVouchers(["<VOUCHER />"])).resolves.toMatchObject({ errors: 1, alreadyExists: true });
    });

    it("rejects an import that reports exceptions", async () => {
        const { client } = buildClient([importResponse({ created: 0, exceptions: 1 })]);

        await expect(client.postVouchers(["<VOUCHER />"])).rejects.toThrow(/exception/);
    });

    it("finds a voucher by reference and type for a single day", async () => {
        const { client, calls } = buildClient([
            lookupResponse([
                {
                    number: "1",
                    type: "Journal",
                    guid: "guid-1",
                    reference: "VE/26/V581",
                    narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
                },
            ]),
        ]);

        await expect(client.findVoucher({ reference: "ve/26/v581", voucherNumber: "1", date: "20261123", voucherType: "journal" })).resolves.toEqual({
            date: "20261123",
            voucherNumber: "1",
            voucherType: "Journal",
            guid: "guid-1",
            optional: false,
            reference: "VE/26/V581",
            narration: "Being imprest booked from 23-11-2026 to 29-11-2026",
        });
        expect(calls[0].body).toContain("<SVFROMDATE>20261123</SVFROMDATE>");
        expect(calls[0].body).toContain("<SVTODATE>20261123</SVTODATE>");
        expect(calls[0].body).toContain("<TYPE>Voucher</TYPE>");
        expect(calls[0].body).toContain("<FILTER>TMSVoucherFilter</FILTER>");
        expect(calls[0].body).toContain("$Reference");
        expect(calls[0].body).toContain("<NATIVEMETHOD>REFERENCE</NATIVEMETHOD>");
    });

    it("falls back to the voucher number for legacy rows", async () => {
        const { client, calls } = buildClient([
            lookupResponse([{ number: "AUTO-1", type: "Journal", guid: "guid-0", reference: "OTHER" }]),
            lookupResponse([{ number: "VCH-1", type: "Journal", guid: "guid-1" }]),
        ]);

        await expect(client.findVoucher({ reference: "TMS-1", voucherNumber: "VCH-1", date: "20261123" })).resolves.toEqual({
            date: "20261123",
            voucherNumber: "VCH-1",
            voucherType: "Journal",
            guid: "guid-1",
            optional: false,
            reference: null,
            narration: null,
        });
        expect(calls[0].body).toContain("$Reference");
        expect(calls[1].body).toContain("$VoucherNumber");
    });

    it("rejects a voucher-number match whose reference names another voucher", async () => {
        const { client } = buildClient([
            lookupResponse([]),
            // Same number, but its reference belongs to a different TMS voucher.
            lookupResponse([{ number: "VCH-1", type: "Journal", guid: "guid-other", reference: "OTHER" }]),
        ]);

        await expect(client.findVoucher({ reference: "TMS-1", voucherNumber: "VCH-1", date: "20261123" })).resolves.toBeNull();
    });

    it("falls back to the start-of-week date for legacy vouchers", async () => {
        const { client, calls } = buildClient([lookupResponse([]), lookupResponse([{ number: "1", type: "Journal", guid: "guid-1", reference: "VE/26/V581" }])]);

        const record = await client.findVoucher({ reference: "VE/26/V581", date: "20261129", fallbackDate: "20261123" });

        expect(record?.reference).toBe("VE/26/V581");
        expect(calls).toHaveLength(2);
        expect(calls[0].body).toContain("<SVFROMDATE>20261129</SVFROMDATE>");
        expect(calls[1].body).toContain("<SVFROMDATE>20261123</SVFROMDATE>");
    });

    it("reports optional vouchers", async () => {
        const { client } = buildClient([lookupResponse([{ number: "1", type: "Journal", guid: "guid-1", optional: true, reference: "VE/26/V581" }])]);

        const record = await client.findVoucher({ reference: "VE/26/V581", date: "20261123" });

        expect(record?.optional).toBe(true);
    });

    it("prefers the optional record when duplicates share a reference", async () => {
        const { client } = buildClient([
            lookupResponse([
                { number: "", type: "Journal", guid: "guid-regular", reference: "VE/26/V530", narration: "Being imprest booked from 09-11 to 15-11" },
                { number: "", type: "Journal", guid: "guid-optional", reference: "VE/26/V530", optional: true },
            ]),
        ]);

        const record = await client.findVoucher({ reference: "VE/26/V530", date: "20261115", preferOptional: true });

        expect(record?.guid).toBe("guid-optional");
        expect(record?.optional).toBe(true);
    });

    it("returns null when the voucher is not in the day's list", async () => {
        const { client } = buildClient([lookupResponse([{ number: "VE/26/OTHER", type: "Journal", guid: "guid-9", reference: "OTHER" }])]);

        await expect(client.findVoucher({ reference: "VE/26/V581", date: "20261123" })).resolves.toBeNull();
    });

    it("returns null when the type differs", async () => {
        const { client } = buildClient([lookupResponse([{ number: "1", type: "Payment", guid: "guid-1", reference: "VE/26/V581" }])]);

        await expect(client.findVoucher({ reference: "VE/26/V581", date: "20261123", voucherType: "Journal" })).resolves.toBeNull();
    });
});
