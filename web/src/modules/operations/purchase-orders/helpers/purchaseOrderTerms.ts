import type { TermRow } from "./purchaseOrder.types";

export type PoTermKey =
    | "payment_terms"
    | "freight"
    | "transit_insurance"
    | "warranty_dispatch"
    | "delivery_period"
    | "technical_specifications"
    | "accessories_packaging_list"
    | "pre_dispatch_inspection"
    | "material_unloading"
    | "acceptance_of_order"
    | "invoice_documents"
    | "po_validity"
    | "warranty"
    | "remarks";

export type PoTermInput = "text" | "select" | "invoiceDocuments";

export interface PoTermDefinition {
    key: PoTermKey;
    label: string;
    input: PoTermInput;
    required?: boolean;
    options?: readonly string[];
}

export const INCLUSIVE_IN_SUPPLIER_SCOPE = "Inclusive (in supplier's scope)";
export const EXTRA_IN_VE_SCOPE = "Extra (in VE scope)";

export const FREIGHT_OPTIONS = [
    INCLUSIVE_IN_SUPPLIER_SCOPE,
    EXTRA_IN_VE_SCOPE,
] as const;

export const TRANSIT_INSURANCE_OPTIONS = [
    ...FREIGHT_OPTIONS,
    "Not Applicable",
] as const;

export const PRE_DISPATCH_INSPECTION_OPTIONS = [
    "Not Applicable",
    "Third Party Inspection",
    "Client Inspection",
    "Third Party and Client Inspection",
] as const;

export const MATERIAL_UNLOADING_OPTIONS = FREIGHT_OPTIONS;

/**
 * Central list for "Documents needed with Invoice".
 * The first three entries are shown directly; any additional entries appear
 * under the Add More picker.
 */
export const INVOICE_DOCUMENT_OPTIONS: readonly string[] = [
    "Warranty Certificate",
    "Factory Acceptance Test",
    "Serial Nos.",
];

export const PRIMARY_INVOICE_DOCUMENT_OPTIONS: readonly string[] =
    INVOICE_DOCUMENT_OPTIONS.slice(0, 3);

export const PO_TERM_DEFINITIONS: readonly PoTermDefinition[] = [
    {
        key: "payment_terms",
        label: "Payment Terms",
        input: "text",
        required: true,
    },
    {
        key: "freight",
        label: "Freight",
        input: "select",
        required: true,
        options: FREIGHT_OPTIONS,
    },
    {
        key: "transit_insurance",
        label: "Transit Insurance",
        input: "select",
        required: true,
        options: TRANSIT_INSURANCE_OPTIONS,
    },
    {
        key: "warranty_dispatch",
        label: "Warranty (Dispatch)",
        input: "text",
    },
    {
        key: "delivery_period",
        label: "Delivery Period",
        input: "text",
    },
    {
        key: "technical_specifications",
        label: "Technical Specifications",
        input: "text",
    },
    {
        key: "accessories_packaging_list",
        label: "Accessories / Packaging List",
        input: "text",
    },
    {
        key: "pre_dispatch_inspection",
        label: "Pre-Dispatch Inspection",
        input: "select",
        required: true,
        options: PRE_DISPATCH_INSPECTION_OPTIONS,
    },
    {
        key: "material_unloading",
        label: "Material Unloading",
        input: "select",
        required: true,
        options: MATERIAL_UNLOADING_OPTIONS,
    },
    {
        key: "acceptance_of_order",
        label: "Acceptance of Order",
        input: "text",
        required: true,
    },
    {
        key: "invoice_documents",
        label: "Documents needed with Invoice",
        input: "invoiceDocuments",
        required: true,
    },
    {
        key: "po_validity",
        label: "PO Validity",
        input: "text",
    },
    {
        key: "warranty",
        label: "Warranty",
        input: "text",
    },
    {
        key: "remarks",
        label: "Remarks/Note",
        input: "text",
    },
] as const;

const TERM_DEFINITION_BY_KEY = new Map(
    PO_TERM_DEFINITIONS.map(definition => [definition.key, definition]),
);

export function getTermDefinition(key: string | undefined): PoTermDefinition | undefined {
    return key ? TERM_DEFINITION_BY_KEY.get(key as PoTermKey) : undefined;
}

export function buildInvoiceDocumentsValue(values: string[]): string {
    return values.join(", ");
}

export function createDefaultTermsRows(): TermRow[] {
    return PO_TERM_DEFINITIONS.map(definition => ({
        key: definition.key,
        field: definition.label,
        value:
            definition.key === "payment_terms"
                ? "30% Advance with the PO and remaining 70% before dispatch against PI."
                : definition.key === "acceptance_of_order"
                    ? "The party shall confirm acceptance to this Purchase Order by duly Stamping and signing on each page of the technical specifications as well as attached documents (If Any)."
                    : definition.key === "warranty_dispatch"
                        ? "25 Years"
                        : definition.key === "delivery_period"
                            ? "2 Weeks"
                            : definition.key === "technical_specifications"
                                ? "As per approved drawing"
                                : "",
        ...(definition.input === "invoiceDocuments" ? { values: [] } : {}),
    }));
}

export const DEFAULT_TERMS_ROWS = createDefaultTermsRows();

export function isFixedTermsTemplate(rows: Array<Partial<TermRow>> | undefined): boolean {
    return Boolean(
        rows &&
        rows.length > 0 &&
        rows.every(row => row?.key && TERM_DEFINITION_BY_KEY.has(row.key as PoTermKey)),
    );
}
