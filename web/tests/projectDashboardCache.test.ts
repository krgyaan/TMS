import { test } from "node:test";
import assert from "node:assert/strict";

import { projectsDashboardKeys, overviewInvalidationKey, projectIdFromPayload } from "../src/hooks/api/projectDashboard.keys.ts";

test("project overview key matches the shared factory", () => {
    assert.deepEqual(projectsDashboardKeys.overview(42), [
        "projects-dashboard",
        "overview",
        42,
    ]);
    assert.deepEqual(projectsDashboardKeys.imprests(42), [
        "projects-dashboard",
        "imprests",
        42,
    ]);
});

test("project overview keys include the selected team when present", () => {
    assert.deepEqual(projectsDashboardKeys.overview(42, 5), [
        "projects-dashboard",
        "overview",
        42,
        5,
    ]);
    assert.deepEqual(projectsDashboardKeys.overview(42), [
        "projects-dashboard",
        "overview",
        42,
    ]);
});

test("project identifiers remain numbers in cache keys", () => {
    const key = projectsDashboardKeys.overview(7);
    assert.equal(key[2], 7);
    assert.notEqual(key[2], "7");
});

test("project overview keys are isolated per project", () => {
    assert.notDeepEqual(
        projectsDashboardKeys.overview(1),
        projectsDashboardKeys.overview(2),
    );
});

test("legacy projectOverview key cannot match the overview cache", () => {
    assert.notDeepEqual(["projectOverview", 7], [
        ...projectsDashboardKeys.overview(7),
    ]);
});

test("project list keys are stable and filter-aware", () => {
    assert.deepEqual(projectsDashboardKeys.list(), [
        "projects-dashboard",
        "list",
    ]);
    assert.notDeepEqual(
        projectsDashboardKeys.listFilters({ teamId: 1 }),
        projectsDashboardKeys.listFilters({ teamId: 2 }),
    );
});

test("overview invalidation targets the project when the id is usable", () => {
    assert.deepEqual(overviewInvalidationKey(42), [
        "projects-dashboard",
        "overview",
        42,
    ]);
    // Numeric strings are normalised so invalidations still match numeric keys.
    assert.deepEqual(overviewInvalidationKey("42"), [
        "projects-dashboard",
        "overview",
        42,
    ]);
});

test("overview invalidation falls back to the dashboard prefix without an id", () => {
    for (const value of [undefined, null, 0, -3, Number.NaN, "abc", {}]) {
        assert.deepEqual(overviewInvalidationKey(value), [
            "projects-dashboard",
        ]);
    }
});

test("overview invalidation never widens to an unrelated project", () => {
    assert.notDeepEqual(
        overviewInvalidationKey(7),
        overviewInvalidationKey(8),
    );
});

test("projectIdFromPayload reads numeric and string identifiers", () => {
    assert.equal(projectIdFromPayload({ projectId: 42 }), 42);
    assert.equal(projectIdFromPayload({ projectId: "42" }), "42");
    assert.equal(projectIdFromPayload({ id: 1, projectId: 7 }), 7);
});

test("projectIdFromPayload returns undefined when the identifier is absent", () => {
    for (const value of [null, undefined, {}, { projectId: null }, { projectId: undefined }, "42", 42, []]) {
        assert.equal(projectIdFromPayload(value), undefined);
    }
});

test("invalid payload identifiers fall back to the dashboard prefix", () => {
    for (const payload of [
        null,
        undefined,
        {},
        { projectId: 0 },
        { projectId: -3 },
        { projectId: Number.NaN },
        { projectId: "abc" },
        { projectId: {} },
        { projectId: [] },
    ]) {
        assert.deepEqual(overviewInvalidationKey(projectIdFromPayload(payload)), [
            "projects-dashboard",
        ]);
    }
});

test("valid response identifiers produce a project-specific overview key", () => {
    assert.deepEqual(
        overviewInvalidationKey(projectIdFromPayload({ projectId: "7" })),
        projectsDashboardKeys.overview(7),
    );
    assert.deepEqual(
        overviewInvalidationKey(projectIdFromPayload({ projectId: 7 })),
        projectsDashboardKeys.overview(7),
    );
});
