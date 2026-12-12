export type TdsSection = "194C" | "194J" | "194A" | "192B" | "194I" | "194H" | "194Q" | null;

/**
 * Parsed entry from the TDS rate dropdown.
 * The value format is "<section>_<percentage>" e.g. "194C_2".
 */
export interface TdsSectionEntry {
    value: string; // e.g. "194C_2"
    section: TdsSection; // e.g. "194C" or null
    percentage: number; // e.g. 2
    label: string; // e.g. "194C @2%"
}

/** All TDS section codes mapped from the UI dropdown. */
export const TDS_SECTIONS: TdsSectionEntry[] = [
    { value: "NA", section: null, percentage: 0, label: "N/A - No TDS" },
    { value: "194C_1", section: "194C", percentage: 1, label: "194C @1%" },
    { value: "194C_2", section: "194C", percentage: 2, label: "194C @2%" },
    { value: "194J_2", section: "194J", percentage: 2, label: "194J @2%" },
    { value: "194J_10", section: "194J", percentage: 10, label: "194J @10%" },
    { value: "194A_10", section: "194A", percentage: 10, label: "194A @10%" },
    { value: "192B_10", section: "192B", percentage: 10, label: "192B @10%" },
    { value: "194I_2", section: "194I", percentage: 2, label: "194I @2%" },
    { value: "194I_10", section: "194I", percentage: 10, label: "194I @10%" },
    { value: "194H_2", section: "194H", percentage: 2, label: "194H @2%" },
    { value: "194Q_0.1", section: "194Q", percentage: 0.1, label: "194Q @0.1%" },
];

/** Returns the percentage for a given section code (for unambiguous derivation from legacy percentages). */
export function sectionToPercentage(section: TdsSection): number {
    switch (section) {
        case "194C":
            return 1; // Most common 194C rate
        case "194J":
            return 2; // Most common 194J rate
        case "194A":
            return 10;
        case "192B":
            return 10;
        case "194I":
            return 2; // Most common 194I rate
        case "194H":
            return 2;
        case "194Q":
            return 0.1;
        default:
            return 0;
    }
}

/** Checks if a value string is a valid TDS section code. */
export function isTdsSectionCode(value: string): value is TdsSectionEntry["value"] {
    return TDS_SECTIONS.some(s => s.value === value);
}

/** Returns the entry for a given section code, or undefined. */
export function findSectionEntry(value: string): TdsSectionEntry | undefined {
    return TDS_SECTIONS.find(s => s.value === value);
}
