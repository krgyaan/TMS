import assert from "node:assert/strict";
import test from "node:test";
import { UNIT_OPTIONS, fieldIsVisible, findCatalogItem, getAllowedConversionPairs, getAllowedUnits, getDefaultHsn, type CatalogCategory } from "../src/modules/accounts/inventory-items/helpers/inventoryItem.config.ts";
import { buildInventoryItemFormSchema } from "../src/modules/accounts/inventory-items/helpers/inventoryItem.schema.ts";
import { formatKeySpecification, itemMasterColumnsForViewport } from "../src/modules/accounts/inventory-items/helpers/inventoryItem.display.ts";

const catalog: CatalogCategory[] = [
    {
        name: "Batteries",
        items: [
            {
                name: "Ni-Cd Battery",
                defaultUnit: "Nos.",
                unitOptions: ["Nos."],
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "KP", label: "KP" }] },
                    { key: "discharge", label: "Discharge", kind: "select", required: true, options: [{ value: "L", label: "L" }] },
                    { key: "capacity", label: "Capacity", kind: "number", required: true, min: 0, minExclusive: true, suffix: "Ah" },
                ],
            },
        ],
    },
    {
        name: "Battery Accessories",
        items: [
            { name: "Eye Wash Bottle", defaultHsn: "39269099", defaultUnit: "Nos.", unitOptions: ["Nos."], fields: [] },
            { name: "Helmet", defaultHsn: "65061010", defaultUnit: "Nos.", unitOptions: ["Nos."], fields: [] },
        ],
    },
    {
        name: "Battery Chargers",
        items: [
            {
                name: "Battery Charger",
                defaultUnit: "Nos.",
                unitOptions: ["Nos."],
                fields: [
                    { key: "chargerType", label: "Charger Type", kind: "select", required: true, options: [{ value: "FCBC", label: "FCBC" }] },
                    { key: "technology", label: "Technology", kind: "select", required: true, options: [{ value: "SCR", label: "SCR" }, { value: "IGBT", label: "IGBT" }] },
                    { key: "regulationType", label: "Regulation Type", kind: "select", required: true, options: [{ value: "CC", label: "CC" }] },
                    { key: "voltage", label: "Voltage", kind: "number", required: true, min: 0, minExclusive: true },
                    { key: "current", label: "Current", kind: "number", required: true, min: 0, minExclusive: true },
                    { key: "pulse", label: "Pulse", kind: "select", required: true, showWhen: { field: "technology", value: "IGBT" }, options: [{ value: "6", label: "6" }, { value: "12", label: "12" }] },
                ],
            },
        ],
    },
    {
        name: "UPS",
        items: [
            {
                name: "UPS",
                defaultHsn: "85044090",
                defaultUnit: "Nos.",
                unitOptions: ["Nos."],
                fields: [
                    { key: "topology", label: "Topology / Type", kind: "select", required: true, options: [{ value: "Offline", label: "Offline (OF)" }, { value: "Online (Double Conversion)", label: "Online (Double Conversion) (ON)" }] },
                    { key: "phaseConfiguration", label: "Phase Configuration", kind: "select", required: true, options: [{ value: "1:1", label: "1:1" }, { value: "3:1", label: "3:1" }, { value: "3:3", label: "3:3" }] },
                    { key: "capacity", label: "Capacity (kVA)", kind: "number", required: true, min: 0, minExclusive: true },
                ],
            },
        ],
    },
    {
        name: "HVAC",
        items: ["Split AC", "Window AC", "Tower AC", "Cassette AC"].map(name => ({
            name,
            defaultUnit: "Nos.",
            unitOptions: ["Nos."],
            fields: [
                { key: "type", label: "Type", kind: "select" as const, required: true, options: [{ value: "Fixed Speed", label: "Fixed Speed" }, { value: "Inverter", label: "Inverter" }] },
                { key: "operation", label: "Operation", kind: "select" as const, required: true, options: [{ value: "Cooling", label: "Cooling" }, { value: "Hot & Cold", label: "Hot & Cold" }] },
                { key: "tonnage", label: "Tonnage", kind: "number" as const, required: true, min: 0, minExclusive: true },
                { key: "btu", label: "BTU", kind: "number" as const, required: true, min: 0, minExclusive: true },
                { key: "starRating", label: "Star Rating", kind: "number" as const, required: true, min: 1, max: 5 },
            ],
        })),
    },
    {
        name: "AC Accessories",
        items: [
            {
                name: "Round Duct with Aluminium Foil",
                defaultUnit: "Mtrs.",
                unitOptions: ["Mtrs."],
                fields: [
                    { key: "construction", label: "Construction", kind: "select", required: true, options: [{ value: "Rigid", label: "Rigid" }, { value: "Soft", label: "Soft" }] },
                    { key: "insulationStatus", label: "Insulation Status", kind: "select", required: true, options: [{ value: "Insulated", label: "Insulated" }, { value: "Non-Insulated", label: "Non-Insulated" }] },
                    { key: "insulationThickness", label: "Insulation Thickness", kind: "select", required: true, showWhen: { field: "insulationStatus", value: "Insulated" }, options: [{ value: "25", label: "25" }, { value: "50", label: "50" }] },
                    { key: "diameter", label: "Diameter", kind: "number", required: true, min: 0, minExclusive: true },
                ],
            },
            {
                name: "PVC Pipe",
                unitOptionsByField: { type: { Pipe: ["Mtr", "Ft", "Length (3M)", "Length (6M)"], Elbow: ["Nos."] } },
                fields: [{ key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Pipe", label: "Pipe" }, { value: "Elbow", label: "Elbow" }] }],
            },
            {
                name: "Rubber Pad",
                defaultUnit: "Nos.",
                unitOptions: ["Nos."],
                fields: [
                    { key: "thickness", label: "Thickness", kind: "number", required: true, min: 0, minExclusive: true },
                    { key: "size", label: "Size", kind: "number", required: true, min: 0, minExclusive: true },
                ],
            },
            {
                name: "Copper",
                defaultHsnByField: { type: { Pipe: "74111000", Tee: "74121000" } },
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Pipe", label: "Pipe" }, { value: "Tee", label: "Tee" }] },
                    { key: "diameter", label: "Diameter", kind: "number", required: true },
                    { key: "thickness", label: "Thickness", kind: "number", required: true },
                    { key: "strength", label: "Strength", kind: "select", required: false, options: [{ value: "Hard", label: "Hard" }, { value: "Soft", label: "Soft" }] },
                ],
            },
            {
                name: "GI Sheet / MS Sheet",
                defaultHsnByField: { material: { GI: "72104900", MS: "72085290" } },
                fields: [{ key: "material", label: "Material", kind: "select", required: true, options: [{ value: "GI", label: "GI" }, { value: "MS", label: "MS" }] }],
            },
        ],
    },
];

const base = (overrides: Record<string, unknown> = {}) => ({
    category: "Batteries",
    itemName: "Ni-Cd Battery",
    itemType: "KP",
    specifications: { type: "KP", discharge: "L", capacity: "100" },
    makeBrand: "",
    description: "",
    unit: "Nos.",
    storedUnit: "",
    conversionUnit: "",
    conversionFactor: "",
    hsnCode: "0009997",
    isActive: true,
    ...overrides,
});

test("AC conditional fields, N/A exclusion, numeric values and Pipe unit restrictions", () => {
    const duct = findCatalogItem("AC Accessories", "Round Duct with Aluminium Foil", catalog);
    const insulationThickness = duct?.fields.find(field => field.key === "insulationThickness");
    assert.ok(insulationThickness);
    const nonInsulated = { construction: "Rigid", insulationStatus: "Non-Insulated", diameter: "300" };
    assert.equal(fieldIsVisible(nonInsulated, insulationThickness), false);
    assert.deepEqual(getAllowedUnits("AC Accessories", "PVC Pipe", { type: "Pipe" }, catalog), ["Mtr", "Ft", "Length (3M)", "Length (6M)"]);
    assert.equal(buildInventoryItemFormSchema(catalog).safeParse(base({
        category: "AC Accessories", itemName: "Rubber Pad", unit: "Nos.", storedUnit: "",
        specifications: { thickness: "three", size: "4" },
    })).success, false);
});

test("HVAC entries validate specified dropdown and numeric attributes", () => {
    const examples = [
        ["Split AC", { type: "Fixed Speed", operation: "Cooling", tonnage: "1.5", btu: "18000", starRating: "5" }],
        ["Window AC", { type: "Inverter", operation: "Hot & Cold", tonnage: "1.5", btu: "18000", starRating: "5" }],
        ["Tower AC", { type: "Fixed Speed", operation: "Cooling", tonnage: "2", btu: "24000", starRating: "3" }],
        ["Cassette AC", { type: "Inverter", operation: "Hot & Cold", tonnage: "3", btu: "36000", starRating: "5" }],
    ] as const;
    for (const [itemName, specifications] of examples) {
        assert.equal(buildInventoryItemFormSchema(catalog).safeParse(base({ category: "HVAC", itemName, specifications, unit: "Nos." })).success, true);
    }
    assert.equal(buildInventoryItemFormSchema(catalog).safeParse(base({ category: "HVAC", itemName: "Split AC", specifications: { type: "Fixed Speed", operation: "Cooling", tonnage: "1.5T", btu: "18000", starRating: "5" } })).success, false);
});

test("form validation follows catalog required, optional, conditional and range rules", () => {
    const schema = buildInventoryItemFormSchema(catalog);
    assert.equal(schema.safeParse(base()).success, true);
    assert.equal(schema.safeParse(base({ specifications: { discharge: "L", capacity: "100" } })).success, false);
    assert.equal(schema.safeParse(base({ specifications: { type: "KP", discharge: "L", capacity: "0" } })).success, false);
    assert.equal(schema.safeParse(base({ specifications: { type: "KP", discharge: "L", capacity: "100", unknown: "x" } })).success, false);
    assert.equal(schema.safeParse(base({ itemName: "Eye Wash Bottle", category: "Battery Accessories", specifications: {}, hsnCode: "39269099" })).success, true);
    assert.equal(getDefaultHsn("Battery Accessories", "Eye Wash Bottle", {}, catalog), "39269099");
    assert.equal(getDefaultHsn("Battery Accessories", "Helmet", {}, catalog), "65061010");
    assert.equal(getDefaultHsn("AC Accessories", "Copper", { type: "Pipe" }, catalog), "74111000");
    assert.equal(getDefaultHsn("AC Accessories", "Copper", { type: "Tee" }, catalog), "74121000");
    assert.equal(getDefaultHsn("AC Accessories", "GI Sheet / MS Sheet", { material: "GI" }, catalog), "72104900");
    assert.equal(getDefaultHsn("AC Accessories", "GI Sheet / MS Sheet", { material: "MS" }, catalog), "72085290");

    const charger = findCatalogItem("Battery Chargers", "Battery Charger", catalog);
    const pulse = charger?.fields.find(field => field.key === "pulse");
    assert.ok(pulse);
    assert.equal(fieldIsVisible({ technology: "SCR" }, pulse), false);
    assert.equal(fieldIsVisible({ technology: "IGBT" }, pulse), true);
    const chargerBase = {
        category: "Battery Chargers", itemName: "Battery Charger", itemType: "FCBC",
        specifications: { chargerType: "FCBC", technology: "SCR", regulationType: "CC", voltage: "48", current: "10" },
        makeBrand: "", description: "", unit: "Nos.", storedUnit: "", conversionUnit: "", conversionFactor: "", hsnCode: "2232", isActive: true,
    };
    assert.equal(schema.safeParse(chargerBase).success, true);
    assert.equal(schema.safeParse({ ...chargerBase, specifications: { ...chargerBase.specifications, technology: "IGBT" } }).success, false);
    assert.equal(schema.safeParse({ ...chargerBase, specifications: { ...chargerBase.specifications, technology: "IGBT", pulse: "6" } }).success, true);

    const ups = findCatalogItem("UPS", "UPS", catalog);
    assert.equal(ups?.pending, undefined);
    assert.equal(getDefaultHsn("UPS", "UPS", {}, catalog), "85044090");
    assert.equal(schema.safeParse({ ...base(), category: "UPS", itemName: "UPS", itemType: "Offline", specifications: { topology: "Offline", phaseConfiguration: "1:1", capacity: "5" }, hsnCode: "85044090" }).success, true);
    assert.equal(schema.safeParse({ ...base(), category: "UPS", itemName: "UPS", itemType: "Online (Double Conversion)", specifications: { topology: "Online (Double Conversion)", phaseConfiguration: "3:3", capacity: "15" }, hsnCode: "85044090" }).success, true);
    assert.equal(schema.safeParse({ ...base(), category: "UPS", itemName: "UPS", itemType: "Offline", specifications: { topology: "Offline", phaseConfiguration: "1:1" }, hsnCode: "85044090" }).success, false);
});

test("HSN requires 4 to 8 digits and preserves leading zeroes", () => {
    const schema = buildInventoryItemFormSchema(catalog);
    for (const hsnCode of ["0009997", "2232", "122332"]) {
        assert.equal(schema.safeParse(base({ hsnCode })).success, true, hsnCode);
    }
    for (const hsnCode of ["123", "123456789", "12A4", ""]) {
        assert.equal(schema.safeParse(base({ hsnCode })).success, false, hsnCode);
    }
});

test("key specification formatting uses catalog labels and units", () => {
    assert.equal(formatKeySpecification("Batteries", "Ni-Cd Battery", { type: "KP", discharge: "L", capacity: "100" }, null, catalog), "Type: KP\nDischarge: L\nCapacity: 100 Ah");
    assert.equal(formatKeySpecification("Legacy", "Copper", { diameter: "12", thickness: "18", strength: "Hard" }, null, catalog), "Diameter: 12\nThickness: 18\nStrength: Hard");
});

test("Item Master columns hide Type then Created By as the grid narrows", () => {
    assert.deepEqual(itemMasterColumnsForViewport(1366), { mobile: false, createdBy: true, category: true, unit: true });
    assert.deepEqual(itemMasterColumnsForViewport(1200), { mobile: false, createdBy: false, category: true, unit: true });
    assert.deepEqual(itemMasterColumnsForViewport(1000), { mobile: false, createdBy: false, category: false, unit: true });
    assert.deepEqual(itemMasterColumnsForViewport(375), { mobile: true, createdBy: false, category: false, unit: false });
    assert.deepEqual(UNIT_OPTIONS, ["Kg", "Kgs.", "Mtr", "Mtrs.", "Ft", "Length (3M)", "Length (6M)", "Nos.", "Pcs", "RMtr", "RMtr.", "Sq. Mtr.", "Sq. Mtrs.", "Litre", "Ltrs.", "Can", "Container", "Pair", "Pairs", "Set"]);
});

test("VRF category (VRF ODU, VRF IDU) and LED Light validate decimals, dropdowns, HSN, units and display labels", () => {
    const extendedCatalog: CatalogCategory[] = [
        ...catalog,
        {
            name: "VRF",
            items: [
                {
                    name: "VRF ODU",
                    codeTemplate: "VRFODU/{operation}/{discharge}/{modular}/{horsepower}Hp",
                    defaultUnit: "Nos.",
                    unitOptions: ["Nos."],
                    conversionPairs: [],
                    fields: [
                        { key: "operation", label: "Operation", kind: "select", required: true, options: [{ value: "Cooling", codeToken: "C" }, { value: "Hot & Cold", codeToken: "HC" }] },
                        { key: "discharge", label: "Discharge", kind: "select", required: true, options: [{ value: "Top", codeToken: "T" }, { value: "Side", codeToken: "S" }] },
                        { key: "modular", label: "Modular", kind: "select", required: true, options: [{ value: "Modular", codeToken: "M" }, { value: "Non-Modular", codeToken: "NM" }] },
                        { key: "horsepower", label: "Horsepower (HP)", kind: "number", required: true, min: 0, minExclusive: true, suffix: "Hp" },
                    ],
                },
                {
                    name: "VRF IDU",
                    codeTemplate: "VRFIDU/{type}/{grill}/{remote}/{tonnage}TR",
                    defaultUnit: "Nos.",
                    unitOptions: ["Nos."],
                    conversionPairs: [],
                    fields: [
                        {
                            key: "type", label: "Type", kind: "select", required: true, listColumn: "type",
                            options: [
                                { value: "Wall Mounted", codeToken: "WM" },
                                { value: "One Way Cassette", codeToken: "1WC" },
                                { value: "Two Way Cassette", codeToken: "2WC" },
                                { value: "Three Way Cassette", codeToken: "3WC" },
                                { value: "Four Way Cassette Compact", codeToken: "4WC-c" },
                                { value: "Four Way Cassette Standard", codeToken: "4WC-s" },
                                { value: "Ductable - Low", codeToken: "D-LS" },
                                { value: "Ductable - Medium", codeToken: "D-MS" },
                                { value: "Ductable - High", codeToken: "D-HS" },
                                { value: "Treated Fresh Air", codeToken: "TFA" },
                            ],
                        },
                        { key: "grill", label: "Grill", kind: "select", required: true, options: [{ value: "Grill", codeToken: "G" }, { value: "Without Grill", codeToken: "WG" }] },
                        { key: "remote", label: "Remote", kind: "select", required: true, options: [{ value: "Remote Cordless", codeToken: "RC" }, { value: "Remote Corded", codeToken: "R" }, { value: "Without Remote", codeToken: "WR" }] },
                        { key: "tonnage", label: "Tonnage (TR)", kind: "number", required: true, min: 0, minExclusive: true, suffix: "TR" },
                    ],
                },
            ],
        },
        {
            name: "AC Accessories",
            items: [
                {
                    name: "LED Light",
                    codeTemplate: "LED/{type}/{fixtureType}/{wattage}W",
                    defaultHsn: "9405",
                    defaultUnit: "Nos.",
                    unitOptions: ["Nos."],
                    conversionPairs: [],
                    fields: [
                        { key: "type", label: "Mounting Type", kind: "select", required: true, listColumn: "type", options: [{ value: "Recessed", codeToken: "R" }, { value: "Wall Mounted", codeToken: "WM" }] },
                        { key: "fixtureType", label: "Fixture Type", kind: "select", required: true, options: [{ value: "Panel 2x2", codeToken: "P2x2" }] },
                        { key: "wattage", label: "Wattage (W)", kind: "number", required: true, min: 0, minExclusive: true, suffix: "W" },
                    ],
                },
            ],
        },
    ];
    const vrfAndLedOnly = extendedCatalog.filter(c => c.name === "VRF" || c.items.some(i => i.name === "LED Light"));
    const schema = buildInventoryItemFormSchema(vrfAndLedOnly);

    assert.equal(schema.safeParse(base({
        category: "VRF", itemName: "VRF ODU", itemType: "",
        specifications: { operation: "Hot & Cold", discharge: "Side", modular: "Non-Modular", horsepower: "6.3" },
        unit: "Nos.", hsnCode: "84151010",
    })).success, true);
    assert.equal(schema.safeParse(base({
        category: "VRF", itemName: "VRF ODU", itemType: "",
        specifications: { operation: "Cooling", discharge: "Side", modular: "Non-Modular", horsepower: "0" },
        unit: "Nos.", hsnCode: "84151010",
    })).success, false);
    assert.equal(schema.safeParse(base({
        category: "VRF", itemName: "VRF IDU", itemType: "Four Way Cassette Compact",
        specifications: { type: "Four Way Cassette Compact", grill: "Grill", remote: "Remote Cordless", tonnage: "1.3" },
        unit: "Nos.", hsnCode: "84151010",
    })).success, true);
    assert.equal(schema.safeParse(base({
        category: "VRF", itemName: "VRF IDU", itemType: "Invalid",
        specifications: { type: "Invalid", grill: "Grill", remote: "Remote Cordless", tonnage: "1.3" },
        unit: "Nos.", hsnCode: "84151010",
    })).success, false);
    assert.equal(schema.safeParse(base({
        category: "AC Accessories", itemName: "LED Light", itemType: "Recessed",
        specifications: { type: "Recessed", fixtureType: "Panel 2x2", wattage: "24" },
        unit: "Nos.", hsnCode: "9405",
    })).success, true);

    assert.equal(getDefaultHsn("AC Accessories", "LED Light", {}, vrfAndLedOnly), "9405");
    assert.equal(getDefaultHsn("VRF", "VRF ODU", {}, vrfAndLedOnly), undefined);
    assert.deepEqual(getAllowedUnits("VRF", "VRF ODU", {}, vrfAndLedOnly), ["Nos."]);
    assert.deepEqual(getAllowedConversionPairs("VRF", "VRF ODU", {}, vrfAndLedOnly), []);
    assert.deepEqual(getAllowedConversionPairs("VRF", "VRF IDU", {}, vrfAndLedOnly), []);
    assert.deepEqual(getAllowedConversionPairs("AC Accessories", "LED Light", {}, vrfAndLedOnly), []);

    assert.equal(
        formatKeySpecification("VRF", "VRF ODU", { operation: "Hot & Cold", discharge: "Side", modular: "Non-Modular", horsepower: "6.3" }, null, vrfAndLedOnly),
        "Operation: Hot & Cold\nDischarge: Side\nModular: Non-Modular\nHorsepower: 6.3 Hp",
    );
    assert.equal(
        formatKeySpecification("VRF", "VRF IDU", { type: "Ductable - High", grill: "Without Grill", remote: "Remote Corded", tonnage: "5.7" }, "Ductable - High", vrfAndLedOnly),
        "Type: Ductable - High\nGrill: Without Grill\nRemote: Remote Corded\nTonnage: 5.7 TR",
    );
    assert.equal(
        formatKeySpecification("AC Accessories", "LED Light", { type: "Recessed", fixtureType: "Panel 2x2", wattage: "24" }, "Recessed", vrfAndLedOnly),
        "Type: Recessed\nFixture Type: Panel 2x2\nWattage: 24 W",
    );
});
