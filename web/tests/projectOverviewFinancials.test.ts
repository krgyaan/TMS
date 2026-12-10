import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("./helpers/vite-env-loader.mjs", import.meta.url);

const {
    approvedProcurementTotal,
    sumAvailableAmounts,
    PROCUREMENT_CATEGORY_KEYS,
    getProcurementAmounts,
    getProcurementTotals,
    hasUncategorisedOrders,
    formatProcurementPrimary,
    formatProcurementGst,
    getPaymentAmounts,
    getPaymentTotals,
    getExcludedNonOrderPayments,
    getUnresolvedAssociations,
    getImprestRelatedPayments,
    formatPaymentAmount,
    getPaymentTotalAmount,
    hasUncategorisedPayments,
    getInvoiceAmounts,
    getInvoiceTotals,
    getExcludedInvoiceAmounts,
    hasUncategorisedInvoices,
    getPlannedGp,
    formatPlannedGpPercentage,
    getPlannedGpSourceLabel,
} = await import(
    "../src/modules/operations/project-dashboard/helpers/overviewFinancials.ts"
);
const { formatProjectAmount, UNAVAILABLE_AMOUNT } = await import(
    "../src/modules/operations/project-dashboard/helpers/overviewDisplay.ts"
);

test("approved procurement total sums the two verified GST-inclusive aggregates", () => {
    assert.equal(approvedProcurementTotal("1000.10", "250.20"), 1250.3);
    assert.equal(approvedProcurementTotal(100, 200), 300);
});

test("explicit zero aggregates produce a valid zero total", () => {
    assert.equal(approvedProcurementTotal(0, "0.00"), 0);
    assert.equal(approvedProcurementTotal("0", 0), 0);
    assert.equal(formatProjectAmount(approvedProcurementTotal(0, 0)), "₹0.00");
});

test("approved procurement total is unavailable when either aggregate is missing", () => {
    const unavailableInputs: Array<[unknown, unknown]> = [
        [null, 100],
        [100, null],
        [undefined, 100],
        [100, undefined],
        ["", 100],
        [100, "   "],
        ["not-a-number", 100],
        [100, Number.NaN],
    ];

    for (const [poRaised, woRaised] of unavailableInputs) {
        assert.equal(approvedProcurementTotal(poRaised, woRaised), null);
    }
});

test("missing aggregates render as unavailable rather than zero", () => {
    assert.equal(
        formatProjectAmount(approvedProcurementTotal(null, 250)),
        UNAVAILABLE_AMOUNT,
    );
    assert.equal(
        formatProjectAmount(approvedProcurementTotal(250, null)),
        UNAVAILABLE_AMOUNT,
    );
});

test("sumAvailableAmounts rounds away floating-point residue", () => {
    assert.equal(
        sumAvailableAmounts(["528344.85", "95102.07"]),
        623446.92,
    );
});

test("sumAvailableAmounts rejects empty input", () => {
    assert.equal(sumAvailableAmounts([]), null);
});

test("recorded budget total keeps existing precision and Indian grouping", () => {
    assert.equal(formatProjectAmount("9876543.21"), "₹98,76,543.21");
    assert.equal(formatProjectAmount("0.00"), "₹0.00");
    assert.equal(formatProjectAmount(null), UNAVAILABLE_AMOUNT);
});

test("recorded positive Buyback/Sales budget is preserved as entered", () => {
    const buybackBudget = "250000.00";
    assert.equal(formatProjectAmount(buybackBudget), "₹2,50,000.00");
    assert.ok(!formatProjectAmount(buybackBudget).startsWith("-"));
});

/* ── Phase 2: category-wise approved procurement rendering ── */

function procurementAmounts(
    preGst: string | null,
    gst: string | null,
    total: string | null,
) {
    return { preGst, gst, total };
}

function procurementCategory(
    preGst: string | null,
    gst: string | null,
    total: string | null,
    approvedOrderCount = 0,
) {
    return { preGst, gst, total, approvedOrderCount };
}

function buildFinancials(
    byCategory: Record<string, ReturnType<typeof procurementCategory>>,
    totals = procurementAmounts(null, null, null),
) {
    return { approvedProcurement: { byCategory, totals } };
}

test("recognised category displays pre-GST primary and GST secondary", () => {
    const financials = buildFinancials(
        {
            supply: procurementCategory(
                "105000.00",
                "18900.00",
                "123900.00",
                1,
            ),
        },
        procurementAmounts("105000.00", "18900.00", "123900.00"),
    );

    const amounts = getProcurementAmounts(financials, "supply");
    assert.equal(formatProcurementPrimary(amounts), "₹1,05,000.00");
    assert.equal(formatProcurementGst(amounts), "₹18,900.00");
});

test("explicit zero category amounts render as zero currency, not unavailable", () => {
    const financials = buildFinancials({
        freight: procurementCategory("0.00", "0.00", "0.00", 0),
    });

    const amounts = getProcurementAmounts(financials, "freight");
    assert.equal(formatProcurementPrimary(amounts), "₹0.00");
    assert.equal(formatProcurementGst(amounts), "₹0.00");
});

test("missing financial block renders unavailable and hides Uncategorised", () => {
    assert.equal(getProcurementAmounts(null, "supply"), null);
    assert.equal(getProcurementTotals(null), null);
    assert.equal(formatProcurementPrimary(null), UNAVAILABLE_AMOUNT);
    assert.equal(formatProcurementGst(null), null);
    assert.equal(hasUncategorisedOrders(null), false);
    assert.equal(hasUncategorisedOrders({}), false);
});

test("missing pre-GST value renders unavailable and never falls back to the inclusive total", () => {
    const financials = buildFinancials({
        supply: procurementCategory(null, null, "100000.00", 1),
    });

    const amounts = getProcurementAmounts(financials, "supply");
    assert.equal(formatProcurementPrimary(amounts), UNAVAILABLE_AMOUNT);
    // The GST line also stays unavailable; the inclusive total is never reused.
    assert.equal(formatProcurementGst(amounts), UNAVAILABLE_AMOUNT);
});

test("missing GST value is unavailable even when pre-GST is present", () => {
    const financials = buildFinancials({
        service: procurementCategory("500.00", null, "590.00", 1),
    });

    const amounts = getProcurementAmounts(financials, "service");
    assert.equal(formatProcurementPrimary(amounts), "₹500.00");
    assert.equal(formatProcurementGst(amounts), UNAVAILABLE_AMOUNT);
});

test("large procurement values keep Indian digit grouping", () => {
    const financials = buildFinancials({
        admin: procurementCategory(
            "123456789.12",
            "22222222.04",
            "145679011.16",
            1,
        ),
    });

    const amounts = getProcurementAmounts(financials, "admin");
    assert.equal(formatProcurementPrimary(amounts), "₹12,34,56,789.12");
    assert.equal(formatProcurementGst(amounts), "₹2,22,22,222.04");
});

test("Uncategorised row visibility follows the approved order count", () => {
    assert.equal(
        hasUncategorisedOrders(
            buildFinancials({
                uncategorised: procurementCategory(
                    "1000.00",
                    "180.00",
                    "1180.00",
                    1,
                ),
            }),
        ),
        true,
    );

    assert.equal(
        hasUncategorisedOrders(
            buildFinancials({
                uncategorised: procurementCategory("0.00", "0.00", "0.00", 0),
            }),
        ),
        false,
    );
});

test("Uncategorised row stays visible when orders exist but amounts are zero", () => {
    const financials = buildFinancials({
        uncategorised: procurementCategory("0.00", "0.00", "0.00", 2),
    });

    assert.equal(hasUncategorisedOrders(financials), true);
    assert.equal(
        formatProcurementPrimary(
            getProcurementAmounts(financials, "uncategorised"),
        ),
        "₹0.00",
    );
});

test("backend totals are used as-is, without local recomputation", () => {
    const financials = buildFinancials(
        {
            supply: procurementCategory("1.00", "0.18", "1.18", 1),
            service: procurementCategory("2.00", "0.36", "2.36", 1),
        },
        // Deliberately not the category sum: the client must trust the API.
        procurementAmounts("999.00", "179.82", "1178.82"),
    );

    const totals = getProcurementTotals(financials);
    assert.equal(formatProcurementPrimary(totals), "₹999.00");
    assert.equal(formatProcurementGst(totals), "₹179.82");
});

test("positive Buyback/Sales procurement values are preserved", () => {
    const financials = buildFinancials({
        buybackSale: procurementCategory(
            "2500.00",
            "450.00",
            "2950.00",
            1,
        ),
    });

    const amounts = getProcurementAmounts(financials, "buybackSale");
    assert.equal(formatProcurementPrimary(amounts), "₹2,500.00");
    assert.equal(formatProcurementGst(amounts), "₹450.00");
});

test("the canonical procurement contract has no GeM category", () => {
    assert.deepEqual([...PROCUREMENT_CATEGORY_KEYS], [
        "supply",
        "service",
        "freight",
        "admin",
        "buybackSale",
        "uncategorised",
    ]);
    assert.equal(
        (PROCUREMENT_CATEGORY_KEYS as readonly string[]).includes("gem"),
        false,
    );
    // GeM renders as N/A, so asking the API for a GeM amount yields nothing.
    assert.equal(getProcurementAmounts(buildFinancials({}), "uncategorised"), null);
});

test("recorded budget formatting is unchanged by the procurement changes", () => {
    assert.equal(formatProjectAmount("1234.56"), "₹1,234.56");
    assert.equal(formatProjectAmount(0), "₹0.00");
    assert.equal(formatProjectAmount(null), UNAVAILABLE_AMOUNT);
});

/* ── Phase 3: Payment Done rendering ── */

function paymentAmount(amount: string | null, count = 0) {
    return { amount, paymentRequestCount: count };
}

function paymentDone(overrides: Record<string, unknown> = {}) {
    return {
        byCategory: {},
        totals: {
            includedPaymentRequests: "0.00",
            amount: "0.00",
        },
        excluded: {
            nonOrderPayments: paymentAmount("0.00"),
            imprestRelatedPayments: paymentAmount("0.00"),
            unresolvedAssociations: paymentAmount("0.00"),
        },
        ...overrides,
    };
}

function paymentFinancials(overrides: Record<string, unknown> = {}) {
    return {
        approvedProcurement: {
            byCategory: {},
            totals: { preGst: null, gst: null, total: null },
        },
        paymentDone: paymentDone(overrides),
    };
}

test("renders completed payment amounts and the authoritative payment-only total", () => {
    const financials = paymentFinancials({
        byCategory: { supply: paymentAmount("70000.00", 2) },
        totals: {
            includedPaymentRequests: "89999.00",
            amount: "89999.00",
        },
    });

    assert.equal(
        formatPaymentAmount(getPaymentAmounts(financials, "supply")),
        "₹70,000.00",
    );
    assert.equal(getPaymentTotalAmount(financials), "₹89,999.00");
});

test("renders explicit zero payment values as zero", () => {
    const financials = paymentFinancials({
        byCategory: { freight: paymentAmount("0.00", 0) },
    });

    assert.equal(
        formatPaymentAmount(getPaymentAmounts(financials, "freight")),
        "₹0.00",
    );
});

test("renders unavailable when the payment block or category is missing", () => {
    const noBlock = {
        approvedProcurement: {
            byCategory: {},
            totals: { preGst: null, gst: null, total: null },
        },
    };

    assert.equal(getPaymentAmounts(noBlock, "supply"), null);
    assert.equal(getPaymentTotals(noBlock), null);
    assert.equal(formatPaymentAmount(null), UNAVAILABLE_AMOUNT);
    assert.equal(getPaymentTotalAmount(noBlock), UNAVAILABLE_AMOUNT);
    assert.equal(
        formatPaymentAmount(getPaymentAmounts(paymentFinancials(), "supply")),
        UNAVAILABLE_AMOUNT,
    );
});

test("renders unavailable when an individual payment amount is null", () => {
    const financials = paymentFinancials({
        byCategory: { supply: paymentAmount(null, 2) },
    });

    assert.equal(
        formatPaymentAmount(getPaymentAmounts(financials, "supply")),
        UNAVAILABLE_AMOUNT,
    );
});

test("renders unavailable when the authoritative total is null", () => {
    const financials = paymentFinancials({
        totals: {
            includedPaymentRequests: null,
            amount: null,
        },
    });

    assert.equal(getPaymentTotalAmount(financials), UNAVAILABLE_AMOUNT);
});

test("large payment amounts use Indian digit grouping", () => {
    const financials = paymentFinancials({
        byCategory: { supply: paymentAmount("123456789.12", 1) },
    });

    assert.equal(
        formatPaymentAmount(getPaymentAmounts(financials, "supply")),
        "₹12,34,56,789.12",
    );
});

test("GeM completed payments render in the GeM category", () => {
    const financials = paymentFinancials({
        byCategory: { gemCharges: paymentAmount("9999.00", 1) },
    });

    assert.equal(
        formatPaymentAmount(getPaymentAmounts(financials, "gemCharges")),
        "₹9,999.00",
    );
});

test("Uncategorised row can be required by payments alone", () => {
    const paymentsOnly = paymentFinancials({
        byCategory: { uncategorised: paymentAmount("6000.00", 1) },
    });

    assert.equal(hasUncategorisedPayments(paymentsOnly), true);
    assert.equal(
        hasUncategorisedPayments(
            paymentFinancials({
                byCategory: { uncategorised: paymentAmount("0.00", 0) },
            }),
        ),
        false,
    );
});

test("excluded non-order payments and unresolved associations are readable separately", () => {
    const financials = paymentFinancials({
        excluded: {
            nonOrderPayments: paymentAmount("12500.00", 1),
            unresolvedAssociations: paymentAmount("5000.00", 3),
        },
    });

    const nonOrder = getExcludedNonOrderPayments(financials);
    const unresolved = getUnresolvedAssociations(financials);

    assert.equal(formatPaymentAmount(nonOrder), "₹12,500.00");
    assert.equal(nonOrder?.paymentRequestCount, 1);
    assert.equal(formatPaymentAmount(unresolved), "₹5,000.00");
    assert.equal(unresolved?.paymentRequestCount, 3);
});

test("imprest-related payments are disclosed separately and never added to the total", () => {
    const financials = paymentFinancials({
        byCategory: { supply: paymentAmount("50000.00", 1) },
        excluded: {
            nonOrderPayments: paymentAmount("0.00"),
            imprestRelatedPayments: paymentAmount("5000.00", 1),
            unresolvedAssociations: paymentAmount("0.00"),
        },
        totals: {
            includedPaymentRequests: "50000.00",
            amount: "50000.00",
        },
    });

    assert.equal(
        formatPaymentAmount(getImprestRelatedPayments(financials)),
        "₹5,000.00",
    );
    // The 5,000 imprest-related request is excluded; the payment-only total is
    // the order payment. Employee imprests live under Expenses Done.
    assert.equal(getPaymentTotalAmount(financials), "₹50,000.00");
});

test("imprest-related and non-order payments are separate disclosed buckets", () => {
    const financials = paymentFinancials({
        excluded: {
            nonOrderPayments: paymentAmount("700.00", 1),
            imprestRelatedPayments: paymentAmount("500.00", 1),
            unresolvedAssociations: paymentAmount("0.00"),
        },
    });

    assert.equal(
        formatPaymentAmount(getExcludedNonOrderPayments(financials)),
        "₹700.00",
    );
    assert.equal(
        formatPaymentAmount(getImprestRelatedPayments(financials)),
        "₹500.00",
    );
});

test("backend payment total is used as-is, without frontend recomputation", () => {
    const financials = paymentFinancials({
        byCategory: {
            supply: paymentAmount("1.00", 1),
            service: paymentAmount("2.00", 1),
        },
        totals: {
            includedPaymentRequests: "999.00",
            amount: "999.00",
        },
    });

    assert.equal(getPaymentTotalAmount(financials), "₹999.00");
    assert.notEqual(getPaymentTotalAmount(financials), "₹3.00");
});

/* ── Phase 4: Invoice Received rendering ── */

function invoiceAmounts(
    preGst: string | null,
    gst: string | null,
    total: string | null,
    invoiceCount = 0,
) {
    return { preGst, gst, total, invoiceCount };
}

function invoiceFinancials(overrides: Record<string, unknown> = {}) {
    return {
        approvedProcurement: {
            byCategory: {},
            totals: { preGst: null, gst: null, total: null },
        },
        invoiceReceived: {
            byCategory: {},
            totals: invoiceAmounts("0.00", "0.00", "0.00", 0),
            excluded: {
                unresolvedAssociations: invoiceAmounts(
                    "0.00",
                    "0.00",
                    "0.00",
                    0,
                ),
            },
            ...overrides,
        },
    };
}

test("renders recorded invoice pre-GST and GST amounts", () => {
    const financials = invoiceFinancials({
        byCategory: { supply: invoiceAmounts("60000.00", "10800.00", "70800.00", 3) },
        totals: invoiceAmounts("60000.00", "10800.00", "70800.00", 3),
    });

    const amounts = getInvoiceAmounts(financials, "supply");
    assert.equal(formatProjectAmount(amounts?.preGst), "₹60,000.00");
    assert.equal(formatProjectAmount(amounts?.gst), "₹10,800.00");
    assert.equal(getInvoiceTotals(financials)?.invoiceCount, 3);
});

test("renders explicit zero and zero-GST invoices correctly", () => {
    const financials = invoiceFinancials({
        byCategory: { freight: invoiceAmounts("2000.00", "0.00", "2000.00", 1) },
    });

    const amounts = getInvoiceAmounts(financials, "freight");
    assert.equal(formatProjectAmount(amounts?.gst), "₹0.00");
    assert.equal(formatProjectAmount(amounts?.total), "₹2,000.00");
});

test("renders unavailable when the invoice block or category is missing", () => {
    const noBlock = {
        approvedProcurement: {
            byCategory: {},
            totals: { preGst: null, gst: null, total: null },
        },
    };

    assert.equal(getInvoiceAmounts(noBlock, "supply"), null);
    assert.equal(getInvoiceTotals(noBlock), null);
    assert.equal(
        getInvoiceAmounts(invoiceFinancials(), "supply"),
        null,
    );
});

test("missing pre-GST invoice value is unavailable and never uses the total", () => {
    const financials = invoiceFinancials({
        byCategory: {
            supply: invoiceAmounts(null, "180.00", "1180.00", 1),
        },
    });

    const amounts = getInvoiceAmounts(financials, "supply");
    assert.equal(formatProjectAmount(amounts?.preGst), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(amounts?.gst), "₹180.00");
});

test("missing GST invoice value is unavailable, not zero", () => {
    const financials = invoiceFinancials({
        byCategory: {
            supply: invoiceAmounts("1000.00", null, null, 1),
        },
    });

    const amounts = getInvoiceAmounts(financials, "supply");
    assert.equal(formatProjectAmount(amounts?.gst), UNAVAILABLE_AMOUNT);
    assert.equal(formatProjectAmount(amounts?.total), UNAVAILABLE_AMOUNT);
});

test("large invoice amounts keep Indian digit grouping", () => {
    const financials = invoiceFinancials({
        byCategory: {
            supply: invoiceAmounts(
                "123456789.12",
                "22222222.04",
                "145679011.16",
                1,
            ),
        },
    });

    assert.equal(
        formatProjectAmount(getInvoiceAmounts(financials, "supply")?.preGst),
        "₹12,34,56,789.12",
    );
});

test("backend invoice totals are authoritative", () => {
    const financials = invoiceFinancials({
        byCategory: { supply: invoiceAmounts("1.00", "0.18", "1.18", 1) },
        totals: invoiceAmounts("999.00", "179.82", "1178.82", 7),
    });

    assert.equal(formatProjectAmount(getInvoiceTotals(financials)?.preGst), "₹999.00");
    assert.equal(getInvoiceTotals(financials)?.invoiceCount, 7);
});

test("Uncategorised row is required by invoices alone", () => {
    const invoicesOnly = invoiceFinancials({
        byCategory: {
            uncategorised: invoiceAmounts("1000.00", "180.00", "1180.00", 1),
        },
    });

    assert.equal(hasUncategorisedInvoices(invoicesOnly), true);
    assert.equal(
        hasUncategorisedInvoices(
            invoiceFinancials({
                byCategory: {
                    uncategorised: invoiceAmounts("0.00", "0.00", "0.00", 0),
                },
            }),
        ),
        false,
    );
});

test("excluded invoices are readable and never added to the total", () => {
    const financials = invoiceFinancials({
        byCategory: { supply: invoiceAmounts("1000.00", "180.00", "1180.00", 1) },
        totals: invoiceAmounts("1000.00", "180.00", "1180.00", 1),
        excluded: {
            unresolvedAssociations: invoiceAmounts(
                "3500.00",
                "630.00",
                "4130.00",
                4,
            ),
        },
    });

    const excluded = getExcludedInvoiceAmounts(financials);
    assert.equal(formatProjectAmount(excluded?.preGst), "₹3,500.00");
    assert.equal(excluded?.invoiceCount, 4);
    assert.equal(getInvoiceTotals(financials)?.total, "1180.00");
});

/* ── Phase 5: Planned GP rendering ── */

function plannedGp(
    overrides: Record<string, unknown> = {},
) {
    return {
        source: "approvedCostingSheet",
        amount: "800000.00",
        marginPercentage: "16.0000",
        revenueBase: "5000000.00",
        approvedCostingDetailCount: 1,
        fallbackReason: null,
        unavailableReason: null,
        ...overrides,
    };
}

function plannedGpFinancials(overrides: Record<string, unknown> = {}) {
    return {
        approvedProcurement: {
            byCategory: {},
            totals: { preGst: null, gst: null, total: null },
        },
        plannedGp: plannedGp(overrides),
    };
}

test("renders the authoritative Planned GP amount and percentage", () => {
    const financials = plannedGpFinancials();
    const gp = getPlannedGp(financials);

    assert.equal(formatProjectAmount(gp?.amount), "₹8,00,000.00");
    assert.equal(formatPlannedGpPercentage(gp?.marginPercentage), "16.00%");
    assert.equal(getPlannedGpSourceLabel(gp), "Approved costing sheet");
});

test("renders the WO Basic Details fallback and reason", () => {
    const gp = getPlannedGp(
        plannedGpFinancials({
            source: "woBasicDetails",
            amount: "560000.00",
            marginPercentage: "14.00",
            approvedCostingDetailCount: 2,
            fallbackReason: "multipleApprovedCostingDetails",
        }),
    );

    assert.equal(formatPlannedGpPercentage(gp?.marginPercentage), "14.00%");
    assert.equal(
        getPlannedGpSourceLabel(gp),
        "WO Basic Details — multiple approved costing details",
    );
});

test("renders no-approved and no-tender fallback reasons", () => {
    const noApproved = getPlannedGp(
        plannedGpFinancials({
            source: "woBasicDetails",
            fallbackReason: "noApprovedCostingDetails",
        }),
    );
    const noTender = getPlannedGp(
        plannedGpFinancials({
            source: "woBasicDetails",
            fallbackReason: "noLinkedTender",
        }),
    );

    assert.equal(
        getPlannedGpSourceLabel(noApproved),
        "WO Basic Details — no approved costing details",
    );
    assert.equal(
        getPlannedGpSourceLabel(noTender),
        "WO Basic Details — no linked tender",
    );
});

test("renders unavailable sources with a human-readable reason", () => {
    const gp = getPlannedGp(
        plannedGpFinancials({
            source: "unavailable",
            amount: null,
            marginPercentage: null,
            revenueBase: null,
            approvedCostingDetailCount: 0,
            fallbackReason: "noApprovedCostingDetails",
            unavailableReason: "missingWoMargin",
        }),
    );

    assert.equal(formatProjectAmount(gp?.amount), UNAVAILABLE_AMOUNT);
    assert.equal(
        getPlannedGpSourceLabel(gp),
        "Unavailable — stored WO margin unavailable",
    );
});

test("renders explicit zero and negative Planned GP values", () => {
    const zero = getPlannedGp(
        plannedGpFinancials({ amount: "0.00", marginPercentage: "0.0000" }),
    );
    const negative = getPlannedGp(
        plannedGpFinancials({ amount: "-5000.00", marginPercentage: "-5.0000" }),
    );

    assert.equal(formatProjectAmount(zero?.amount), "₹0.00");
    assert.equal(formatPlannedGpPercentage(zero?.marginPercentage), "0.00%");
    assert.equal(formatProjectAmount(negative?.amount), "-₹5,000.00");
    assert.equal(formatPlannedGpPercentage(negative?.marginPercentage), "-5.00%");
});

test("keeps a valid percentage visible when the amount is unavailable", () => {
    const gp = getPlannedGp(
        plannedGpFinancials({
            amount: null,
            marginPercentage: "15.0000",
            revenueBase: null,
        }),
    );

    assert.equal(formatProjectAmount(gp?.amount), UNAVAILABLE_AMOUNT);
    assert.equal(formatPlannedGpPercentage(gp?.marginPercentage), "15.00%");
});

test("renders unavailable when the planned GP block is missing", () => {
    const noBlock = {
        approvedProcurement: {
            byCategory: {},
            totals: { preGst: null, gst: null, total: null },
        },
    };

    assert.equal(getPlannedGp(noBlock), null);
    assert.equal(getPlannedGpSourceLabel(null), UNAVAILABLE_AMOUNT);
    assert.equal(formatPlannedGpPercentage(null), UNAVAILABLE_AMOUNT);
    assert.equal(
        formatPlannedGpPercentage("not-a-number"),
        UNAVAILABLE_AMOUNT,
    );
});

test("handles unknown source metadata safely", () => {
    const gp = plannedGp({ source: "somethingElse", unavailableReason: null });

    assert.equal(getPlannedGpSourceLabel(gp), "Unavailable");
    assert.equal(formatPlannedGpPercentage("abc"), UNAVAILABLE_AMOUNT);
});

test("uses the backend amount without recalculating from revenue and margin", () => {
    const gp = getPlannedGp(
        plannedGpFinancials({
            amount: "999.00",
            marginPercentage: "16.0000",
            revenueBase: "1.00",
        }),
    );

    assert.equal(formatProjectAmount(gp?.amount), "₹999.00");
    assert.notEqual(formatProjectAmount(gp?.amount), "₹0.16");
});
