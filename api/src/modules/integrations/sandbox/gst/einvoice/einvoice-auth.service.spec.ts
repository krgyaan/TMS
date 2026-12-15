import { parseSandboxEnv } from "@/config/sandbox.config";
import type { SandboxClient } from "../../client/sandbox.client";
import { SandboxBusinessError } from "../../errors/sandbox.errors";
import { EInvoiceAuthService } from "./einvoice-auth.service";

const config = parseSandboxEnv({
    SANDBOX_ENABLED: "true",
    SANDBOX_TEST_API_KEY: "key_test_example",
    SANDBOX_TEST_API_SECRET: "secret_test_example",
    SANDBOX_EINVOICE_ENABLED: "true",
    SANDBOX_EINVOICE_GSTIN: "29AAACQ3770E1Z0",
    SANDBOX_EINVOICE_USERNAME: "api-user",
    SANDBOX_EINVOICE_PASSWORD: "api-password",
    SANDBOX_EINVOICE_SELLER_LEGAL_NAME: "Acme Private Limited",
    SANDBOX_EINVOICE_SELLER_ADDRESS1: "5th block",
    SANDBOX_EINVOICE_SELLER_LOCATION: "Bengaluru",
    SANDBOX_EINVOICE_SELLER_PIN: "560091",
});

function buildService(responseData: Record<string, unknown>) {
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const client = {
        request: jest.fn().mockResolvedValue({
            data: { data: responseData },
            transactionId: "tx-auth-1",
        }),
    };
    const service = new EInvoiceAuthService(logger, config, client as unknown as SandboxClient);

    return { service, client };
}

async function captureAuthError(responseData: Record<string, unknown>): Promise<SandboxBusinessError> {
    const { service } = buildService(responseData);
    const error = await service.getAccessToken().catch((err: unknown) => err);

    expect(error).toBeInstanceOf(SandboxBusinessError);

    return error as SandboxBusinessError;
}

describe("EInvoiceAuthService", () => {
    it("adds NIC code and a username hint for 1017", async () => {
        const error = await captureAuthError({
            Status: 0,
            ErrorDetails: [{ ErrorCode: "1017", ErrorMessage: "Incorrect user id/User does not exists" }],
        });

        expect(error.providerCode).toBe("1017");
        expect(error.message).toContain("NIC 1017");
        expect(error.message).toContain("SANDBOX_EINVOICE_USERNAME");
    });

    it("adds a password hint for 1019", async () => {
        const error = await captureAuthError({
            Status: 0,
            ErrorDetails: [{ ErrorCode: "1019", ErrorMessage: "Incorrect Password" }],
        });

        expect(error.message).toContain("SANDBOX_EINVOICE_PASSWORD");
    });

    it("adds a GSTIN hint for 1015", async () => {
        const error = await captureAuthError({
            Status: 0,
            ErrorDetails: [{ ErrorCode: "1015", ErrorMessage: "Invalid GSTIN for this user" }],
        });

        expect(error.message).toContain("SANDBOX_EINVOICE_GSTIN");
    });
});
