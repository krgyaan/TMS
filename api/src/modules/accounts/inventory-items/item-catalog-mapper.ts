import type { ItemTemplate, ItemTemplateField } from "@db/schemas/accounts/inventory-items.schema";

export type CatalogOption = { value: string; codeToken?: string; helper?: string };
export type CatalogField = {
    key: string;
    label: string;
    kind: "select" | "number" | "text";
    required?: boolean;
    options?: CatalogOption[];
    min?: number;
    minExclusive?: boolean;
    max?: number;
    integer?: boolean;
    suffix?: string;
    showWhen?: { field: string; value: string };
    listColumn?: "type";
    hideWhen?: { field: string; value: string }[];
    showWhenAll?: { field: string; value: string }[];
    showWhenAny?: { field: string; value: string }[];
};
export type CatalogConversionPair = {
    from: string;
    to: string;
    factor?: number;
    formula?: string;
};
export type CatalogItem = {
    name: string;
    pending?: boolean;
    hsnNotApplicable?: boolean;
    fields: CatalogField[];
    codeTemplate?: string;
    defaultUnit?: string;
    legacyTypes?: string[];
    defaultHsn?: string;
    defaultHsnByField?: Record<string, Record<string, string>>;
    unitOptions?: readonly string[];
    unitOptionsByField?: Record<string, Record<string, readonly string[]>>;
    defaultUnitByField?: Record<string, Record<string, string>>;
    conversionPairs?: CatalogConversionPair[];
    conversionPairsByField?: Record<string, Record<string, CatalogConversionPair[]>>;
};
export type CatalogCategory = { name: string; items: CatalogItem[] };

export const UNIT_OPTIONS = [
    "Kg", "Kgs.", "Mtr", "Mtrs.", "Ft", "Length (3M)", "Length (6M)",
    "Nos.", "Pcs", "RMtr", "RMtr.", "Sq. Mtr.", "Sq. Mtrs.",
    "Litre", "Ltrs.", "Can", "Container", "Pair", "Pairs", "Set",
] as const;

export const DEFAULT_UNIT = "Nos.";

const aliases: Record<string, string> = {
    "Solar Photovoltaic": "SPV (Solar Photovoltaic)",
    "Power Conditioning Unit": "PCU (Power Conditioning Unit)",
    ACDB: "ACDB (AC Distribution Box)",
    DCDB: "DCDB (DC Distribution Box)",
    "Flooded Lead-Acid Battery": "Flooded Lead-Acid (FLA) Battery",
    "Strout Bristles": "Shroud Bristles",
    "Safety Goggles": "Goggles",
    "Safety Gloves": "Gloves",
    "Safety Apron": "Apron",
    "Safety Shoes": "Shoes",
    "Refrigerant Gas Cyllinder": "Refrigerant Gas Cylinder",
};

const resolvedItemName = (name: string) => aliases[name] || name;

export const findCatalogItem = (categoryName: string, itemName: string, catalog: CatalogCategory[] = []) =>
    catalog.find(category => category.name === categoryName)?.items.find(item => item.name === resolvedItemName(itemName));

export const getAllowedUnits = (categoryName: string, itemName: string, specifications: Record<string, string> = {}, catalog: CatalogCategory[] = []) => {
    const item = findCatalogItem(categoryName, itemName, catalog);
    if (item?.unitOptionsByField) {
        const [fieldKey, optionsByValue] = Object.entries(item.unitOptionsByField)[0] || [];
        return optionsByValue?.[specifications[fieldKey] || ""] || UNIT_OPTIONS;
    }
    return item?.unitOptions || UNIT_OPTIONS;
};

export const getDefaultUnit = (categoryName: string, itemName: string, specifications: Record<string, string> = {}, catalog: CatalogCategory[] = []) => {
    const item = findCatalogItem(categoryName, itemName, catalog);
    if (item?.defaultUnitByField) {
        const [fieldKey, defaultsByValue] = Object.entries(item.defaultUnitByField)[0] || [];
        const configured = defaultsByValue?.[specifications[fieldKey] || ""];
        if (configured) return configured;
    }
    return item?.defaultUnit || getAllowedUnits(categoryName, itemName, specifications, catalog)[0] || DEFAULT_UNIT;
};

export const getDefaultHsn = (categoryName: string, itemName: string, specifications: Record<string, string> = {}, catalog: CatalogCategory[] = []): string | undefined => {
    const item = findCatalogItem(categoryName, itemName, catalog);
    if (!item) return undefined;
    if (item.defaultHsnByField) {
        for (const [fieldKey, hsnByValue] of Object.entries(item.defaultHsnByField)) {
            const configured = hsnByValue?.[specifications[fieldKey] || ""];
            if (configured) return configured;
        }
    }
    return item.defaultHsn;
};

export const getConfiguredHsnCodes = (categoryName: string, itemName: string, catalog: CatalogCategory[] = []): string[] => {
    const item = findCatalogItem(categoryName, itemName, catalog);
    if (!item) return [];
    const codes = new Set<string>();
    if (item.defaultHsn) codes.add(item.defaultHsn);
    if (item.defaultHsnByField) {
        for (const hsnByValue of Object.values(item.defaultHsnByField)) {
            for (const code of Object.values(hsnByValue)) codes.add(code);
        }
    }
    return [...codes];
};

export const getAllowedConversionPairs = (categoryName: string, itemName: string, specifications: Record<string, string> = {}, catalog: CatalogCategory[] = []) => {
    const item = findCatalogItem(categoryName, itemName, catalog);
    if (!item) return undefined;
    if (item.conversionPairsByField) {
        const [fieldKey, pairsByValue] = Object.entries(item.conversionPairsByField)[0] || [];
        return pairsByValue?.[specifications[fieldKey] || ""] || [];
    }
    return item.conversionPairs;
};

export const resolveCatalogItemByName = (name: string, catalog: CatalogCategory[] = []) =>
    catalog.flatMap(category => category.items).find(item => item.name === resolvedItemName(name));

export const getItemMainCategory = (itemName: string, fallback?: string | null, catalog: CatalogCategory[] = []) =>
    catalog.find(category => category.items.some(item => item.name === resolvedItemName(itemName)))?.name || fallback || "AC Accessories";

export const categoryForItem = (itemName: string, catalog: CatalogCategory[] = []) =>
    catalog.find(category => category.items.some(item => item.name === resolvedItemName(itemName)));

export const fieldIsVisible = (specifications: Record<string, string>, itemField: CatalogField) =>
    (!itemField.showWhen || specifications[itemField.showWhen.field] === itemField.showWhen.value)
    && (itemField.showWhenAll || []).every(condition => specifications[condition.field] === condition.value)
    && (!itemField.showWhenAny?.length || itemField.showWhenAny.some(condition => specifications[condition.field] === condition.value))
    && !(itemField.hideWhen || []).some(condition => specifications[condition.field] === condition.value);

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

export const formatConversionPairs = (pairs?: CatalogConversionPair[]): string | null => {
    if (pairs === undefined) return null;
    if (pairs.length === 0) return "NONE";
    return pairs
        .map(pair => {
            const base = `${pair.from}->${pair.to}`;
            if (pair.formula?.trim()) return `${base}=formula:${pair.formula.trim()}`;
            if (pair.factor !== undefined && Number.isFinite(pair.factor) && pair.factor > 0) {
                return `${base}=${pair.factor}`;
            }
            return base;
        })
        .join(", ");
};

export const parseConversionPairs = (raw?: string | null): CatalogConversionPair[] | undefined => {
    if (raw === null || raw === undefined || raw.trim() === "") return undefined;
    if (raw.trim().toUpperCase() === "NONE") return [];
    const pairs = raw
        .split(",")
        .map(entry => entry.trim())
        .filter(Boolean)
        .map((entry): CatalogConversionPair | null => {
            const arrowIdx = entry.indexOf("->");
            if (arrowIdx < 0) return null;
            const from = entry.slice(0, arrowIdx).trim();
            const rest = entry.slice(arrowIdx + 2).trim();
            const eqIdx = rest.indexOf("=");
            if (eqIdx < 0) {
                return from && rest ? { from, to: rest } : null;
            }
            const to = rest.slice(0, eqIdx).trim();
            const spec = rest.slice(eqIdx + 1).trim();
            if (!from || !to) return null;
            if (spec.toLowerCase().startsWith("formula:")) {
                const formula = spec.slice("formula:".length).trim();
                return formula ? { from, to, formula } : { from, to };
            }
            const parsedFactor = Number(spec);
            if (Number.isFinite(parsedFactor) && parsedFactor > 0) {
                return { from, to, factor: parsedFactor };
            }
            return { from, to };
        })
        .filter((pair): pair is CatalogConversionPair => Boolean(pair?.from && pair?.to));
    return pairs;
};

export const buildCatalogFromRows = (
    templates: ItemTemplate[],
    fields: ItemTemplateField[],
): { dc: CatalogCategory[]; ac: CatalogCategory[]; common: CatalogCategory[]; all: CatalogCategory[] } => {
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
    const commonMap = new Map<string, CatalogItem[]>();
    const allMap = new Map<string, CatalogItem[]>();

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
        const upperGroup = row.itemGroup.toUpperCase();
        const targetMap = upperGroup === "AC" ? acMap : upperGroup === "COMMON" ? commonMap : dcMap;
        const list = targetMap.get(row.category) || [];
        list.push(item);
        targetMap.set(row.category, list);

        const allList = allMap.get(row.category) || [];
        allList.push(item);
        allMap.set(row.category, allList);
    }

    const dc: CatalogCategory[] = [...dcMap.entries()].map(([name, items]) => ({ name, items }));
    const ac: CatalogCategory[] = [...acMap.entries()].map(([name, items]) => ({ name, items }));
    const common: CatalogCategory[] = [...commonMap.entries()].map(([name, items]) => ({ name, items }));
    const all: CatalogCategory[] = [...allMap.entries()].map(([name, items]) => ({ name, items }));
    return { dc, ac, common, all };
};
