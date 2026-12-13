import { parseSandboxEnv } from "./sandbox.config";

const baseEnv = {
    SANDBOX_ENABLED: "false",
};

const enabledEnv = {
    SANDBOX_ENABLED: "true",
    SANDBOX_API_KEY: "key_live_test",
    SANDBOX_API_SECRET: "secret_live_test",
};

const einvoiceEnv = {
    ...enabledEnv,
    SANDBOX_EINVOICE_ENABLED: "true",
    SANDBOX_EINVOICE_GSTIN: "29AAACQ3770E1Z0",
    SANDBOX_EINVOICE_USERNAME: "api-user",
    SANDBOX_EINVOICE_PASSWORD: "api-password",
    SANDBOX_EINVOICE_SELLER_LEGAL_NAME: "Acme Industries Private Limited",
    SANDBOX_EINVOICE_SELLER_TRADE_NAME: "Acme",
    SANDBOX_EINVOICE_SELLER_ADDRESS1: "5th block",
    SANDBOX_EINVOICE_SELLER_LOCATION: "Bengaluru",
    SANDBOX_EINVOICE_SELLER_PIN: "560091",
};

describe("parseSandboxEnv", () => {
    it("is inert when disabled", () => {
        const config = parseSandboxEnv(baseEnv);

        expect(config.enabled).toBe(false);
        expect(config.baseUrl).toBe("https://test-api.sandbox.co.in");
        expect(config.apiKey).toBeNull();
        expect(config.einvoice.enabled).toBe(false);
    });

    it("selects the production base URL", () => {
        const config = parseSandboxEnv({ ...enabledEnv, SANDBOX_ENABLED: "true", SANDBOX_ENVIRONMENT: "production" });

        expect(config.baseUrl).toBe("https://api.sandbox.co.in");
    });

    it("requires the API key and secret when enabled", () => {
        expect(() => parseSandboxEnv({ SANDBOX_ENABLED: "true" })).toThrow(/SANDBOX_API_KEY/);
    });

    it("builds the e-invoice seller profile", () => {
        const config = parseSandboxEnv(einvoiceEnv);

        expect(config.einvoice.enabled).toBe(true);
        expect(config.einvoice.seller).toEqual({
            gstin: "29AAACQ3770E1Z0",
            legalName: "Acme Industries Private Limited",
            tradeName: "Acme",
            address1: "5th block",
            address2: null,
            location: "Bengaluru",
            pin: "560091",
            stateCode: "29",
        });
        expect(config.einvoice.credentials).toEqual({
            gstin: "29AAACQ3770E1Z0",
            username: "api-user",
            password: "api-password",
        });
    });

    it("requires e-invoice credentials when e-invoicing is enabled", () => {
        expect(() => parseSandboxEnv({ ...enabledEnv, SANDBOX_EINVOICE_ENABLED: "true" })).toThrow(/SANDBOX_EINVOICE_GSTIN/);
    });

    it("rejects a state code that does not match the GSTIN", () => {
        expect(() => parseSandboxEnv({ ...einvoiceEnv, SANDBOX_EINVOICE_SELLER_STATE_CODE: "27" })).toThrow(/state code/);
    });
});
