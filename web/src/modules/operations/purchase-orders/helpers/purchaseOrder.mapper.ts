import type { CreatePurchaseOrderDTO, UpdatePurchaseOrderDTO } from "./purchaseOrder.types";
import type { PurchaseOrderFormValues } from "./purchaseOrder.schema";

export function formatDateForInput(date: Date | string): string {
    const d = typeof date === "string" ? new Date(date) : date;
    return d.toISOString().split("T")[0];
}

// Item Master units ("Nos.", "Sq. Mtr.", "Litre") mapped to the short uppercase
// units the PO API stores. Unknown units pass through uppercased.
const PO_UNIT_ALIASES: Record<string, string> = {
    "NOS.": "NOS",
    "NO.": "NOS",
    "NOS": "NOS",
    "NO": "NOS",
    "PAIR": "PAIR",
    "PAIRS": "PAIRS",
    "LITRE": "LTR",
    "LITER": "LTR",
    "LTR": "LTR",
    "MTR": "MTR",
    "METER": "MTR",
    "METRE": "MTR",
    "SQ. MTR": "SQM",
    "SQ.MTR": "SQM",
    "SQM": "SQM",
    "RMTR": "RMTR",
    "FT": "FT",
    "KG": "KG",
    "KGS": "KG",
    "CAN": "CAN",
};

export function toPoUnit(unit?: string | null): string {
    const raw = unit?.trim();
    if (!raw) return "";
    const normalized = raw.replace(/\.+$/, "").replace(/\s+/g, " ").toUpperCase();
    return PO_UNIT_ALIASES[normalized] ?? normalized;
}

export function mapFormToCreateDTO(
    values: PurchaseOrderFormValues,
    tenderId: number,
    projectId?: number,
    projectName?: string,
): CreatePurchaseOrderDTO {
    return {
        tenderId,
        projectId,
        projectName: projectName || undefined,
        poType: values.poType,
        piAttachments: values.piAttachments?.length ? JSON.stringify(values.piAttachments) : undefined,
        category: values.category,
        poDate: values.poDate,
        sellerOrganizationId: values.sellerId ? Number(values.sellerId) : undefined,
        sellerGstId: values.sellerGstId ? Number(values.sellerGstId) : undefined,
        vendorPersonId: values.vendorPersonId ? Number(values.vendorPersonId) : undefined,
        shipToPartyId: values.partyId ? Number(values.partyId) : undefined,
        sellerName: values.sellerName,
        sellerEmail: values.sellerEmail || undefined,
        sellerAddress: values.sellerAddress || undefined,
        sellerGstNo: values.sellerGstNo || undefined,
        sellerPanNo: values.sellerPanNo || undefined,
        sellerMsmeNo: values.sellerMsmeNo || undefined,
        sellerCinNo: values.sellerCinNo || undefined,
        contactPersonName: values.contactPersonName || undefined,
        contactPersonPhone: values.contactPersonPhone || undefined,
        contactPersonEmail: values.contactPersonEmail || undefined,
        vendorContactPersonName: values.vendorContactPersonName || undefined,
        vendorContactPersonPhone: values.vendorContactPersonPhone || undefined,
        vendorContactPersonEmail: values.vendorContactPersonEmail || undefined,
        certRecipients: values.selectedCertRecipients.length ? values.selectedCertRecipients.map(Number) : undefined,
        shipToName: values.shipToName,
        shippingAddress: values.shippingAddress,
        shipToGst: values.shipToGst || undefined,
        shipToPan: values.shipToPan || undefined,
        products: values.products
            .filter(p => p.description && p.qty !== null && p.rate !== null && p.qty > 0)
            .map(p => ({
                inventoryItemId: p.inventoryItemId ?? null,
                itemCode: p.itemCode?.trim() || undefined,
                hsnSac: p.hsnSac?.trim() || undefined,
                description: p.description,
                qty: p.qty!,
                unit: toPoUnit(p.unit) || "NOS",
                rate: p.rate!,
                gstRate: p.gstRate,
            })),
        quotationNo: values.quotationNo || undefined,
        quotationDate: values.quotationDate || undefined,
        termsAndConditions: values.termsAndConditions?.length ? values.termsAndConditions : undefined,
        technicalSpecsAttachments: values.technicalSpecsAttachments?.length ? JSON.stringify(values.technicalSpecsAttachments) : undefined,
        accessoriesPackagingListAttachments: values.accessoriesPackagingListAttachments?.length ? JSON.stringify(values.accessoriesPackagingListAttachments) : undefined,
        remarks: values.remarks || undefined,
    };
}

export function mapFormToUpdateDTO(
    values: PurchaseOrderFormValues,
): UpdatePurchaseOrderDTO {
    return {
        poType: values.poType,
        piAttachments: values.piAttachments?.length ? JSON.stringify(values.piAttachments) : undefined,
        category: values.category,
        poDate: values.poDate,
        sellerOrganizationId: values.sellerId ? Number(values.sellerId) : undefined,
        sellerGstId: values.sellerGstId ? Number(values.sellerGstId) : undefined,
        vendorPersonId: values.vendorPersonId ? Number(values.vendorPersonId) : undefined,
        shipToPartyId: values.partyId ? Number(values.partyId) : undefined,
        sellerName: values.sellerName,
        sellerEmail: values.sellerEmail || undefined,
        sellerAddress: values.sellerAddress || undefined,
        sellerGstNo: values.sellerGstNo || undefined,
        sellerPanNo: values.sellerPanNo || undefined,
        sellerMsmeNo: values.sellerMsmeNo || undefined,
        sellerCinNo: values.sellerCinNo || undefined,
        contactPersonName: values.contactPersonName || undefined,
        contactPersonPhone: values.contactPersonPhone || undefined,
        contactPersonEmail: values.contactPersonEmail || undefined,
        vendorContactPersonName: values.vendorContactPersonName || undefined,
        vendorContactPersonPhone: values.vendorContactPersonPhone || undefined,
        vendorContactPersonEmail: values.vendorContactPersonEmail || undefined,
        certRecipients: values.selectedCertRecipients.length ? values.selectedCertRecipients.map(Number) : undefined,
        shipToName: values.shipToName,
        shippingAddress: values.shippingAddress,
        shipToGst: values.shipToGst || undefined,
        shipToPan: values.shipToPan || undefined,
        products: values.products
            .filter(p => p.description && p.qty !== null && p.rate !== null && p.qty > 0)
            .map(p => ({
                inventoryItemId: p.inventoryItemId ?? null,
                itemCode: p.itemCode?.trim() || undefined,
                hsnSac: p.hsnSac?.trim() || undefined,
                description: p.description,
                qty: p.qty!,
                unit: toPoUnit(p.unit) || "NOS",
                rate: p.rate!,
                gstRate: p.gstRate,
            })),
        quotationNo: values.quotationNo || undefined,
        quotationDate: values.quotationDate || undefined,
        termsAndConditions: values.termsAndConditions?.length ? values.termsAndConditions : undefined,
        technicalSpecsAttachments: values.technicalSpecsAttachments?.length ? JSON.stringify(values.technicalSpecsAttachments) : undefined,
        accessoriesPackagingListAttachments: values.accessoriesPackagingListAttachments?.length ? JSON.stringify(values.accessoriesPackagingListAttachments) : undefined,
        remarks: values.remarks || undefined,
    };
}

export function calculateTotals(products: Array<{ qty: number | null; rate: number | null; gstRate: number; unit?: string }>) {
    let subtotal = 0;
    let totalGst = 0;

    products.forEach(p => {
        const qty = p.qty ?? 0;
        const rate = p.rate ?? 0;
        const lineTotal = qty * rate;
        const gst = (lineTotal * p.gstRate) / 100;
        subtotal += lineTotal;
        totalGst += gst;
    });

    return { subtotal, totalGst, grandTotal: subtotal + totalGst };
}

export const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
    }).format(amount);
};

export const formatINR = (amount: number) => {
    return amount.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
};
