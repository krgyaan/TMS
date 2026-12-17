export interface TermRow {
    field: string;
    value: string;
}

export interface VendorWorkOrderRow {
    id: number;
    projectId: number;
    projectName?: string;
    projectCode?: string | null;
    woNumber: string;
    category?: string;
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
    woDate: string;
    woRaisedBy: string;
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
    woApproved?: boolean;
    woApprovalRemark?: string;
    tlStatus?: number | null;
    tlComment?: string | null;
    tlFeedback?: any | null;
    creatorTeamId?: number | null;
    totalVwiAmount?: number;
    totalVwiCount?: number;
    totalPaymentRequested?: number;
    totalPaymentDone?: number;
    generatedPdfVersions?: Record<string, { path: string; hash: string }>;
}

export interface SetVwoApprovalDTO {
    approve: boolean;
    tdsPercentage?: number;
    tdsSection?: string;
    remark?: string;
    vendorAdditions?: { emails: string[]; numbers: string[] };
    /** Admin-only: force rejection even when a payment is done or an invoice exists. */
    overrideReject?: boolean;
}

export interface CreateVendorWorkOrderDTO {
    tenderId: number | null;
    projectId?: number;
    projectName?: string;
    woDate: string;
    category?: string;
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
    products: Array<{
        inventoryItemId?: number | null;
        itemCode?: string;
        hsnSac?: string;
        description: string;
        qty: number;
        rate: number;
        gstRate: number;
        taxableAmount?: number;
        gstAmount?: number;
        totalAmount?: number;
    }>;
    termsAndConditions?: TermRow[];
    remarks?: string;
    scopeOfWork?: string;
    accessoriesPackagingListAttachments?: string;
}

export interface UpdateVendorWorkOrderDTO {
    woDate: string;
    category?: string;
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
    products: Array<{
        inventoryItemId?: number | null;
        itemCode?: string;
        hsnSac?: string;
        description: string;
        qty: number;
        rate: number;
        gstRate: number;
    }>;
    termsAndConditions?: TermRow[];
    remarks?: string;
    scopeOfWork?: string;
    accessoriesPackagingListAttachments?: string;
}
