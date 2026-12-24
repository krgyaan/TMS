import type { ZodType } from "zod";
import { parseCsv, toCsv } from "@/lib/csv";
import { productItemSchema as purchaseOrderProductSchema } from "../purchase-orders/helpers/purchaseOrder.schema";
import { productItemSchema as vwoProductSchema } from "../vendor-work-orders/helpers/vwoForm.schema";

export const PRODUCTS_CSV_MAX_BYTES = 1024 * 1024;
export const PRODUCTS_CSV_MAX_ROWS = 500;

type ProductField = "description" | "hsnSac" | "qty" | "unit" | "rate" | "gstRate";

const COLUMN_LABELS: Record<ProductField, string> = {
    description: "description",
    hsnSac: "hsn_sac",
    qty: "qty",
    unit: "unit",
    rate: "rate",
    gstRate: "gst_rate",
};

const REQUIRED_FIELDS: ProductField[] = ["description", "qty", "rate"];

const SAMPLE_VALUES: Record<ProductField, string> = {
    description: "Sample item - replace this row",
    hsnSac: "8471",
    qty: "10",
    unit: "NOS",
    rate: "1000",
    gstRate: "18",
};

const GST_RATES = [0, 5, 12, 18, 28];
const DEFAULT_GST_RATE = 18;
const DEFAULT_UNIT = "NOS";
const UNIT_MAX_LENGTH = 10;
const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;
const RATE_MAX = 9999999999.99;
const TAXABLE_MAX = 999999999999.99;

export interface ProductsCsvConfig {
    name: string;
    fields: ProductField[];
    maxQty: number;
    rowSchema: ZodType;
}

export interface ProductsCsvRow {
    inventoryItemId: null;
    itemCode: string;
    hsnSac: string;
    description: string;
    qty: number;
    unit: string;
    rate: number;
    gstRate: number;
}

export interface ProductsCsvIssue {
    row: number;
    column: string;
    message: string;
}

export interface ProductsCsvResult {
    rows: ProductsCsvRow[];
    issues: ProductsCsvIssue[];
    fileError?: string;
}

export const PO_PRODUCTS_CSV: ProductsCsvConfig = {
    name: "PO",
    fields: ["description", "hsnSac", "qty", "unit", "rate", "gstRate"],
    maxQty: 999.99,
    rowSchema: purchaseOrderProductSchema,
};

export const VWO_PRODUCTS_CSV: ProductsCsvConfig = {
    name: "VWO",
    fields: ["description", "hsnSac", "qty", "rate", "gstRate"],
    maxQty: 99999999.99,
    rowSchema: vwoProductSchema,
};

export const WO_DETAILS_BOQ_CSV: ProductsCsvConfig = {
    name: "WO",
    fields: ["description", "hsnSac", "qty", "unit", "rate", "gstRate"],
    maxQty: 99999999.99,
    rowSchema: vwoProductSchema,
};

const FIELD_BY_HEADER = new Map(
    (Object.keys(COLUMN_LABELS) as ProductField[]).map(field => [COLUMN_LABELS[field], field] as const),
);

const normalizeHeader = (header: string) => header.trim().toLowerCase().replace(/[\s\-/]+/g, "_");

const parseAmount = (raw: string): number | null => {
    const cleaned = raw.trim().replace(/,/g, "");
    return AMOUNT_PATTERN.test(cleaned) ? Number(cleaned) : null;
};

const parseGstRate = (raw: string): number | null => {
    const value = parseAmount(raw.replace(/%$/, ""));
    return value !== null && GST_RATES.includes(value) ? value : null;
};

const fileError = (message: string): ProductsCsvResult => ({ rows: [], issues: [], fileError: message });

export const describeProductsCsvColumns = (config: ProductsCsvConfig) => ({
    required: REQUIRED_FIELDS.map(field => COLUMN_LABELS[field]),
    optional: config.fields.filter(field => !REQUIRED_FIELDS.includes(field)).map(field => COLUMN_LABELS[field]),
});

export const isBlankProductRow = (product?: { description?: string | null; qty?: number | null; rate?: number | null }) =>
    !product?.description?.trim() && product?.qty == null && product?.rate == null;

export function parseProductsCsv(text: string, config: ProductsCsvConfig): ProductsCsvResult {
    let records: string[][];
    try {
        records = parseCsv(text.replace(/^\uFEFF/, ""));
    } catch {
        return fileError("The file has an unclosed quote. Check the quoting and try again.");
    }

    if (records.length === 0) return fileError("The file is empty.");

    const [header = [], ...dataRecords] = records;
    const columnIndex = new Map<ProductField, number>();
    for (const [index, raw] of header.entries()) {
        const field = FIELD_BY_HEADER.get(normalizeHeader(raw));
        if (!field || !config.fields.includes(field)) continue;
        if (columnIndex.has(field)) return fileError(`The column "${COLUMN_LABELS[field]}" appears more than once.`);
        columnIndex.set(field, index);
    }

    const missing = REQUIRED_FIELDS.filter(field => !columnIndex.has(field));
    if (missing.length > 0) {
        return fileError(`Missing required column(s): ${missing.map(field => COLUMN_LABELS[field]).join(", ")}.`);
    }

    const entries = dataRecords
        .map((record, index) => ({ record, row: index + 2 }))
        .filter(({ record }) => record.some(value => value.trim() !== ""));

    if (entries.length === 0) return fileError("The file has no items below the header row.");
    if (entries.length > PRODUCTS_CSV_MAX_ROWS) {
        return fileError(`The file has ${entries.length} items. The limit is ${PRODUCTS_CSV_MAX_ROWS} per file.`);
    }

    const cell = (record: string[], field: ProductField) => {
        const index = columnIndex.get(field);
        return index === undefined ? "" : (record[index] ?? "").trim();
    };

    const rows: ProductsCsvRow[] = [];
    const issues: ProductsCsvIssue[] = [];

    for (const { record, row } of entries) {
        const rowIssues = new Map<string, string>();
        const addIssue = (column: string, message: string) => {
            if (!rowIssues.has(column)) rowIssues.set(column, message);
        };

        const description = cell(record, "description");
        const hsnSac = cell(record, "hsnSac");
        const qtyRaw = cell(record, "qty");
        const rateRaw = cell(record, "rate");
        const gstRaw = cell(record, "gstRate");
        const unitRaw = cell(record, "unit");

        const qty = parseAmount(qtyRaw);
        if (qtyRaw === "") addIssue(COLUMN_LABELS.qty, "Qty is required");
        else if (qty === null) addIssue(COLUMN_LABELS.qty, "Qty must be a number with up to 2 decimals");
        else if (qty > config.maxQty) addIssue(COLUMN_LABELS.qty, `Qty must be at most ${config.maxQty}`);

        const rate = parseAmount(rateRaw);
        if (rateRaw === "") addIssue(COLUMN_LABELS.rate, "Rate is required");
        else if (rate === null) addIssue(COLUMN_LABELS.rate, "Rate must be a number with up to 2 decimals");
        else if (rate > RATE_MAX) addIssue(COLUMN_LABELS.rate, "Rate is too large");
        else if (qty !== null && qty * rate > TAXABLE_MAX) addIssue(COLUMN_LABELS.rate, "Qty x rate is too large");

        let gstRate = DEFAULT_GST_RATE;
        if (gstRaw !== "") {
            const parsed = parseGstRate(gstRaw);
            if (parsed === null) addIssue(COLUMN_LABELS.gstRate, `GST % must be one of ${GST_RATES.join(", ")}`);
            else gstRate = parsed;
        }

        const unit = config.fields.includes("unit") ? unitRaw.toUpperCase() || DEFAULT_UNIT : "";
        if (unit.length > UNIT_MAX_LENGTH) {
            addIssue(COLUMN_LABELS.unit, `Unit must be ${UNIT_MAX_LENGTH} characters or fewer`);
        }

        const result = config.rowSchema.safeParse({
            inventoryItemId: null,
            itemCode: "",
            hsnSac,
            description,
            qty,
            unit,
            rate,
            gstRate,
        });
        if (!result.success) {
            for (const issue of result.error.issues) {
                addIssue(COLUMN_LABELS[issue.path[0] as ProductField] ?? "row", issue.message);
            }
        }

        if (rowIssues.size > 0) {
            rowIssues.forEach((message, column) => issues.push({ row, column, message }));
        } else if (qty !== null && rate !== null) {
            rows.push({ inventoryItemId: null, itemCode: "", hsnSac, description, qty, unit, rate, gstRate });
        }
    }

    return { rows, issues };
}

export function downloadProductsCsvTemplate(config: ProductsCsvConfig) {
    const records = [
        config.fields.map(field => COLUMN_LABELS[field]),
        config.fields.map(field => SAMPLE_VALUES[field]),
    ];
    const blob = new Blob([`\uFEFF${toCsv(records)}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${config.name.toLowerCase()}-items-template.csv`;
    link.click();
    URL.revokeObjectURL(url);
}
