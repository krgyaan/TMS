import { CONVERSION_RULES, evaluateConversionFormula, getConversionOptions, getConversionRule, isValidConversionFormulaSyntax, resolveConversion } from "./conversion-rules";

describe("inventory item conversion rules", () => {
    it("allows only configured pairs", () => {
        expect(getConversionRule("Mtr", "Ft")?.factor).toBe(3.28084);
        expect(getConversionRule("Nos.", "Kg")).toBeUndefined();
        expect(CONVERSION_RULES.filter(rule => rule.from === "RMtr").map(rule => rule.to)).toEqual(["Sq. Mtr."]);
    });

    it.each([["Mtr", "Ft", "3.28084"], ["Ft", "Mtr", "0.3048"]])("uses fixed factors for %s to %s", (from, to, factor) => {
        expect(resolveConversion(from, to, "999", {}).conversionFactor).toBe(factor);
    });

    it("derives RMtr conversion from a parseable Width spec in millimetres", () => {
        expect(resolveConversion("RMtr", "Sq. Mtr.", "77", { width: "900 mm" }).conversionFactor).toBe("0.9");
        expect(resolveConversion("Sq. Mtr.", "RMtr", "77", { width: "1200 mm" }).conversionFactor).toBe(String(1000 / 1200));
    });

    it("returns valid targets and factor modes for the Settings form", () => {
        expect(getConversionOptions("Mtr", {})).toEqual([
            { to: "Kg", factor: null, factorMode: "manual" },
            { to: "Ft", factor: 3.28084, factorMode: "fixed" },
            { to: "Length (3M)", factor: 0.333333, factorMode: "fixed" },
            { to: "Length (6M)", factor: 0.166667, factorMode: "fixed" },
        ]);
        expect(getConversionOptions("RMtr", { width: "1000 mm" })).toEqual([
            { to: "Sq. Mtr.", factor: 1, factorMode: "width" },
        ]);
    });

    it("uses the submitted factor if Width is missing or malformed", () => {
        expect(resolveConversion("RMtr", "Sq. Mtr.", "1.25", {}).conversionFactor).toBe("1.25");
        expect(resolveConversion("RMtr", "Sq. Mtr.", "1.25", { width: "wide" }).conversionFactor).toBe("1.25");
        expect(resolveConversion("RMtr", "Sq. Mtr.", "1.0000000000", {}).conversionFactor).toBe("1");
    });

    it("requires a configurable factor for Electrolyte litre/container conversion", () => {
        expect(getConversionRule("Litre", "Container")?.factor).toBeNull();
        expect(resolveConversion("Litre", "Container", "20", {}).conversionFactor).toBe("20");
        expect(() => resolveConversion("Litre", "Container", null, {})).toThrow("A positive conversion factor with up to 6 decimals is required");
    });

    it.each(["0", "-1", "1.1234567", "1e-3"]) ("rejects invalid manual factor %s", factor => {
        expect(() => resolveConversion("Kg", "Mtr", factor, {})).toThrow();
    });

    it("rejects identical or unconfigured pairs and incomplete conversion data", () => {
        expect(() => resolveConversion("Mtr", "Mtr", null, {})).toThrow();
        expect(() => resolveConversion("Nos.", "Kg", "1", {})).toThrow();
        expect(() => resolveConversion("Kg", undefined, "1", {})).toThrow();
        expect(() => resolveConversion("Kg", "Mtr", null, {})).toThrow();
    });

    it("supports fixed Nos. -> Mtr (1.8) for Sleeve Insulation and width-based Pcs <-> Sq. Mtr. for Sheet", () => {
        expect(resolveConversion("Nos.", "Mtr", null, {}, [{ from: "Nos.", to: "Mtr" }])).toEqual({
            conversionUnit: "Mtr",
            conversionFactor: "1.8",
            conversion: { value: "Nos. -> Mtr" },
        });
        expect(resolveConversion("Pcs", "Sq. Mtr.", null, { width: "1000 mm" }, [{ from: "Pcs", to: "Sq. Mtr." }]).conversionFactor).toBe("2.5");
        expect(resolveConversion("Pcs", "Sq. Mtr.", null, { width: "900 mm" }, [{ from: "Pcs", to: "Sq. Mtr." }]).conversionFactor).toBe("2.25");
        expect(resolveConversion("Pcs", "Sq. Mtr.", null, { width: "1200 mm" }, [{ from: "Pcs", to: "Sq. Mtr." }]).conversionFactor).toBe("3");
        expect(resolveConversion("Sq. Mtr.", "Pcs", null, { width: "1000 mm" }, [{ from: "Sq. Mtr.", to: "Pcs" }]).conversionFactor).toBe("0.4");
    });

    it("supports per-template fixed factors, Length (3M/6M) -> Mtr, and safe spec-derived formulas", () => {
        // Per-template fixed factor overrides global Nos.->Mtr (1.8)
        expect(resolveConversion("Nos.", "Mtr", null, {}, [{ from: "Nos.", to: "Mtr", factor: 3 }]).conversionFactor).toBe("3");
        expect(resolveConversion("Length (3M)", "Mtr", null, {}, [{ from: "Length (3M)", to: "Mtr" }]).conversionFactor).toBe("3");
        expect(resolveConversion("Length (6M)", "Mtr", null, {}, [{ from: "Length (6M)", to: "Mtr" }]).conversionFactor).toBe("6");

        // Safe formula evaluation (no eval)
        expect(isValidConversionFormulaSyntax("2.5 * (width / 1000)")).toBe(true);
        expect(isValidConversionFormulaSyntax("process.exit(1)")).toBe(false);
        expect(evaluateConversionFormula("2.5 * (width / 1000)", { width: "900 mm" })).toBe(2.25);
        expect(evaluateConversionFormula("length / 1000", { length: "2500" })).toBe(2.5);

        const formulaPairs = [
            { from: "Pcs", to: "Sq. Mtr.", formula: "2.5 * (width / 1000)" },
            { from: "Nos.", to: "Mtr", formula: "length / 1000" },
        ];
        expect(getConversionOptions("Pcs", { width: "1200 mm" }, formulaPairs)).toEqual([
            { to: "Sq. Mtr.", factor: 3, factorMode: "formula" },
        ]);
        expect(resolveConversion("Nos.", "Mtr", "999", { length: "2500" }, formulaPairs).conversionFactor).toBe("2.5");
        expect(() => resolveConversion("Nos.", "Mtr", null, {}, formulaPairs)).toThrow(/Required specification values/);
    });
});
