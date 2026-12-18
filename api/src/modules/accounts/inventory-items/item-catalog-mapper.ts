import type { ItemTemplate, ItemTemplateField } from "@db/schemas/accounts/inventory-items.schema";
import type { CatalogCategory, CatalogField, CatalogItem, CatalogOption } from "./item-catalog";

export const formatFieldOptions = (options?: CatalogOption[]): string | null => {
    if (!options?.length) return null;
    return options
        .map(option => {
            const sep = option.value.includes(":") ? "::" : ":";
            const base = option.codeToken ? `${option.value}${sep}${option.codeToken}` : option.value;
            return option.helper ? `${base}||${option.helper}` : base;
        })
        .join("; ");
};

export const parseFieldOptions = (raw?: string | null): CatalogOption[] | undefined => {
    if (!raw?.trim()) return undefined;
    const parsed = raw
        .split(";")
        .map(entry => entry.trim())
        .filter(Boolean)
        .map((entry): CatalogOption => {
            const [mainPart, helperPart] = entry.split("||");
            const doubleColonIdx = mainPart.indexOf("::");
            let value: string;
            let codeToken: string | undefined;
            if (doubleColonIdx >= 0) {
                value = mainPart.slice(0, doubleColonIdx).trim();
                codeToken = mainPart.slice(doubleColonIdx + 2).trim() || undefined;
            } else if (/^\d+:\d+$/.test(mainPart.trim())) {
                value = mainPart.trim();
                codeToken = undefined;
            } else {
                const colonIndex = mainPart.indexOf(":");
                value = (colonIndex >= 0 ? mainPart.slice(0, colonIndex) : mainPart).trim();
                codeToken = colonIndex >= 0 ? mainPart.slice(colonIndex + 1).trim() : undefined;
            }
            const helper = helperPart?.trim() || undefined;
            return {
                value,
                ...(codeToken ? { codeToken } : {}),
                ...(helper ? { helper } : {}),
            };
        });
    return parsed.length ? parsed : undefined;
};

export const formatVisibilityRules = (field: CatalogField): string | null => {
    const parts: string[] = [];
    if (field.showWhen) {
        parts.push(`showWhen: ${field.showWhen.field}=${field.showWhen.value}`);
    }
    if (field.showWhenAll?.length) {
        parts.push(`showWhenAll: ${field.showWhenAll.map(c => `${c.field}=${c.value}`).join(" & ")}`);
    }
    if (field.showWhenAny?.length) {
        parts.push(`showWhenAny: ${field.showWhenAny.map(c => `${c.field}=${c.value}`).join(" | ")}`);
    }
    if (field.hideWhen?.length) {
        parts.push(`hideWhen: ${field.hideWhen.map(c => `${c.field}=${c.value}`).join(" | ")}`);
    }
    return parts.length ? parts.join("; ") : null;
};

const parseRuleConditions = (raw: string, separator: "&" | "|"): { field: string; value: string }[] =>
    raw
        .split(separator)
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => {
            const eqIdx = part.indexOf("=");
            if (eqIdx < 0) return null;
            return { field: part.slice(0, eqIdx).trim(), value: part.slice(eqIdx + 1).trim() };
        })
        .filter((item): item is { field: string; value: string } => Boolean(item?.field));

export const parseVisibilityRules = (
    raw?: string | null,
): Pick<CatalogField, "showWhen" | "showWhenAll" | "showWhenAny" | "hideWhen"> => {
    if (!raw?.trim()) return {};
    const result: Pick<CatalogField, "showWhen" | "showWhenAll" | "showWhenAny" | "hideWhen"> = {};
    for (const segment of raw.split(";").map(s => s.trim()).filter(Boolean)) {
        const colonIdx = segment.indexOf(":");
        if (colonIdx < 0) continue;
        const directive = segment.slice(0, colonIdx).trim();
        const body = segment.slice(colonIdx + 1).trim();
        if (directive === "showWhen") {
            const [first] = parseRuleConditions(body, "&");
            if (first) result.showWhen = first;
        } else if (directive === "showWhenAll") {
            const conditions = parseRuleConditions(body, "&");
            if (conditions.length) result.showWhenAll = conditions;
        } else if (directive === "showWhenAny") {
            const conditions = parseRuleConditions(body, "|");
            if (conditions.length) result.showWhenAny = conditions;
        } else if (directive === "hideWhen") {
            const conditions = parseRuleConditions(body, "|");
            if (conditions.length) result.hideWhen = conditions;
        }
    }
    return result;
};

export const formatUnitOptions = (units?: readonly string[]): string | null =>
    units?.length ? units.join(", ") : null;

export const parseUnitOptions = (raw?: string | null): string[] | undefined => {
    if (!raw?.trim()) return undefined;
    const list = raw.split(",").map(s => s.trim()).filter(Boolean);
    return list.length ? list : undefined;
};

export const formatConversionPairs = (pairs?: { from: string; to: string }[]): string | null => {
    if (pairs === undefined) return null;
    if (pairs.length === 0) return "NONE";
    return pairs.map(pair => `${pair.from}->${pair.to}`).join(", ");
};

export const parseConversionPairs = (raw?: string | null): { from: string; to: string }[] | undefined => {
    if (raw === null || raw === undefined || raw.trim() === "") return undefined;
    if (raw.trim().toUpperCase() === "NONE") return [];
    const pairs = raw
        .split(",")
        .map(entry => entry.trim())
        .filter(Boolean)
        .map(entry => {
            const arrowIdx = entry.indexOf("->");
            if (arrowIdx < 0) return null;
            return { from: entry.slice(0, arrowIdx).trim(), to: entry.slice(arrowIdx + 2).trim() };
        })
        .filter((pair): pair is { from: string; to: string } => Boolean(pair?.from && pair?.to));
    return pairs;
};

export const buildCatalogFromRows = (
    templates: ItemTemplate[],
    fields: ItemTemplateField[],
): { dc: CatalogCategory[]; ac: CatalogCategory[]; all: CatalogCategory[] } => {
    const fieldsByTemplate = new Map<number, CatalogField[]>();
    const sortedFields = [...fields].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    for (const row of sortedFields) {
        const mapped: CatalogField = {
            key: row.fieldKey,
            label: row.label,
            kind: row.kind as CatalogField["kind"],
            ...(row.isRequired ? { required: true } : {}),
            ...(parseFieldOptions(row.options) ? { options: parseFieldOptions(row.options) } : {}),
            ...(row.minValue !== null && row.minValue !== undefined ? { min: Number(row.minValue) } : {}),
            ...(row.minExclusive ? { minExclusive: true } : {}),
            ...(row.maxValue !== null && row.maxValue !== undefined ? { max: Number(row.maxValue) } : {}),
            ...(row.isInteger ? { integer: true } : {}),
            ...(row.suffix ? { suffix: row.suffix } : {}),
            ...(row.listColumn === "type" ? { listColumn: "type" as const } : {}),
            ...parseVisibilityRules(row.visibilityRules),
        };
        const existing = fieldsByTemplate.get(row.templateId) || [];
        existing.push(mapped);
        fieldsByTemplate.set(row.templateId, existing);
    }

    const activeTemplates = templates
        .filter(t => t.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);

    const dcMap = new Map<string, CatalogItem[]>();
    const acMap = new Map<string, CatalogItem[]>();

    for (const row of activeTemplates) {
        const item: CatalogItem = {
            name: row.itemName,
            ...(row.pending ? { pending: true } : {}),
            ...(row.hsnNotApplicable ? { hsnNotApplicable: true } : {}),
            ...(row.codeTemplate ? { codeTemplate: row.codeTemplate } : {}),
            ...(row.defaultHsn ? { defaultHsn: row.defaultHsn } : {}),
            ...(row.defaultHsnByField ? { defaultHsnByField: row.defaultHsnByField } : {}),
            ...(row.defaultUnit ? { defaultUnit: row.defaultUnit } : {}),
            ...(parseUnitOptions(row.unitOptions) ? { unitOptions: parseUnitOptions(row.unitOptions) } : {}),
            ...(row.unitOptionsByField ? { unitOptionsByField: row.unitOptionsByField } : {}),
            ...(row.defaultUnitByField ? { defaultUnitByField: row.defaultUnitByField } : {}),
            ...(parseConversionPairs(row.conversionPairs) !== undefined
                ? { conversionPairs: parseConversionPairs(row.conversionPairs) }
                : {}),
            ...(row.conversionPairsByField ? { conversionPairsByField: row.conversionPairsByField } : {}),
            fields: fieldsByTemplate.get(row.id) || [],
        };
        const targetMap = row.itemGroup.toUpperCase() === "AC" ? acMap : dcMap;
        const list = targetMap.get(row.category) || [];
        list.push(item);
        targetMap.set(row.category, list);
    }

    const dc: CatalogCategory[] = [...dcMap.entries()].map(([name, items]) => ({ name, items }));
    const ac: CatalogCategory[] = [...acMap.entries()].map(([name, items]) => ({ name, items }));
    return { dc, ac, all: [...dc, ...ac] };
};
