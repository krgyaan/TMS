import {
    saleInvoiceListQuerySchema,
    saleInvoiceTabCountsQuerySchema,
} from "./sale-invoice-query.dto";

describe("sale invoice list query schema", () => {
    it("accepts a tab and section", () => {
        expect(
            saleInvoiceListQuerySchema.parse({
                section: "accounts",
                tab: "tlPending",
            }),
        ).toEqual({
            section: "accounts",
            tab: "tlPending",
        });
    });

    it("allows omitting tab to fetch all invoices", () => {
        expect(saleInvoiceListQuerySchema.parse({ section: "operations" })).toEqual({
            section: "operations",
        });
    });

    it("rejects unknown tabs and sections", () => {
        expect(() => saleInvoiceListQuerySchema.parse({ tab: "pending" })).toThrow();
        expect(() => saleInvoiceListQuerySchema.parse({ section: "unknown" })).toThrow();
    });
});

describe("sale invoice tab counts query schema", () => {
    it("only accepts the section filter", () => {
        expect(saleInvoiceTabCountsQuerySchema.parse({ section: "accounts" })).toEqual({
            section: "accounts",
        });
    });
});
