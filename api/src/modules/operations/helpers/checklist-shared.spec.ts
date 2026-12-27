import { buildDateRange, buildExplicitDateRange } from "./checklist-shared";

describe("buildExplicitDateRange", () => {
    it("builds an inclusive range with an exclusive next-day end", () => {
        expect(buildExplicitDateRange("2026-06-01", "2026-06-30")).toEqual({
            start: "2026-06-01",
            endExclusive: "2026-07-01",
        });
    });

    it("supports a single-day range", () => {
        expect(buildExplicitDateRange("2026-06-15", "2026-06-15")).toEqual({
            start: "2026-06-15",
            endExclusive: "2026-06-16",
        });
    });

    it("rolls over month and year boundaries", () => {
        expect(buildExplicitDateRange("2026-12-31", "2026-12-31")).toEqual({
            start: "2026-12-31",
            endExclusive: "2027-01-01",
        });
        expect(buildExplicitDateRange("2024-02-29", "2024-02-29")).toEqual({
            start: "2024-02-29",
            endExclusive: "2024-03-01",
        });
    });

    it("returns null for missing or malformed dates", () => {
        expect(buildExplicitDateRange()).toBeNull();
        expect(buildExplicitDateRange("2026-06-01")).toBeNull();
        expect(buildExplicitDateRange(undefined, "2026-06-30")).toBeNull();
        expect(buildExplicitDateRange("2026-6-1", "2026-06-30")).toBeNull();
        expect(buildExplicitDateRange("2026-02-30", "2026-03-01")).toBeNull();
        expect(buildExplicitDateRange("not-a-date", "2026-06-30")).toBeNull();
    });

    it("rejects reversed ranges", () => {
        expect(buildExplicitDateRange("2026-07-01", "2026-06-30")).toBeNull();
    });
});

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
