import type { EInvoiceInput, EInvoicePayload } from "./einvoice.types";

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** ISO date (YYYY-MM-DD) to the NIC DD/MM/YYYY format. */
export const toNicDate = (isoDate: string): string => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());

    if (!match) {
        throw new Error(`Invalid ISO date: ${isoDate}`);
    }

    return `${match[3]}/${match[2]}/${match[1]}`;
};

/** NIC UQC codes for the units TMS uses in sale invoices. */
const UQC_BY_UNIT: Record<string, string> = {
    nos: "NOS",
    no: "NOS",
    number: "NOS",
    numbers: "NOS",
    pcs: "PCS",
    pc: "PCS",
    piece: "PCS",
    pieces: "PCS",
    unit: "UNT",
    units: "UNT",
    kg: "KGS",
    kgs: "KGS",
    kilogram: "KGS",
    kilograms: "KGS",
    g: "GMS",
    gm: "GMS",
    gms: "GMS",
    gram: "GMS",
    grams: "GMS",
    ton: "TON",
    tonn: "TON",
    tonne: "TON",
    tonnes: "TON",
    mt: "TON",
    m: "MTR",
    mtr: "MTR",
    mtrs: "MTR",
    meter: "MTR",
    meters: "MTR",
    metre: "MTR",
    metres: "MTR",
    cm: "CMT",
    mm: "MMT",
    l: "LTR",
    ltr: "LTR",
    ltrs: "LTR",
    litre: "LTR",
    litres: "LTR",
    liter: "LTR",
    liters: "LTR",
    ml: "MLT",
    bag: "BAG",
    bags: "BAG",
    box: "BOX",
    boxes: "BOX",
    set: "SET",
    sets: "SET",
    pair: "PRS",
    pairs: "PRS",
    hr: "HRS",
    hrs: "HRS",
    hour: "HRS",
    hours: "HRS",
    day: "DAY",
    days: "DAY",
    sqm: "SQM",
    "sq.m": "SQM",
    cbm: "CBM",
    roll: "ROL",
    rolls: "ROL",
    bundle: "BDL",
    bundles: "BDL",
    dozen: "DOZ",
    dozens: "DOZ",
    quintal: "QTL",
    quintals: "QTL",
};

export const normalizeUqc = (unit: string | null | undefined): string => {
    const key = (unit ?? "").trim().toLowerCase();

    return UQC_BY_UNIT[key] ?? "NOS";
};

export const isServiceHsn = (hsn: string): boolean => hsn.trim().startsWith("99");

export const buildEInvoicePayload = (input: EInvoiceInput): EInvoicePayload => {
    const itemList = input.items.map(item => ({
        SlNo: String(item.slNo),
        PrdDesc: item.description,
        IsServc: item.isService ? ("Y" as const) : ("N" as const),
        HsnCd: item.hsn,
        Qty: round2(item.quantity),
        Unit: normalizeUqc(item.unit),
        UnitPrice: round2(item.unitPrice),
        TotAmt: round2(item.grossAmount),
        ...(item.discountAmount > 0 ? { Discount: round2(item.discountAmount) } : {}),
        AssAmt: round2(item.taxableAmount),
        GstRt: round2(item.gstRate),
        IgstAmt: round2(item.igstAmount),
        CgstAmt: round2(item.cgstAmount),
        SgstAmt: round2(item.sgstAmount),
        TotItemVal: round2(item.totalAmount),
    }));

    const assessable = round2(itemList.reduce((sum, item) => sum + item.AssAmt, 0));
    const igst = round2(itemList.reduce((sum, item) => sum + item.IgstAmt, 0));
    const cgst = round2(itemList.reduce((sum, item) => sum + item.CgstAmt, 0));
    const sgst = round2(itemList.reduce((sum, item) => sum + item.SgstAmt, 0));
    const itemTotal = round2(itemList.reduce((sum, item) => sum + item.TotItemVal, 0));

    const otherCharges = round2(input.totals.otherCharges);
    const roundOff = round2(input.totals.roundOff);
    const invoiceTotal = round2(itemTotal + otherCharges + roundOff);

    const buyerPin = Number(input.buyer.pin);

    return {
        Version: "1.1",
        TranDtls: {
            TaxSch: "GST",
            SupTyp: "B2B",
            RegRev: "N",
            IgstOnIntra: "N",
        },
        DocDtls: {
            Typ: "INV",
            No: input.invoiceNumber,
            Dt: toNicDate(input.invoiceDate),
        },
        SellerDtls: {
            Gstin: input.seller.gstin,
            LglNm: input.seller.legalName,
            TrdNm: input.seller.tradeName,
            Addr1: input.seller.address1,
            ...(input.seller.address2 ? { Addr2: input.seller.address2 } : {}),
            Loc: input.seller.location,
            Pin: Number(input.seller.pin),
            Stcd: input.seller.stateCode,
        },
        BuyerDtls: {
            Gstin: input.buyer.gstin,
            LglNm: input.buyer.legalName,
            ...(input.buyer.tradeName ? { TrdNm: input.buyer.tradeName } : {}),
            Pos: input.buyer.stateCode,
            Addr1: input.buyer.address,
            Loc: input.buyer.location,
            Pin: Number.isFinite(buyerPin) ? buyerPin : 999999,
            Stcd: input.buyer.stateCode,
            ...(input.buyer.phone ? { Ph: input.buyer.phone } : {}),
            ...(input.buyer.email ? { Em: input.buyer.email } : {}),
        },
        ItemList: itemList,
        ValDtls: {
            AssVal: assessable,
            CgstVal: cgst,
            SgstVal: sgst,
            IgstVal: igst,
            CesVal: 0,
            StCesVal: 0,
            Discount: 0,
            OthChrg: otherCharges,
            RndOffAmt: roundOff,
            TotInvVal: invoiceTotal,
        },
    };
};
