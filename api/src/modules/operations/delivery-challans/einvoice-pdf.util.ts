import QRCode from "qrcode";

/**
 * Renders the NIC signed QR payload (JWT string) into a PNG base64 string
 * suitable for the delivery-challan Handlebars templates.
 */
export async function generateEInvoiceQrBase64(signedQr: string): Promise<string> {
    if (!signedQr.trim()) {
        throw new Error("Signed QR code is empty");
    }

    const buffer = await QRCode.toBuffer(signedQr, {
        errorCorrectionLevel: "M",
        margin: 1,
        width: 256,
    });

    return buffer.toString("base64");
}
