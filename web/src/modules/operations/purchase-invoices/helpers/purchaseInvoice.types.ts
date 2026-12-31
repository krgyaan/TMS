export type PurchaseInvoiceApprovalStatus = "pending" | "approved" | "rejected";

export interface PurchaseInvoiceRow {
    id: number;
    projectId: number;
    projectName?: string | null;
    projectCode?: string | null;
    uploadedByName?: string | null;
    invoiceNo: string;
    category: string;
    partyName: string;
    valuePreGst: number;
    gstAmount: number;
    invoiceDate: string;
    uploadedBy: string;
    invoiceFile?: string;
    purchaseOrderId?: number;
    poNumber?: string;
    vendorWorkOrderId?: number;
    woNumber?: string;
    approvalStatus?: PurchaseInvoiceApprovalStatus;
    approvedBy?: number | null;
    approvedByName?: string | null;
    approvedAt?: string | null;
    approvalRemark?: string | null;
    total?: number;
    createdAt: string;
    items?: Array<{
        id: number;
        purchaseOrderProductId?: number | null;
        vendorWorkOrderItemId?: number | null;
        description?: string | null;
        hsnSac?: string | null;
        unit?: string | null;
        qtyReceived: number | string;
        rate: number | string;
        gstRate: number | string;
    }>;
}

export interface InvoiceItemPayload {
    description: string;
    hsnSac?: string;
    qty: number;
    unit?: string;
    rate: number;
    gstRate: number;
    purchaseOrderProductId?: number;
    vendorWorkOrderItemId?: number;
}

export interface ExtraChargePayload {
    label: string;
    amount: number;
    gstRate: number;
}

export interface CreatePurchaseInvoiceDTO {
    projectId: number;
    projectName?: string;
    invoiceNo: string;
    category: string;
    partyName: string;
    valuePreGst: number;
    gstAmount: number;
    invoiceDate: string;
    invoiceFile?: string;
    purchaseOrderId: number;
    vendorWorkOrderId?: number;
    items?: InvoiceItemPayload[];
    extraCharges?: ExtraChargePayload[];
}

export interface UpdatePurchaseInvoiceDTO {
    invoiceNo: string;
    category: string;
    partyName: string;
    valuePreGst: number;
    gstAmount: number;
    invoiceDate: string;
    invoiceFile?: string;
}
