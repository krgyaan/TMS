import type { ChangeCategory, ChangelogRelease } from "./changelog.types";

// Curated employee-facing updates, newest release first. Keep published IDs stable.
// Review the notes and date at deployment; never copy raw commit messages or secrets.
export const CHANGELOG_RELEASES: readonly ChangelogRelease[] = [
    {
        id: "2026.12.31.1",
        date: "2026-12-31",
        title: "Year-end TMS updates",
        changes: [
            {
                id: "whats-new",
                category: "feature",
                module: "General",
                title: "A new What's New page",
                description: "See new features, improvements and fixes in one place. The sparkle icon in the header lets you know when there are fresh release notes.",
            },
            {
                id: "purchase-invoice-approval",
                category: "feature",
                module: "Operations",
                title: "Purchase invoice approval",
                description: "Uploaded purchase invoices now go to Accounts for review. Check the approval status before editing an invoice.",
            },
            {
                id: "invoice-number",
                category: "fix",
                module: "Operations",
                title: "Repeated purchase invoice numbers",
                description: "Purchase invoices may share the same invoice number, including within the same project. Quantity and approval checks still apply.",
            },
            {
                id: "accounts-exports",
                category: "improvement",
                module: "Accounts",
                title: "GST and TDS date-range exports",
                description: "Choose a date range when exporting GST checklists and TDS return data.",
            },
            {
                id: "packaging-list",
                category: "improvement",
                module: "Warehouse",
                title: "Packaging list management",
                description: "Manage existing HO warehouse packaging lists and export an individual packaging list as a structured PDF.",
            },
            {
                id: "bulk-permissions",
                category: "feature",
                module: "Administration",
                title: "Bulk permission assignment",
                description: "Authorized administrators can assign permissions in bulk instead of updating each user individually.",
            },
            {
                id: "document-extraction",
                category: "improvement",
                module: "Tendering",
                title: "Multi-document extraction",
                description: "Extract information from multiple tender documents and follow the progress of the extraction.",
            },
            {
                id: "reload-prompt",
                category: "improvement",
                module: "General",
                title: "Updates without interrupting your work",
                description: "When a new version is ready, TMS prompts you to reload instead of forcing your current session to refresh.",
            },
        ],
    },
];

export const LATEST_RELEASE: ChangelogRelease | undefined = CHANGELOG_RELEASES[0];

export const CATEGORY_LABELS: Record<ChangeCategory, string> = {
    feature: "New feature",
    improvement: "Improvement",
    fix: "Bug fix",
};
