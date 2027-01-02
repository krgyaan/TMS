import axiosInstance from '@/lib/axios';
import type {
    CreateVendorWorkOrderDTO,
    SetVwoApprovalDTO,
    UpdateVendorWorkOrderDTO
} from "@/modules/operations/vendor-work-orders/helpers/vwoForm.types";
import { BaseApiService } from "./base.service";
import type { VendorSendPayload } from "./vendor-dispatch.api";

class VendorWorkOrderApiService extends BaseApiService {
    constructor() {
        super("/vendor-work-orders");
    }

    async getAll(status?: string, section?: string) {
        const searchParams = new URLSearchParams();
        if (status) searchParams.set('status', status);
        if (section) searchParams.set('section', section);
        const qs = searchParams.toString();
        return this.get<any[]>(`/${qs ? `?${qs}` : ''}`);
    }

    async getApprovalCounts(section?: string): Promise<{
        pending: number;
        tlPending: number;
        accountsPending: number;
        approved: number;
        rejected: number;
        new: number;
        closed: number;
        invoicePending: number;
        readyToClose: number;
    }> {
        const searchParams = new URLSearchParams();
        if (section) searchParams.set('section', section);
        const qs = searchParams.toString();
        return this.get(`/approval-counts${qs ? `?${qs}` : ''}`);
    }

    async setApproval(id: number, data: SetVwoApprovalDTO): Promise<any> {
        return this.put(`/${id}/approval`, data);
    }

    async submitTlApproval(
        id: number,
        data: {
            tlStatus: 1 | 2 | 3;
            tlComment?: string;
            rejectionFields?: Array<{ field: string; label?: string; remark: string }>;
            editFields?: Array<{ field: string; label?: string; oldValue: string; newValue: string; remark?: string }>;
            vendorSend?: VendorSendPayload;
        }
    ): Promise<any> {
        const res = await axiosInstance.patch(`/purchase-orders/wo/${id}/tl-approval`, data);
        return res.data;
    }

    async getById(id: number) {
        return this.get<any>(`/${id}`);
    }

    async getClosureData(id: number) {
        return this.get<any>(`/${id}/closure`);
    }

    async bulkCreatePaymentRequests(id: number, items: any[]) {
        return this.post<any>(`/${id}/bulk-payment-requests`, { items });
    }

    async bulkCreatePurchaseInvoices(id: number, items: any[]) {
        return this.post<any>(`/${id}/bulk-purchase-invoices`, { items });
    }

    async updatePaymentRequest(vwoId: number, prId: number, data: any) {
        return this.put<any>(`/${vwoId}/payment-requests/${prId}`, data);
    }

    async deletePaymentRequest(vwoId: number, prId: number) {
        return this.delete<any>(`/${vwoId}/payment-requests/${prId}`);
    }

    async updatePurchaseInvoice(vwoId: number, piId: number, data: any) {
        return this.put<any>(`/${vwoId}/purchase-invoices/${piId}`, data);
    }

    async deletePurchaseInvoice(vwoId: number, piId: number) {
        return this.delete<any>(`/${vwoId}/purchase-invoices/${piId}`);
    }

    async getByProject(projectId: number) {
        return this.get<any[]>(`/project/${projectId}`);
    }

    async create(data: CreateVendorWorkOrderDTO) {
        return this.post<any, CreateVendorWorkOrderDTO>("/", data);
    }

    async update(id: number, data: UpdateVendorWorkOrderDTO) {
        return this.put<any, UpdateVendorWorkOrderDTO>(`/${id}`, data);
    }

    async getNextWONumber(projectName?: string) {
        const params = projectName ? `?projectName=${encodeURIComponent(projectName)}` : "";
        return this.get<string>(`/next-number${params}`);
    }

    getPdfDownloadUrl(id: number, version?: string): string {
        const baseUrl = axiosInstance.defaults.baseURL || '';
        let url = `${baseUrl}/vendor-work-orders/${id}/pdf`;
        if (version) url += `?version=${encodeURIComponent(version)}`;
        return url;
    }

    async getPdfVersions(id: number) {
        return this.get<Record<string, { path: string; hash: string }>>(`/${id}/pdf/versions`);
    }

    async retryPdfGeneration(id: number): Promise<{ status: "generated" | "unchanged"; version?: string }> {
        return this.post(`/${id}/pdf/retry`, {});
    }

    async deletePdfVersion(id: number, version: string) {
        return this.delete<{ path: string; hash: string }>(`/${id}/pdf/versions/${encodeURIComponent(version)}`);
    }

    async getPdfUrl(id: number, version?: string) {
        const params = version ? `?version=${encodeURIComponent(version)}` : "";
        return this.get<{ path: string; filename: string }>(`/${id}/pdf${params}`);
    }

    async getClosureStatus(id: number): Promise<any> {
        return this.get(`/${id}/closure-status`);
    }

    async close(id: number, closureNote: string): Promise<void> {
        return this.post(`/${id}/close`, { closureNote });
    }
}

export const vendorWorkOrderApi = new VendorWorkOrderApiService();
