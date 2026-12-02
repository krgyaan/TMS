import { BaseApiService } from "./base.service";

export type VendorDocType = "po" | "vwo";

/** TL approval choice: whether to send the copy, and to which saved addresses. */
export interface VendorSendPayload {
    sendCopy: boolean;
    emails: string[];
    numbers: string[];
}

export interface VendorSendResult {
    status: "sent" | "nothing_to_send" | "already_sent";
    emailSent: number;
    whatsappSent: number;
    failures: string[];
}

export interface VendorTrailEntry {
    channel: "email" | "whatsapp";
    eventType: string | null;
    recipients: string[];
    status: string | null;
    error: string | null;
    paymentRequestId: number | null;
    sentAt: string | null;
    createdAt: string | null;
}

export interface VendorDispatchStatus {
    docType: VendorDocType;
    id: number;
    approved: boolean | null;
    copySentAt: string | null;
    savedEmails: string[];
    savedNumbers: string[];
    trail: VendorTrailEntry[];
}

class VendorDispatchApiService extends BaseApiService {
    constructor() {
        super("/vendor-dispatch");
    }

    async getStatus(docType: VendorDocType, id: number): Promise<VendorDispatchStatus> {
        return this.get<VendorDispatchStatus>(`/${docType}/${id}`);
    }

    /** Empty body sends to the saved addresses that have not received the copy yet (also used for resend). */
    async sendCopy(docType: VendorDocType, id: number, body?: { emails?: string[]; numbers?: string[] }): Promise<VendorSendResult> {
        return this.post<VendorSendResult>(`/${docType}/${id}/copy`, body ?? {});
    }

    async sendPaymentDetails(
        docType: VendorDocType,
        id: number,
        body: { paymentRequestId: number; emails: string[]; numbers: string[] }
    ): Promise<VendorSendResult> {
        return this.post<VendorSendResult>(`/${docType}/${id}/payment`, body);
    }
}

export const vendorDispatchApi = new VendorDispatchApiService();
