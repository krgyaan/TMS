import { UNIT_OPTIONS } from "./item-catalog";

export { UNIT_OPTIONS };
export type Unit = (typeof UNIT_OPTIONS)[number];

type ConversionRule = {
    from: Unit;
    to: Unit;
    factor: number | null;
};

export const CONVERSION_RULES: ConversionRule[] = [
    { from: "Kg", to: "Mtr", factor: null },
    { from: "Mtr", to: "Kg", factor: null },
    { from: "Kg", to: "Ft", factor: null },
    { from: "Ft", to: "Kg", factor: null },
    { from: "Mtr", to: "Ft", factor: 3.28084 },
    { from: "Ft", to: "Mtr", factor: 0.3048 },
    { from: "Nos.", to: "Mtr", factor: 1.8 },
    { from: "Pcs", to: "Sq. Mtr.", factor: null },
    { from: "Sq. Mtr.", to: "Pcs", factor: null },
    { from: "RMtr", to: "Sq. Mtr.", factor: null },
    { from: "Sq. Mtr.", to: "RMtr", factor: null },
    { from: "Litre", to: "Container", factor: null },
    { from: "Container", to: "Litre", factor: null },
    { from: "Litre", to: "Can", factor: null },
    { from: "Can", to: "Litre", factor: null },
];

export const getConversionRule = (from: string, to: string) => CONVERSION_RULES.find(rule => rule.from === from && rule.to === to);

export const conversionLabel = (from: Unit, to: Unit) => `${from} -> ${to}`;

export type ConversionResolution = {
    conversionUnit: Unit | null;
    conversionFactor: string | null;
    conversion: Record<string, string>;
};

export type ConversionOption = {
    to: Unit;
    factor: number | null;
    factorMode: "fixed" | "width" | "manual";
};

const SHEET_STANDARD_LENGTH_MTR = 2.5;

const parseWidthMillimetres = (specifications: Record<string, string>) => {
    const width = specifications.width?.trim().match(/^(\d+(?:\.\d+)?)\s*mm$/i);
    if (!width) return undefined;
    const parsed = Number(width[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

export const getConversionOptions = (from: string, specifications: Record<string, string>, allowedPairs?: { from: string; to: string }[]): ConversionOption[] => {
    const width = from === "RMtr" || from === "Sq. Mtr." || from === "Pcs" ? parseWidthMillimetres(specifications) : undefined;
    const rules = CONVERSION_RULES.filter(rule => rule.from === from && (!allowedPairs || allowedPairs.some(pair => pair.from === rule.from && pair.to === rule.to)));
    const configuredRules =
        allowedPairs
            ?.filter(pair => pair.from === from && !rules.some(rule => rule.to === pair.to))
            .map(pair => ({ from: pair.from as Unit, to: pair.to as Unit, factor: null })) || [];
    return [...rules, ...configuredRules].map(rule => {
        if (rule.factor !== null) return { to: rule.to, factor: rule.factor, factorMode: "fixed" };
        if (width !== undefined) {
            if (from === "Pcs" && rule.to === "Sq. Mtr.") {
                return {
                    to: rule.to,
                    factor: Number((SHEET_STANDARD_LENGTH_MTR * (width / 1000)).toFixed(6)),
                    factorMode: "width",
                };
            }
            if (from === "Sq. Mtr." && rule.to === "Pcs") {
                return {
                    to: rule.to,
                    factor: Number((1 / (SHEET_STANDARD_LENGTH_MTR * (width / 1000))).toFixed(6)),
                    factorMode: "width",
                };
            }
            if ((from === "RMtr" && rule.to === "Sq. Mtr.") || (from === "Sq. Mtr." && rule.to === "RMtr")) {
                return {
                    to: rule.to,
                    factor: from === "RMtr" ? width / 1000 : 1000 / width,
                    factorMode: "width",
                };
            }
        }
        return { to: rule.to, factor: null, factorMode: "manual" };
    });
};

const parseManualFactor = (value: unknown) => {
    if (typeof value !== "number" && typeof value !== "string") return undefined;
    const rawValue = String(value).trim();
    const raw = rawValue.includes(".") ? rawValue.replace(/0+$/, "").replace(/\.$/, "") : rawValue;
    if (!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(raw)) return undefined;
    const factor = Number(raw);
    return Number.isFinite(factor) && factor > 0 ? factor : undefined;
};

export const resolveConversion = (
    from: string,
    to: string | null | undefined,
    factor: unknown,
    specifications: Record<string, string>,
    allowedPairs?: { from: string; to: string }[]
): ConversionResolution => {
    if (!to) {
        if (factor !== undefined && factor !== null && factor !== "") {
            throw new Error("Conversion factor requires a conversion unit");
        }
        return { conversionUnit: null, conversionFactor: null, conversion: {} };
    }

    if (from === to) throw new Error("Unit and conversion unit must differ");
    const option = getConversionOptions(from, specifications, allowedPairs).find(candidate => candidate.to === to);
    if (!option) throw new Error("This unit conversion is not allowed");

    let resolvedFactor = option.factor;
    if (option.factorMode === "manual") {
        resolvedFactor = parseManualFactor(factor) ?? null;
        if (resolvedFactor === null) {
            throw new Error("A positive conversion factor with up to 6 decimals is required");
        }
    }

    return {
        conversionUnit: to as Unit,
        conversionFactor: String(resolvedFactor),
        conversion: { value: conversionLabel(from as Unit, to as Unit) },
    };
};
