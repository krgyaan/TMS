export interface CreateSaleInvoiceDTO {
    projectId: number;
    asDraft?: boolean;
    woDetailId?: number;
    invoiceDate: string;
    projectManagerName?: string;
    projectManagerPhone?: string;
    projectManagerEmail?: string;
    billingCustomerName: string;
    billingAddress: string;
    billingGst?: string;
    billingPin?: string;
    billingStateName?: string;
    billingPlaceOfSupply?: string;
    billingContactPerson?: string;
    billingPhone?: string;
    billingEmail?: string;
    billingPanNo?: string;
    billingAddressId?: number | null;
    shippingCustomerName: string;
    shippingAddress: string;
    shippingGst?: string;
    shippingPin?: string;
    shippingStateName?: string;
    shippingPlaceOfSupply?: string;
    shippingContactPerson?: string;
    shippingPhone?: string;
    shippingPanNo?: string;
    shippingAddressId?: number | null;
    transporterId?: number | null;
    transportVia?: string;
    dispatchFromName?: string;
    dispatchFromAddress?: string;
    dispatchFromGst?: string;
    dispatchVehicleNo?: string;
    dispatchLrNo?: string;
    freight?: number;
    otherCharges?: number;
    roundOff?: number;
    items: SaleInvoiceItemDTO[];
    remarks?: string;
}

export interface SaleInvoiceItemDTO {
    id?: number;
    lineItemSrNo: number;
    purchaseOrderProductId?: number | null;
    inventoryId?: number | null;
    inventoryQuantity?: number | null;
    inventoryUnit?: string | null;
    conversionFactor?: number;
    isBillable?: boolean;
    srNo?: number;
    itemDescription: string;
    qty: number;
    rate: number;
    gstRate: number;
    discountPercent?: number;
    unit?: string;
    hsnSac?: string;
}

export interface ProjectInventoryItem {
    id: number;
    inventoryId?: number;
    purchaseOrderProductId?: number | null;
    poId: number;
    poNumber: string;
    warehouseName?: string | null;
    warehouseType?: string | null;
    description: string;
    itemCode: string | null;
    hsnSac: string | null;
    unit: string;
    qty: number;
    rate: number;
    gstRate: number;
    invoicedQty?: number;
    remainingQty: number;
    availableQty?: number;
}

export type SaleInvoiceStatus =
    | "draft"
    | "tl_pending"
    | "changes_requested"
    | "accounts_pending"
    | "approved"
    | "e_invoiced"
    | "cancelled"
    | "credit_note"
    | "payment_received"
    | "completed"
    | "rejected";

export type SaleInvoiceTab =
    | "draft"
    | "tlPending"
    | "accountsPending"
    | "approved"
    | "e_invoiced"
    | "rejected"
    | "cancelled";

export interface SaleInvoiceTabCounts {
    draft: number;
    tlPending: number;
    accountsPending: number;
    approved: number;
    e_invoiced: number;
    rejected: number;
    cancelled: number;
}

export interface SaleInvoiceApprovalView {
    id: number;
    projectId?: number | null;
    invoiceNumber?: string | null;
    invoiceDate?: string | null;
    status?: string | null;
    tlStatus?: number | null;
    tlComment?: string | null;
    tlFeedback?: unknown;
    accountsApprovalRemark?: string | null;
    canTlApprove?: boolean;
    raisedByName?: string | null;
    billingCustomerName?: string | null;
    billingAddress?: string | null;
    billingGst?: string | null;
    billingEmail?: string | null;
    billingPhone?: string | null;
    shippingCustomerName?: string | null;
    shippingAddress?: string | null;
    remarks?: string | null;
    totalPreGst?: string | number | null;
    totalGst?: string | number | null;
    grandTotal?: string | number | null;
    generatedPdfVersions?: Record<string, { path: string; hash: string }> | null;
    items?: Array<{
        itemDescription?: string | null;
        quantity?: string | number | null;
        rate?: string | number | null;
        gstRate?: string | number | null;
    }>;
}

export interface SaleInvoiceRow {
    id: number;
    projectId: number;
    invoiceNumber: string;
    invoiceDate: string;
    billingCustomerName: string;
    billingAddress: string;
    billingGst?: string;
    billingEmail?: string;
    billingPanNo?: string;
    shippingCustomerName: string;
    shippingAddress: string;
    shippingGst?: string;
    shippingPanNo?: string;
    totalPreGst: number;
    totalGst: number;
    freight?: number;
    otherCharges?: number;
    roundOff?: number;
    grandTotal: number;
    transporterId?: number | null;
    transporterDetails?: { name?: string; phone?: string; gstNo?: string; address?: string } | null;
    status: string;
    tlStatus?: number;
    tlComment?: string | null;
    accountsApprovalRemark?: string | null;
    approvedBy?: number | null;
    approvedAt?: string | null;
    canTlApprove?: boolean;
    raisedBy: string;
    createdAt: string;
    remarks?: string;
    invoiceDocPaths?: string[];
    dispatchFromName?: string;
    dispatchFromAddress?: string;
    dispatchFromGst?: string;
    dispatchVehicleNo?: string;
    dispatchLrNo?: string;
}

export interface SaleInvoiceListRow {
    id: number;
    projectId: number;
    projectName: string;
    projectCode: string;
    invoiceNumber: string;
    invoiceDate: string;
    billingCustomerName: string;
    billingGst?: string | null;
    billingContactPerson?: string | null;
    billingPhone?: string | null;
    billingEmail?: string | null;
    totalPreGst: string;
    totalGst: string;
    grandTotal: string;
    status: string;
    tlStatus?: number;
    tlComment?: string | null;
    accountsApprovalRemark?: string | null;
    canTlApprove?: boolean;
    invoiceDocPaths?: string[];
    raisedByName: string;
    createdAt: string;
}

export interface WoBillingAddress {
    id: number;
    woDetailId: number;
    srNos: number[] | "all";
    customerName: string;
    address: string;
    gst: string | null;
}

export interface WoShippingAddress {
    id: number;
    woDetailId: number;
    srNos: number[] | "all";
    customerName: string;
    address: string;
    gst: string | null;
}

export interface WoBoqItem {
    id: number;
    woDetailId: number;
    srNo: number;
    itemDescription: string;
    itemCode?: string | null;
    hsnSac?: string | null;
    unit?: string | null;
    quantity: string;
    rate: string;
    amount: string | null;
    gstRate?: string | null;
    gstAmount?: string | null;
    totalAmount?: string | null;
}

export interface WoBillingData {
    woDetailId: number;
    woBasicDetailId?: number;
    billingBoq: WoBoqItem[];
    buybackBoq: WoBoqItem[];
    billingAddresses: WoBillingAddress[];
    shippingAddresses: WoShippingAddress[];
}

export interface ItemCodeReadinessBoqItem {
    id: number;
    srNo: number;
    itemDescription: string;
    itemCode: string | null;
    hsnSac: string | null;
    unit?: string | null;
    quantity: string;
    rate: string;
    inventoryItemId: number | null;
}

export interface ItemCodeReadinessPoItem {
    id: number;
    poId: number;
    poNumber: string;
    description: string | null;
    itemCode: string | null;
    hsnSac: string | null;
    inventoryItemId: number | null;
    unit: string | null;
    qty: number;
    invoicedQty: number;
    remainingQty: number;
}

export interface ItemCodeReadiness {
    ready: boolean;
    boqItems: ItemCodeReadinessBoqItem[];
    poItems: ItemCodeReadinessPoItem[];
    missingBoqItems: ItemCodeReadinessBoqItem[];
    missingPoItems: ItemCodeReadinessPoItem[];
    woDraft: string[];
    woDetailId: number | null;
    woBasicDetailId: number | null;
}

export interface Transporter {
    id: number;
    name: string;
    gstNo: string | null;
    phone: string | null;
    address: string | null;
    status: boolean;
}
