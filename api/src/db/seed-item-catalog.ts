import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { createDb, createPool } from "./index";
import { itemTemplateFields, itemTemplates } from "./schemas/accounts/inventory-items.schema";
import { AC_ITEM_CATALOG, DC_ITEM_CATALOG } from "../modules/accounts/inventory-items/item-catalog";
import {
    formatConversionPairs,
    formatFieldOptions,
    formatUnitOptions,
    formatVisibilityRules,
} from "../modules/accounts/inventory-items/item-catalog-mapper";

async function seedItemCatalog() {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
        throw new Error("DATABASE_URL is not set in environment");
    }

    const pool = createPool(databaseUrl, 5);
    const db = createDb(pool);

    try {
        let templateCount = 0;
        let fieldCount = 0;
        let templateOrder = 0;

        for (const [group, categories] of [
            ["DC", DC_ITEM_CATALOG] as const,
            ["AC", AC_ITEM_CATALOG] as const,
        ]) {
            for (const category of categories) {
                for (const item of category.items) {
                    templateOrder += 1;
                    const templateValues = {
                        itemGroup: group,
                        category: category.name,
                        itemName: item.name,
                        codeTemplate: item.codeTemplate ?? null,
                        defaultHsn: item.defaultHsn ?? null,
                        defaultHsnByField: item.defaultHsnByField ?? null,
                        defaultUnit: item.defaultUnit ?? null,
                        unitOptions: formatUnitOptions(item.unitOptions),
                        unitOptionsByField: item.unitOptionsByField
                            ? Object.fromEntries(
                                Object.entries(item.unitOptionsByField).map(([k, v]) => [
                                    k,
                                    Object.fromEntries(Object.entries(v).map(([vk, units]) => [vk, [...units]])),
                                ]),
                            )
                            : null,
                        defaultUnitByField: item.defaultUnitByField ?? null,
                        conversionPairs: formatConversionPairs(item.conversionPairs),
                        conversionPairsByField: item.conversionPairsByField ?? null,
                        pending: Boolean(item.pending),
                        hsnNotApplicable: Boolean(item.hsnNotApplicable),
                        sortOrder: templateOrder,
                        isActive: true,
                        updatedAt: new Date(),
                    };

                    const [existing] = await db
                        .select({ id: itemTemplates.id })
                        .from(itemTemplates)
                        .where(and(eq(itemTemplates.category, category.name), eq(itemTemplates.itemName, item.name)))
                        .limit(1);

                    let templateId: number;
                    if (existing) {
                        await db
                            .update(itemTemplates)
                            .set(templateValues)
                            .where(eq(itemTemplates.id, existing.id));
                        templateId = existing.id;
                    } else {
                        const [inserted] = await db
                            .insert(itemTemplates)
                            .values(templateValues)
                            .returning({ id: itemTemplates.id });
                        templateId = inserted.id;
                    }
                    templateCount += 1;

                    let fieldOrder = 0;
                    for (const field of item.fields) {
                        fieldOrder += 1;
                        const fieldValues = {
                            templateId,
                            fieldKey: field.key,
                            label: field.label,
                            kind: field.kind,
                            isRequired: Boolean(field.required),
                            options: formatFieldOptions(field.options),
                            minValue: field.min !== undefined ? String(field.min) : null,
                            minExclusive: Boolean(field.minExclusive),
                            maxValue: field.max !== undefined ? String(field.max) : null,
                            isInteger: Boolean(field.integer),
                            suffix: field.suffix ?? null,
                            listColumn: field.listColumn ?? null,
                            visibilityRules: formatVisibilityRules(field),
                            sortOrder: fieldOrder,
                            updatedAt: new Date(),
                        };

                        await db
                            .insert(itemTemplateFields)
                            .values(fieldValues)
                            .onConflictDoUpdate({
                                target: [itemTemplateFields.templateId, itemTemplateFields.fieldKey],
                                set: fieldValues,
                            });
                        fieldCount += 1;
                    }
                }
            }
        }

        console.log(`Seeded ${templateCount} item templates and ${fieldCount} template fields.`);
    } finally {
        await pool.end();
    }
}

seedItemCatalog().catch(error => {
    console.error("Failed to seed item catalog:", error);
    process.exit(1);
});
