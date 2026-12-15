import { parseSandboxEnv } from "./sandbox.config";

const baseEnv = {
    SANDBOX_ENABLED: "false",
};

const testEnv = {
    SANDBOX_ENABLED: "true",
    SANDBOX_ENVIRONMENT: "test",
    SANDBOX_TEST_API_KEY: "key_test_example",
    SANDBOX_TEST_API_SECRET: "secret_test_example",
};

const liveEnv = {
    SANDBOX_ENABLED: "true",
    SANDBOX_ENVIRONMENT: "production",
    SANDBOX_LIVE_API_KEY: "key_live_example",
    SANDBOX_LIVE_API_SECRET: "secret_live_example",
};

const einvoiceEnv = {
    ...testEnv,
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
        expect(config.webhook).toEqual({ enabled: false, secret: null });
        expect(config.einvoice.enabled).toBe(false);
    });

    it("selects the test credentials and base URL", () => {
        const config = parseSandboxEnv(testEnv);

        expect(config.environment).toBe("test");
        expect(config.baseUrl).toBe("https://test-api.sandbox.co.in");
        expect(config.apiKey).toBe("key_test_example");
        expect(config.apiSecret).toBe("secret_test_example");
    });

    it("selects the production credentials and base URL", () => {
        const config = parseSandboxEnv(liveEnv);

        expect(config.environment).toBe("production");
        expect(config.baseUrl).toBe("https://api.sandbox.co.in");
        expect(config.apiKey).toBe("key_live_example");
        expect(config.apiSecret).toBe("secret_live_example");
    });

    it("requires the pair selected by SANDBOX_ENVIRONMENT", () => {
        expect(() => parseSandboxEnv({ SANDBOX_ENABLED: "true" })).toThrow(/SANDBOX_TEST_API_KEY/);
        expect(() => parseSandboxEnv({ SANDBOX_ENABLED: "true", SANDBOX_ENVIRONMENT: "production" })).toThrow(/SANDBOX_LIVE_API_KEY/);
    });

    it("rejects credentials from the other environment", () => {
        expect(() =>
            parseSandboxEnv({
                SANDBOX_ENABLED: "true",
                SANDBOX_ENVIRONMENT: "production",
                SANDBOX_LIVE_API_KEY: "key_test_example",
                SANDBOX_LIVE_API_SECRET: "secret",
            })
        ).toThrow(/must start with "key_live"/);
    });

    it("loads the webhook secret for the selected environment", () => {
        const config = parseSandboxEnv({
            ...testEnv,
            SANDBOX_WEBHOOK_ENABLED: "true",
            SANDBOX_TEST_WEBHOOK_SECRET: "test-webhook-secret",
            SANDBOX_LIVE_WEBHOOK_SECRET: "live-webhook-secret",
        });

        expect(config.webhook).toEqual({ enabled: true, secret: "test-webhook-secret" });
    });

    it("requires a webhook secret when webhooks are enabled", () => {
        expect(() => parseSandboxEnv({ ...testEnv, SANDBOX_WEBHOOK_ENABLED: "true" })).toThrow(/SANDBOX_TEST_WEBHOOK_SECRET/);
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
        expect(() => parseSandboxEnv({ ...testEnv, SANDBOX_EINVOICE_ENABLED: "true" })).toThrow(/SANDBOX_EINVOICE_GSTIN/);
    });

    it("rejects a state code that does not match the GSTIN", () => {
        expect(() => parseSandboxEnv({ ...einvoiceEnv, SANDBOX_EINVOICE_SELLER_STATE_CODE: "27" })).toThrow(/state code/);
    });
});
