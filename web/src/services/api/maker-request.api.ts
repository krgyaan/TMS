import { BaseApiService } from "./base.service";

class MakerRequestApiService extends BaseApiService {
    constructor() {
        super("/maker-requests");
    }

    async getAll() {
        return this.get<any[]>("/");
    }

    async getMyRequests() {
        return this.get<any[]>("/my");
    }

    async getById(id: number) {
        return this.get<any>(`/${id}`);
    }

    async create(data: any) {
        return this.post<any>("/", data);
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

    async uploadInvoiceAfterPayment(id: number, files: string[]) {
        return this.patch<any>(`/${id}/upload-invoice-after-payment`, { files });
    }
}

export const makerRequestApi = new MakerRequestApiService();
