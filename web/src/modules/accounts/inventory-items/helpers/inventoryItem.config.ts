// @ts-expect-error Node's test loader needs the explicit TypeScript extension.
import { UNIT_OPTIONS, findCatalogItem, type CatalogCategory } from "./inventoryItem.catalog.ts";

export { UNIT_OPTIONS };
export type Unit = string;
export const ITEM_GROUPS = ["Raw Materials", "Finished Goods", "Supplies"] as const;
export type ItemGroup = typeof ITEM_GROUPS[number];

export const categoryOptions = (catalog: CatalogCategory[] = []) =>
    catalog.map(category => ({ id: category.name, name: category.name }));

export const getCategory = (itemName?: string, categoryName?: string, catalog: CatalogCategory[] = []) => categoryName
    ? findCatalogItem(categoryName, itemName || "", catalog)
    : catalog.find(category => category.items.some(item => item.name === itemName))?.items.find(item => item.name === itemName);

export const getCategoryNameForItem = (itemName?: string, catalog: CatalogCategory[] = []) =>
    catalog.find(category => category.items.some(item => item.name === itemName))?.name;
