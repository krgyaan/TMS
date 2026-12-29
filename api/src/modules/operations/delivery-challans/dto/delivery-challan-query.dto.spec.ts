import { deliveryChallanListQuerySchema, deliveryChallanTabCountsQuerySchema } from "./delivery-challan-query.dto";

describe("sale invoice list query schema", () => {
    it("accepts a tab and section", () => {
        expect(
            deliveryChallanListQuerySchema.parse({
                section: "accounts",
                tab: "tlPending",
            })
        ).toEqual({
            section: "accounts",
            tab: "tlPending",
        });
    });

    it("allows omitting tab to fetch all invoices", () => {
        expect(deliveryChallanListQuerySchema.parse({ section: "operations" })).toEqual({
            section: "operations",
        });
    });

    it("rejects unknown tabs and sections", () => {
        expect(() => deliveryChallanListQuerySchema.parse({ tab: "pending" })).toThrow();
        expect(() => deliveryChallanListQuerySchema.parse({ section: "unknown" })).toThrow();
    });
});

describe("sale invoice tab counts query schema", () => {
    it("only accepts the section filter", () => {
        expect(deliveryChallanTabCountsQuerySchema.parse({ section: "accounts" })).toEqual({
            section: "accounts",
        });
    });
});
