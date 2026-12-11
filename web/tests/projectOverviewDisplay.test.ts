import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./helpers/vite-env-loader.mjs", import.meta.url);

const { formatProjectAmount, toFiniteAmount, UNAVAILABLE_AMOUNT, getHttpStatus, isBlockingOverviewError, isForbiddenError } = await import(
    "../src/modules/operations/project-dashboard/helpers/overviewDisplay.ts"
);

test("explicit numeric zero formats as zero currency", () => {
    assert.equal(formatProjectAmount(0), "₹0.00");
    assert.equal(formatProjectAmount("0"), "₹0.00");
});

test("valid numeric values keep existing INR precision", () => {
    assert.equal(formatProjectAmount(1234.5), "₹1,234.50");
    assert.equal(formatProjectAmount("1234.56"), "₹1,234.56");
});

test("large numeric values use Indian digit grouping", () => {
    assert.equal(formatProjectAmount("123456789.12"), "₹12,34,56,789.12");
});

test("missing values render as unavailable, never zero", () => {
    assert.equal(formatProjectAmount(null), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(undefined), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(""), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount("   "), UNAVAILABLE_AMOUNT);
});

test("invalid or non-finite values render as unavailable", () => {
    assert.equal(formatProjectAmount("not-a-number"), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(Number.NaN), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(Number.POSITIVE_INFINITY), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(Number.NEGATIVE_INFINITY), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(false), UNAVAILABLE_AMOUNT);
});

test("toFiniteAmount accepts numbers and decimal strings only", () => {
    assert.equal(toFiniteAmount(0), 0);
    assert.equal(toFiniteAmount("0.00"), 0);
    assert.equal(toFiniteAmount(" 42 "), 42);
    assert.equal(toFiniteAmount(null), null);
    assert.equal(toFiniteAmount(undefined), null);
    assert.equal(toFiniteAmount(""), null);
    assert.equal(toFiniteAmount("   "), null);
    assert.equal(toFiniteAmount("garbage"), null);
    assert.equal(toFiniteAmount({}), null);
    assert.equal(toFiniteAmount([]), null);
});

test("auth, authorization and not-found errors are blocking", () => {
    assert.equal(getHttpStatus({ response: { status: 401 } }), 401);
    assert.equal(getHttpStatus({ response: { status: 403 } }), 403);
    assert.equal(getHttpStatus({ response: { status: 404 } }), 404);
    assert.equal(getHttpStatus(new Error("network")), null);

    assert.equal(isBlockingOverviewError({ response: { status: 401 } }), true);
    assert.equal(isBlockingOverviewError({ response: { status: 403 } }), true);
    assert.equal(isBlockingOverviewError({ response: { status: 404 } }), true);
    assert.equal(isBlockingOverviewError({ response: { status: 500 } }), false);
    assert.equal(isBlockingOverviewError(new Error("network")), false);
});

test("only 403 is classified as forbidden", () => {
    assert.equal(isForbiddenError({ response: { status: 403 } }), true);
    assert.equal(isForbiddenError({ response: { status: 401 } }), false);
    assert.equal(isForbiddenError({ response: { status: 404 } }), false);
    assert.equal(isForbiddenError({ response: { status: 500 } }), false);
});
