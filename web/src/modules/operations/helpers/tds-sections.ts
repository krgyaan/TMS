/** TDS section codes matched to the UI dropdown values. */
export const TDS_SECTIONS = [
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

/** Find an entry by its dropdown value string. */
export function findSectionEntry(value: string): (typeof TDS_SECTIONS)[number] | undefined {
    return TDS_SECTIONS.find(s => s.value === value);
}

/** Find an entry by section code (e.g. '194C'). Returns the first match. */
export function findEntryBySection(section: string): (typeof TDS_SECTIONS)[number] | undefined {
    return TDS_SECTIONS.find(s => s.section === section);
}

/** Return the percentage number for a given section code (unambiguous most-common rate). */
export function sectionToPercentage(section: string | null): number {
    if (!section) return 0;
    switch (section) {
        case "194C":
            return 1;
        case "194J":
            return 2;
        case "194A":
            return 10;
        case "192B":
            return 10;
        case "194I":
            return 2;
        case "194H":
            return 2;
        case "194Q":
            return 0.1;
        default:
            return 0;
    }
}
