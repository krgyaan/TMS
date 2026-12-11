import { normalizeVendorEmails, normalizeVendorNumbers } from "./vendor-contacts.util";
import type { VendorRecipientStore, VendorRecipients } from "./vendor-dispatch.types";

/** Fresh store so callers never share a mutable default. */
export function emptyRecipientStore(): VendorRecipientStore {
    return { tl: [], accounts: [] };
}

/**
 * Reads a recipient column. The pre-0201 shape was a flat array; it is treated
 * as the Team Leader's list so a deploy can run before the migration.
 */
export function readRecipientStore(value: unknown): VendorRecipientStore {
    if (Array.isArray(value)) {
        return {
            tl: value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== ""),
            accounts: [],
        };
    }
    if (!value || typeof value !== "object") return emptyRecipientStore();

    const store = value as { tl?: unknown; accounts?: unknown };
    const readGroup = (group: unknown): string[] =>
        Array.isArray(group) ? group.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "") : [];

    return { tl: readGroup(store.tl), accounts: readGroup(store.accounts) };
}

/** Flat, de-duplicated email list used when sending. TL choices win the order. */
export function recipientEmails(store: VendorRecipientStore): string[] {
    return [...new Set([...store.tl, ...store.accounts].map(email => email.toLowerCase()))];
}

export function recipientNumbers(store: VendorRecipientStore): string[] {
    return [...new Set([...store.tl, ...store.accounts])];
}

/** Accounts additions that duplicate a TL choice or each other are dropped. */
export function mergeAccountEmails(store: VendorRecipientStore, additions: string[]): VendorRecipientStore {
    const tl = new Set(store.tl.map(email => email.toLowerCase()));
    const seen = new Set<string>();
    const accounts: string[] = [];
    for (const email of [...store.accounts, ...additions]) {
        const key = email.toLowerCase();
        if (tl.has(key) || seen.has(key)) continue;
        seen.add(key);
        accounts.push(key);
    }
    return { tl: store.tl, accounts };
}

export function mergeAccountNumbers(store: VendorRecipientStore, additions: string[]): VendorRecipientStore {
    const tl = new Set(store.tl);
    const seen = new Set<string>();
    const accounts: string[] = [];
    for (const number of [...store.accounts, ...additions]) {
        if (tl.has(number) || seen.has(number)) continue;
        seen.add(number);
        accounts.push(number);
    }
    return { tl: store.tl, accounts };
}

/** Keeps the TL choices and drops anything Accounts added. */
export function clearAccountAdditions(store: VendorRecipientStore): VendorRecipientStore {
    return { tl: store.tl, accounts: [] };
}

/** Validates the Stage 2 additions payload; anything not an array is treated as empty. */
export function normalizeVendorAdditions(raw: unknown): VendorRecipients {
    const input = (raw ?? {}) as { emails?: unknown; numbers?: unknown };
    return {
        emails: normalizeVendorEmails(input.emails),
        numbers: normalizeVendorNumbers(input.numbers),
    };
}
