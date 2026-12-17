import { BaseApiService } from "./base.service";

/** Root React Query key for vendor dispatch data; shared without importing the hooks. */
export const VENDOR_DISPATCH_QUERY_KEY = "vendor-dispatch";

export type VendorDocType = "po" | "vwo" | "si";

/** TL approval choice: whether to send the copy, and to which saved addresses. */
export interface VendorSendPayload {
    sendCopy: boolean;
    emails: string[];
    numbers: string[];
}

export interface VendorSendResult {
    status: "sent" | "nothing_to_send" | "already_sent";
    emailSent: number;
    emailQueued: number;
    whatsappSent: number;
    failures: string[];
}

/** Vendor dispatch can wait on several sequential WhatsApp sends. */
const DISPATCH_TIMEOUT_MS = 5 * 60 * 1000;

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

export interface VendorRecipientStore {
    tl: string[];
    accounts: string[];
}

export interface VendorRecipients {
    emails: string[];
    numbers: string[];
}

export interface VendorRecipientGroups {
    tl: VendorRecipients;
    accounts: VendorRecipients;
}

export interface VendorDispatchStatus {
    docType: VendorDocType;
    id: number;
    approved: boolean | null;
    copySentAt: string | null;
    savedEmails: string[];
    savedNumbers: string[];
    /** Choices grouped by who added them: Team Leader vs Accounts. */
    recipients: VendorRecipientGroups;
    /** Why saved recipients have not been sent yet, or null when there is nothing to explain. */
    pendingReason: "no_pdf" | "not_sent" | null;
    /** Why Accounts can no longer reject, or null when rejection is allowed. */
    rejectBlockedReason: "payment_done" | "invoice_received" | null;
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
        return this.post<VendorSendResult>(`/${docType}/${id}/copy`, body ?? {}, { timeout: DISPATCH_TIMEOUT_MS });
    }

    async sendPaymentDetails(
        docType: VendorDocType,
        id: number,
        body: { paymentRequestId: number; emails: string[]; numbers: string[] }
    ): Promise<VendorSendResult> {
        return this.post<VendorSendResult>(`/${docType}/${id}/payment`, body, { timeout: DISPATCH_TIMEOUT_MS });
    }
}

export const vendorDispatchApi = new VendorDispatchApiService();
