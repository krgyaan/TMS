import { Inject, Injectable, Logger } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { itemTemplateFields, itemTemplates } from "@db/schemas/accounts/inventory-items.schema";
import { ITEM_CATALOG, UNIT_OPTIONS, type CatalogCategory } from "./item-catalog";
import { buildCatalogFromRows } from "./item-catalog-mapper";

export type ItemCatalogResponse = {
    categories: CatalogCategory[];
    units: readonly string[];
};

@Injectable()
export class ItemCatalogService {
    private readonly logger = new Logger(ItemCatalogService.name);

    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async getCategories(): Promise<CatalogCategory[]> {
        try {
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
                return ITEM_CATALOG;
            }
            return buildCatalogFromRows(templates, fields).all;
        } catch (error) {
            this.logger.warn(
                `Falling back to built-in item catalog because DB catalog query failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            return ITEM_CATALOG;
        }
    }

    async getCatalog(): Promise<ItemCatalogResponse> {
        const categories = await this.getCategories();
        return {
            categories,
            units: UNIT_OPTIONS,
        };
    }
}
