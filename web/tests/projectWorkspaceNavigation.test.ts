import { test } from "node:test";
import assert from "node:assert/strict";

import {
    DEFAULT_WORKSPACE_TAB,
    buildWorkspaceSearchParams,
    getWorkspaceSections,
    needsWorkspaceNormalization,
    parseStoredWorkspaceNavigation,
    resolveWorkspaceNavigation,
} from "../src/modules/operations/project-dashboard/workspace/workspaceNavigation.ts";
import type { StoredWorkspaceNavigation } from "../src/modules/operations/project-dashboard/workspace/workspaceNavigation.ts";

const resolve = (
    explicitTab: string | null,
    explicitSection: string | null,
    stored: StoredWorkspaceNavigation | null = null,
    canReadRfq = false,
) =>
    resolveWorkspaceNavigation({
        explicitTab,
        explicitSection,
        stored,
        canReadRfq,
    });

test("uses a valid explicit primary tab", () => {
    assert.deepEqual(resolve("finance", "payments"), {
        tab: "finance",
        section: "payments",
    });
});

test("falls back to Overview for an invalid explicit primary tab", () => {
    const resolution = resolve("not-a-tab", null);
    assert.deepEqual(resolution, {
        tab: DEFAULT_WORKSPACE_TAB,
        section: null,
    });

    const current = new URLSearchParams("tab=not-a-tab");
    assert.equal(needsWorkspaceNormalization(current, resolution), true);
});

test("uses a valid secondary section", () => {
    assert.deepEqual(resolve("po-wo", "vwo"), {
        tab: "po-wo",
        section: "vwo",
    });
    assert.deepEqual(resolve("sales-docs", "delivery-challans"), {
        tab: "sales-docs",
        section: "delivery-challans",
    });
});

test("falls back to the tab default for an invalid secondary section", () => {
    assert.deepEqual(resolve("finance", "not-a-section"), {
        tab: "finance",
        section: "purchase-invoices",
    });
    assert.deepEqual(resolve("po-wo", "payments"), {
        tab: "po-wo",
        section: "po",
    });
    assert.deepEqual(resolve("sales-docs", "po"), {
        tab: "sales-docs",
        section: "sale-invoices",
    });
});

test("RFQ is unavailable without ops.rfqs read permission", () => {
    assert.deepEqual(resolve("procurement", "rfq", null, false), {
        tab: "po-wo",
        section: "po",
    });
    assert.deepEqual(resolve("rfqs", null, null, false), {
        tab: DEFAULT_WORKSPACE_TAB,
        section: null,
    });
});

test("RFQ is available with ops.rfqs read permission", () => {
    assert.deepEqual(resolve("procurement", "rfq", null, true), {
        tab: "rfqs",
        section: null,
    });
    assert.deepEqual(resolve("rfqs", null, null, true), {
        tab: "rfqs",
        section: null,
    });
});

test("legacy URLs redirect to the new tab structure", () => {
    assert.deepEqual(resolve("finance", "sale-invoices"), {
        tab: "sales-docs",
        section: "sale-invoices",
    });
    assert.deepEqual(resolve("procurement", "vwo"), {
        tab: "po-wo",
        section: "vwo",
    });
});

test("restores a stored tab when no explicit tab is supplied", () => {
    assert.deepEqual(
        resolve(null, null, { tab: "finance", section: "payments" }),
        { tab: "finance", section: "payments" },
    );
});

test("missing preference falls back to Overview", () => {
    assert.deepEqual(resolve(null, null), {
        tab: "overview",
        section: null,
    });

    const current = new URLSearchParams("");
    const resolution = resolve(null, null);
    assert.equal(needsWorkspaceNormalization(current, resolution), true);
    const next = buildWorkspaceSearchParams(
        current,
        resolution.tab,
        resolution.section,
    );
    assert.equal(next.get("tab"), "overview");
    assert.equal(next.get("section"), null);
});

test("malformed stored preference is ignored", () => {
    assert.equal(parseStoredWorkspaceNavigation("{not-json"), null);
    assert.equal(parseStoredWorkspaceNavigation("[1,2,3]"), null);
    assert.equal(
        parseStoredWorkspaceNavigation(JSON.stringify({ tab: "bogus" })),
        null,
    );
    assert.deepEqual(
        parseStoredWorkspaceNavigation(
            JSON.stringify({ tab: "finance", section: "payments", extra: 1 }),
        ),
        { tab: "finance", section: "payments" },
    );
});

test("explicit URL takes precedence over a stored preference", () => {
    assert.deepEqual(
        resolve("po-wo", "po", { tab: "finance", section: "payments" }),
        { tab: "po-wo", section: "po" },
    );
});

test("stale section parameters are removed for tabs without sections", () => {
    const resolution = resolve("inventory", "po");
    assert.deepEqual(resolution, { tab: "inventory", section: null });

    const current = new URLSearchParams("tab=inventory&section=po&q=keep");
    const next = buildWorkspaceSearchParams(
        current,
        resolution.tab,
        resolution.section,
    );

    assert.equal(next.get("section"), null);
    assert.equal(next.get("q"), "keep");
    assert.equal(needsWorkspaceNormalization(current, resolution), true);
});

test("View Details and RFQs have no secondary sections", () => {
    assert.deepEqual(resolve("view-details", "po"), {
        tab: "view-details",
        section: null,
    });
    assert.deepEqual(getWorkspaceSections("view-details", true), []);
    assert.deepEqual(getWorkspaceSections("rfqs", true), []);
});

test("builds params without dropping unrelated values", () => {
    const current = new URLSearchParams("q=keep&page=2");
    const next = buildWorkspaceSearchParams(current, "finance", "payments");

    assert.equal(next.get("q"), "keep");
    assert.equal(next.get("page"), "2");
    assert.equal(next.get("tab"), "finance");
    assert.equal(next.get("section"), "payments");
});

test("a complete URL needs no normalization", () => {
    const current = new URLSearchParams(
        "tab=finance&section=payments&q=keep",
    );
    const resolution = resolve("finance", "payments");

    assert.equal(needsWorkspaceNormalization(current, resolution), false);
});

test("section lists match the new tab structure", () => {
    assert.deepEqual(getWorkspaceSections("po-wo", false), ["po", "vwo"]);
    assert.deepEqual(getWorkspaceSections("sales-docs", false), [
        "sale-invoices",
        "delivery-challans",
        "eway-bills",
    ]);
    assert.equal(getWorkspaceSections("finance", false).length, 4);
    assert.deepEqual(getWorkspaceSections("overview", false), []);
});
