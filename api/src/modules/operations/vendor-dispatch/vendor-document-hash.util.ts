import { createHash } from "crypto";

/** Content hash used by PDF generation to detect real document changes. */
export function computePurchaseOrderContentHash(po: any, products: any[], extraCharges: any[] = []): string {
    const fields = {
        poDate: po.poDate,
        poNumber: po.poNumber,
        projectName: po.projectName,
        sellerName: po.sellerName,
        sellerAddress: po.sellerAddress,
        sellerGstNo: po.sellerGstNo,
        sellerPanNo: po.sellerPanNo,
        sellerMsmeNo: po.sellerMsmeNo,
        sellerCinNo: po.sellerCinNo,
        shipToName: po.shipToName,
        shippingAddress: po.shippingAddress,
        shipToGst: po.shipToGst,
        shipToPan: po.shipToPan,
        contactPersonName: po.contactPersonName,
        contactPersonPhone: po.contactPersonPhone,
        contactPersonEmail: po.contactPersonEmail,
        vendorContactPersonName: po.vendorContactPersonName,
        vendorContactPersonPhone: po.vendorContactPersonPhone,
        vendorContactPersonEmail: po.vendorContactPersonEmail,
        quotationNo: po.quotationNo,
        quotationDate: po.quotationDate,
        termsAndConditions: po.termsAndConditions,
        team: po.team,
        certRecipient: po.certRecipient,
        certRecipients: po.certRecipients,
        remarks: po.remarks,
        products: (products || []).map((p: any) => ({
            description: p.description,
            itemCode: p.itemCode,
            qty: p.qty,
            unit: p.unit,
            rate: p.rate,
            gstRate: p.gstRate,
        })),
        extraCharges: (extraCharges || []).map((c: any) => ({
            label: c.label,
            gstRate: c.gstRate,
            taxableAmount: c.taxableAmount,
            gstAmount: c.gstAmount,
            totalAmount: c.totalAmount,
        })),
    };
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

/** Content hash used by PDF generation to detect real document changes. */
export function computeVendorWorkOrderContentHash(wo: any, products: any[], extraCharges: any[] = []): string {
    const fields = {
        woDate: wo.woDate,
        woNumber: wo.woNumber,
        projectName: wo.projectName,
        sellerName: wo.sellerName,
        sellerAddress: wo.sellerAddress,
        sellerGstNo: wo.sellerGstNo,
        sellerPanNo: wo.sellerPanNo,
        sellerMsmeNo: wo.sellerMsmeNo,
        sellerCinNo: wo.sellerCinNo,
        shipToName: wo.shipToName,
        shippingAddress: wo.shippingAddress,
        shipToGst: wo.shipToGst,
        shipToPan: wo.shipToPan,
        contactPersonName: wo.contactPersonName,
        contactPersonPhone: wo.contactPersonPhone,
        contactPersonEmail: wo.contactPersonEmail,
        vendorContactPersonName: wo.vendorContactPersonName,
        vendorContactPersonPhone: wo.vendorContactPersonPhone,
        vendorContactPersonEmail: wo.vendorContactPersonEmail,
        termsAndConditions: wo.termsAndConditions,
        team: wo.team,
        certRecipient: wo.certRecipient,
        certRecipients: wo.certRecipients,
        remarks: wo.remarks,
        products: (products || []).map((p: any) => ({
            description: p.description,
            qty: p.qty,
            rate: p.rate,
            gstRate: p.gstRate,
        })),
        extraCharges: (extraCharges || []).map((c: any) => ({
            label: c.label,
            gstRate: c.gstRate,
            taxableAmount: c.taxableAmount,
            gstAmount: c.gstAmount,
            totalAmount: c.totalAmount,
        })),
    };
    return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}
