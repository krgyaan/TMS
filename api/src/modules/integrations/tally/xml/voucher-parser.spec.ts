import { parseVoucherList } from "./response-parser";

const envelope = (body: string): string => `<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY>${body}</BODY></ENVELOPE>`;

describe("parseVoucherList", () => {
    it("extracts voucher number, type, date and GUID", () => {
        const xml = envelope(`
            <DATA><COLLECTION>
                <VOUCHER>
                    <DATE>20261123</DATE>
                    <VOUCHERNUMBER>VE/26/V581</VOUCHERNUMBER>
                    <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>
                    <GUID>guid-1</GUID>
                </VOUCHER>
                <VOUCHER>
                    <DATE>20261123</DATE>
                    <VOUCHERNUMBER>VE/26/V582</VOUCHERNUMBER>
                    <VOUCHERTYPENAME>Payment</VOUCHERTYPENAME>
                    <GUID>guid-2</GUID>
                </VOUCHER>
            </COLLECTION></DATA>
        `);

        expect(parseVoucherList(xml)).toEqual([
            { date: "20261123", voucherNumber: "VE/26/V581", voucherType: "Journal", guid: "guid-1", optional: false, reference: null, narration: null },
            { date: "20261123", voucherNumber: "VE/26/V582", voucherType: "Payment", guid: "guid-2", optional: false, reference: null, narration: null },
        ]);
    });

    it("reads the reference number and narration", () => {
        const xml = envelope(
            "<DATA><COLLECTION><VOUCHER><VOUCHERNUMBER>1</VOUCHERNUMBER><REFERENCE>VE/26/V581</REFERENCE><NARRATION>Being imprest booked from 23-11-2026 to 29-11-2026</NARRATION></VOUCHER></COLLECTION></DATA>"
        );

        expect(parseVoucherList(xml)[0].reference).toBe("VE/26/V581");
        expect(parseVoucherList(xml)[0].narration).toBe("Being imprest booked from 23-11-2026 to 29-11-2026");
    });

    it("reads the optional flag", () => {
        const xml = envelope("<DATA><COLLECTION><VOUCHER><VOUCHERNUMBER>VE/26/V581</VOUCHERNUMBER><ISOPTIONAL>Yes</ISOPTIONAL></VOUCHER></COLLECTION></DATA>");

        expect(parseVoucherList(xml)[0].optional).toBe(true);
    });

    it("returns an empty list when no vouchers are present", () => {
        expect(parseVoucherList(envelope("<DATA><COLLECTION /></DATA>"))).toEqual([]);
    });

    it("skips nodes without a voucher number or GUID", () => {
        const xml = envelope("<DATA><COLLECTION><VOUCHER><DATE>20261123</DATE></VOUCHER></COLLECTION></DATA>");

        expect(parseVoucherList(xml)).toEqual([]);
    });

    it("rejects a non-ENVELOPE response", () => {
        expect(() => parseVoucherList("<RESPONSE>TallyPrime Server is Running</RESPONSE>")).toThrow(/ENVELOPE/);
    });
});
