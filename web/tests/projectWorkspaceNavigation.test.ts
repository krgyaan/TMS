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
    assert.deepEqual(resolve("procurement", "vwo"), {
        tab: "procurement",
        section: "vwo",
    });
});

test("falls back to the tab default for an invalid secondary section", () => {
    assert.deepEqual(resolve("finance", "not-a-section"), {
        tab: "finance",
        section: "sale-invoices",
    });
    assert.deepEqual(resolve("procurement", "payments"), {
        tab: "procurement",
        section: "po",
    });
});

test("RFQ is unavailable without ops.rfqs read permission", () => {
    assert.deepEqual(resolve("procurement", "rfq", null, false), {
        tab: "procurement",
        section: "po",
    });
});

test("RFQ is available with ops.rfqs read permission", () => {
    assert.deepEqual(resolve("procurement", "rfq", null, true), {
        tab: "procurement",
        section: "rfq",
    });
});

test("stored RFQ preference is revalidated against permissions", () => {
    assert.deepEqual(
        resolve(null, null, { tab: "procurement", section: "rfq" }, false),
        { tab: "procurement", section: "po" },
    );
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
        resolve("procurement", "po", { tab: "finance", section: "payments" }),
        { tab: "procurement", section: "po" },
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

test("section lists respect the RFQ permission", () => {
    assert.deepEqual(getWorkspaceSections("procurement", false), ["po", "vwo"]);
    assert.deepEqual(getWorkspaceSections("procurement", true), [
        "po",
        "vwo",
        "rfq",
    ]);
    assert.equal(getWorkspaceSections("finance", false).length, 5);
    assert.deepEqual(getWorkspaceSections("overview", false), []);
});
