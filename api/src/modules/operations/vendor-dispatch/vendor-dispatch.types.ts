export type VendorDocType = "po" | "vwo" | "si";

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

/**
 * Stored jsonb shape of one recipient column. `tl` holds the Team Leader's
 * choices, `accounts` holds what Accounts added at Stage 2. Accounts can never
 * remove a `tl` entry.
 */
export interface VendorRecipientStore {
    tl: string[];
    accounts: string[];
}

/** Raw Stage 2 additions accepted from the Accounts approval request. */
export interface VendorRecipientAdditions {
    emails?: unknown;
    numbers?: unknown;
}

export type VendorSendStatus = "sent" | "nothing_to_send" | "already_sent";

export interface VendorSendResult {
    status: VendorSendStatus;
    /** Confirmed delivered emails only; queue acceptance is reported in emailQueued. */
    emailSent: number;
    /** Emails accepted by the mail queue but not yet confirmed as delivered. */
    emailQueued: number;
    whatsappSent: number;
    failures: string[];
}
