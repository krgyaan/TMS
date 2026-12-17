const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmailInput(raw: string): string | null {
    const email = raw.trim().toLowerCase();
    return EMAIL_PATTERN.test(email) ? email : null;
}

/** Same rule as the API: 10-digit Indian mobiles get the 91 prefix, other numbers need a country code. */
export function normalizeNumberInput(raw: string): string | null {
    const digits = raw.replace(/\D/g, "").replace(/^0+/, "");
    if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
    if (digits.length >= 11 && digits.length <= 15) return digits;
    return null;
}

export function formatWhatsappNumber(number: string): string {
    return number.startsWith("91") && number.length === 12 ? `+91 ${number.slice(2)}` : `+${number}`;
}

export function uniqueStrings(values: Array<string | null | undefined>): string[] {
    return [...new Set(values.filter((value): value is string => !!value))];
}
