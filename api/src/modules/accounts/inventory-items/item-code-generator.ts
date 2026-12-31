import { fieldIsVisible, findCatalogItem, type CatalogCategory, type CatalogField } from "./item-catalog-mapper";

const safeTokenPattern = /^[A-Za-z0-9.+%:_-]+$/;

export type TemplatedItemCodeResult = {
    code?: string;
    error?: string;
};

export const normalizeCapacityToken = (raw: string): string | undefined => {
    const match = raw.trim().match(/^(\d+)(?:\.(\d+))?$/);
    if (!match) return undefined;
    const integer = match[1].replace(/^0+(?=\d)/, "");
    const fraction = (match[2] || "").replace(/0+$/, "");
    return fraction ? `${integer}.${fraction}` : integer;
};

const sanitizeCodeToken = (raw: string): string | undefined => {
    const cleaned = raw
        .trim()
        .replace(/\s+/g, "-")
        .replace(/[^A-Za-z0-9.+%:_-]+/g, "-")
        .replace(/-{2,}/g, "-")
        .replace(/^-+|-+$/g, "");
    return cleaned && safeTokenPattern.test(cleaned) ? cleaned : undefined;
};

const resolveField = (fields: CatalogField[], key: string): CatalogField | undefined =>
    fields.find(candidate => candidate.key === key)
    ?? fields.find(candidate => candidate.key.toLowerCase() === key.toLowerCase());

const resolveSpecValue = (specifications: Record<string, string>, field: CatalogField | undefined, key: string): string | undefined => {
    if (specifications[key] !== undefined) return specifications[key];
    if (field && specifications[field.key] !== undefined) return specifications[field.key];
    const lowerKey = key.toLowerCase();
    const matchKey = Object.keys(specifications).find(k => k.toLowerCase() === lowerKey);
    return matchKey ? specifications[matchKey] : undefined;
};

const tokenFor = (field: CatalogField | undefined, key: string, raw: string): string | undefined => {
    const configured = field?.options?.find(option => option.value === raw)?.codeToken;
    const rawToken = configured?.trim() || (key === "colourCode" ? raw.trim().replace(/[^a-z0-9-]/gi, "").toUpperCase() : raw.trim().replace(/\s+/g, "-").toUpperCase());
    return sanitizeCodeToken(rawToken);
};

const withFieldSuffix = (
    token: string,
    suffix: string | undefined,
    segment: string,
    placeholderEndIndex: number,
): string => {
    const cleanSuffix = suffix?.trim().replace(/\s+/g, "");
    if (!cleanSuffix) return token;
    const afterText = segment.slice(placeholderEndIndex);
    if (afterText.toLowerCase().startsWith(cleanSuffix.toLowerCase())) return token;
    if (token.toLowerCase().endsWith(cleanSuffix.toLowerCase())) return token;
    return `${token}${cleanSuffix}`;
};

const resolveSegment = (
    segment: string,
    item: NonNullable<ReturnType<typeof findCatalogItem>>,
    specifications: Record<string, string>,
    fail: (message: string) => void,
): string | null => {
    const matches = [...segment.matchAll(/\{([A-Za-z0-9_]+)\}/g)];
    if (!matches.length) return segment;

    const omittedKeys = new Set<string>();
    const valuesByKey = new Map<string, string>();

    for (const match of matches) {
        const key = match[1];
        const configured = resolveField(item.fields, key);
        if (configured && !fieldIsVisible(specifications, configured)) {
            omittedKeys.add(key);
            continue;
        }
        const raw = resolveSpecValue(specifications, configured, key)?.trim();
        if (!raw) {
            if (configured && !configured.required) {
                omittedKeys.add(key);
                continue;
            }
            if (!configured) {
                fail(`Code template references unknown field "{${key}}". Update the template in Item Catalog.`);
            } else {
                fail(`Select all code-forming options to generate the item code (missing: ${configured.label || key})`);
            }
            return null;
        }
        const baseToken = configured?.kind === "number"
            ? normalizeCapacityToken(raw)
            : tokenFor(configured, configured?.key || key, raw);
        if (!baseToken) {
            const label = configured?.label || key;
            fail(configured?.kind === "number"
                ? `${label} must be a valid number to generate the item code`
                : `${label} value "${raw}" cannot be converted into a valid item code token`);
            return null;
        }
        const placeholderEnd = (match.index ?? 0) + match[0].length;
        const token = withFieldSuffix(baseToken, configured?.suffix, segment, placeholderEnd);
        valuesByKey.set(key, token);
    }

    if (omittedKeys.size === matches.length) return null;

    if (omittedKeys.size === 0) {
        return segment.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, key: string) => valuesByKey.get(key) ?? "");
    }

    // Compound segment with some hidden/optional fields omitted:
    // drop omitted placeholders along with their adjacent joiner separator (e.g. `x` or `-`).
    const SENTINEL = "\u0000";
    const replaced = segment.replace(/\{([A-Za-z0-9_]+)\}/g, (_m, key: string) =>
        omittedKeys.has(key) ? SENTINEL : (valuesByKey.get(key) ?? ""),
    );
    const cleaned = replaced
        .replace(new RegExp(`([xX-])${SENTINEL}(?=[xX-]|$)`, "g"), "")
        .replace(new RegExp(`${SENTINEL}([xX-])`, "g"), "")
        .replace(new RegExp(SENTINEL, "g"), "")
        .replace(/^[xX-]+|[xX-]+$/g, "");
    return cleaned || null;
};

export const generateTemplatedItemCodeResult = (category: string, itemName: string, specifications: Record<string, string>, catalog: CatalogCategory[] = []): TemplatedItemCodeResult => {
    const item = findCatalogItem(category, itemName, catalog);
    if (!item?.codeTemplate) return { error: `Item "${itemName}" does not have a code template` };
    let complete = true;
    let firstError: string | undefined;
    const fail = (message: string) => {
        complete = false;
        if (!firstError) firstError = message;
    };

    const segments = item.codeTemplate.split("/").flatMap(segment => {
        const resolved = resolveSegment(segment, item, specifications, fail);
        return resolved ? [resolved] : [];
    });
    const code = segments.join("/");
    if (!complete) return { error: firstError || "Select all code-forming options to generate the item code" };
    if (!code.length) return { error: "Generated item code is empty. Check the code template in Item Catalog." };
    if (code.length > 80) return { error: `Generated item code is ${code.length} characters (maximum is 80). Shorten the code template or option codes.` };
    return { code };
};

export const generateTemplatedItemCode = (category: string, itemName: string, specifications: Record<string, string>, catalog: CatalogCategory[] = []): string | undefined =>
    generateTemplatedItemCodeResult(category, itemName, specifications, catalog).code;

export const getItemCodePreview = (category: string, itemName: string, specifications: Record<string, string>, catalog: CatalogCategory[] = []): string => {
    const item = findCatalogItem(category, itemName, catalog);
    if (!item) return "Select all options to generate the code";
    if (!item.codeTemplate) return "ITM sequence assigned on save";
    const result = generateTemplatedItemCodeResult(category, itemName, specifications, catalog);
    return result.code || result.error || "Select all options to generate the code";
};
