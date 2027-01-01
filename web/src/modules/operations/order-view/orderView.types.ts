export type OrderType = "po" | "vwo";

export interface OrderAttachmentGroup {
    title: string;
    paths: string[];
}

export interface OrderProductRow {
    id: number;
    itemCode?: string | null;
    hsnSac?: string | null;
    description: string;
    qty: number | string;
    unit: string | null;
    rate: number | string;
    taxableAmount: number | string;
    gstRate: number | string;
    gstAmount: number | string;
    totalAmount: number | string;
}

export interface OrderExtraChargeRow {
    id: number;
    label: string;
    gstRate: number | string;
    taxableAmount: number | string;
    gstAmount: number | string;
    totalAmount: number | string;
}

export interface OrderPaymentRequestRow {
    id: number;
    requestNo: string;
    partyName: string;
    amount: string;
    status: string;
    actualTdsDeducted?: number | string;
    requestedByName: string;
    createdAt: string;
    paymentMode?: string | null;
    requestId?: number | null;
}

export interface OrderPurchaseInvoiceRow {
    id: number;
    invoiceNo: string;
    valuePreGst: string;
    gstAmount: string;
    invoiceDate: string;
    invoiceFile: string;
    uploadedByName: string;
}

export interface TlRejectFieldFeedback {
    field: string;
    label?: string;
    remark: string;
}

export interface TlEditFieldFeedback {
    field: string;
    label?: string;
    oldValue: string;
    newValue: string;
    remark?: string;
}

export interface TlFeedbackPayload {
    action: "approve" | "reject" | "edit";
    generalRemark?: string | null;
    rejectionFields?: TlRejectFieldFeedback[];
    editFields?: TlEditFieldFeedback[];
    actedBy?: number;
    actedAt?: string;
}

export interface SubmitTlApprovalPayload {
    tlStatus: 1 | 2 | 3;
    tlComment?: string;
    rejectionFields?: TlRejectFieldFeedback[];
    editFields?: TlEditFieldFeedback[];
    vendorSend?: { sendCopy: boolean; emails: string[]; numbers: string[] };
}

export interface OrderViewData {
    id: number;
    projectId?: number;
    number: string;
    category?: string;
    date: string;
    raisedByName?: string;
    sellerName: string;
    sellerEmail?: string;
    sellerAddress?: string;
    sellerGstNo?: string;
    sellerPanNo?: string;
    sellerMsmeNo?: string;
    sellerCinNo?: string;
    contactPersonName?: string;
    contactPersonPhone?: string;
    contactPersonEmail?: string;
    vendorContactPersonName?: string;
    vendorContactPersonPhone?: string;
    vendorContactPersonEmail?: string;
    shipToName: string;
    shippingAddress: string;
    shipToGst?: string;
    shipToPan?: string;
    shipToContactPerson?: string | null;
    shipToContactPhone?: string | null;
    shipToContactEmail?: string | null;
    products: OrderProductRow[];
    extraCharges: OrderExtraChargeRow[];
    paymentRequests: OrderPaymentRequestRow[];
    purchaseInvoices: OrderPurchaseInvoiceRow[];
    total: { total: number; totalGst: number; totalWithGst: number };
    tdsPercentage?: number | string;
    tdsAmount?: number | string;
    amountAfterTds?: number | string;
    approved?: boolean;
    approvalRemark?: string;
    tlStatus?: number | null;
    tlComment?: string | null;
    tlFeedback?: TlFeedbackPayload | null;
    creatorTeamId?: number | null;
    /** Server-computed: may the current user submit Stage 1 (TL/Admin) approval? */
    canTlApprove?: boolean;
    remarks?: string;
    termsAndConditions?: Array<{ field?: string; value?: string }>;
    attachments: OrderAttachmentGroup[];
    generatedPdfVersions: Record<string, { path: string; hash: string }> | null;
}

export function parseAttachments(value?: string | string[] | null): string[] {
    if (!value) return [];
    if (Array.isArray(value)) return value.filter(Boolean);
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
        return [];
    }
}
