import { paymentRequestCountsQuerySchema, paymentRequestListQuerySchema } from "./payment-request-query.dto";

describe("payment request list query schema", () => {
    it("applies pagination and sort defaults", () => {
        expect(paymentRequestListQuerySchema.parse({})).toMatchObject({
            page: 1,
            limit: 50,
            sortBy: "createdAt",
            sortOrder: "desc",
        });
    });

    it("accepts tab and sorting filters", () => {
        const parsed = paymentRequestListQuerySchema.parse({
            page: 2,
            limit: 25,
            search: "  WO0407  ",
            status: "maker_done",
            section: "operations",
            sortBy: "partyName",
            sortOrder: "asc",
        });

        expect(parsed).toMatchObject({
            page: 2,
            limit: 25,
            search: "WO0407",
            status: "maker_done",
            section: "operations",
            sortBy: "partyName",
            sortOrder: "asc",
        });
    });

    it("accepts the PO approval pending tab status", () => {
        expect(
            paymentRequestListQuerySchema.parse({
                status: "po_approval_pending",
                section: "accounts",
            })
        ).toMatchObject({
            status: "po_approval_pending",
            section: "accounts",
        });
    });

    it("rejects unknown statuses and sections", () => {
        expect(() => paymentRequestListQuerySchema.parse({ status: "all" })).toThrow();
        expect(() => paymentRequestListQuerySchema.parse({ section: "unknown" })).toThrow();
    });
});

describe("payment request counts query schema", () => {
    it("keeps only search and section filters", () => {
        const parsed = paymentRequestCountsQuerySchema.parse({ search: "APA", section: "accounts" });
        expect(parsed).toMatchObject({ search: "APA", section: "accounts" });
        expect(parsed).not.toHaveProperty("page");
        expect(parsed).not.toHaveProperty("limit");
    });
});
