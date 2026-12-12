export type BankGuaranteeDashboardTab = "new-requests" | "live-pnb" | "live-bg-limit" | "live-sbi" | "live-yes" | "live-au" | "cancelled" | "rejected";
export type BankGuaranteeExportTab = BankGuaranteeDashboardTab | "all";

export const toFileArray = (value: unknown): string[] => {
    if (!value) return [];
    if (Array.isArray(value)) return value as string[];
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? (parsed as string[]) : [value];
        } catch {
            return [value];
        }
    }
    return [];
};

export type BankGuaranteeDashboardFilters = {
    tab?: BankGuaranteeDashboardTab;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    search?: string;
};

export interface BankGuaranteeDashboardRow {
    id: number;
    requestId: number;
    bgDate: Date | null;
    bgNo: string | null;
    beneficiaryName: string | null;
    tenderName: string | null;
    /** Tender/project name, or "Accounts/Admin" when neither is linked. */
    projectLabel: string | null;
    tenderNo: string | null;
    bidValidity: Date | null;
    amount: number | null;
    bgExpiryDate: Date | null;
    bgExpiryDateCoalesced: Date | null;
    bgClaimExpiryDate: Date | null;
    bgClaimPeriod: number | null;
    expiryDate: Date | null;
    bgChargesPaid: number | null;
    bgChargesCalculated: number | null;
    fdrNo: string | null;
    fdrValue: number | null;
    tenderStatus: string | null;
    expiry: Date | null;
    expiryStatus: string | null;
    bgStatus: string | null;
    /** Stage timer: Stage 1 = 12h, Stage 2 = BG Needed In hours. */
    timer: {
        remainingSeconds: number;
        status: "RUNNING" | "OVERDUE";
        deadline: Date;
    } | null;
    isOldEntry: boolean;
}

export interface BankGuaranteeDashboardCounts {
    "new-requests": number;
    "live-pnb": number;
    "live-bg-limit": number;
    "live-sbi": number;
    "live-yes": number;
    "live-au": number;
    cancelled: number;
    rejected: number;
    total: number;
}

export interface BankGuaranteeCardStats {
    bankStats: Record<
        string,
        {
            count: number;
            percentage: number;
            amount: number;
            fdrAmount10: number;
            fdrAmount15: number;
            fdrAmount100: number;
        }
    >;
    totalBgCount: number;
    totalBgAmount: number;
}
