export interface ChequeDetails {
    chequePurpose: string;
    chequeFavouring: string;
    chequeDate: string | null;
    chequeNeededIn: string;
    chequeDeliveryMethod: string;
    chequeAccount: string;
    chequeHandoverTo?: string;
    chequeCourierName?: string;
    chequeCourierPhone?: string;
    chequeCourierAddressLine1?: string;
    chequeCourierAddressLine2?: string;
    chequeCourierCity?: string;
    chequeCourierState?: string;
    chequeCourierPincode?: string;
}

export type PaymentRequestTab =
    | "po_approval_pending"
    | "pending"
    | "maker_done"
    | "payment_done"
    | "rejected";

export type PaymentRequestListSortField =
    | "requestNo"
    | "projectName"
    | "partyName"
    | "paymentAgainst"
    | "paymentMode"
    | "status"
    | "requestedByName"
    | "createdAt";

export interface PaymentRequestListParams {
    page?: number;
    limit?: number;
    search?: string;
    status?: PaymentRequestTab;
    section?: "operations" | "accounts";
    type?: "project" | "maker";
    teamId?: number;
    sortBy?: PaymentRequestListSortField;
    sortOrder?: "asc" | "desc";
}

export interface PaymentRequestTabCounts {
    po_approval_pending: number;
    pending: number;
    maker_done: number;
    payment_done: number;
    rejected: number;
}

export interface PaymentRequestRow {
    id: number;
    projectId: number | null;
    beneficiaryId?: number | null;
    requestNo: string;
    partyName: string;
    accountNumber: string;
    bankName?: string;
    ifsc: string;
    amount: number;
    fromAccount?: string | null;
    paymentAgainst: string;
    purchaseInvoiceId?: number;
    purchaseOrderId?: number;
    vendorWorkOrderId?: number;
    uploadedInvoiceFile?: string;
    poFile?: string;
    paymentMode: string;
    portalLink?: string;
    chequeDetails?: ChequeDetails | null;
    billFiles: string[];
    uploadInvoice: string[];
    uploadPI: string[];
    uploadInvoiceAfterPayment: string[];
    remark?: string;
    status: string;
    tdsPercentage?: number | string;
    actualTdsDeducted?: number | string;
    requestedBy: string;
    requestedByName?: string;
    utrNumber?: string;
    rejectionReason?: string;
    projectName?: string;
    poNumber?: string;
    vwoNumber?: string;
    fixedExpenseId?: number | null;
    fixedExpenseAmountType?: string | null;
    fixedExpenseType?: string | null;
    basicAmount?: string | null;
    gstPercentage?: string | null;
    gstAmount?: string | null;
    principalAmount?: string | null;
    interestAmount?: string | null;
    createdAt: string;
    piCategory?: string;
    piPartyName?: string;
    piValuePreGst?: string | null;
    piGstAmount?: string | null;
    piInvoiceDate?: string;
    piInvoiceFile?: string | null;
    poTotalAmount?: number | string;
    poTotalGstAmt?: number | string;
    poGrandTotal?: number | string;
    poTdsPercentage?: number | string;
    poTdsAmount?: number | string;
    poTdsAlreadyDeducted?: number | string;
    poOtherPaidAmount?: number | string;
    poAmountAfterTds?: number | string;
    poTotalPaymentRequested?: number | string;
    poTotalMakerDone?: number | string;
    poTotalPaymentDone?: number | string;
    vwoTotalAmount?: number | string;
    vwoTotalGstAmt?: number | string;
    vwoGrandTotal?: number | string;
    vwoTdsPercentage?: number | string;
    vwoTdsAmount?: number | string;
    vwoTdsAlreadyDeducted?: number | string;
    vwoOtherPaidAmount?: number | string;
    vwoAmountAfterTds?: number | string;
    vwoTotalPaymentRequested?: number | string;
    vwoTotalMakerDone?: number | string;
    vwoTotalPaymentDone?: number | string;
    gemChargesPreGstAmount?: number | string | null;
    gemChargesGstAmount?: number | string | null;
    gemChargesTotalPayable?: number | string | null;
    gemChargesTdsAmount?: number | string | null;
    gemChargesNetPayable?: number | string | null;
}

export interface CreatePaymentRequestDTO {
    projectId?: number | null;
    projectName?: string;
    beneficiaryId?: number;
    partyName?: string;
    accountNumber?: string;
    bankName?: string;
    ifsc?: string;
    amount: number;
    fromAccount?: string | null;
    paymentAgainst: string;
    purchaseInvoiceId?: number;
    purchaseOrderId?: number;
    vendorWorkOrderId?: number;
    uploadedInvoiceFile?: string;
    poFile?: string;
    paymentMode?: string;
    portalLink?: string;
    chequeDetails?: ChequeDetails;
    billFiles?: string[];
    remark?: string;
}

export interface UpdatePaymentRequestDTO {
    beneficiaryId?: number | null;
    partyName?: string;
    accountNumber?: string;
    bankName?: string;
    ifsc?: string;
    amount: number;
    fromAccount?: string | null;
    paymentAgainst: string;
    purchaseInvoiceId?: number;
    purchaseOrderId?: number;
    vendorWorkOrderId?: number;
    uploadedInvoiceFile?: string;
    poFile?: string;
    paymentMode?: string;
    portalLink?: string;
    chequeDetails?: ChequeDetails;
    billFiles?: string[];
    remark?: string;
}
