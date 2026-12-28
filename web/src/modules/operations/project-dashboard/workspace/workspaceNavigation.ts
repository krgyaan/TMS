/**
 * Project Workspace navigation model.
 *
 * Pure, React-free helpers so the navigation rules can be unit tested without
 * mounting the workspace. The URL is the source of truth; preferences are only
 * a fallback when no explicit `tab` is present.
 */

export const WORKSPACE_TABS = [
    "overview",
    "po-wo",
    "sales-docs",
    "finance",
    "inventory",
    "insurance",
    "closure",
    "rfqs",
    "view-details",
] as const;

export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

export const PO_WO_SECTIONS = ["po", "vwo"] as const;
export type PoWoSection = (typeof PO_WO_SECTIONS)[number];

export const SALES_DOC_SECTIONS = [
    "sale-invoices",
    "delivery-challans",
    "eway-bills",
] as const;
export type SalesDocSection = (typeof SALES_DOC_SECTIONS)[number];

export const FINANCE_SECTIONS = [
    "purchase-invoices",
    "payments",
    "bi-requests",
    "imprests",
] as const;
export type FinanceSection = (typeof FINANCE_SECTIONS)[number];

export type WorkspaceSection = PoWoSection | SalesDocSection | FinanceSection;

export const DEFAULT_WORKSPACE_TAB: WorkspaceTab = "overview";
export const DEFAULT_PO_WO_SECTION: PoWoSection = "po";
export const DEFAULT_SALES_DOC_SECTION: SalesDocSection = "sale-invoices";
export const DEFAULT_FINANCE_SECTION: FinanceSection = "purchase-invoices";

export const WORKSPACE_TAB_PARAM = "tab";
export const WORKSPACE_SECTION_PARAM = "section";

export const WORKSPACE_NAVIGATION_STORAGE_PREFIX = "tms:project-workspace:v2";

export interface StoredWorkspaceNavigation {
    tab?: WorkspaceTab;
    section?: WorkspaceSection;
}

export interface WorkspaceNavigationResolution {
    tab: WorkspaceTab;
    section: WorkspaceSection | null;
}

export interface ResolveWorkspaceNavigationInput {
    explicitTab: string | null;
    explicitSection: string | null;
    stored: StoredWorkspaceNavigation | null;
    canReadRfq: boolean;
}

export function isWorkspaceTab(value: unknown): value is WorkspaceTab {
    return typeof value === "string" && (WORKSPACE_TABS as readonly string[]).includes(value);
}

export function isPoWoSection(value: unknown): value is PoWoSection {
    return typeof value === "string" && (PO_WO_SECTIONS as readonly string[]).includes(value);
}

export function isSalesDocSection(value: unknown): value is SalesDocSection {
    return typeof value === "string" && (SALES_DOC_SECTIONS as readonly string[]).includes(value);
}

export function isFinanceSection(value: unknown): value is FinanceSection {
    return typeof value === "string" && (FINANCE_SECTIONS as readonly string[]).includes(value);
}

export function isWorkspaceSection(value: unknown): value is WorkspaceSection {
    return isPoWoSection(value) || isSalesDocSection(value) || isFinanceSection(value);
}

export function getWorkspaceSections(tab: WorkspaceTab, _canReadRfq: boolean): WorkspaceSection[] {
    if (tab === "po-wo") return [...PO_WO_SECTIONS];
    if (tab === "sales-docs") return [...SALES_DOC_SECTIONS];
    if (tab === "finance") return [...FINANCE_SECTIONS];
    return [];
}

export function getDefaultSection(tab: WorkspaceTab): WorkspaceSection | null {
    if (tab === "po-wo") return DEFAULT_PO_WO_SECTION;
    if (tab === "sales-docs") return DEFAULT_SALES_DOC_SECTION;
    if (tab === "finance") return DEFAULT_FINANCE_SECTION;
    return null;
}

export function isSectionAvailableForTab(
    tab: WorkspaceTab,
    section: unknown,
    canReadRfq: boolean,
): section is WorkspaceSection {
    if (isPoWoSection(section)) return tab === "po-wo";
    if (isSalesDocSection(section)) return tab === "sales-docs";
    if (isFinanceSection(section)) return tab === "finance";
    return false;
}

/** Maps legacy tab/section pairs from old URLs and stored preferences. */
function normalizeLegacyNavigation(
    explicitTab: string | null,
    explicitSection: string | null,
    canReadRfq: boolean,
): { tab: string | null; section: string | null } {
    if (explicitTab === "procurement") {
        if (explicitSection === "rfq" && canReadRfq) {
            return { tab: "rfqs", section: null };
        }
        return {
            tab: "po-wo",
            section: isPoWoSection(explicitSection) ? explicitSection : DEFAULT_PO_WO_SECTION,
        };
    }
    if (explicitTab === "finance" && explicitSection === "sale-invoices") {
        return { tab: "sales-docs", section: "sale-invoices" };
    }
    return { tab: explicitTab, section: explicitSection };
}

function resolveTab(
    explicitTab: string | null,
    stored: StoredWorkspaceNavigation | null,
): WorkspaceTab {
    if (explicitTab !== null) {
        return isWorkspaceTab(explicitTab) ? explicitTab : DEFAULT_WORKSPACE_TAB;
    }
    if (stored?.tab && isWorkspaceTab(stored.tab)) {
        return stored.tab;
    }
    return DEFAULT_WORKSPACE_TAB;
}

/**
 * Resolution priority:
 * 1. valid, permitted explicit tab from the URL;
 * 2. valid persisted tab when no explicit tab is supplied;
 * 3. Overview.
 *
 * Sections fall back to the tab default when invalid or unavailable.
 */
export function resolveWorkspaceNavigation(
    input: ResolveWorkspaceNavigationInput,
): WorkspaceNavigationResolution {
    const normalized = normalizeLegacyNavigation(
        input.explicitTab,
        input.explicitSection,
        input.canReadRfq,
    );
    const tab = resolveTab(normalized.tab, input.stored);
    if (tab === "rfqs" && !input.canReadRfq) {
        return { tab: DEFAULT_WORKSPACE_TAB, section: null };
    }
    const defaultSection = getDefaultSection(tab);

    if (!defaultSection) {
        return { tab, section: null };
    }

    const explicitSection = normalized.section;
    if (explicitSection !== null) {
        return {
            tab,
            section: isSectionAvailableForTab(tab, explicitSection, input.canReadRfq)
                ? explicitSection
                : defaultSection,
        };
    }

    const storedSection = input.stored?.section;
    if (
        storedSection &&
        isSectionAvailableForTab(tab, storedSection, input.canReadRfq)
    ) {
        return { tab, section: storedSection };
    }

    return { tab, section: defaultSection };
}

/**
 * Build the next URL search params, preserving unrelated parameters and
 * removing `section` for tabs that do not have secondary navigation.
 */
export function buildWorkspaceSearchParams(
    current: URLSearchParams,
    tab: WorkspaceTab,
    section: WorkspaceSection | null,
): URLSearchParams {
    const next = new URLSearchParams(current);
    next.set(WORKSPACE_TAB_PARAM, tab);
    if (section) {
        next.set(WORKSPACE_SECTION_PARAM, section);
    } else {
        next.delete(WORKSPACE_SECTION_PARAM);
    }
    return next;
}

/**
 * True when the current URL does not fully describe the resolved navigation.
 * The hook uses this to `replace` only (never `push`) automatic corrections.
 */
export function needsWorkspaceNormalization(
    current: URLSearchParams,
    resolution: WorkspaceNavigationResolution,
): boolean {
    const expected = buildWorkspaceSearchParams(
        current,
        resolution.tab,
        resolution.section,
    );
    return expected.toString() !== current.toString();
}

export function parseStoredWorkspaceNavigation(
    raw: string | null,
): StoredWorkspaceNavigation | null {
    if (!raw) return null;

    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;

        const record = parsed as Record<string, unknown>;
        const tab = isWorkspaceTab(record.tab) ? record.tab : undefined;
        const section = isWorkspaceSection(record.section) ? record.section : undefined;

        if (!tab && !section) return null;
        return { tab, section };
    } catch {
        return null;
    }
}

export function getWorkspaceNavigationStorageKey(
    userId: string | number | null | undefined,
): string | null {
    if (userId === null || userId === undefined || userId === "") return null;
    return `${WORKSPACE_NAVIGATION_STORAGE_PREFIX}:${String(userId)}`;
}

export function readStoredWorkspaceNavigation(
    userId: string | number | null | undefined,
): StoredWorkspaceNavigation | null {
    const key = getWorkspaceNavigationStorageKey(userId);
    if (!key || typeof window === "undefined") return null;

    try {
        return parseStoredWorkspaceNavigation(window.localStorage.getItem(key));
    } catch {
        return null;
    }
}

export function writeStoredWorkspaceNavigation(
    userId: string | number | null | undefined,
    navigation: StoredWorkspaceNavigation,
): void {
    const key = getWorkspaceNavigationStorageKey(userId);
    if (!key || typeof window === "undefined") return;

    try {
        window.localStorage.setItem(key, JSON.stringify(navigation));
    } catch {
        // Storage can be unavailable (private mode, quota, policy). Navigation
        // still works from the URL; only the preference is skipped.
    }
}
