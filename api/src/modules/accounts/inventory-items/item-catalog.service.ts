import { ConflictException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, asc, eq, ne } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import {
    itemTemplateFields,
    itemTemplates,
    type ItemTemplate,
    type ItemTemplateField,
} from "@db/schemas/accounts/inventory-items.schema";
import { UNIT_OPTIONS, buildCatalogFromRows, type CatalogCategory } from "./item-catalog-mapper";
import type { CreateTemplateInput, UpdateTemplateInput } from "./dto/item-template.dto";

export type ItemCatalogResponse = {
    categories: CatalogCategory[];
    units: string[];
};

export type TemplateWithFields = ItemTemplate & {
    fields: ItemTemplateField[];
};

const normalizeNumericText = (value: string | number | null | undefined): string | null => {
    if (value === null || value === undefined || value === "") return null;
    const num = Number(value);
    return Number.isFinite(num) ? String(num) : null;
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

    async getItemGroup(category: string | null | undefined, itemName: string): Promise<"AC" | "DC" | "Common" | null> {
        const byCategoryAndName = category
            ? await this.db
                .select({ itemGroup: itemTemplates.itemGroup })
                .from(itemTemplates)
                .where(and(eq(itemTemplates.category, category), eq(itemTemplates.itemName, itemName)))
                .limit(1)
            : [];
        const match = byCategoryAndName[0]
            ?? (await this.db
                .select({ itemGroup: itemTemplates.itemGroup })
                .from(itemTemplates)
                .where(eq(itemTemplates.itemName, itemName))
                .limit(1))[0];
        const group = match?.itemGroup?.trim().toUpperCase();
        if (group === "AC" || group === "DC") return group;
        if (group === "COMMON") return "Common";
        return null;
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
                if (item.conversionPairsByField) {
                    for (const byValue of Object.values(item.conversionPairsByField)) {
                        for (const pairs of Object.values(byValue)) {
                            for (const pair of pairs) {
                                unitSet.add(pair.from);
                                unitSet.add(pair.to);
                            }
                        }
                    }
                }
            }
        }
        return {
            categories,
            units: [...unitSet],
        };
    }

    /** Batched 2-query load of all templates and their fields (zero N+1). */
    async listTemplates(): Promise<TemplateWithFields[]> {
        const [templates, fields] = await Promise.all([
            this.db
                .select()
                .from(itemTemplates)
                .orderBy(asc(itemTemplates.itemGroup), asc(itemTemplates.category), asc(itemTemplates.sortOrder), asc(itemTemplates.id)),
            this.db
                .select()
                .from(itemTemplateFields)
                .orderBy(asc(itemTemplateFields.sortOrder), asc(itemTemplateFields.id)),
        ]);

        const fieldsByTemplate = new Map<number, ItemTemplateField[]>();
        for (const field of fields) {
            const list = fieldsByTemplate.get(field.templateId) || [];
            list.push(field);
            fieldsByTemplate.set(field.templateId, list);
        }

        return templates.map(template => ({
            ...template,
            fields: fieldsByTemplate.get(template.id) || [],
        }));
    }

    async createTemplate(input: CreateTemplateInput): Promise<TemplateWithFields> {
        const [existing] = await this.db
            .select({ id: itemTemplates.id })
            .from(itemTemplates)
            .where(and(eq(itemTemplates.category, input.category), eq(itemTemplates.itemName, input.itemName)))
            .limit(1);
        if (existing) {
            throw new ConflictException(`Template "${input.itemName}" already exists in category "${input.category}"`);
        }

        return this.db.transaction(async tx => {
            const [created] = await tx
                .insert(itemTemplates)
                .values({
                    itemGroup: input.itemGroup,
                    category: input.category,
                    itemName: input.itemName,
                    codeTemplate: input.codeTemplate || null,
                    defaultHsn: input.defaultHsn || null,
                    defaultHsnByField: input.defaultHsnByField ?? null,
                    defaultUnit: input.defaultUnit || null,
                    unitOptions: input.unitOptions || null,
                    conversionPairs: input.conversionPairs === undefined ? "NONE" : (input.conversionPairs || null),
                    conversionPairsByField: input.conversionPairsByField ?? null,
                    pending: input.pending ?? false,
                    hsnNotApplicable: input.hsnNotApplicable ?? false,
                    sortOrder: input.sortOrder ?? 100,
                    isActive: input.isActive ?? true,
                })
                .returning();

            let insertedFields: ItemTemplateField[] = [];
            if (input.fields?.length) {
                insertedFields = await tx
                    .insert(itemTemplateFields)
                    .values(
                        input.fields.map((field, index) => ({
                            templateId: created.id,
                            fieldKey: field.fieldKey,
                            label: field.label,
                            kind: field.kind,
                            isRequired: field.isRequired ?? false,
                            options: field.options || null,
                            minValue: normalizeNumericText(field.minValue),
                            minExclusive: field.minExclusive ?? false,
                            maxValue: normalizeNumericText(field.maxValue),
                            isInteger: field.isInteger ?? false,
                            suffix: field.suffix || null,
                            listColumn: field.listColumn ?? null,
                            visibilityRules: field.visibilityRules || null,
                            sortOrder: field.sortOrder ?? index + 1,
                        })),
                    )
                    .returning();
            }

            return { ...created, fields: insertedFields };
        });
    }

    async updateTemplate(id: number, input: UpdateTemplateInput): Promise<TemplateWithFields> {
        const [current] = await this.db
            .select()
            .from(itemTemplates)
            .where(eq(itemTemplates.id, id))
            .limit(1);
        if (!current) throw new NotFoundException(`Item template with ID ${id} not found`);

        const nextCategory = input.category ?? current.category;
        const nextItemName = input.itemName ?? current.itemName;
        if (nextCategory !== current.category || nextItemName !== current.itemName) {
            const [duplicate] = await this.db
                .select({ id: itemTemplates.id })
                .from(itemTemplates)
                .where(and(eq(itemTemplates.category, nextCategory), eq(itemTemplates.itemName, nextItemName), ne(itemTemplates.id, id)))
                .limit(1);
            if (duplicate) {
                throw new ConflictException(`Template "${nextItemName}" already exists in category "${nextCategory}"`);
            }
        }

        return this.db.transaction(async tx => {
            const [updated] = await tx
                .update(itemTemplates)
                .set({
                    itemGroup: input.itemGroup ?? current.itemGroup,
                    category: nextCategory,
                    itemName: nextItemName,
                    codeTemplate: input.codeTemplate === undefined ? current.codeTemplate : (input.codeTemplate || null),
                    defaultHsn: input.defaultHsn === undefined ? current.defaultHsn : (input.defaultHsn || null),
                    defaultHsnByField: input.defaultHsnByField === undefined ? current.defaultHsnByField : (input.defaultHsnByField || null),
                    defaultUnit: input.defaultUnit === undefined ? current.defaultUnit : (input.defaultUnit || null),
                    unitOptions: input.unitOptions === undefined ? current.unitOptions : (input.unitOptions || null),
                    conversionPairs: input.conversionPairs === undefined ? current.conversionPairs : (input.conversionPairs || null),
                    conversionPairsByField: input.conversionPairsByField === undefined ? current.conversionPairsByField : (input.conversionPairsByField || null),
                    pending: input.pending ?? current.pending,
                    hsnNotApplicable: input.hsnNotApplicable ?? current.hsnNotApplicable,
                    sortOrder: input.sortOrder ?? current.sortOrder,
                    isActive: input.isActive ?? current.isActive,
                    updatedAt: new Date(),
                })
                .where(eq(itemTemplates.id, id))
                .returning();

            let nextFields: ItemTemplateField[];
            if (input.fields !== undefined) {
                await tx.delete(itemTemplateFields).where(eq(itemTemplateFields.templateId, id));
                nextFields = input.fields.length
                    ? await tx
                        .insert(itemTemplateFields)
                        .values(
                            input.fields.map((field, index) => ({
                                templateId: id,
                                fieldKey: field.fieldKey,
                                label: field.label,
                                kind: field.kind,
                                isRequired: field.isRequired ?? false,
                                options: field.options || null,
                                minValue: normalizeNumericText(field.minValue),
                                minExclusive: field.minExclusive ?? false,
                                maxValue: normalizeNumericText(field.maxValue),
                                isInteger: field.isInteger ?? false,
                                suffix: field.suffix || null,
                                listColumn: field.listColumn ?? null,
                                visibilityRules: field.visibilityRules || null,
                                sortOrder: field.sortOrder ?? index + 1,
                            })),
                        )
                        .returning()
                    : [];
            } else {
                nextFields = await tx
                    .select()
                    .from(itemTemplateFields)
                    .where(eq(itemTemplateFields.templateId, id))
                    .orderBy(asc(itemTemplateFields.sortOrder), asc(itemTemplateFields.id));
            }

            return { ...updated, fields: nextFields };
        });
    }

    async deactivateTemplate(id: number): Promise<void> {
        const [deleted] = await this.db
            .delete(itemTemplates)
            .where(eq(itemTemplates.id, id))
            .returning({ id: itemTemplates.id });
        if (!deleted) throw new NotFoundException(`Item template with ID ${id} not found`);
    }
}
