import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./helpers/vite-env-loader.mjs", import.meta.url);

const { getProcurementCreationBlock, resolveVerifiedTenderId } = await import(
    "../src/modules/operations/project-dashboard/helpers/procurementCreationGuard.ts"
);

test("an unverified or malformed tender id is never usable", () => {
    for (const value of [undefined, null, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "3613", "5"]) {
        assert.equal(resolveVerifiedTenderId(value), null, `expected ${String(value)} to be rejected`);
    }
});

test("a positive integer tender id from the Overview is accepted unchanged", () => {
    assert.equal(resolveVerifiedTenderId(42), 42);
    assert.equal(resolveVerifiedTenderId(3613), 3613);
});

test("loading blocks submission even when cached data is still present", () => {
    assert.equal(
        getProcurementCreationBlock({ isLoading: true, error: null, hasOverview: true, tenderId: 42 }),
        "loading"
    );
});

test("403 blocks submission even with a cached Overview payload", () => {
    const error = { response: { status: 403 } };
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error, hasOverview: true, tenderId: 42 }),
        "unauthorized"
    );
});

test("401 is treated as an authorization failure", () => {
    const error = { response: { status: 401 } };
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error, hasOverview: false, tenderId: undefined }),
        "unauthorized"
    );
});

test("404 reports project-not-found and blocks", () => {
    const error = { response: { status: 404 } };
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error, hasOverview: true, tenderId: 42 }),
        "notFound"
    );
});

test("a transient error may keep authorized cached data usable", () => {
    assert.equal(
        getProcurementCreationBlock({
            isLoading: false,
            error: new Error("network down"),
            hasOverview: true,
            tenderId: 42,
        }),
        null
    );
});

test("a transient error without data blocks submission", () => {
    assert.equal(
        getProcurementCreationBlock({
            isLoading: false,
            error: new Error("network down"),
            hasOverview: false,
            tenderId: undefined,
        }),
        "error"
    );
});

test("missing project information blocks submission", () => {
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error: null, hasOverview: false, tenderId: undefined }),
        "error"
    );
});

test("a project without a linked tender blocks instead of fabricating one", () => {
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error: null, hasOverview: true, tenderId: undefined }),
        "missingTender"
    );
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error: null, hasOverview: true, tenderId: 0 }),
        "missingTender"
    );
});

test("a verified linked tender allows submission", () => {
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error: null, hasOverview: true, tenderId: 42 }),
        null
    );
});
