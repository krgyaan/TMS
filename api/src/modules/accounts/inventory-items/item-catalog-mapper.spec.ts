import { AC_ITEM_CATALOG, DC_ITEM_CATALOG, ITEM_CATALOG } from "./item-catalog";
import {
    buildCatalogFromRows,
    formatConversionPairs,
    formatFieldOptions,
    formatUnitOptions,
    formatVisibilityRules,
} from "./item-catalog-mapper";
import type { ItemTemplate, ItemTemplateField } from "@db/schemas/accounts/inventory-items.schema";

describe("item-catalog-mapper round-trip", () => {
    it("round-trips the entire DC and AC catalog losslessly through the 2 catalog tables", () => {
        const templates: ItemTemplate[] = [];
        const fields: ItemTemplateField[] = [];
        const now = new Date("2026-01-01T00:00:00.000Z");
        let templateId = 0;
        let fieldId = 0;

        for (const [group, categories] of [
            ["DC", DC_ITEM_CATALOG] as const,
            ["AC", AC_ITEM_CATALOG] as const,
        ]) {
            for (const category of categories) {
                for (const item of category.items) {
                    templateId += 1;
                    templates.push({
                        id: templateId,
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
                        sortOrder: templateId,
                        isActive: true,
                        createdAt: now,
                        updatedAt: now,
                    });

                    item.fields.forEach((field, idx) => {
                        fieldId += 1;
                        fields.push({
                            id: fieldId,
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
                            sortOrder: idx + 1,
                            createdAt: now,
                            updatedAt: now,
                        });
                    });
                }
            }
        }

        const rebuilt = buildCatalogFromRows(templates, fields);
        expect(rebuilt.dc).toEqual(DC_ITEM_CATALOG);
        expect(rebuilt.ac).toEqual(AC_ITEM_CATALOG);
        expect(rebuilt.all).toEqual(ITEM_CATALOG);
    });
});
