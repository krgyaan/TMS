import { Inject, Injectable, Logger } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { itemTemplateFields, itemTemplates } from "@db/schemas/accounts/inventory-items.schema";
import { UNIT_OPTIONS, type CatalogCategory } from "./item-catalog";
import { buildCatalogFromRows } from "./item-catalog-mapper";

export type ItemCatalogResponse = {
    categories: CatalogCategory[];
    units: string[];
};

@Injectable()
export class ItemCatalogService {
    private readonly logger = new Logger(ItemCatalogService.name);

    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async getCategories(): Promise<CatalogCategory[]> {
        const [templates, fields] = await Promise.all([
            this.db
                .select()
                .from(itemTemplates)
                .where(eq(itemTemplates.isActive, true))
                .orderBy(asc(itemTemplates.sortOrder), asc(itemTemplates.id)),
            this.db
                .select()
                .from(itemTemplateFields)
                .orderBy(asc(itemTemplateFields.sortOrder), asc(itemTemplateFields.id)),
        ]);

        if (!templates.length) {
            this.logger.warn("item_templates table is empty; returning empty catalog.");
            return [];
        }
        return buildCatalogFromRows(templates, fields).all;
    }

    async getCatalog(): Promise<ItemCatalogResponse> {
        const categories = await this.getCategories();
        const unitSet = new Set<string>(UNIT_OPTIONS);
        for (const category of categories) {
            for (const item of category.items) {
                if (item.defaultUnit) unitSet.add(item.defaultUnit);
                for (const unit of item.unitOptions || []) unitSet.add(unit);
                for (const pair of item.conversionPairs || []) {
                    unitSet.add(pair.from);
                    unitSet.add(pair.to);
                }
            }
        }
        return {
            categories,
            units: [...unitSet],
        };
    }
}
