import { normalizeUqc, round2, toNicDate } from "../einvoice/einvoice-payload.builder";
import type { EwayBillInput, EwayBillPayload } from "./ewaybill.types";

const cleanDigits = (value: string | null | undefined, maxLength: number): string | undefined => {
    const digits = (value ?? "").replace(/\D/g, "");

    return digits.length > 0 ? digits.slice(0, maxLength) : undefined;
};

const normalizeVehicleNumber = (value: string | null | undefined): string | undefined => {
    const normalized = (value ?? "").replace(/\s+/g, "").toUpperCase();

    return normalized.length > 0 ? normalized : undefined;
};

export const buildEwayBillPayload = (input: EwayBillInput): EwayBillPayload => {
    const isInterstate = input.seller.stateCode !== input.buyer.stateCode;

    const taxLines = input.items.map(item => {
        const gstAmount = round2(item.igstAmount + item.cgstAmount + item.sgstAmount);
        const cgst = isInterstate ? 0 : round2(gstAmount / 2);
        const sgst = isInterstate ? 0 : round2(gstAmount - cgst);
        const igst = isInterstate ? gstAmount : 0;

        return { cgst, sgst, igst };
    });

    const itemList = input.items.map((item, index) => ({
        itemNo: item.slNo ?? index + 1,
        productName: item.description.slice(0, 100),
        productDesc: item.description.slice(0, 100),
        hsnCode: item.hsn,
        quantity: round2(item.quantity),
        qtyUnit: normalizeUqc(item.unit),
        cgstRate: isInterstate ? 0 : round2(item.gstRate / 2),
        sgstRate: isInterstate ? 0 : round2(item.gstRate / 2),
        igstRate: isInterstate ? round2(item.gstRate) : 0,
        cessRate: 0,
        taxableAmount: round2(item.taxableAmount),
    }));

    const totalTaxable = round2(input.items.reduce((sum, item) => sum + item.taxableAmount, 0));
    const totalCgst = round2(taxLines.reduce((sum, line) => sum + line.cgst, 0));
    const totalSgst = round2(taxLines.reduce((sum, line) => sum + line.sgst, 0));
    const totalIgst = round2(taxLines.reduce((sum, line) => sum + line.igst, 0));

    const transport = input.transport;
    const transporterName = transport.transporterName?.trim() || undefined;
    const transporterId = transport.transporterGstin?.trim().toUpperCase() || undefined;
    const vehicleNo = normalizeVehicleNumber(transport.vehicleNumber);
    const lrNo = transport.lrNumber?.trim() || undefined;
    const lrDate = transport.lrDate ? toNicDate(transport.lrDate) : undefined;

    return {
        supplyType: input.supplyType,
        subSupplyType: input.subSupplyType,
        docType: input.docType,
        docNo: input.docNumber,
        docDate: toNicDate(input.docDate),
        fromGstin: input.seller.gstin,
        fromTrdName: input.seller.name,
        fromAddr1: input.seller.address.slice(0, 100),
        fromPlace: input.seller.location.slice(0, 50),
        fromPincode: Number(input.seller.pin),
        fromStateCode: input.seller.stateCode,
        ...(cleanDigits(input.seller.phone, 12) ? { fromPhone: cleanDigits(input.seller.phone, 12) } : {}),
        ...(input.seller.email ? { fromEmail: input.seller.email } : {}),
        toGstin: input.buyer.gstin,
        toTrdName: input.buyer.name.slice(0, 100),
        toAddr1: input.buyer.address.slice(0, 100),
        toPlace: input.buyer.location.slice(0, 50),
        toPincode: Number(input.buyer.pin),
        toStateCode: input.buyer.stateCode,
        ...(cleanDigits(input.buyer.phone, 12) ? { toPhone: cleanDigits(input.buyer.phone, 12) } : {}),
        ...(input.buyer.email ? { toEmail: input.buyer.email } : {}),
        actFromStateCode: input.seller.stateCode,
        actToStateCode: input.buyer.stateCode,
        totalValue: totalTaxable,
        cgstValue: totalCgst,
        sgstValue: totalSgst,
        igstValue: totalIgst,
        cessValue: round2(input.totals.cessAmount),
        cessNonAdvolValue: 0,
        totInvValue: round2(input.totals.invoiceTotal),
        transMode: transport.mode,
        transDistance: transport.distanceKm ?? 0,
        ...(transporterName ? { transporterName } : {}),
        ...(transporterId ? { transporterId } : {}),
        ...(lrNo ? { transDocNo: lrNo } : {}),
        ...(lrDate ? { transDocDate: lrDate } : {}),
        ...(vehicleNo ? { vehicleNo } : {}),
        ...(transport.mode === "1" ? { vehicleType: transport.vehicleType } : {}),
        transactionType: input.transactionType,
        itemList,
        ...(input.irn ? { irn: input.irn } : {}),
    };
};
