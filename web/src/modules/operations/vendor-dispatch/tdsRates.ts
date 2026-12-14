export const TDS_RATES = [
    { value: "NA", label: "N/A - No TDS" },
    { value: "194C_1", label: "194C @1%" },
    { value: "194C_2", label: "194C @2%" },
    { value: "194J_2", label: "194J @2%" },
    { value: "194J_10", label: "194J @10%" },
    { value: "194A_10", label: "194A @10%" },
    { value: "192B_10", label: "192B @10%" },
    { value: "194I_2", label: "194I @2%" },
    { value: "194I_10", label: "194I @10%" },
    { value: "194H_2", label: "194H @2%" },
    { value: "194Q_0.1", label: "194Q @0.1%" },
];

export function parsePercentage(rateValue: string): number {
    if (rateValue === "NA") return 0;
    const parts = rateValue.split("_");
    return Number(parts.at(-1)) || 0;
}
