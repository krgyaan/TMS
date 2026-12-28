import {
    formatPendingDeliveryChallanNumber,
    formatDeliveryChallanNumber,
    getDeliveryChallanFinancialYear,
    isFinalDeliveryChallanNumber,
    isPendingDeliveryChallanNumber,
} from "./delivery-challan-number.util";

describe("delivery challan number utils", () => {
    it("formats the financial year label", () => {
        expect(getDeliveryChallanFinancialYear("2026-04-01")).toBe("26-27");
        expect(getDeliveryChallanFinancialYear("2027-03-31")).toBe("26-27");
        expect(getDeliveryChallanFinancialYear("2026-03-31")).toBe("25-26");
    });

    it("formats the final VE/DC sequence", () => {
        expect(formatDeliveryChallanNumber("26-27", 1)).toBe("VE/DC/26-27/0001");
        expect(formatDeliveryChallanNumber("26-27", 123)).toBe("VE/DC/26-27/0123");
        expect(formatDeliveryChallanNumber("27-27", 1)).toBe("VE/DC/27-27/0001");
    });

    it("formats the pending SI/PENDING sequence", () => {
        expect(formatPendingDeliveryChallanNumber("26-27", 1)).toBe("SI/PENDING/26-27/0001");
        expect(formatPendingDeliveryChallanNumber("26-27", 123)).toBe("SI/PENDING/26-27/0123");
    });

    it("distinguishes final and pending numbers", () => {
        expect(isFinalDeliveryChallanNumber("VE/DC/26-27/0001")).toBe(true);
        expect(isFinalDeliveryChallanNumber("VE/DC/26-27/xxxx")).toBe(false);
        expect(isPendingDeliveryChallanNumber("SI/PENDING/26-27/0001")).toBe(true);
        expect(isPendingDeliveryChallanNumber("VE/T/26-27/xxxx")).toBe(true);
        expect(isPendingDeliveryChallanNumber("VE/T/26-27/0001")).toBe(false);
    });
});
