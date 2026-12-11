import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./helpers/vite-env-loader.mjs", import.meta.url);

const { getProcurementCreationBlock, getOptionalTenderId } = await import(
    "../src/modules/operations/project-dashboard/helpers/procurementCreationGuard.ts"
);

test("a malformed tender id resolves to null (never a fabricated id)", () => {
    for (const value of [undefined, null, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "3613", "5"]) {
        assert.equal(getOptionalTenderId(value), null, `expected ${String(value)} to be rejected`);
    }
});

test("a positive integer tender id is returned unchanged", () => {
    assert.equal(getOptionalTenderId(42), 42);
});

test("loading blocks submission even when cached data is still present", () => {
    assert.equal(
        getProcurementCreationBlock({ isLoading: true, error: null, hasOverview: true }),
        "loading"
    );
});

test("403 blocks submission even with a cached Overview payload", () => {
    const error = { response: { status: 403 } };
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error, hasOverview: true }),
        "unauthorized"
    );
});

test("401 is treated as an authorization failure", () => {
    const error = { response: { status: 401 } };
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error, hasOverview: false }),
        "unauthorized"
    );
});

test("404 reports project-not-found and blocks", () => {
    const error = { response: { status: 404 } };
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error, hasOverview: true }),
        "notFound"
    );
});

test("a transient error may keep authorized cached data usable", () => {
    assert.equal(
        getProcurementCreationBlock({
            isLoading: false,
            error: new Error("network down"),
            hasOverview: true,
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
        }),
        "error"
    );
});

test("missing project information blocks submission", () => {
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error: null, hasOverview: false }),
        "error"
    );
});

test("a loaded project without a linked tender is allowed (tenderless orders)", () => {
    assert.equal(
        getProcurementCreationBlock({ isLoading: false, error: null, hasOverview: true }),
        null
    );
    assert.equal(getOptionalTenderId(undefined), null);
});
