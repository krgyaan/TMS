import { buildDateRange } from "./checklist-shared";

describe("buildDateRange", () => {
    it("returns null when no year is provided", () => {
        expect(buildDateRange()).toBeNull();
        expect(buildDateRange(undefined, 12)).toBeNull();
    });

    it("returns the full year when only a year is provided", () => {
        expect(buildDateRange(2026)).toEqual({ start: "2026-01-01", end: "2027-01-01" });
    });

    it("returns a single month range", () => {
        expect(buildDateRange(2026, 6)).toEqual({ start: "2026-06-01", end: "2026-07-01" });
    });

    it("rolls December over to January of the next year", () => {
        expect(buildDateRange(2026, 12)).toEqual({ start: "2026-12-01", end: "2027-01-01" });
    });

    it("ignores an out-of-range month instead of building invalid dates", () => {
        expect(buildDateRange(2026, 13)).toEqual({ start: "2026-01-01", end: "2027-01-01" });
        expect(buildDateRange(2026, 0)).toEqual({ start: "2026-01-01", end: "2027-01-01" });
        expect(buildDateRange(2026, -1)).toEqual({ start: "2026-01-01", end: "2027-01-01" });
    });

    it("rejects non-integer / NaN years", () => {
        expect(buildDateRange(Number.NaN)).toBeNull();
        expect(buildDateRange(2026.5)).toBeNull();
    });

    it("rejects absurd years", () => {
        expect(buildDateRange(1800)).toBeNull();
        expect(buildDateRange(9999)).toBeNull();
    });
});
