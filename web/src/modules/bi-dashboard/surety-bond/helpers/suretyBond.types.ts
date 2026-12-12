export type SuretyBondDashboardTab = "pending" | "created" | "rejected" | "expired" | "refunded";

export type SuretyBondTeamTab = "all" | "AC" | "DC";

export type SuretyBondDashboardFilters = {
    tab?: SuretyBondDashboardTab;
    teamId?: number;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    search?: string;
};

export interface SuretyBondDashboardRow {
    id: number;
    requestId: number;
    requestType: string | null;
    purpose: string | null;
    requestDate: Date | null;
    tenderNo: string | null;
    tenderName: string | null;
    tenderStatus: string | null;
    teamMember: string | null;
    requestedBy: string | null;
    emd: number | null;
    amount: number | null;
    bondAmount: number | null;
    utr: string | null;
    paymentStatus: string | null;
    paymentLinkExpired: boolean;
    bondType: "OFFLINE" | "ONLINE" | null;
    paymentLink: string | null;
    bondStartDate: Date | null;
    bondEndDate: Date | null;
    bondValidity: number | null;
    totalCharges: number | null;
    expiry: string;
    status: string | null;
    timer: {
        remainingSeconds: number;
        status: "RUNNING" | "OVERDUE" | "COMPLETED";
        deadline: Date | null;
    } | null;
    createdAt: Date | null;
}

export interface SuretyBondDashboardCounts {
    pending: number;
    created: number;
    rejected: number;
    expired: number;
    refunded: number;
}

export interface SuretyBondActionFormData {
    instrumentId: number;
    requestId: number;
    requestType: string | null;
    tenderNo: string | null;
    tenderName: string | null;
    amount: number | null;
    status: string;
    action: number;
    decision: "Accepted" | "Rejected" | null;
    utr: string | null;
    reason: string | null;
    bondType: "OFFLINE" | "ONLINE" | null;
    bondNo: string | null;
    paymentDateTime: Date | null;
    processedByName: string | null;
    processedAt: Date | null;
}

export interface SuretyBondViewData {
    requestId: number;
    instrumentId: number;
    instrumentType: string | null;
    tenderId: number | null;
    requestType: string | null;
    tenderNo: string | null;
    tenderName: string | null;
    requestDueDate: Date | null;
    requestPurpose: string | null;
    requestStatus: string | null;
    requestCreatedAt: Date | null;
    requestedByName: string | null;
    tenderStatusName: string | null;
    amount: number | null;
    issueDate: Date | null;
    expiryDate: Date | null;
    status: string | null;
    bondType: "OFFLINE" | "ONLINE" | null;
    paymentLink: string | null;
    applicationNo: string | null;
    bondNo: string | null;
    totalCharges: number | null;
    stampCharges: number | null;
    premiumCharges: number | null;
    processingCharges: number | null;
    bondDate: string | null;
    bondStartDate: string | null;
    bondEndDate: string | null;
    bondValidity: number | null;
    utr: string | null;
    paymentDateTime: Date | null;
    processedByName: string | null;
    processedAt: Date | null;
    nbiDocument: string[];
    indemnityAgreement: string[];
    suretyAuthorizationLetter: string[];
    suretyProposal: string[];
    suretyBond: string[];
}
