export const GST_STATE_NAMES: Record<string, string> = {
    "01": "Jammu and Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "25": "Daman and Diu",
    "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra",
    "28": "Andhra Pradesh",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman and Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory",
};

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;
const GSTIN_STATE_CODE_PATTERN = /^(0[1-9]|[12][0-9]|3[0-8]|97)$/;
const GSTIN_CHARACTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const normalizeGstin = (gstin: string | null | undefined): string =>
    (gstin ?? "").trim().toUpperCase();

/**
 * Validates a GSTIN's state code, format and checksum, returning its two-digit
 * state code when valid.
 */
export const getGstStateCode = (gstin: string | null | undefined): string | null => {
    const normalized = normalizeGstin(gstin);
    if (!GSTIN_PATTERN.test(normalized)) return null;

    const stateCode = normalized.slice(0, 2);
    if (!GSTIN_STATE_CODE_PATTERN.test(stateCode)) return null;

    let factor = 2;
    let sum = 0;
    for (let index = normalized.length - 2; index >= 0; index--) {
        const charIndex = GSTIN_CHARACTERS.indexOf(normalized[index]);
        if (charIndex < 0) return null;
        const product = factor * charIndex;
        sum += Math.floor(product / 36) + (product % 36);
        factor = factor === 2 ? 1 : 2;
    }

    const checksum = GSTIN_CHARACTERS[(36 - (sum % 36)) % 36];
    return checksum === normalized.at(-1) ? stateCode : null;
};

export const isValidGstin = (gstin: string | null | undefined): boolean =>
    getGstStateCode(gstin) !== null;

export const getGstStateNameByCode = (code: string | null | undefined): string | null => {
    const normalized = (code ?? "").trim();
    return normalized ? (GST_STATE_NAMES[normalized] ?? null) : null;
};

/**
 * Resolves the state name from the first two characters of a GSTIN. This is a
 * prefix lookup only (no checksum validation) because vendor GST numbers are
 * user-maintained and may not pass strict GSTIN validation.
 */
export const getGstStateNameFromGstin = (gstin: string | null | undefined): string | null => {
    const code = normalizeGstin(gstin).slice(0, 2);
    return code ? getGstStateNameByCode(code) : null;
};

export const getPanFromGstin = (gstin: string | null | undefined): string => {
    const normalized = normalizeGstin(gstin);
    return GSTIN_PATTERN.test(normalized) ? normalized.slice(2, 12) : "";
};
