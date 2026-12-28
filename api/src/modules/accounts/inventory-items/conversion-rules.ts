import { UNIT_OPTIONS, type CatalogConversionPair } from "./item-catalog-mapper";

export { UNIT_OPTIONS };
export type Unit = typeof UNIT_OPTIONS[number];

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
    { from: "Length (3M)", to: "Mtr", factor: 3 },
    { from: "Mtr", to: "Length (3M)", factor: 0.333333 },
    { from: "Length (6M)", to: "Mtr", factor: 6 },
    { from: "Mtr", to: "Length (6M)", factor: 0.166667 },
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

export const getConversionRule = (from: string, to: string) =>
    CONVERSION_RULES.find(rule => rule.from === from && rule.to === to);

export const conversionLabel = (from: Unit, to: Unit) => `${from} -> ${to}`;

export type ConversionResolution = {
    conversionUnit: Unit | null;
    conversionFactor: string | null;
    conversion: Record<string, string>;
};

export type ConversionOption = {
    to: Unit;
    factor: number | null;
    factorMode: "fixed" | "width" | "formula" | "manual";
};

const SHEET_STANDARD_LENGTH_MTR = 2.5;

const parseLeadingNumber = (raw: string | undefined): number | undefined => {
    if (!raw) return undefined;
    const match = raw.trim().match(/^(\d+(?:\.\d+)?)/);
    if (!match) return undefined;
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

const parseWidthMillimetres = (specifications: Record<string, string>) => {
    const width = specifications.width?.trim().match(/^(\d+(?:\.\d+)?)\s*mm$/i);
    if (!width) return undefined;
    const parsed = Number(width[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
};

type Token =
    | { type: "number"; value: number }
    | { type: "ident"; value: string }
    | { type: "op"; value: "+" | "-" | "*" | "/" }
    | { type: "lparen" }
    | { type: "rparen" };

const tokenizeFormula = (expr: string): Token[] | null => {
    const tokens: Token[] = [];
    let i = 0;
    while (i < expr.length) {
        const ch = expr[i];
        if (/\s/.test(ch)) {
            i += 1;
            continue;
        }
        if (ch === "(") {
            tokens.push({ type: "lparen" });
            i += 1;
            continue;
        }
        if (ch === ")") {
            tokens.push({ type: "rparen" });
            i += 1;
            continue;
        }
        if (ch === "+" || ch === "-" || ch === "*" || ch === "/") {
            tokens.push({ type: "op", value: ch });
            i += 1;
            continue;
        }
        if (/\d/.test(ch) || (ch === "." && /\d/.test(expr[i + 1] || ""))) {
            const match = expr.slice(i).match(/^\d+(?:\.\d+)?|\.\d+/);
            if (!match) return null;
            const num = Number(match[0]);
            if (!Number.isFinite(num)) return null;
            tokens.push({ type: "number", value: num });
            i += match[0].length;
            continue;
        }
        if (/[A-Za-z_]/.test(ch)) {
            const match = expr.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
            if (!match) return null;
            tokens.push({ type: "ident", value: match[0] });
            i += match[0].length;
            continue;
        }
        return null;
    }
    return tokens.length ? tokens : null;
};

const evaluateTokens = (tokens: Token[], resolveIdent: (name: string) => number | undefined): number | null => {
    let pos = 0;

    const parseExpression = (): number | null => {
        let left = parseTerm();
        if (left === null) return null;
        while (pos < tokens.length) {
            const tok = tokens[pos];
            if (tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
                pos += 1;
                const right = parseTerm();
                if (right === null) return null;
                left = tok.value === "+" ? left + right : left - right;
            } else {
                break;
            }
        }
        return left;
    };

    const parseTerm = (): number | null => {
        let left = parseFactor();
        if (left === null) return null;
        while (pos < tokens.length) {
            const tok = tokens[pos];
            if (tok.type === "op" && (tok.value === "*" || tok.value === "/")) {
                pos += 1;
                const right = parseFactor();
                if (right === null) return null;
                if (tok.value === "/") {
                    if (right === 0) return null;
                    left = left / right;
                } else {
                    left = left * right;
                }
            } else {
                break;
            }
        }
        return left;
    };

    const parseFactor = (): number | null => {
        const tok = tokens[pos];
        if (!tok) return null;
        if (tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
            pos += 1;
            const inner = parseFactor();
            if (inner === null) return null;
            return tok.value === "-" ? -inner : inner;
        }
        if (tok.type === "number") {
            pos += 1;
            return tok.value;
        }
        if (tok.type === "ident") {
            pos += 1;
            const resolved = resolveIdent(tok.value);
            return resolved === undefined ? null : resolved;
        }
        if (tok.type === "lparen") {
            pos += 1;
            const inner = parseExpression();
            if (inner === null) return null;
            if (tokens[pos]?.type !== "rparen") return null;
            pos += 1;
            return inner;
        }
        return null;
    };

    const value = parseExpression();
    if (value === null || pos !== tokens.length || !Number.isFinite(value)) return null;
    return value;
};

/** Validates formula syntax using a dummy positive value for all spec variables (no eval). */
export const isValidConversionFormulaSyntax = (expr: string): boolean => {
    const trimmed = expr.trim();
    if (!trimmed || trimmed.length > 160) return false;
    const tokens = tokenizeFormula(trimmed);
    if (!tokens) return false;
    const result = evaluateTokens(tokens, () => 100);
    return result !== null && Number.isFinite(result);
};

/** Evaluates a safe arithmetic conversion formula against item specifications (no eval). */
export const evaluateConversionFormula = (expr: string, specifications: Record<string, string>): number | null => {
    const tokens = tokenizeFormula(expr.trim());
    if (!tokens) return null;
    const result = evaluateTokens(tokens, name => parseLeadingNumber(specifications[name]));
    if (result === null || !Number.isFinite(result) || result <= 0) return null;
    return Number(result.toFixed(6));
};

export const getConversionOptions = (
    from: string,
    specifications: Record<string, string>,
    allowedPairs?: CatalogConversionPair[],
): ConversionOption[] => {
    const width = (from === "RMtr" || from === "Sq. Mtr." || from === "Pcs") ? parseWidthMillimetres(specifications) : undefined;
    const matchingPairs = allowedPairs?.filter(pair => pair.from === from);

    const resolvePairOption = (pair: CatalogConversionPair): ConversionOption => {
        // 1. Per-template fixed factor overrides any global rule
        if (pair.factor !== undefined && Number.isFinite(pair.factor) && pair.factor > 0) {
            return { to: pair.to as Unit, factor: Number(pair.factor.toFixed(6)), factorMode: "fixed" };
        }
        // 2. Per-template spec formula
        if (pair.formula?.trim()) {
            const evaluated = evaluateConversionFormula(pair.formula, specifications);
            return { to: pair.to as Unit, factor: evaluated, factorMode: "formula" };
        }
        // 3. Fallback to global rules & legacy width formulas
        const globalRule = getConversionRule(pair.from, pair.to);
        if (globalRule && globalRule.factor !== null) {
            return { to: pair.to as Unit, factor: globalRule.factor, factorMode: "fixed" };
        }
        if (width !== undefined) {
            if (from === "Pcs" && pair.to === "Sq. Mtr.") {
                return {
                    to: pair.to as Unit,
                    factor: Number((SHEET_STANDARD_LENGTH_MTR * (width / 1000)).toFixed(6)),
                    factorMode: "width",
                };
            }
            if (from === "Sq. Mtr." && pair.to === "Pcs") {
                return {
                    to: pair.to as Unit,
                    factor: Number((1 / (SHEET_STANDARD_LENGTH_MTR * (width / 1000))).toFixed(6)),
                    factorMode: "width",
                };
            }
            if ((from === "RMtr" && pair.to === "Sq. Mtr.") || (from === "Sq. Mtr." && pair.to === "RMtr")) {
                return {
                    to: pair.to as Unit,
                    factor: from === "RMtr" ? width / 1000 : 1000 / width,
                    factorMode: "width",
                };
            }
        }
        return { to: pair.to as Unit, factor: null, factorMode: "manual" };
    };

    if (matchingPairs !== undefined) {
        return matchingPairs.map(resolvePairOption);
    }

    return CONVERSION_RULES
        .filter(rule => rule.from === from)
        .map(rule => resolvePairOption({ from: rule.from, to: rule.to }));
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
    allowedPairs?: CatalogConversionPair[],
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
    } else if (option.factorMode === "formula" && resolvedFactor === null) {
        throw new Error("Required specification values for this conversion formula are missing or invalid");
    }

    return {
        conversionUnit: to as Unit,
        conversionFactor: String(resolvedFactor),
        conversion: { value: conversionLabel(from as Unit, to as Unit) },
    };
};
