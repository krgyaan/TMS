import { BaseApiService } from "./base.service";
import type { PaginatedResult } from "@/types/api.types";
import type {
    PaymentRequestListParams,
    PaymentRequestRow,
    PaymentRequestTabCounts,
} from "@/modules/operations/payment-requests/helpers/paymentRequest.types";

class PaymentRequestApiService extends BaseApiService {
    constructor() {
        super("/project-payment-requests");
    }

    async getAll(params?: PaymentRequestListParams) {
        const search = new URLSearchParams();
        if (params?.page) search.set("page", String(params.page));
        if (params?.limit) search.set("limit", String(params.limit));
        if (params?.search) search.set("search", params.search);
        if (params?.status) search.set("status", params.status);
        if (params?.section) search.set("section", params.section);
        if (params?.type) search.set("type", params.type);
        if (params?.teamId) search.set("teamId", String(params.teamId));
        if (params?.sortBy) search.set("sortBy", params.sortBy);
        if (params?.sortOrder) search.set("sortOrder", params.sortOrder);

        const queryString = search.toString();
        return this.get<PaginatedResult<PaymentRequestRow>>(queryString ? `?${queryString}` : "");
    }

    async getCounts(params?: Pick<PaymentRequestListParams, "search" | "section" | "type" | "teamId">) {
        const search = new URLSearchParams();
        if (params?.search) search.set("search", params.search);
        if (params?.section) search.set("section", params.section);
        if (params?.type) search.set("type", params.type);
        if (params?.teamId) search.set("teamId", String(params.teamId));

        const queryString = search.toString();
        return this.get<PaymentRequestTabCounts>(`/counts${queryString ? `?${queryString}` : ""}`);
    }

    async getById(id: number) {
        return this.get<any>(`/${id}`);
    }

    async getByProject(projectId: number) {
        return this.get<any[]>(`/project/${projectId}`);
    }

    async create(data: any) {
        return this.post<any>("/", data);
    }

    async update(id: number, data: any) {
        return this.put<any>(`/${id}`, data);
    }

    async getNextNumber(projectName?: string) {
        const params = projectName ? `?projectName=${encodeURIComponent(projectName)}` : "";
        return this.get<string>(`/next-number${params}`);
    }

    // ── Beneficiary endpoints ──

    async getBeneficiaries() {
        return this.get<any[]>("/beneficiaries");
    }

    async createBeneficiary(data: any) {
        return this.post<any>("/beneficiaries", data);
    }

    async getBeneficiary(id: number) {
        return this.get<any>(`/beneficiaries/${id}`);
    }

    async updateBeneficiary(id: number, data: any) {
        return this.put<any>(`/beneficiaries/${id}`, data);
    }

    async updateStatus(
        id: number,
        data: {
            status: string;
            utrNumber?: string;
            rejectionReason?: string;
            amount?: number | string;
            basicAmount?: number | string;
            gstPercentage?: number | string;
            gstAmount?: number | string;
            principalAmount?: number | string;
            interestAmount?: number | string;
            tdsPercentage?: number | string;
            tdsAmount?: number | string;
            totalAmount?: number | string;
            uploadInvoice?: string[];
        },
    ) {
        return this.patch<any>(`/${id}/status`, data);
    }

    async revertStatus(id: number, data: { status: string; remark: string }) {
        return this.patch<any>(`/${id}/revert`, data);
    }

    async uploadInvoiceAfterPayment(id: number, files: string[]) {
        return this.patch<any>(`/${id}/upload-invoice-after-payment`, { files });
    }
}

export const paymentRequestApi = new PaymentRequestApiService();
