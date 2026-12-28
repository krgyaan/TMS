import { generateEInvoiceQrBase64 } from "./einvoice-pdf.util";

describe("generateEInvoiceQrBase64", () => {
    it("renders a PNG base64 QR code from the signed QR payload", async () => {
        const base64 = await generateEInvoiceQrBase64("signed-qr-jwt.example.payload.signature");
        const bytes = Buffer.from(base64, "base64");

        expect(base64.length).toBeGreaterThan(100);
        expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    });

    it("rejects an empty payload", async () => {
        await expect(generateEInvoiceQrBase64("   ")).rejects.toThrow(/empty/);
    });
});
