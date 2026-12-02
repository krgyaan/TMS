export type VendorDocType = "po" | "vwo";

/** Vendor copy choice sent by the TL on approval. */
export interface VendorSendInput {
    sendCopy: boolean;
    emails?: string[];
    numbers?: string[];
}

export interface VendorRecipients {
    emails: string[];
    numbers: string[];
}

export type VendorSendStatus = "sent" | "nothing_to_send" | "already_sent";

export interface VendorSendResult {
    status: VendorSendStatus;
    emailSent: number;
    whatsappSent: number;
    failures: string[];
}
