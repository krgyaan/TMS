import { BadRequestException, ConflictException } from "@nestjs/common";
import { inventoryItemSpecifications, inventoryItems, type ItemTemplate, type ItemTemplateField } from "@db/schemas/accounts/inventory-items.schema";
import { InventoryItemsService } from "./inventory-items.service";
import { itemSchema, updateItemSchema } from "./inventory-items.controller";
import { generateTemplatedItemCode } from "./item-code-generator";
import { validateCatalogItemValues } from "./item-catalog-validation";
import { buildCatalogFromRows, type CatalogCategory } from "./item-catalog-mapper";

const TEST_CATALOG: CatalogCategory[] = [
    {
        name: "HVAC",
        items: [
            {
                name: "Split AC",
                codeTemplate: "SAC/{type}/{operation}/{tonnage}T/{btu}/{starRating}",
                defaultUnit: "Nos.",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Fixed Speed", codeToken: "F" }] },
                    { key: "operation", label: "Operation", kind: "select", required: true, options: [{ value: "Cooling", codeToken: "C" }] },
                    { key: "tonnage", label: "Tonnage", kind: "number", required: true },
                    { key: "btu", label: "BTU", kind: "number", required: true },
                    { key: "starRating", label: "Star Rating", kind: "number", required: true },
                ],
            },
        ],
    },
    {
        name: "Glands",
        items: [{ name: "Gland", pending: true, fields: [] }],
    },
    {
        name: "Batteries",
        items: [
            {
                name: "Ni-Cd Battery",
                codeTemplate: "NICD/{type}{discharge}/{capacity}",
                defaultHsn: "85073000",
                defaultUnit: "Nos.",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "KP", codeToken: "KP" }, { value: "RGP", codeToken: "RGP" }, { value: "RGS", codeToken: "RGS" }] },
                    { key: "discharge", label: "Discharge", kind: "select", required: true, options: [{ value: "L", codeToken: "L" }, { value: "M", codeToken: "M" }] },
                    { key: "capacity", label: "Capacity", kind: "number", required: true, min: 0, minExclusive: true },
                ],
            },
            {
                name: "VRLA Battery",
                codeTemplate: "VRLA/{type}/{voltage}/{capacity}",
                defaultUnit: "Nos.",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "TGel", codeToken: "TGEL" }] },
                    { key: "voltage", label: "Voltage", kind: "select", required: true, options: [{ value: "12V", codeToken: "12V" }] },
                    { key: "capacity", label: "Capacity", kind: "number", required: true, min: 0, minExclusive: true },
                ],
            },
            {
                name: "Flooded Lead-Acid (FLA) Battery",
                codeTemplate: "FLA/{type}/{capacity}",
                defaultUnit: "Nos.",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "OPzS", codeToken: "OPZS" }] },
                    { key: "capacity", label: "Capacity", kind: "number", required: true, min: 0, minExclusive: true },
                ],
            },
        ],
    },
    {
        name: "Battery Accessories",
        items: [
            {
                name: "ICC",
                codeTemplate: "ICC/{insulation}/{mRating}/{coating}",
                fields: [
                    { key: "insulation", label: "Insulation", kind: "select", required: true, options: [{ value: "Insulated", codeToken: "I" }] },
                    { key: "mRating", label: "M Rating", kind: "select", required: true, options: [{ value: "M10", codeToken: "M10" }] },
                    { key: "coating", label: "Coating", kind: "select", required: true, options: [{ value: "Nickel-Coated", codeToken: "NC" }] },
                ],
            },
            {
                name: "Shrouds",
                codeTemplate: "Shrouds/{type}/{numberOfPoles}",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Linear", codeToken: "L" }, { value: "Horizontal", codeToken: "H" }] },
                    { key: "numberOfPoles", label: "Number of Poles", kind: "number", required: true, showWhen: { field: "type", value: "Linear" } },
                ],
            },
            {
                name: "IPP",
                codeTemplate: "IPP/P{numberOfPoles}/{mRating}/{insulation}/{coating}",
                fields: [
                    { key: "numberOfPoles", label: "Number of Poles", kind: "number", required: true },
                    { key: "mRating", label: "M Rating", kind: "select", required: true, options: [{ value: "M10", codeToken: "M10" }] },
                    { key: "insulation", label: "Insulation", kind: "select", required: true, options: [{ value: "Insulated", codeToken: "I" }] },
                    { key: "coating", label: "Coating", kind: "select", required: true, options: [{ value: "Tin-Coated", codeToken: "TC" }] },
                ],
            },
            {
                name: "Vent Plug",
                codeTemplate: "Vent/{type}/{mRating}",
                fields: [
                    { key: "mRating", label: "M Rating", kind: "select", required: true, options: [{ value: "M20", codeToken: "M20" }] },
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Vented", codeToken: "V" }] },
                ],
            },
            {
                name: "Electrolyte",
                codeTemplate: "Electrolyte/{type}",
                fields: [{ key: "type", label: "Type", kind: "select", required: true, options: [{ value: "DM Water", codeToken: "DM" }] }],
            },
            {
                name: "Cell Lifter",
                codeTemplate: "CellLifter/{type}",
                fields: [{ key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Non-Insulated", codeToken: "NI" }] }],
            },
            {
                name: "Battery Stand",
                codeTemplate: "BStand/{material}/S{steps}/T{tiers}/{colourCode}",
                fields: [
                    { key: "material", label: "Material", kind: "select", required: true, options: [{ value: "MS", codeToken: "MS" }] },
                    { key: "steps", label: "Steps", kind: "number", required: true },
                    { key: "tiers", label: "Tiers", kind: "number", required: true },
                    { key: "colourCode", label: "Colour Code", kind: "text", required: false },
                ],
            },
            {
                name: "Battery Terminal Box",
                codeTemplate: "BTerminal/P{numberOfPoles}/{mRating}",
                fields: [
                    { key: "numberOfPoles", label: "Number of Poles", kind: "number", required: true },
                    { key: "mRating", label: "M Rating", kind: "select", required: true, options: [{ value: "M20", codeToken: "M20" }] },
                ],
            },
            {
                name: "PP Sheet",
                codeTemplate: "PPSheet/{thickness}/{dimensions}",
                fields: [
                    { key: "thickness", label: "Thickness", kind: "number", required: true },
                    { key: "dimensions", label: "Dimensions", kind: "text", required: true },
                ],
            },
            {
                name: "Eye Wash Bottle",
                codeTemplate: "EyeWashBottle",
                defaultHsn: "39269099",
                defaultUnit: "Nos.",
                fields: [],
            },
        ],
    },
    {
        name: "Lugs",
        items: [
            {
                name: "Lug",
                codeTemplate: "Lug/{type}/{insulation}/{material}/{cableSize}/{studHole}",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Pin", codeToken: "PIN" }, { value: "Ring", codeToken: "RING" }] },
                    { key: "insulation", label: "Insulation", kind: "select", required: true, options: [{ value: "Insulated", codeToken: "I" }, { value: "Non-Insulated", codeToken: "NI" }] },
                    { key: "material", label: "Material", kind: "select", required: true, options: [{ value: "Copper", codeToken: "Cu" }] },
                    { key: "cableSize", label: "Cable Size", kind: "number", required: true },
                    { key: "studHole", label: "Stud Hole", kind: "number", required: true, hideWhen: [{ field: "type", value: "Pin" }] },
                ],
            },
        ],
    },
    {
        name: "Battery Chargers",
        items: [
            {
                name: "Battery Charger",
                codeTemplate: "{chargerType}/{technology}/{regulationType}/{voltage}V/{current}A/{pulse}/{moduleType}",
                fields: [
                    { key: "chargerType", label: "Charger Type", kind: "select", required: true, options: [{ value: "FCBC", codeToken: "FCBC" }] },
                    { key: "technology", label: "Technology", kind: "select", required: true, options: [{ value: "SCR", codeToken: "SCR" }, { value: "IGBT", codeToken: "IGBT" }, { value: "SMPS", codeToken: "SMPS" }] },
                    { key: "regulationType", label: "Regulation Type", kind: "select", required: true, options: [{ value: "CC", codeToken: "CC" }, { value: "CV", codeToken: "CV" }] },
                    { key: "voltage", label: "Voltage", kind: "number", required: true },
                    { key: "current", label: "Current", kind: "number", required: true },
                    { key: "pulse", label: "Pulse", kind: "select", required: true, showWhen: { field: "technology", value: "IGBT" }, options: [{ value: "6", codeToken: "6" }, { value: "12", codeToken: "12" }] },
                    { key: "moduleType", label: "Module Type", kind: "select", required: false, showWhen: { field: "technology", value: "SMPS" }, options: [{ value: "Modular", codeToken: "M" }] },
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
                    { key: "topology", label: "Topology / Type", kind: "select", required: true, listColumn: "type", options: [{ value: "Offline", codeToken: "OF" }, { value: "Online (Double Conversion)", codeToken: "ON" }] },
                    { key: "phaseConfiguration", label: "Phase Configuration", kind: "select", required: true, options: [{ value: "1:1", codeToken: "1:1" }, { value: "3:1", codeToken: "3:1" }, { value: "3:3", codeToken: "3:3" }] },
                    { key: "capacity", label: "Capacity (kVA)", kind: "number", required: true, min: 0, minExclusive: true },
                ],
            },
        ],
    },
    {
        name: "Testing & Measuring Instruments",
        items: [
            {
                name: "Multimeter",
                codeTemplate: "MultiM/{measurementType}/{voltageRange}/{currentRange}",
                fields: [
                    { key: "measurementType", label: "Measurement Type", kind: "select", required: true, options: [{ value: "AC", codeToken: "AC" }, { value: "AC-DC", codeToken: "AC-DC" }] },
                    { key: "voltageRange", label: "Voltage Range (V)", kind: "number", required: true, min: 1, max: 2000 },
                    { key: "currentRange", label: "Current Range (A)", kind: "number", required: true, min: 1 },
                ],
            },
            {
                name: "Clamp Meter",
                codeTemplate: "ClampM/{measurementType}/{voltageRange}/{currentRange}",
                fields: [
                    { key: "measurementType", label: "Measurement Type", kind: "select", required: true, options: [{ value: "DC", codeToken: "DC" }] },
                    { key: "voltageRange", label: "Voltage Range (V)", kind: "number", required: true },
                    { key: "currentRange", label: "Current Range (A)", kind: "number", required: true },
                ],
            },
            {
                name: "Torque Wrench",
                codeTemplate: "TorqueWrench/{torqueRange}",
                fields: [{ key: "torqueRange", label: "Torque Range", kind: "text", required: true }],
            },
            { name: "Thermometer", codeTemplate: "Thermometer", fields: [] },
            { name: "Thermometer Stand", codeTemplate: "ThermometerStand", fields: [] },
            { name: "Temperature Gun", codeTemplate: "TemperatureGun", fields: [] },
            { name: "Hydrometer", codeTemplate: "Hydrometer", fields: [] },
            { name: "Hydrometer Stand", codeTemplate: "HydrometerStand", fields: [] },
            { name: "Earth Fault Locator", codeTemplate: "EarthFaultLocator", fields: [] },
            { name: "Impedance Tester", codeTemplate: "ImpedanceTester", fields: [] },
        ],
    },
    {
        name: "Hardware & Fasteners",
        items: [
            {
                name: "Washer",
                codeTemplate: "Washer/{type}/{material}/{mRating}",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Belleville", codeToken: "B" }] },
                    { key: "material", label: "Material", kind: "select", required: true, options: [{ value: "SS", codeToken: "SS" }] },
                    { key: "mRating", label: "M Rating", kind: "select", required: true, options: [{ value: "M10", codeToken: "M10" }] },
                ],
            },
            {
                name: "Bolt",
                codeTemplate: "Bolt/{material}/{mRating}/{length}",
                fields: [
                    { key: "material", label: "Material", kind: "select", required: true, options: [{ value: "GI", codeToken: "GI" }] },
                    { key: "mRating", label: "M Rating", kind: "select", required: true, options: [{ value: "M20", codeToken: "M20" }] },
                    { key: "length", label: "Length", kind: "number", required: true },
                ],
            },
            {
                name: "Nut",
                codeTemplate: "Nut/{material}/{mRating}",
                fields: [
                    { key: "material", label: "Material", kind: "select", required: true, options: [{ value: "SS", codeToken: "SS" }] },
                    { key: "mRating", label: "M Rating", kind: "select", required: true, options: [{ value: "M10", codeToken: "M10" }] },
                ],
            },
        ],
    },
    {
        name: "Solar Power",
        items: [
            {
                name: "SPV (Solar Photovoltaic)",
                codeTemplate: "SPV/{type}/{manufacturing}/{wattage}",
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Mono Perc (MP)", codeToken: "MP" }] },
                    { key: "manufacturing", label: "Manufacturing", kind: "select", required: true, options: [{ value: "Non-DCR", codeToken: "ND" }] },
                    { key: "wattage", label: "Wattage", kind: "number", required: true },
                ],
            },
            { name: "MC4 Connector (in Pairs)", codeTemplate: "MC4", fields: [] },
            { name: "Earthing Insulator", codeTemplate: "EarthingInsulator", fields: [] },
        ],
    },
    {
        name: "Cables",
        items: [
            {
                name: "Cable",
                codeTemplate: "Cable/{currentType}/{voltage}/{material}/{armouring}/{fireRating}/{cores}/{thickness}",
                fields: [
                    { key: "currentType", label: "Current Type", kind: "select", required: true, options: [{ value: "DC", codeToken: "DC" }] },
                    { key: "voltage", label: "Voltage", kind: "select", required: true, options: [{ value: "11 KV HT", codeToken: "11HT" }] },
                    { key: "material", label: "Material", kind: "select", required: true, options: [{ value: "Aluminium", codeToken: "Al" }] },
                    { key: "armouring", label: "Armouring", kind: "select", required: true, options: [{ value: "Unarmoured", codeToken: "UA" }] },
                    { key: "fireRating", label: "Fire Rating", kind: "select", required: true, options: [{ value: "LSZH", codeToken: "LSZH" }] },
                    { key: "cores", label: "Cores", kind: "number", required: true },
                    { key: "thickness", label: "Thickness", kind: "number", required: true },
                ],
            },
        ],
    },
    {
        name: "Ferrules",
        items: [
            {
                name: "Ferrule",
                codeTemplate: "Ferrule/{type}",
                fields: [{ key: "type", label: "Type", kind: "select", required: true, options: [{ value: "Alphabet", codeToken: "A" }] }],
            },
        ],
    },
    {
        name: "AC Accessories",
        items: [
            {
                name: "Copper",
                codeTemplate: "CU/{type}/{strength}/{thickness}/{diameter}",
                defaultHsnByField: { type: { Pipe: "74111000", Elbow: "74121000" } },
                unitOptionsByField: { type: { Pipe: ["Kg", "Mtr"], Elbow: ["Nos."] } },
                fields: [
                    { key: "type", label: "Type", kind: "select", required: true, listColumn: "type", options: [{ value: "Pipe", codeToken: "Pipe" }, { value: "Elbow", codeToken: "Elbow" }] },
                    { key: "strength", label: "Strength", kind: "select", required: true, showWhen: { field: "type", value: "Pipe" }, options: [{ value: "Hard", codeToken: "H" }] },
                    { key: "thickness", label: "Thickness", kind: "number", required: true },
                    { key: "diameter", label: "Diameter", kind: "number", required: true },
                ],
            },
        ],
    },
];

const mockCatalogService = {
    getCategories: async () => TEST_CATALOG,
    getItemGroup: async () => null,
};

const row = (overrides: Record<string, unknown> = {}) => ({
    id: 1, itemCode: "ITM-0001", itemGroup: null, teamId: null, category: null, makeBrand: null,
    createdBy: null, updatedBy: null, itemName: "Copper", itemType: "Pipe", description: null,
    specifications: { diameter: "12" }, unit: "Kg", conversion: {}, conversionUnit: null,
    conversionFactor: null, hsnCode: null, isActive: true, deletedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"), updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    createdByName: "â€”", ...overrides,
});

const specRowsFor = (item: ReturnType<typeof row> | undefined) =>
    Object.entries((item?.specifications as Record<string, string>) || {}).map(([specKey, specValue], index) => ({
        id: index + 1,
        itemId: item?.id ?? 1,
        specKey,
        specValue,
    }));

const serviceForTeam = (name?: string) => {
    const db = {
        select: () => ({ from: () => ({ where: () => ({ limit: async () => name ? [{ name }] : [] }) }) }),
    };
    return new InventoryItemsService(db as never);
};

const serviceForCrud = (options: { existing?: ReturnType<typeof row>; candidates?: ReturnType<typeof row>[]; catalog?: CatalogCategory[] } = {}) => {
    const existing = options.existing;
    const candidates = options.candidates || [];
    let inserted: Record<string, unknown> | undefined;
    let updated: Record<string, unknown> | undefined;
    let savedSpecRows: Array<Record<string, unknown>> = existing ? specRowsFor(existing) : [];
    const selectQuery = (table: unknown) => {
        if (table === inventoryItemSpecifications) {
            const allSpecs = [
                ...savedSpecRows,
                ...candidates.flatMap(candidate => specRowsFor(candidate)),
            ];
            return {
                orderBy: async () => allSpecs,
                then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(allSpecs).then(resolve, reject),
            };
        }
        return {
            limit: async () => candidates,
            orderBy: async () => candidates,
            then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(candidates).then(resolve, reject),
        };
    };
    const db = {
        select: () => ({ from: (table: unknown) => ({
            leftJoin: () => ({
                leftJoin: () => ({ where: () => ({ limit: async () => {
                    const current = inserted ? { ...row(), ...inserted, createdByName: "Creator" } : existing ? { ...existing, createdByName: "Creator" } : undefined;
                    return current ? [current] : [];
                } }) }),
            }),
            where: () => selectQuery(table),
        }) }),
        insert: (table: unknown) => ({ values: (values: Record<string, unknown> | Array<Record<string, unknown>>) => {
            if (table === inventoryItemSpecifications) {
                savedSpecRows = Array.isArray(values) ? values : [values];
                return Promise.resolve([]);
            }
            if (table === inventoryItems) {
                inserted = values as Record<string, unknown>;
            }
            return { returning: async () => [{ id: 1 }] };
        } }),
        delete: (table: unknown) => ({ where: async () => {
            if (table === inventoryItemSpecifications) savedSpecRows = [];
        } }),
        update: () => ({ set: (values: Record<string, unknown>) => {
            updated = values;
            return { where: () => ({ returning: async () => [{ id: 1 }] }) };
        } }),
        execute: async () => ({ rows: [{ nextval: "7" }] }),
    };
    Object.assign(db, { transaction: (callback: (tx: unknown) => unknown) => callback(db) });
    const catalogService = options.catalog
        ? { getCategories: async () => options.catalog!, getItemGroup: async () => null }
        : mockCatalogService;
    return {
        service: new InventoryItemsService(db as never, catalogService as never),
        inserted: () => inserted,
        updated: () => updated,
        savedSpecs: () => savedSpecRows,
    };
};

const payload = (overrides: Record<string, unknown> = {}) => ({
    category: "Batteries",
    itemName: "Ni-Cd Battery",
    specifications: { type: "KP", discharge: "L", capacity: "100" },
    unit: "Nos.",
    hsnCode: "0009997",
    isActive: true,
    ...overrides,
});

describe("InventoryItemsService.validateTeamId", () => {
    it.each(["AC", "DC", "Common"])("accepts supported team %s", async name => {
        await expect(serviceForTeam(name).validateTeamId(1)).resolves.toBeUndefined();
    });

    it.each(["Accounts", "Operations", "Other", undefined])("rejects unsupported team %s", async name => {
        await expect(serviceForTeam(name).validateTeamId(1)).rejects.toBeInstanceOf(BadRequestException);
    });
});

describe("Item Master catalog codes and validation", () => {
    it("serves the same authoritative code preview used when saving", async () => {
        const { service } = serviceForCrud();
        await expect(service.previewItemCode({
            category: "HVAC", itemName: "Split AC",
            specifications: { type: "Fixed Speed", operation: "Cooling", tonnage: "1.5", btu: "18000", starRating: "5" },
        })).resolves.toEqual({ itemCode: "SAC/F/C/1.5T/18000/5", message: "SAC/F/C/1.5T/18000/5" });
        await expect(service.previewItemCode({ category: "Glands", itemName: "Gland", specifications: {} }))
            .rejects.toThrow("Gland is pending finalization and cannot be created");
    });

    it.each([
        ["Batteries", "Ni-Cd Battery", { type: "KP", discharge: "L", capacity: "100.00" }, "NICD/KPL/100"],
        ["Batteries", "VRLA Battery", { type: "TGel", voltage: "12V", capacity: "40.500" }, "VRLA/TGEL/12V/40.5"],
        ["Batteries", "Flooded Lead-Acid Battery", { type: "OPzS", capacity: "00120.0" }, "FLA/OPZS/120"],
    ])("generates the sheet code template for %s / %s", (category, name, specifications, expected) => {
        expect(generateTemplatedItemCode(category as string, name as string, specifications as Record<string, string>, TEST_CATALOG)).toBe(expected);
    });

    it("uses no catalog template for every non-sheet item", () => {
        expect(generateTemplatedItemCode("Battery Accessories", "ICC", { mRating: "M10", insulation: "Insulated", coating: "Nickel-Coated" }, TEST_CATALOG)).toBe("ICC/I/M10/NC");
        expect(generateTemplatedItemCode("Legacy", "Copper", { diameter: "12" }, TEST_CATALOG)).toBeUndefined();
    });

    it("generates all conditional catalog code formats without empty tokens", () => {
        expect(generateTemplatedItemCode("Battery Accessories", "Shrouds", { type: "Linear", numberOfPoles: "6" }, TEST_CATALOG)).toBe("Shrouds/L/6");
        expect(generateTemplatedItemCode("Battery Accessories", "Shrouds", { type: "Horizontal", numberOfPoles: "" }, TEST_CATALOG)).toBe("Shrouds/H");
        expect(generateTemplatedItemCode("Lugs", "Lug", { type: "Pin", insulation: "Non-Insulated", material: "Copper", cableSize: "10", studHole: "" }, TEST_CATALOG)).toBe("Lug/PIN/NI/Cu/10");
        expect(generateTemplatedItemCode("Battery Chargers", "Battery Charger", { chargerType: "FCBC", technology: "SCR", regulationType: "CC", voltage: "96", current: "200" }, TEST_CATALOG)).toBe("FCBC/SCR/CC/96V/200A");
        expect(generateTemplatedItemCode("Battery Chargers", "Battery Charger", { chargerType: "FCBC", technology: "IGBT", regulationType: "CV", voltage: "48", current: "100", pulse: "12" }, TEST_CATALOG)).toBe("FCBC/IGBT/CV/48V/100A/12");
        expect(generateTemplatedItemCode("Battery Chargers", "Battery Charger", { chargerType: "FCBC", technology: "SMPS", regulationType: "CC", voltage: "110", current: "200", moduleType: "Modular" }, TEST_CATALOG)).toBe("FCBC/SMPS/CC/110V/200A/M");
    });

    it.each([
        ["Battery Accessories", "IPP", { numberOfPoles: "3", mRating: "M10", insulation: "Insulated", coating: "Tin-Coated" }, "IPP/P3/M10/I/TC"],
        ["Battery Accessories", "Vent Plug", { mRating: "M20", type: "Vented" }, "Vent/V/M20"],
        ["Battery Accessories", "Electrolyte", { type: "DM Water" }, "Electrolyte/DM"],
        ["Battery Accessories", "Cell Lifter", { type: "Non-Insulated" }, "CellLifter/NI"],
        ["Battery Accessories", "Battery Stand", { material: "MS", steps: "4", tiers: "2", colourCode: "RED-1" }, "BStand/MS/S4/T2/RED-1"],
        ["Battery Accessories", "Battery Terminal Box", { numberOfPoles: "6", mRating: "M20" }, "BTerminal/P6/M20"],
        ["Battery Accessories", "PP Sheet", { thickness: "2", dimensions: "1000 x 2000 mm" }, "PPSheet/2/1000-X-2000-MM"],
        ["Testing & Measuring Instruments", "Multimeter", { measurementType: "AC-DC", voltageRange: "600", currentRange: "10" }, "MultiM/AC-DC/600/10"],
        ["Testing & Measuring Instruments", "Clamp Meter", { measurementType: "DC", voltageRange: "1000", currentRange: "400" }, "ClampM/DC/1000/400"],
        ["Testing & Measuring Instruments", "Torque Wrench", { torqueRange: "20-100" }, "TorqueWrench/20-100"],
        ["Testing & Measuring Instruments", "Thermometer", {}, "Thermometer"],
        ["Testing & Measuring Instruments", "Thermometer Stand", {}, "ThermometerStand"],
        ["Testing & Measuring Instruments", "Temperature Gun", {}, "TemperatureGun"],
        ["Testing & Measuring Instruments", "Hydrometer", {}, "Hydrometer"],
        ["Testing & Measuring Instruments", "Hydrometer Stand", {}, "HydrometerStand"],
        ["Testing & Measuring Instruments", "Earth Fault Locator", {}, "EarthFaultLocator"],
        ["Testing & Measuring Instruments", "Impedance Tester", {}, "ImpedanceTester"],
        ["Hardware & Fasteners", "Washer", { type: "Belleville", material: "SS", mRating: "M10" }, "Washer/B/SS/M10"],
        ["Hardware & Fasteners", "Bolt", { material: "GI", mRating: "M20", length: "25" }, "Bolt/GI/M20/25"],
        ["Hardware & Fasteners", "Nut", { material: "SS", mRating: "M10" }, "Nut/SS/M10"],
        ["Solar Power", "SPV (Solar Photovoltaic)", { type: "Mono Perc (MP)", manufacturing: "Non-DCR", wattage: "600" }, "SPV/MP/ND/600"],
        ["Solar Power", "MC4 Connector (in Pairs)", {}, "MC4"],
        ["Solar Power", "Earthing Insulator", {}, "EarthingInsulator"],
        ["Cables", "Cable", { currentType: "DC", voltage: "11 KV HT", material: "Aluminium", armouring: "Unarmoured", fireRating: "LSZH", cores: "4", thickness: "2.5" }, "Cable/DC/11HT/Al/UA/LSZH/4/2.5"],
        ["Lugs", "Lug", { type: "Ring", insulation: "Insulated", material: "Copper", cableSize: "25", studHole: "10" }, "Lug/RING/I/Cu/25/10"],
        ["Ferrules", "Ferrule", { type: "Alphabet" }, "Ferrule/A"],
    ])("generates the configured code for %s / %s", (category, itemName, specifications, expected) => {
        expect(generateTemplatedItemCode(category as string, itemName as string, specifications as Record<string, string>, TEST_CATALOG)).toBe(expected);
    });

    it("requires the conditional fields only when visible and validates ranges", () => {
        expect(validateCatalogItemValues("Battery Chargers", "Battery Charger", null, {
            chargerType: "FCBC", technology: "IGBT", regulationType: "CC", voltage: "48", current: "10", moduleType: "Modular",
        }, [], false, TEST_CATALOG)).toBe("Pulse is required");
        expect(validateCatalogItemValues("Battery Chargers", "Battery Charger", null, {
            chargerType: "FCBC", technology: "SCR", regulationType: "CC", voltage: "48", current: "10", moduleType: "Modular", pulse: "6",
        }, [], false, TEST_CATALOG)).toMatch(/Pulse is not available/);
        expect(validateCatalogItemValues("UPS", "UPS", null, {
            topology: "Online (Double Conversion)", phaseConfiguration: "3:3", capacity: "15",
        }, [], false, TEST_CATALOG)).toBeUndefined();
        expect(validateCatalogItemValues("UPS", "UPS", null, {
            topology: "Offline", phaseConfiguration: "1:1", capacity: "0",
        }, [], false, TEST_CATALOG)).toMatch(/Capacity.*greater than 0/);
        expect(validateCatalogItemValues("Testing & Measuring Instruments", "Multimeter", null, {
            measurementType: "AC", voltageRange: "0", currentRange: "1",
        }, [], false, TEST_CATALOG)).toBe("Voltage Range (V) must be at least 1");
        expect(validateCatalogItemValues("Testing & Measuring Instruments", "Multimeter", null, {
            measurementType: "AC", voltageRange: "2001", currentRange: "1",
        }, [], false, TEST_CATALOG)).toBe("Voltage Range (V) must be at most 2000");
        expect(validateCatalogItemValues("Batteries", "Ni-Cd Battery", null, {
            type: "KP", discharge: "L", capacity: "0",
        }, [], false, TEST_CATALOG)).toBe("Capacity must be greater than 0");
    });

    it("rejects unknown attribute keys", () => {
        expect(validateCatalogItemValues("Batteries", "Ni-Cd Battery", null, {
            type: "KP", discharge: "L", capacity: "100", madeUp: "value",
        }, [], false, TEST_CATALOG)).toMatch(/Unknown specification key/);
    });

    it.each(["0009997", "2232", "122332"])("accepts HSN %s and strips client-controlled fields", hsnCode => {
        const parsed = itemSchema.parse({ ...payload({ hsnCode, createdBy: 99, updatedBy: 88, itemCode: "CLIENT-CODE" }) });
        expect(parsed.hsnCode).toBe(hsnCode);
        expect(parsed).not.toHaveProperty("createdBy");
        expect(parsed).not.toHaveProperty("updatedBy");
        expect(parsed).not.toHaveProperty("itemCode");
    });

    it.each(["123", "123456789", "12A4"])("rejects invalid create HSN %s", hsnCode => {
        expect(() => itemSchema.parse(payload({ hsnCode }))).toThrow();
    });

    it("allows partial updates without HSN and rejects invalid included HSN", () => {
        expect(updateItemSchema.parse({ isActive: false })).toEqual({ isActive: false });
        expect(() => updateItemSchema.parse({ hsnCode: "123" })).toThrow();
    });
});

describe("Item Master create, update, and audit behavior", () => {
    it("generates and stores a catalog code and authenticated audit IDs, ignoring the body creator", async () => {
        const { service, inserted } = serviceForCrud();
        const parsed = itemSchema.parse(payload({ createdBy: 999, updatedBy: 888 }));
        const result = await service.create(parsed, 42);
        expect(inserted()).toMatchObject({
            itemCode: "NICD/KPL/100", teamId: null, createdBy: 42, updatedBy: 42,
            category: "Batteries", hsnCode: "0009997",
        });
        expect(inserted()).not.toHaveProperty("createdBy", 999);
        expect(result.createdByName).toBe("Creator");
    });

    it("uses the exact configured static code for an unparameterized catalog item", async () => {
        const { service, inserted } = serviceForCrud();
        await service.create(itemSchema.parse(payload({
            category: "Battery Accessories", itemName: "Eye Wash Bottle", specifications: {},
        })), 7);
        expect(inserted()).toMatchObject({ itemCode: "EyeWashBottle", category: "Battery Accessories" });
    });

    it("creates an AC copper fitting with the configured code and no conversion", async () => {
        const { service, inserted } = serviceForCrud();
        await service.create(itemSchema.parse(payload({
            category: "AC Accessories", itemName: "Copper", itemType: "Elbow",
            specifications: { type: "Elbow", diameter: "12", thickness: "1" },
            unit: "Nos.", hsnCode: "74121000",
        })), 7);
        expect(inserted()).toMatchObject({ itemCode: "CU/Elbow/1/12", itemType: "Elbow", conversionUnit: null });
    });

    it("preserves an existing ITM code when editing an AC item without changing its code attributes", async () => {
        const existing = row({
            itemCode: "ITM-0012", category: "AC Accessories", itemName: "Copper", itemType: "Pipe",
            specifications: { diameter: "6.4", thickness: "21", strength: "Hard" }, unit: "Kg", hsnCode: "0009997",
        });
        const { service, updated } = serviceForCrud({ existing });
        await service.update(1, { description: "Reviewed legacy item" }, 42);
        expect(updated()).toMatchObject({ itemCode: "ITM-0012" });
    });

    it("preserves an existing DC code when editing a battery without changing its code attributes", async () => {
        const existing = row({
            itemCode: "NICD/RGP/M/400", category: "Batteries", itemName: "Ni-Cd Battery", itemType: "RGP",
            specifications: { type: "RGP", discharge: "M", capacity: "400" }, unit: "Nos.",
        });
        const { service, updated } = serviceForCrud({ existing });
        await service.update(1, { description: "Reviewed legacy battery" }, 42);
        expect(updated()).toMatchObject({ itemCode: "NICD/RGP/M/400" });
    });

    it("prefills the configured default HSN when blank on create", async () => {
        const { service, inserted } = serviceForCrud();
        const body = itemSchema.parse(payload({ category: "Battery Accessories", itemName: "Eye Wash Bottle", specifications: {}, hsnCode: "" }));
        await service.create(body, 7);
        expect(inserted()).toMatchObject({ itemCode: "EyeWashBottle", hsnCode: "39269099" });
    });

    it("generates UPS item codes and enforces mandatory topology, phase configuration, and capacity", async () => {
        const { service, inserted } = serviceForCrud();
        const invalidBody = itemSchema.parse(payload({ category: "UPS", itemName: "UPS", specifications: {} }));
        await expect(service.create(invalidBody, 7)).rejects.toBeInstanceOf(BadRequestException);

        const validBody = itemSchema.parse(payload({
            category: "UPS",
            itemName: "UPS",
            specifications: { topology: "Offline", phaseConfiguration: "1:1", capacity: "5" },
            unit: "Nos.",
            hsnCode: "",
        }));
        await service.create(validBody, 7);
        expect(inserted()).toMatchObject({ itemCode: "UPS/OF/1:1/5", itemType: "Offline", hsnCode: "85044090" });
    });

    it("rejects items whose technical configuration is pending", async () => {
        const { service, inserted } = serviceForCrud();
        await expect(service.create(itemSchema.parse(payload({
            category: "Glands", itemName: "Gland", specifications: {},
        })), 7)).rejects.toThrow("Gland is pending finalization and cannot be created");
        expect(inserted()).toBeUndefined();
    });

    it("reports an existing templated code in duplicate conflicts", async () => {
        const duplicate = row({ itemCode: "NICD/KPL/100", itemName: "Ni-Cd Battery", category: "Batteries", unit: "Nos.", specifications: { type: "KP", discharge: "L", capacity: "100" } });
        const { service } = serviceForCrud({ candidates: [duplicate] });
        await expect(service.create(itemSchema.parse(payload()), 7))
            .rejects.toThrow("code NICD/KPL/100");
    });

    it("reports the existing code for an untemplated name, brand and unit duplicate", async () => {
        const duplicate = row({ itemCode: "ITM-0042", category: "Battery Accessories", itemName: "Eye Wash Bottle", makeBrand: "Acme", unit: "Nos.", specifications: {} });
        const { service } = serviceForCrud({ candidates: [duplicate] });
        await expect(service.create(itemSchema.parse(payload({
            category: "Battery Accessories", itemName: "Eye Wash Bottle", specifications: {}, makeBrand: "Acme",
        })), 7)).rejects.toThrow("code ITM-0042");
    });

    it("allows the same item name in different categories (e.g. Rental Charges/AC vs AMC Charges/AC)", async () => {
        const serviceCatalog: CatalogCategory[] = [
            { name: "AMC Charges", items: [{ name: "AC", codeTemplate: "AMC/AC", defaultHsn: "998715", defaultUnit: "Nos.", unitOptions: ["Nos."], conversionPairs: [], fields: [] }] },
            { name: "Rental Charges", items: [{ name: "AC", codeTemplate: "Rent/AC", defaultHsn: "997319", defaultUnit: "Nos.", unitOptions: ["Nos."], conversionPairs: [], fields: [] }] },
        ];
        const existingAmc = row({ itemCode: "AMC/AC", category: "AMC Charges", itemName: "AC", makeBrand: null, unit: "Nos.", specifications: {} });
        const { service, inserted } = serviceForCrud({ candidates: [existingAmc], catalog: serviceCatalog });
        await service.create(itemSchema.parse(payload({
            category: "Rental Charges", itemName: "AC", specifications: {}, unit: "Nos.", hsnCode: "997319",
        })), 7);
        expect(inserted()).toMatchObject({ itemCode: "Rent/AC", category: "Rental Charges", itemName: "AC" });
    });

    it("lists Legacy rows with their unchanged code and the Created By fallback", async () => {
        const legacy = row({ createdByName: "â€”" });
        let selection = 0;
        const db = {
            select: () => {
                selection += 1;
                return { from: (table: unknown) => ({
                    leftJoin: () => ({ leftJoin: () => ({ where: () => ({ orderBy: () => ({ limit: () => ({ offset: async () => [legacy] }) }) }) }) }),
                    where: () => table === inventoryItemSpecifications
                        ? ({ orderBy: async () => specRowsFor(legacy) })
                        : ({ then: (resolve: (value: unknown[]) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve([{ count: 1 }]).then(resolve, reject) }),
                }) };
            },
        };
        const result = await new InventoryItemsService(db as never).findAll({ page: 1 });
        expect(result.data[0]).toMatchObject({ itemCode: "ITM-0001", category: null, createdByName: "â€”", specifications: { diameter: "12" } });
        expect(result.meta.total).toBe(1);
        expect(selection).toBe(3);
    });

    it("leaves a Legacy item code and team unchanged and sets updatedBy on edit", async () => {
        const existing = row({ hsnCode: null, createdBy: 13, teamId: 5 });
        const { service, updated } = serviceForCrud({ existing });
        const result = await service.update(1, updateItemSchema.parse({ description: "Updated description" }), 42);
        expect(updated()).toMatchObject({ description: "Updated description", updatedBy: 42 });
        expect(updated()).not.toHaveProperty("teamId");
        expect(updated()).not.toHaveProperty("createdBy");
        expect(result.itemCode).toBe("ITM-0001");
    });

    it("regenerates catalog item codes when code-forming fields change", async () => {
        const existing = row({
            itemCode: "NICD/KP/L/100", category: "Batteries", itemName: "Ni-Cd Battery",
            itemType: null, unit: "Nos.", specifications: { type: "KP", discharge: "L", capacity: "100" },
        });
        const { service, updated } = serviceForCrud({ existing });
        await service.update(1, { specifications: { type: "RGS", discharge: "L", capacity: "100" } }, 42);
        expect(updated()).toMatchObject({ itemCode: "NICD/RGSL/100" });
    });
});

describe("InventoryItemsService.lookup", () => {
    const lookupService = (rows: Array<Record<string, unknown>>, captured: { limit?: number } = {}) => {
        const db = {
            select: () => ({
                from: () => ({
                    leftJoin: () => ({
                        where: () => ({
                            orderBy: () => ({
                                limit: async (limit: number) => {
                                    captured.limit = limit;
                                    return rows;
                                },
                            }),
                        }),
                    }),
                }),
            }),
        };
        return new InventoryItemsService(db as never);
    };

    it("returns the minimal picker projection", async () => {
        const rows = [{ id: 7, itemCode: "Cable/Cu", itemName: "Cable", unit: "Mtr", hsnCode: "85444999" }];
        const result = await lookupService(rows).lookup({ search: "cable" });
        expect(result.data).toEqual(rows);
    });

    it("defaults to 50 rows and caps requests at 100", async () => {
        const defaults = {};
        await lookupService([], defaults).lookup();
        expect(defaults).toEqual({ limit: 50 });

        const capped = {};
        await lookupService([], capped).lookup({ limit: 5000 });
        expect(capped).toEqual({ limit: 100 });
    });
});

describe("VRF category and LED Light catalog items (migration 0218)", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const templates: ItemTemplate[] = [
        {
            id: 80, itemGroup: "AC", category: "VRF", itemName: "VRF ODU",
            codeTemplate: "VRFODU/{operation}/{discharge}/{modular}/{horsepower}Hp",
            defaultHsn: null, defaultHsnByField: null, defaultUnit: "Nos.", unitOptions: "Nos.",
            unitOptionsByField: null, defaultUnitByField: null, conversionPairs: "NONE",
            conversionPairsByField: null, pending: false, hsnNotApplicable: false,
            sortOrder: 80, isActive: true, createdAt: now, updatedAt: now,
        },
        {
            id: 81, itemGroup: "AC", category: "VRF", itemName: "VRF IDU",
            codeTemplate: "VRFIDU/{type}/{grill}/{remote}/{tonnage}TR",
            defaultHsn: null, defaultHsnByField: null, defaultUnit: "Nos.", unitOptions: "Nos.",
            unitOptionsByField: null, defaultUnitByField: null, conversionPairs: "NONE",
            conversionPairsByField: null, pending: false, hsnNotApplicable: false,
            sortOrder: 81, isActive: true, createdAt: now, updatedAt: now,
        },
        {
            id: 82, itemGroup: "AC", category: "AC Accessories", itemName: "LED Light",
            codeTemplate: "LED/{type}/{fixtureType}/{wattage}W",
            defaultHsn: "9405", defaultHsnByField: null, defaultUnit: "Nos.", unitOptions: "Nos.",
            unitOptionsByField: null, defaultUnitByField: null, conversionPairs: "NONE",
            conversionPairsByField: null, pending: false, hsnNotApplicable: false,
            sortOrder: 82, isActive: true, createdAt: now, updatedAt: now,
        },
    ];
    const fields: ItemTemplateField[] = [
        { id: 201, templateId: 80, fieldKey: "operation", label: "Operation", kind: "select", isRequired: true, options: "Cooling:C; Hot & Cold:HC", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: null, visibilityRules: null, sortOrder: 1, createdAt: now, updatedAt: now },
        { id: 202, templateId: 80, fieldKey: "discharge", label: "Discharge", kind: "select", isRequired: true, options: "Top:T; Side:S", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: null, visibilityRules: null, sortOrder: 2, createdAt: now, updatedAt: now },
        { id: 203, templateId: 80, fieldKey: "modular", label: "Modular", kind: "select", isRequired: true, options: "Modular:M; Non-Modular:NM", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: null, visibilityRules: null, sortOrder: 3, createdAt: now, updatedAt: now },
        { id: 204, templateId: 80, fieldKey: "horsepower", label: "Horsepower (HP)", kind: "number", isRequired: true, options: null, minValue: "0", minExclusive: true, maxValue: null, isInteger: false, suffix: "Hp", listColumn: null, visibilityRules: null, sortOrder: 4, createdAt: now, updatedAt: now },
        { id: 205, templateId: 81, fieldKey: "type", label: "Type", kind: "select", isRequired: true, options: "Wall Mounted:WM; One Way Cassette:1WC; Two Way Cassette:2WC; Three Way Cassette:3WC; Four Way Cassette Compact:4WC-c; Four Way Cassette Standard:4WC-s; Ductable - Low:D-LS; Ductable - Medium:D-MS; Ductable - High:D-HS; Treated Fresh Air:TFA", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: "type", visibilityRules: null, sortOrder: 1, createdAt: now, updatedAt: now },
        { id: 206, templateId: 81, fieldKey: "grill", label: "Grill", kind: "select", isRequired: true, options: "Grill:G; Without Grill:WG", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: null, visibilityRules: null, sortOrder: 2, createdAt: now, updatedAt: now },
        { id: 207, templateId: 81, fieldKey: "remote", label: "Remote", kind: "select", isRequired: true, options: "Remote Cordless:RC; Remote Corded:R; Without Remote:WR", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: null, visibilityRules: null, sortOrder: 3, createdAt: now, updatedAt: now },
        { id: 208, templateId: 81, fieldKey: "tonnage", label: "Tonnage (TR)", kind: "number", isRequired: true, options: null, minValue: "0", minExclusive: true, maxValue: null, isInteger: false, suffix: "TR", listColumn: null, visibilityRules: null, sortOrder: 4, createdAt: now, updatedAt: now },
        { id: 209, templateId: 82, fieldKey: "type", label: "Mounting Type", kind: "select", isRequired: true, options: "Recessed:R; Wall Mounted:WM", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: "type", visibilityRules: null, sortOrder: 1, createdAt: now, updatedAt: now },
        { id: 210, templateId: 82, fieldKey: "fixtureType", label: "Fixture Type", kind: "select", isRequired: true, options: "Panel 2x2:P2x2", minValue: null, minExclusive: false, maxValue: null, isInteger: false, suffix: null, listColumn: null, visibilityRules: null, sortOrder: 2, createdAt: now, updatedAt: now },
        { id: 211, templateId: 82, fieldKey: "wattage", label: "Wattage (W)", kind: "number", isRequired: true, options: null, minValue: "0", minExclusive: true, maxValue: null, isInteger: false, suffix: "W", listColumn: null, visibilityRules: null, sortOrder: 3, createdAt: now, updatedAt: now },
    ];
    const vrfAndLedCatalog = buildCatalogFromRows(templates, fields).all;

    it.each([
        [{ operation: "Hot & Cold", discharge: "Top", modular: "Modular", horsepower: "34" }, "VRFODU/HC/T/M/34Hp"],
        [{ operation: "Hot & Cold", discharge: "Side", modular: "Modular", horsepower: "18" }, "VRFODU/HC/S/M/18Hp"],
        [{ operation: "Hot & Cold", discharge: "Side", modular: "Non-Modular", horsepower: "10" }, "VRFODU/HC/S/NM/10Hp"],
        [{ operation: "Hot & Cold", discharge: "Side", modular: "Non-Modular", horsepower: "6.3" }, "VRFODU/HC/S/NM/6.3Hp"],
        [{ operation: "Cooling", discharge: "Top", modular: "Modular", horsepower: "30" }, "VRFODU/C/T/M/30Hp"],
        [{ operation: "Cooling", discharge: "Side", modular: "Non-Modular", horsepower: "8" }, "VRFODU/C/S/NM/8Hp"],
        [{ operation: "Cooling", discharge: "Side", modular: "Non-Modular", horsepower: "6.30" }, "VRFODU/C/S/NM/6.3Hp"],
    ])("generates exact VRF ODU item code %s -> %s", (specs, expected) => {
        expect(validateCatalogItemValues("VRF", "VRF ODU", null, specs, [], false, vrfAndLedCatalog)).toBeUndefined();
        expect(generateTemplatedItemCode("VRF", "VRF ODU", specs, vrfAndLedCatalog)).toBe(expected);
    });

    it.each([
        [{ type: "Ductable - High", grill: "Without Grill", remote: "Remote Corded", tonnage: "5.7" }, "VRFIDU/D-HS/WG/R/5.7TR"],
        [{ type: "Treated Fresh Air", grill: "Without Grill", remote: "Remote Corded", tonnage: "5.7" }, "VRFIDU/TFA/WG/R/5.7TR"],
        [{ type: "Four Way Cassette Compact", grill: "Grill", remote: "Remote Cordless", tonnage: "1.3" }, "VRFIDU/4WC-c/G/RC/1.3TR"],
        [{ type: "Four Way Cassette Standard", grill: "Grill", remote: "Without Remote", tonnage: "2.2" }, "VRFIDU/4WC-s/G/WR/2.2TR"],
        [{ type: "Wall Mounted", grill: "Without Grill", remote: "Remote Cordless", tonnage: "1.5" }, "VRFIDU/WM/WG/RC/1.5TR"],
        [{ type: "One Way Cassette", grill: "Grill", remote: "Remote Corded", tonnage: "1.0" }, "VRFIDU/1WC/G/R/1TR"],
        [{ type: "Two Way Cassette", grill: "Grill", remote: "Remote Corded", tonnage: "2" }, "VRFIDU/2WC/G/R/2TR"],
        [{ type: "Three Way Cassette", grill: "Grill", remote: "Remote Corded", tonnage: "3" }, "VRFIDU/3WC/G/R/3TR"],
        [{ type: "Ductable - Low", grill: "Without Grill", remote: "Without Remote", tonnage: "2.5" }, "VRFIDU/D-LS/WG/WR/2.5TR"],
        [{ type: "Ductable - Medium", grill: "Without Grill", remote: "Remote Corded", tonnage: "4.2" }, "VRFIDU/D-MS/WG/R/4.2TR"],
    ])("generates exact VRF IDU item code %s -> %s", (specs, expected) => {
        expect(validateCatalogItemValues("VRF", "VRF IDU", null, specs, [], false, vrfAndLedCatalog)).toBeUndefined();
        expect(generateTemplatedItemCode("VRF", "VRF IDU", specs, vrfAndLedCatalog)).toBe(expected);
    });

    it.each([
        [{ type: "Recessed", fixtureType: "Panel 2x2", wattage: "24" }, "LED/R/P2x2/24W"],
        [{ type: "Wall Mounted", fixtureType: "Panel 2x2", wattage: "24" }, "LED/WM/P2x2/24W"],
    ])("generates exact LED Light item code %s -> %s", (specs, expected) => {
        expect(validateCatalogItemValues("AC Accessories", "LED Light", null, specs, [], false, vrfAndLedCatalog)).toBeUndefined();
        expect(generateTemplatedItemCode("AC Accessories", "LED Light", specs, vrfAndLedCatalog)).toBe(expected);
    });

    it("rejects invalid dropdowns, missing required fields, and non-positive numbers for VRF and LED Light", () => {
        expect(validateCatalogItemValues("VRF", "VRF ODU", null, { operation: "Heating", discharge: "Top", modular: "Modular", horsepower: "10" }, [], false, vrfAndLedCatalog)).toMatch(/Operation has an invalid option/);
        expect(validateCatalogItemValues("VRF", "VRF ODU", null, { operation: "Cooling", discharge: "Top", modular: "Modular", horsepower: "0" }, [], false, vrfAndLedCatalog)).toMatch(/Horsepower.*greater than 0/);
        expect(validateCatalogItemValues("VRF", "VRF IDU", null, { type: "Split", grill: "Grill", remote: "Remote Corded", tonnage: "1.3" }, [], false, vrfAndLedCatalog)).toMatch(/Type has an invalid option/);
        expect(validateCatalogItemValues("VRF", "VRF IDU", null, { type: "Treated Fresh Air", grill: "Without Grill", tonnage: "5.7" }, [], false, vrfAndLedCatalog)).toBe("Remote is required");
        expect(validateCatalogItemValues("AC Accessories", "LED Light", null, { type: "Suspended", fixtureType: "Panel 2x2", wattage: "24" }, [], false, vrfAndLedCatalog)).toMatch(/Mounting Type has an invalid option/);
        expect(validateCatalogItemValues("AC Accessories", "LED Light", null, { type: "Recessed", fixtureType: "Panel 2x2", wattage: "0" }, [], false, vrfAndLedCatalog)).toMatch(/Wattage.*greater than 0/);
    });

    it("creates, persists specs, validates uniqueness, and edits VRF ODU, VRF IDU, and LED Light via InventoryItemsService", async () => {
        const oduCreate = serviceForCrud({ catalog: vrfAndLedCatalog });
        await oduCreate.service.create(itemSchema.parse(payload({
            category: "VRF", itemName: "VRF ODU",
            specifications: { operation: "Hot & Cold", discharge: "Side", modular: "Non-Modular", horsepower: "6.3" },
            unit: "Nos.", hsnCode: "84151010",
        })), 7);
        expect(oduCreate.inserted()).toMatchObject({ itemCode: "VRFODU/HC/S/NM/6.3Hp", category: "VRF", unit: "Nos.", conversionUnit: null });
        expect(oduCreate.savedSpecs()).toEqual(expect.arrayContaining([
            expect.objectContaining({ specKey: "horsepower", specValue: "6.3", numericValue: "6.3", unitSuffix: "Hp" }),
        ]));

        const iduCreate = serviceForCrud({ catalog: vrfAndLedCatalog });
        await iduCreate.service.create(itemSchema.parse(payload({
            category: "VRF", itemName: "VRF IDU",
            specifications: { type: "Four Way Cassette Compact", grill: "Grill", remote: "Remote Cordless", tonnage: "1.3" },
            unit: "Nos.", hsnCode: "84151010",
        })), 7);
        expect(iduCreate.inserted()).toMatchObject({ itemCode: "VRFIDU/4WC-c/G/RC/1.3TR", category: "VRF", itemType: "Four Way Cassette Compact", unit: "Nos.", conversionUnit: null });

        const iduDuplicate = row({
            itemCode: "VRFIDU/4WC-c/G/RC/1.3TR", category: "VRF", itemName: "VRF IDU",
            itemType: "Four Way Cassette Compact", unit: "Nos.",
            specifications: { type: "Four Way Cassette Compact", grill: "Grill", remote: "Remote Cordless", tonnage: "1.3" },
        });
        const dupCrud = serviceForCrud({ candidates: [iduDuplicate], catalog: vrfAndLedCatalog });
        await expect(dupCrud.service.create(itemSchema.parse(payload({
            category: "VRF", itemName: "VRF IDU",
            specifications: { type: "Four Way Cassette Compact", grill: "Grill", remote: "Remote Cordless", tonnage: "1.3" },
            unit: "Nos.", hsnCode: "84151010",
        })), 7)).rejects.toThrow("code VRFIDU/4WC-c/G/RC/1.3TR");

        const ledCreate = serviceForCrud({ catalog: vrfAndLedCatalog });
        await ledCreate.service.create(itemSchema.parse(payload({
            category: "AC Accessories", itemName: "LED Light",
            specifications: { type: "Recessed", fixtureType: "Panel 2x2", wattage: "24" },
            unit: "Nos.", hsnCode: "",
        })), 7);
        expect(ledCreate.inserted()).toMatchObject({ itemCode: "LED/R/P2x2/24W", category: "AC Accessories", itemType: "Recessed", hsnCode: "9405", unit: "Nos.", conversionUnit: null });

        const ledEdit = serviceForCrud({
            existing: row({
                itemCode: "LED/R/P2x2/24W", category: "AC Accessories", itemName: "LED Light",
                itemType: "Recessed", unit: "Nos.", hsnCode: "9405",
                specifications: { type: "Recessed", fixtureType: "Panel 2x2", wattage: "24" },
            }),
            catalog: vrfAndLedCatalog,
        });
        await ledEdit.service.update(1, { specifications: { type: "Wall Mounted", fixtureType: "Panel 2x2", wattage: "36" } }, 42);
        expect(ledEdit.updated()).toMatchObject({ itemCode: "LED/WM/P2x2/36W", itemType: "Wall Mounted" });
    });
});
