export const WIZARD_PAGES = [
    {
        pageNum: 1,
        title: "Project Handover",
        description: "Client details and tender document checklist",
    },
    {
        pageNum: 2,
        title: "Compliance Obligations",
        description: "LD, PBG, Contract Agreement, and Detailed PO settings",
    },
    {
        pageNum: 3,
        title: "SWOT Analysis",
        description: "Strengths, Weaknesses, Opportunities, and Threats",
    },
    {
        pageNum: 4,
        title: "Billing",
        description: "BOQ items and billing/shipping addresses",
    },
    {
        pageNum: 5,
        title: "Project Execution",
        description: "Site visit and document requirements",
    },
    {
        pageNum: 6,
        title: "Profitability",
        description: "Costing sheet review and budget breakdown",
    },
    {
        pageNum: 7,
        title: "WO Acceptance",
        description: "Amendment review and final acceptance",
    },
    {
        pageNum: 8,
        title: "Review & Submit",
        description: "Preview all data and submit for TL review",
    },
] as const;

export const DEPARTMENTS = ["EIC", "User", "C&P", "Finance", "Store"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const DEPARTMENT_OPTIONS = DEPARTMENTS.map(dept => ({
    label: dept,
    value: dept,
}));

export const TENDER_CHECKLIST_ITEMS = [
    { key: "completeTenderDocuments", label: "Complete Tender Documents" },
    { key: "tenderInfo", label: "Tender Info" },
    { key: "emdInformation", label: "EMD Information" },
    { key: "physicalDocumentsSubmission", label: "Physical Documents Submission" },
    { key: "rfq", label: "RFQ" },
    { key: "quotation", label: "Quotation" },
    { key: "tqDocument", label: "TQ Document" },
    { key: "priceBreakup", label: "Price Breakup" },
    { key: "documentChecklist", label: "Document Checklist" },
    { key: "costingSheet", label: "Costing Sheet" },
    { key: "result", label: "Result" },
] as const;

export const YES_NO_OPTIONS = [
    { value: "true", label: "Yes" },
    { value: "false", label: "No" },
];

export const ORDER_NATURE_OPTIONS = [
    { value: "supply", label: "Supply" },
    { value: "service", label: "Service" },
    { value: "sitc", label: "SITC" },
];

export const GST_OPTIONS = [
    { value: "0", label: "0%" },
    { value: "5", label: "5%" },
    { value: "12", label: "12%" },
    { value: "18", label: "18%" },
    { value: "28", label: "28%" },
];

export type YesNoValue = "true" | "false";

export const WIZARD_CONFIG = {
    TOTAL_PAGES: 8,
    AUTO_SAVE_DELAY_MS: 4000,
} as const;
