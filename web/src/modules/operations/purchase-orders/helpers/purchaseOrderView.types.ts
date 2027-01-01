export interface PurchaseOrderView {
    id: number;
    projectId: number;
    tenderId: number;
    poNumber: string;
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
    poDate: string;
    poRaisedBy: number;
    raisedByName?: string;
    products: PoProduct[];
    extraCharges?: PoExtraCharge[];
    total: PoTotal;
    paymentRequests: PoPaymentRequest[];
    purchaseInvoices: PoPurchaseInvoice[];
    remarks?: string;
    quotationNo?: string;
    quotationDate?: string;
    termsAndConditions?: any[];
    createdAt: string;
    tdsPercentage?: number | string;
    tdsAmount?: number | string;
    amountAfterTds?: number | string;
    poApproved?: boolean;
    poApprovalRemark?: string;
    tlStatus?: number | null;
    tlComment?: string | null;
    tlFeedback?: any | null;
    creatorTeamId?: number | null;
    /** Server-computed: may the current user submit Stage 1 (TL/Admin) approval? */
    canTlApprove?: boolean;
    category?: string;
    poType?: string;
    piAttachments?: string;
    technicalSpecsAttachments?: string;
    accessoriesPackagingListAttachments?: string;
    generatedPdfVersions: Record<string, { path: string; hash: string }> | null;
}

export interface PoProduct {
    id: number;
    purchaseOrderId: number;
    inventoryItemId?: number | null;
    itemCode?: string | null;
    description: string;
    hsnSac?: string | null;
    unit?: string | null;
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

export interface PoExtraCharge {
    id: number;
    label: string;
    gstRate: number | string;
    taxableAmount: number | string;
    gstAmount: number | string;
    totalAmount: number | string;
}

export interface PoPaymentRequest {
    id: number;
    requestNo: string;
    partyName: string;
    amount: string;
    status: string;
    actualTdsDeducted?: number | string;
    requestedByName: string;
    createdAt: string;
}

export interface PoPurchaseInvoice {
    id: number;
    invoiceNo: string;
    valuePreGst: string;
    gstAmount: string;
    invoiceDate: string;
    invoiceFile: string;
    uploadedByName: string;
}

export interface PoTotal {
    total: number;
    totalGst: number;
    totalWithGst: number;
    itemsTaxable?: number;
    itemsGst?: number;
    extraChargesTaxable?: number;
    extraChargesGst?: number;
}
