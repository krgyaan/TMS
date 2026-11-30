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
            { date: "20261123", voucherNumber: "VE/26/V581", voucherType: "Journal", guid: "guid-1" },
            { date: "20261123", voucherNumber: "VE/26/V582", voucherType: "Payment", guid: "guid-2" },
        ]);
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
