export interface EInvoiceSellerInput {
    gstin: string;
    legalName: string;
    tradeName: string;
    address1: string;
    address2: string | null;
    location: string;
    pin: string;
    stateCode: string;
}

export interface EInvoiceBuyerInput {
    gstin: string;
    legalName: string;
    tradeName: string | null;
    address: string;
    location: string;
    pin: string;
    stateCode: string;
    phone: string | null;
    email: string | null;
}

export interface EInvoiceItemInput {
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

export interface EInvoiceTotalsInput {
    otherCharges: number;
    roundOff: number;
    invoiceTotal: number | null;
    invoiceTaxable: number | null;
    invoiceIgst: number | null;
    invoiceCgst: number | null;
    invoiceSgst: number | null;
}

export interface EInvoiceInput {
    saleInvoiceId: number;
    invoiceNumber: string;
    /** ISO date, YYYY-MM-DD. */
    invoiceDate: string;
    seller: EInvoiceSellerInput;
    buyer: EInvoiceBuyerInput;
    items: EInvoiceItemInput[];
    totals: EInvoiceTotalsInput;
}

export interface EInvoicePayload {
    Version: "1.1";
    TranDtls: {
        TaxSch: "GST";
        SupTyp: "B2B";
        RegRev: "N" | "Y";
        IgstOnIntra: "N" | "Y";
    };
    DocDtls: {
        Typ: "INV";
        No: string;
        Dt: string;
    };
    SellerDtls: {
        Gstin: string;
        LglNm: string;
        TrdNm?: string;
        Addr1: string;
        Addr2?: string;
        Loc: string;
        Pin: number;
        Stcd: string;
    };
    BuyerDtls: {
        Gstin: string;
        LglNm: string;
        TrdNm?: string;
        Pos: string;
        Addr1: string;
        Loc: string;
        Pin: number;
        Stcd: string;
        Ph?: string;
        Em?: string;
    };
    ItemList: Array<{
        SlNo: string;
        PrdDesc: string;
        IsServc: "Y" | "N";
        HsnCd: string;
        Qty: number;
        Unit: string;
        UnitPrice: number;
        TotAmt: number;
        Discount?: number;
        AssAmt: number;
        GstRt: number;
        IgstAmt: number;
        CgstAmt: number;
        SgstAmt: number;
        TotItemVal: number;
    }>;
    ValDtls: {
        AssVal: number;
        CgstVal: number;
        SgstVal: number;
        IgstVal: number;
        CesVal: number;
        StCesVal: number;
        Discount: number;
        OthChrg: number;
        RndOffAmt: number;
        TotInvVal: number;
    };
}
