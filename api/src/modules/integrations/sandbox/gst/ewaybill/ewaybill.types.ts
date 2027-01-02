export type EwayBillSourceType = "sale_invoice" | "delivery_challan";

export interface EwayBillPartyInput {
    gstin: string;
    name: string;
    address: string;
    location: string;
    pin: string;
    stateCode: string;
    phone: string | null;
    email: string | null;
}

export interface EwayBillItemInput {
    slNo: number;
    description: string;
    hsn: string;
    isService: boolean;
    quantity: number;
    unit: string;
    unitPrice: number;
    grossAmount: number;
    discountAmount: number;
    taxableAmount: number;
    gstRate: number;
    igstAmount: number;
    cgstAmount: number;
    sgstAmount: number;
    totalAmount: number;
}

export interface EwayBillTotalsInput {
    taxableAmount: number;
    igstAmount: number;
    cgstAmount: number;
    sgstAmount: number;
    cessAmount: number;
    otherCharges: number;
    roundOff: number;
    invoiceTotal: number;
}

export interface EwayBillTransportInput {
    /** NIC transport mode: 1 Road, 2 Rail, 3 Air, 4 Ship. */
    mode: "1" | "2" | "3" | "4";
    vehicleNumber: string | null;
    vehicleType: "R" | "O";
    transporterGstin: string | null;
    transporterName: string | null;
    distanceKm: number | null;
    lrNumber: string | null;
    /** ISO date (YYYY-MM-DD). */
    lrDate: string | null;
}

export interface EwayBillInput {
    sourceType: EwayBillSourceType;
    sourceId: number;
    projectId: number;
    docType: "INV" | "CHL";
    docNumber: string;
    /** ISO date, YYYY-MM-DD. */
    docDate: string;
    seller: EwayBillPartyInput;
    buyer: EwayBillPartyInput;
    items: EwayBillItemInput[];
    totals: EwayBillTotalsInput;
    transport: EwayBillTransportInput;
    supplyType: "O" | "I";
    subSupplyType: string;
    transactionType: "1" | "2" | "3" | "4";
    irn?: string | null;
    overrideThreshold?: boolean;
}

/**
 * NIC E-Way Bill (EWB portal) JSON payload shape. Sandbox forwards this schema
 * to the E-Way Bill portal.
 */
export interface EwayBillPayload {
    supplyType: "O" | "I";
    subSupplyType: string;
    subSupplyDesc?: string;
    docType: "INV" | "CHL";
    docNo: string;
    docDate: string;
    fromGstin: string;
    fromTrdName: string;
    fromAddr1: string;
    fromAddr2?: string;
    fromPlace: string;
    fromPincode: number;
    fromStateCode: string;
    fromPhone?: string;
    fromEmail?: string;
    toGstin: string;
    toTrdName: string;
    toAddr1: string;
    toAddr2?: string;
    toPlace: string;
    toPincode: number;
    toStateCode: string;
    toPhone?: string;
    toEmail?: string;
    actFromStateCode: string;
    actToStateCode: string;
    totalValue: number;
    cgstValue: number;
    sgstValue: number;
    igstValue: number;
    cessValue: number;
    cessNonAdvolValue: number;
    totInvValue: number;
    transMode: "1" | "2" | "3" | "4";
    transDistance: number;
    transporterName?: string;
    transporterId?: string;
    transDocNo?: string;
    transDocDate?: string;
    vehicleNo?: string;
    vehicleType?: "R" | "O";
    transactionType: "1" | "2" | "3" | "4";
    itemList: Array<{
        itemNo: number;
        productName: string;
        productDesc: string;
        hsnCode: string;
        quantity: number;
        qtyUnit: string;
        cgstRate: number;
        sgstRate: number;
        igstRate: number;
        cessRate: number;
        taxableAmount: number;
    }>;
    /** Present when the e-Way Bill is linked to a generated e-Invoice. */
    irn?: string;
}
