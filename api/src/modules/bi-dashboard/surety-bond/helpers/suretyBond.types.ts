export type SuretyBondDashboardTab = 'pending' | 'created' | 'rejected' | 'expired' | 'refunded';

export type SuretyBondTeamTab = 'all' | 'AC' | 'DC';

export type SuretyBondDashboardFilters = {
    tab?: SuretyBondDashboardTab;
    teamId?: number;
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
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
    bondType: 'OFFLINE' | 'ONLINE' | null;
    paymentLink: string | null;
    bondStartDate: Date | null;
    bondEndDate: Date | null;
    bondValidity: number | null;
    totalCharges: number | null;
    expiry: string;
    status: string | null;
    timer: {
        remainingSeconds: number;
        status: 'RUNNING' | 'OVERDUE' | 'COMPLETED';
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
