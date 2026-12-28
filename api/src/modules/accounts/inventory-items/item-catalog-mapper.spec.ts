import {
    buildCatalogFromRows,
    formatConversionPairs,
    formatFieldOptions,
    formatUnitOptions,
    formatVisibilityRules,
    parseConversionPairs,
    type CatalogCategory,
} from "./item-catalog-mapper";
import type { ItemTemplate, ItemTemplateField } from "@db/schemas/accounts/inventory-items.schema";

const SAMPLE_DC_CATALOG: CatalogCategory[] = [
    {
        name: "Batteries",
        items: [
            {
                name: "Ni-Cd Battery",
                codeTemplate: "NICD/{type}{discharge}/{capacity}",
                defaultHsn: "85073000",
                defaultUnit: "Nos.",
                unitOptions: ["Nos."],
                conversionPairs: [],
                fields: [
                    {
                        key: "type",
                        label: "Type",
                        kind: "select",
                        required: true,
                        options: [
                            { value: "KP", codeToken: "KP", helper: "Pocket Plate" },
                            { value: "RGS", codeToken: "RGS" },
                        ],
                    },
                    {
                        key: "discharge",
                        label: "Discharge",
                        kind: "select",
                        required: true,
                        options: [
                            { value: "L", codeToken: "L" },
                            { value: "M", codeToken: "M" },
                        ],
                    },
                    {
                        key: "capacity",
                        label: "Capacity",
                        kind: "number",
                        required: true,
                        min: 0,
                        minExclusive: true,
                        suffix: "Ah",
                    },
                ],
            },
        ],
    },
    {
        name: "UPS",
        items: [
            {
                name: "UPS",
                codeTemplate: "UPS/{topology}/{phaseConfiguration}/{capacity}",
                defaultHsn: "85044090",
                defaultUnit: "Nos.",
                unitOptions: ["Nos."],
                conversionPairs: [],
                fields: [
                    {
                        key: "topology",
                        label: "Topology / Type",
                        kind: "select",
                        required: true,
                        listColumn: "type",
                        options: [
                            { value: "Offline", codeToken: "OF" },
                            { value: "Online (Double Conversion)", codeToken: "ON" },
                        ],
                    },
                    {
                        key: "phaseConfiguration",
                        label: "Phase Configuration",
                        kind: "select",
                        required: true,
                        options: [
                            { value: "1:1", codeToken: "1:1" },
                            { value: "3:1", codeToken: "3:1" },
                            { value: "3:3", codeToken: "3:3" },
                        ],
                    },
                    {
                        key: "capacity",
                        label: "Capacity (kVA)",
                        kind: "number",
                        required: true,
                        min: 0,
                        minExclusive: true,
                        suffix: "kVA",
                    },
                ],
            },
        ],
    },
    {
        name: "Glands",
        items: [
            {
                name: "Gland",
                pending: true,
                hsnNotApplicable: true,
                fields: [],
            },
        ],
    },
];

const SAMPLE_AC_CATALOG: CatalogCategory[] = [
    {
        name: "AC Accessories",
        items: [
            {
                name: "Copper",
                codeTemplate: "CU/{type}/{strength}/{thickness}/{diameter}",
                defaultHsnByField: { type: { Pipe: "74111000", Elbow: "74121000" } },
                defaultUnitByField: { type: { Pipe: "Kg", Elbow: "Nos." } },
                unitOptionsByField: { type: { Pipe: ["Kg", "Mtr"], Elbow: ["Nos."] } },
                conversionPairsByField: {
                    type: { Pipe: [{ from: "Kg", to: "Mtr" }], Elbow: [] },
                },
                fields: [
                    {
                        key: "type",
                        label: "Type",
                        kind: "select",
                        required: true,
                        options: [
                            { value: "Pipe", codeToken: "Pipe" },
                            { value: "Elbow", codeToken: "Elbow" },
                        ],
                    },
                    {
                        key: "strength",
                        label: "Strength",
                        kind: "select",
                        required: true,
                        showWhen: { field: "type", value: "Pipe" },
                        options: [
                            { value: "Hard", codeToken: "H" },
                            { value: "Soft", codeToken: "S" },
                        ],
                    },
                    {
                        key: "thickness",
                        label: "Thickness",
                        kind: "number",
                        required: true,
                        hideWhen: [{ field: "type", value: "None" }],
                        min: 0,
                        minExclusive: true,
                    },
                ],
            },
        ],
    },
];

describe("item-catalog-mapper round-trip", () => {
    it("round-trips DC and AC catalog structures losslessly through the 2 catalog tables", () => {
        const templates: ItemTemplate[] = [];
        const fields: ItemTemplateField[] = [];
        const now = new Date("2026-01-01T00:00:00.000Z");
        let templateId = 0;
        let fieldId = 0;

        for (const [group, categories] of [
            ["DC", SAMPLE_DC_CATALOG] as const,
            ["AC", SAMPLE_AC_CATALOG] as const,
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
        expect(rebuilt.dc).toEqual(SAMPLE_DC_CATALOG);
        expect(rebuilt.ac).toEqual(SAMPLE_AC_CATALOG);
        expect(rebuilt.all).toEqual([...SAMPLE_DC_CATALOG, ...SAMPLE_AC_CATALOG]);
    });

    it("round-trips manual, per-template fixed, and formula conversion pairs", () => {
        const pairs = [
            { from: "Kg", to: "Mtr" },
            { from: "Nos.", to: "Mtr", factor: 3 },
            { from: "Pcs", to: "Sq. Mtr.", formula: "2.5*(width/1000)" },
        ];
        const formatted = formatConversionPairs(pairs);
        expect(formatted).toBe("Kg->Mtr, Nos.->Mtr=3, Pcs->Sq. Mtr.=formula:2.5*(width/1000)");
        expect(parseConversionPairs(formatted)).toEqual(pairs);
        expect(parseConversionPairs("NONE")).toEqual([]);
    });
});
