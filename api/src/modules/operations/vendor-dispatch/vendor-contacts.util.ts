import { BadRequestException } from "@nestjs/common";

import type { VendorDocType, VendorRecipients, VendorSendInput } from "./vendor-dispatch.types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseVendorDocType(value: string): VendorDocType {
    if (value === "po" || value === "vwo" || value === "si") return value;
    throw new BadRequestException("Document type must be 'Purchase Order', 'Work Order' or 'Sales Invoice'");
}

export function normalizeVendorEmails(raw: unknown): string[] {
    const invalid: string[] = [];
    const emails = new Set<string>();
    for (const item of Array.isArray(raw) ? raw : []) {
        const email = String(item ?? "").trim().toLowerCase();
        if (!email) continue;
        if (!EMAIL_PATTERN.test(email)) {
            invalid.push(email);
            continue;
        }
        emails.add(email);
    }
    if (invalid.length > 0) {
        throw new BadRequestException(`Invalid email address: ${invalid.join(", ")}`);
    }
    return [...emails];
}

/** Indian 10-digit mobiles get the 91 prefix; other numbers must include a country code. */
export function normalizeVendorNumber(raw: string): string | null {
    const digits = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
    if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
    if (digits.length >= 11 && digits.length <= 15) return digits;
    return null;
}

export function normalizeVendorNumbers(raw: unknown): string[] {
    const invalid: string[] = [];
    const numbers = new Set<string>();
    for (const item of Array.isArray(raw) ? raw : []) {
        const text = String(item ?? "").trim();
        if (!text) continue;
        const normalized = normalizeVendorNumber(text);
        if (!normalized) {
            invalid.push(text);
            continue;
        }
        numbers.add(normalized);
    }
    if (invalid.length > 0) {
        throw new BadRequestException(`Invalid WhatsApp number: ${invalid.join(", ")}`);
    }
    return [...numbers];
}

/**
 * Validates the TL approval choice. Only a "Yes" with at least one contact
 * keeps recipients; anything else saves nothing.
 */
export function parseVendorSendInput(raw: unknown): VendorRecipients {
    const none: VendorRecipients = { emails: [], numbers: [] };
    if (!raw || typeof raw !== "object") return none;

    const input = raw as Partial<VendorSendInput>;
    if (!input.sendCopy) return none;

    const recipients: VendorRecipients = {
        emails: normalizeVendorEmails(input.emails),
        numbers: normalizeVendorNumbers(input.numbers),
    };
    if (recipients.emails.length === 0 && recipients.numbers.length === 0) {
        throw new BadRequestException("Select or add at least one email or WhatsApp number, or choose not to send the copy");
    }
    return recipients;
}
