import type { CatalogCategory, CatalogField, CatalogItem, CatalogOption } from "@/types/inventory-item.types";

export type { CatalogCategory, CatalogField, CatalogItem, CatalogOption };

export const UNIT_OPTIONS = [
    "Kg",
    "Kgs.",
    "Mtr",
    "Mtrs.",
    "Ft",
    "Length (3M)",
    "Length (6M)",
    "Nos.",
    "Pcs",
    "RMtr",
    "RMtr.",
    "Sq. Mtr.",
    "Sq. Mtrs.",
    "Litre",
    "Ltrs.",
    "Can",
    "Container",
    "Pair",
    "Pairs",
    "Set",
] as const;

export const DEFAULT_UNIT = "Nos.";
export type Unit = string;
export const ITEM_GROUPS = ["Raw Materials", "Finished Goods", "Supplies"] as const;
export type ItemGroup = typeof ITEM_GROUPS[number];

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

export const findCatalogItem = (
    categoryName: string,
    itemName: string,
    catalog: CatalogCategory[] = [],
) => catalog.find(category => category.name === categoryName)?.items.find(item => item.name === resolvedItemName(itemName));

export const getAllowedUnits = (
    categoryName: string,
    itemName: string,
    specifications: Record<string, string> = {},
    catalog: CatalogCategory[] = [],
) => {
    const item = findCatalogItem(categoryName, itemName, catalog);
    if (item?.unitOptionsByField) {
        const [fieldKey, optionsByValue] = Object.entries(item.unitOptionsByField)[0] || [];
        return optionsByValue?.[specifications[fieldKey] || ""] || UNIT_OPTIONS;
    }
    return item?.unitOptions || UNIT_OPTIONS;
};

export const getDefaultUnit = (
    categoryName: string,
    itemName: string,
    specifications: Record<string, string> = {},
    catalog: CatalogCategory[] = [],
) => {
    const item = findCatalogItem(categoryName, itemName, catalog);
    if (item?.defaultUnitByField) {
        const [fieldKey, defaultsByValue] = Object.entries(item.defaultUnitByField)[0] || [];
        const configured = defaultsByValue?.[specifications[fieldKey] || ""];
        if (configured) return configured;
    }
    return item?.defaultUnit || getAllowedUnits(categoryName, itemName, specifications, catalog)[0] || DEFAULT_UNIT;
};

export const getDefaultHsn = (
    categoryName: string,
    itemName: string,
    specifications: Record<string, string> = {},
    catalog: CatalogCategory[] = [],
): string | undefined => {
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

export const getConfiguredHsnCodes = (
    categoryName: string,
    itemName: string,
    catalog: CatalogCategory[] = [],
): string[] => {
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

export const getAllowedConversionPairs = (
    categoryName: string,
    itemName: string,
    specifications: Record<string, string> = {},
    catalog: CatalogCategory[] = [],
) => {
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

export const getItemMainCategory = (
    itemName: string,
    fallback?: string | null,
    catalog: CatalogCategory[] = [],
) => catalog.find(category => category.items.some(item => item.name === resolvedItemName(itemName)))?.name || fallback || "AC Accessories";

export const categoryForItem = (itemName: string, catalog: CatalogCategory[] = []) =>
    catalog.find(category => category.items.some(item => item.name === resolvedItemName(itemName)));

export const fieldIsVisible = (specifications: Record<string, string>, itemField: CatalogField) =>
    (!itemField.showWhen || specifications[itemField.showWhen.field] === itemField.showWhen.value)
    && (itemField.showWhenAll || []).every(condition => specifications[condition.field] === condition.value)
    && (!itemField.showWhenAny?.length || itemField.showWhenAny.some(condition => specifications[condition.field] === condition.value))
    && !(itemField.hideWhen || []).some(condition => specifications[condition.field] === condition.value);

export const categoryOptions = (catalog: CatalogCategory[] = []) =>
    catalog.map(category => ({ id: category.name, name: category.name }));

export const getCategory = (itemName?: string, categoryName?: string, catalog: CatalogCategory[] = []) => categoryName
    ? findCatalogItem(categoryName, itemName || "", catalog)
    : catalog.find(category => category.items.some(item => item.name === itemName))?.items.find(item => item.name === itemName);

export const getCategoryNameForItem = (itemName?: string, catalog: CatalogCategory[] = []) =>
    catalog.find(category => category.items.some(item => item.name === itemName))?.name;
