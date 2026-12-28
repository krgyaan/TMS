import {
    GST_STATE_NAMES,
    getGstStateCode,
    getGstStateNameByCode,
    getGstStateNameFromGstin,
    getPanFromGstin,
    isValidGstin,
    normalizeGstin,
} from "./gst.util";

describe("GST utility helpers", () => {
    it("normalizes GSTIN input", () => {
        expect(normalizeGstin(" 29abcde1234f1zw ")).toBe("29ABCDE1234F1ZW");
        expect(normalizeGstin(null)).toBe("");
    });

    it("extracts the state code from a valid GSTIN", () => {
        expect(getGstStateCode("29ABCDE1234F1ZW")).toBe("29");
        expect(getGstStateCode("25ABCDE1234F1Z4")).toBe("25");
        expect(getGstStateCode(" 29abcde1234f1zw ")).toBe("29");
    });

    it("rejects malformed GSTINs and invalid checksums", () => {
        expect(getGstStateCode("29ABCDE1234F1Z5")).toBeNull();
        expect(getGstStateCode("29ABCDE1234F1Z")).toBeNull();
        expect(getGstStateCode("00ABCDE1234F1ZW")).toBeNull();
        expect(getGstStateCode(undefined)).toBeNull();
        expect(getGstStateCode(null)).toBeNull();
    });

    it("validates GSTINs consistently through isValidGstin", () => {
        expect(isValidGstin("29ABCDE1234F1ZW")).toBe(true);
        expect(isValidGstin("29ABCDE1234F1Z5")).toBe(false);
        expect(isValidGstin("29ABCDE1234F1Z")).toBe(false);
    });

    it("looks up GST state names by code or GSTIN prefix", () => {
        expect(GST_STATE_NAMES["29"]).toBe("Karnataka");
        expect(getGstStateNameByCode("29")).toBe("Karnataka");
        expect(getGstStateNameByCode("97")).toBe("Other Territory");
        expect(getGstStateNameByCode("00")).toBeNull();
        expect(getGstStateNameFromGstin("29ABCDE1234F1ZW")).toBe("Karnataka");
        expect(getGstStateNameFromGstin("29SHORT")).toBe("Karnataka");
        expect(getGstStateNameFromGstin("")).toBeNull();
    });

    it("extracts PAN from valid-shaped GSTINs", () => {
        expect(getPanFromGstin("29ABCDE1234F1ZW")).toBe("ABCDE1234F");
        expect(getPanFromGstin(" 29abcde1234f1zw ")).toBe("ABCDE1234F");
        expect(getPanFromGstin("29ABC")).toBe("");
    });
});
