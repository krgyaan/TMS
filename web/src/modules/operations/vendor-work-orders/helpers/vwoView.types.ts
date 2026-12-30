export interface VendorWorkOrderView {
    id: number;
    projectId: number;
    tenderId: number;
    woNumber: string;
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
    woDate: string;
    woRaisedBy: number;
    raisedByName?: string;
    products: VwoProduct[];
    extraCharges?: VwoExtraCharge[];
    total: VwoTotal;
    paymentRequests: VwoPaymentRequest[];
    remarks?: string;
    scopeOfWork?: string;
    termsAndConditions?: any[];
    createdAt: string;
    tdsPercentage?: number | string;
    tdsAmount?: number | string;
    amountAfterTds?: number | string;
    woApproved?: boolean;
    woApprovalRemark?: string;
    tlStatus?: number | null;
    tlComment?: string | null;
    tlFeedback?: any | null;
    creatorTeamId?: number | null;
    /** Server-computed: may the current user submit Stage 1 (TL/Admin) approval? */
    canTlApprove?: boolean;
    category?: string;
    accessoriesPackagingListAttachments?: string;
    purchaseInvoices: VwoPurchaseInvoice[];
    generatedPdfVersions: Record<string, { path: string; hash: string }> | null;
}

export interface VwoProduct {
    id: number;
    vendorWorkOrderId: number;
    description: string;
    qty: number;
    rate: number;
    taxableAmount: number;
    gstRate: number;
    gstAmount: number;
    totalAmount: number;
    itemTotal: number;
    itemTotalGst: number;
    itemTotalWithGst: number;
    orderedQty?: number;
    receivedQty?: number;
    remainingQty?: number;
}

export interface VwoExtraCharge {
    id: number;
    label: string;
    gstRate: number | string;
    taxableAmount: number | string;
    gstAmount: number | string;
    totalAmount: number | string;
}

export interface VwoPaymentRequest {
    id: number;
    requestNo: string;
    partyName: string;
    amount: string;
    status: string;
    actualTdsDeducted?: number | string;
    requestedByName: string;
    createdAt: string;
}

export interface VwoPurchaseInvoice {
    id: number;
    invoiceNo: string;
    valuePreGst: string;
    gstAmount: string;
    invoiceDate: string;
    invoiceFile: string;
    uploadedByName: string;
}

export interface VwoTotal {
    total: number;
    totalGst: number;
    totalWithGst: number;
    itemsTaxable?: number;
    itemsGst?: number;
    extraChargesTaxable?: number;
    extraChargesGst?: number;
}
