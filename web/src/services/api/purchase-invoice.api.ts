import { BaseApiService } from "./base.service";

class PurchaseInvoiceApiService extends BaseApiService {
    constructor() {
        super("/project-purchase-invoices");
    }

    async getAll(status?: string) {
        return this.get<any[]>("/", { params: status ? { status } : undefined });
    }

    async getTabCounts() {
        return this.get<{ pending: number; approved: number; rejected: number }>("/tab-counts");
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

    async setApproval(id: number, data: { approve: boolean; remark?: string }) {
        return this.put<any>(`/${id}/approval`, data);
    }
}

export const purchaseInvoiceApi = new PurchaseInvoiceApiService();
