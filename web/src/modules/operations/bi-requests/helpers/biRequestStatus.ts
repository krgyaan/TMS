export interface BiInstrumentRow {
    id: number;
    instrumentType: string;
    purpose: string | null;
    amount: string;
    status: string;
    fdrNo?: string | null;
    paymentAgainst?: string | null;
    poNumber?: string | null;
    woNumber?: string | null;
}

export interface BiRequestRow {
    id: number;
    tenderNo: string;
    projectName: string | null;
    purpose: string;
    amountRequired: string;
    status: string | null;
    createdAt: string | null;
    requestedByName?: string | null;
    projectId?: number | null;
    instruments: BiInstrumentRow[];
}

/** One flattened row per instrument (used by the global BI Requests list). */
export interface BiRequestInstrumentRow {
    id: number;
    projectId: number | null;
    tenderNo: string;
    projectName: string | null;
    requestedByName?: string | null;
    createdAt: string | null;
    instrumentId: number;
    instrumentType: string;
    instrumentPurpose: string | null;
    instrumentAmount: string;
    instrumentStatus: string;
    fdrNo?: string | null;
    paymentAgainst?: string | null;
    poNumber?: string | null;
    woNumber?: string | null;
}

export const BG_STATUS_LABELS: Record<string, string> = {
    PENDING: "Pending",
    ACCOUNTS_FORM_ACCEPTED: "Format Accepted",
    ACCOUNTS_FORM_REJECTED: "Rejected",
    BG_CREATED: "Created",
    FDR_DETAILS_CAPTURED: "SFMS Submitted",
    FOLLOWUP_INITIATED: "Followup Initiated",
    EXTENSION_REQUESTED: "Extension Request",
    RETURN_VIA_COURIER: "Returned via courier",
    CANCELLATION_REQUESTED: "Cancellation Request",
    BG_CANCELLATION_CONFIRMED: "BG Cancelled",
    FDR_CANCELLED_CONFIRMED: "FDR released",
    RETURNED_VIA_COURIER: "Returned via courier",
    BG_CANCELLED: "BG Cancelled",
    FDR_CANCELLED: "FDR released",
};

export const FDR_STATUS_LABELS: Record<string, string> = {
    PENDING: "Pending",
    ACCOUNTS_FORM_REJECTED: "FDR Rejected",
    FOLLOWUP_INITIATED: "Followup Initiated",
    RETURN_VIA_COURIER: "Returned via courier",
    RETURN_VIA_BANK_TRANSFER: "Returned via Bank Transfer",
    SETTLED_WITH_PROJECT: "Settled with Project Account",
    CANCELLATION_REQUESTED: "FDR Cancellation request sent to branch",
    CANCELLED: "FDR Cancelled at Branch",
};

export const DD_STATUS_LABELS: Record<string, string> = {
    PENDING: "Pending",
    ACCOUNTS_FORM_ACCEPTED: "DD Created",
    ACCOUNTS_FORM_REJECTED: "DD Rejected",
    FOLLOWUP_INITIATED: "Followup Initiated",
    RETURN_VIA_COURIER: "Returned via courier",
    RETURN_VIA_BANK_TRANSFER: "Returned via Bank Transfer",
    SETTLED_WITH_PROJECT: "Settled with Project Account",
    CANCELLATION_REQUESTED: "DD Cancellation request sent to branch",
    CANCELLED: "DD Cancelled at Branch",
};

export const CHEQUE_STATUS_LABELS: Record<string, string> = {
    PENDING: "Pending",
    ACCOUNTS_FORM_ACCEPTED: "Cheque Created",
    ACCOUNTS_FORM_REJECTED: "Cheque Rejected",
    FOLLOWUP_INITIATED: "Followup Initiated",
    STOP_REQUESTED: "Cheque Stopped via Bank",
    DEPOSITED_IN_BANK: "Deposited in Bank",
    PAID_VIA_BANK_TRANSFER: "Paid via Bank Transfer",
    CANCELLED_TORN: "Returned/Cancelled/Torn by Party",
    CANCELLED: "Cancelled",
};

export const titleCaseStatus = (status: string) =>
    status
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/\b\w/g, (char) => char.toUpperCase());

export const formatStatusLabel = (status?: string | null, instrumentType?: string | null) => {
    if (!status) return "-";
    const label = instrumentType === "BG" ? BG_STATUS_LABELS[status] : undefined;
    return label ?? titleCaseStatus(status);
};

export const formatFdrStatus = (status?: string | null, fdrNo?: string | null) => {
    if (!status) return "-";
    if (status === "ACCOUNTS_FORM_ACCEPTED") {
        return fdrNo ? "FDR Created" : "FDR Accepted";
    }
    return FDR_STATUS_LABELS[status] ?? titleCaseStatus(status);
};

export const formatInstrumentStatus = (instrument?: BiInstrumentRow | null) => {
    if (!instrument) return "-";
    if (instrument.instrumentType === "FDR") {
        return formatFdrStatus(instrument.status, instrument.fdrNo);
    }
    if (instrument.instrumentType === "DD") {
        return DD_STATUS_LABELS[instrument.status] ?? titleCaseStatus(instrument.status);
    }
    if (instrument.instrumentType === "Cheque") {
        return CHEQUE_STATUS_LABELS[instrument.status] ?? titleCaseStatus(instrument.status);
    }
    return formatStatusLabel(instrument.status, instrument.instrumentType);
};

export const pickInstrument = (row?: BiRequestRow | null): BiInstrumentRow | null =>
    row?.instruments?.find((instrument) => instrument.instrumentType !== "Cheque")
    ?? row?.instruments?.[0]
    ?? null;

/** e.g. "VE/VDEC_NEW_DELHI_TAC/2627/PO0459" -> "PO0459" */
export const shortDocNumber = (value?: string | null) => {
    if (!value) return "";
    const segments = value.split("/").map((s) => s.trim()).filter(Boolean);
    return segments.length > 0 ? segments[segments.length - 1] : "";
};
