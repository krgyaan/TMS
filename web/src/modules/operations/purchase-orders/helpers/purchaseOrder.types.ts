export interface TermRow {
    /** Stable key for the fixed PO terms template. Absent on legacy POs. */
    key?: string;
    field: string;
    /** Display value used by the PO preview and PDF. */
    value: string;
    /** Selected labels for multi-value terms such as invoice documents. */
    values?: string[];
}

export interface CreatePurchaseOrderDTO {
    tenderId: number | null;
    projectId?: number;
    projectName?: string;
    poType?: string;
    piAttachments?: string;
    category?: string;
    poDate: string;
    sellerOrganizationId?: number;
    sellerGstId?: number;
    vendorPersonId?: number;
    shipToPartyId?: number;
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
    certRecipients?: number[];
    shipToName: string;
    shippingAddress: string;
    shipToGst?: string;
    shipToPan?: string;
    products: CreateProductDTO[];
    quotationNo?: string;
    quotationDate?: string;
    termsAndConditions?: TermRow[];
    remarks?: string;
    technicalSpecsAttachments?: string;
    accessoriesPackagingListAttachments?: string;
}

export interface CreateProductDTO {
    inventoryItemId?: number | null;
    itemCode?: string;
    hsnSac?: string;
    description: string;
    qty: number;
    unit?: string;
    rate: number;
    gstRate: number;
    taxableAmount?: number;
    gstAmount?: number;
    totalAmount?: number;
}

export interface CreatePartyDTO {
    name: string;
    alias?: string;
    email?: string;
    address?: string;
    gstNo?: string;
    pan?: string;
    msme?: string;
    type?: string;
    contact_person?: string;
    mobile_number?: string;
}

export interface SellerOption {
    id: number;
    name: string;
    gstNo?: string | null;
    msme?: string | null;
    pan?: string | null;
    address?: string | null;
}

export interface SellerPersonOption {
    id: number;
    name?: string | null;
    email?: string | null;
    mobile?: string | null;
}

export interface CreateSellerPersonDTO {
    name: string;
    mobile?: string;
    email?: string;
}

export interface SellerGstOption {
    id: number;
    gstNo?: string | null;
    gstState?: string | null;
    address?: string | null;
}

export interface ShipToOption {
    id: number;
    name: string;
    alias?: string | null;
    address?: string | null;
    gstNo?: string | null;
    pan?: string | null;
    contactPerson?: string | null;
    mobileNumber?: string | null;
    email?: string | null;
}

export interface PurchaseOrderRow {
    id: number;
    projectId: number;
    projectName?: string;
    projectCode?: string | null;
    poNumber: string;
    sellerOrganizationId?: number;
    sellerGstId?: number;
    vendorPersonId?: number;
    shipToPartyId?: number;
    sellerName: string;
    sellerGstNo?: string;
    vendorContactPersonName?: string;
    vendorContactPersonPhone?: string;
    vendorContactPersonEmail?: string;
    shipToName: string;
    shippingAddress: string;
    shipToGst?: string;
    shipToPan?: string;
    poDate: string;
    poRaisedBy: string;
    createdAt: string;
    totalAmount: number;
    totalGstAmt: number;
    grandTotal: number;
    extraChargesTaxable?: number;
    extraChargesGst?: number;
    extraChargesTotal?: number;
    tdsPercentage?: number | string;
    tdsSection?: string;
    tdsAmount?: number | string;
    amountAfterTds?: number | string;
    poApproved?: boolean;
    poApprovalRemark?: string;
    tlStatus?: number | null;
    tlComment?: string | null;
    tlFeedback?: any | null;
    creatorTeamId?: number | null;
    totalPaymentRequested?: number;
    totalMakerDone?: number;
    totalPaymentDone?: number;
    totalPiAmount?: number;
    totalPiCount?: number;
    purchaseInvoices?: Array<{ invoiceNo: string; totalAmount: number }>;
    poPdfVersions?: Record<string, { path: string; hash: string }>;
}

export interface SubmitTlApprovalDTO {
    tlStatus: 1 | 2 | 3;
    tlComment?: string;
    rejectionFields?: Array<{ field: string; label?: string; remark: string }>;
    editFields?: Array<{ field: string; label?: string; oldValue: string; newValue: string; remark?: string }>;
}

export interface SetTdsDTO {
    approve: boolean;
    tdsPercentage?: number;
    tdsSection?: string;
    remark?: string;
    vendorAdditions?: { emails: string[]; numbers: string[] };
    /** Admin-only: force rejection even when a payment is done or an invoice exists. */
    overrideReject?: boolean;
}

export interface UpdatePurchaseOrderDTO {
    poType?: string;
    piAttachments?: string;
    category?: string;
    poDate: string;
    sellerOrganizationId?: number;
    sellerGstId?: number;
    vendorPersonId?: number;
    shipToPartyId?: number;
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
    certRecipients?: number[];
    shipToName: string;
    shippingAddress: string;
    shipToGst?: string;
    shipToPan?: string;
    products: CreateProductDTO[];
    quotationNo?: string;
    quotationDate?: string;
    termsAndConditions?: TermRow[];
    remarks?: string;
    technicalSpecsAttachments?: string;
    accessoriesPackagingListAttachments?: string;
}
