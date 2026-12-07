export type SuretyBondDashboardTab = 'all' | 'online' | 'offline' | 'expiring';

export type SuretyBondDashboardFilters = {
    tab?: SuretyBondDashboardTab;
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
    tenderNo: string | null;
    tenderName: string | null;
    tenderStatus: string | null;
    requestedBy: string | null;
    amount: number | null;
    bondType: 'OFFLINE' | 'ONLINE' | null;
    paymentLink: string | null;
    bondStartDate: Date | null;
    bondEndDate: Date | null;
    bondValidity: number | null;
    totalCharges: number | null;
    expiry: string;
    status: string | null;
    createdAt: Date | null;
}

export interface SuretyBondDashboardCounts {
    all: number;
    online: number;
    offline: number;
    expiring: number;
}
