import { BaseApiService } from './base.service';
import type {
    CreateDeliveryChallanDTO,
    ItemCodeReadiness,
    DeliveryChallanTab,
    DeliveryChallanTabCounts,
    WoBillingData,
} from '@/modules/operations/delivery-challans/helpers/deliveryChallan.types';
import axiosInstance from '@/lib/axios';

class DeliveryChallanApiService extends BaseApiService {
    constructor() {
        super('/delivery-challans');
    }

    async getWoBillingData(projectId: number): Promise<WoBillingData> {
        return this.get(`/wo-billing-data/${projectId}`);
    }

    async addWoAddress(
        type: "billing" | "shipping",
        data: { woDetailId: number; customerName: string; address: string; gst?: string },
    ): Promise<any> {
        return this.post(`/wo-addresses/${type}`, data);
    }

    async createDeliveryChallan(data: CreateDeliveryChallanDTO): Promise<any> {
        return this.post('/', data);
    }

    async getProjectDeliveryChallans(projectId: number): Promise<{ deliveryChallans: any[] }> {
        return this.get(`/project/${projectId}`);
    }

    async getItemCodeReadiness(projectId: number): Promise<ItemCodeReadiness> {
        return this.get(`/project/${projectId}/item-code-readiness`);
    }

    async getAllDeliveryChallans(section?: string, tab?: DeliveryChallanTab): Promise<{ deliveryChallans: any[] }> {
        const searchParams = new URLSearchParams();
        if (section) searchParams.set("section", section);
        if (tab) searchParams.set("tab", tab);
        const qs = searchParams.toString();
        return this.get(`/${qs ? `?${qs}` : ""}`);
    }

    async getTabCounts(section?: string): Promise<DeliveryChallanTabCounts> {
        const searchParams = new URLSearchParams();
        if (section) searchParams.set("section", section);
        const qs = searchParams.toString();
        return this.get(`/tab-counts${qs ? `?${qs}` : ""}`);
    }

    async getDeliveryChallanById(id: number): Promise<any> {
        return this.get(`/${id}`);
    }

    async retryPdfGeneration(id: number): Promise<{ status: "generated" | "unchanged"; version?: string }> {
        return this.post(`/${id}/pdf/retry`, {});
    }

    async updateBillingDetails(
        id: number,
        data: { billingCustomerName: string; billingAddress: string; billingGst: string },
    ): Promise<any> {
        return this.patch(`/${id}/billing-details`, data);
    }

    async updateDeliveryChallanStatus(id: number, data: { status: string; invoiceDocPaths?: string[] }): Promise<any> {
        return this.patch(`/${id}/status`, data);
    }

    async updateDeliveryChallan(id: number, data: Record<string, any>): Promise<any> {
        return this.patch(`/${id}`, data);
    }

    async updateDeliveryChallanFull(id: number, data: Record<string, any>): Promise<any> {
        return this.put(`/${id}`, data);
    }

    async submitTlApproval(
        id: number,
        data: { tlStatus: number; tlComment?: string; editFields?: unknown[]; rejectionFields?: unknown[]; vendorSend?: unknown },
    ): Promise<any> {
        return this.patch(`/${id}/tl-approval`, data);
    }

    async decideAccountApproval(
        id: number,
        data: { approve: boolean; remark?: string; vendorAdditions?: { emails?: string[]; numbers?: string[] } },
    ): Promise<any> {
        return this.put(`/${id}/approval`, data);
    }

    async approve(id: number): Promise<any> {
        return this.post(`/${id}/approve`, {});
    }

    async finalize(id: number): Promise<any> {
        return this.post(`/${id}/finalize`, {});
    }

    getDeliveryChallanPdfUrl(id: number, version?: string): string {
        const baseUrl = axiosInstance.defaults.baseURL || '';
        let url = `${baseUrl}/delivery-challans/${id}/pdf`;
        if (version) url += `?version=${encodeURIComponent(version)}`;
        return url;
    }

    async getPdfVersions(id: number): Promise<Record<string, { path: string; hash: string }>> {
        return this.get(`/${id}/pdf/versions`);
    }

    async deletePdfVersion(id: number, version: string): Promise<void> {
        return this.delete(`/${id}/pdf/versions/${encodeURIComponent(version)}`);
    }
}

export const deliveryChallanApi = new DeliveryChallanApiService();