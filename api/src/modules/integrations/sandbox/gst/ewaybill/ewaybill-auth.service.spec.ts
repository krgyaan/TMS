import { parseSandboxEnv } from "@/config/sandbox.config";
import type { SandboxClient } from "../../client/sandbox.client";
import { SandboxBusinessError } from "../../errors/sandbox.errors";
import { EwayBillAuthService } from "./ewaybill-auth.service";

const config = parseSandboxEnv({
    SANDBOX_ENABLED: "true",
    SANDBOX_TEST_API_KEY: "key_test_example",
    SANDBOX_TEST_API_SECRET: "secret_test_example",
    SANDBOX_EWAYBILL_ENABLED: "true",
    SANDBOX_EWAYBILL_GSTIN: "29AAACQ3770E1ZF",
    SANDBOX_EWAYBILL_USERNAME: "eway-user",
    SANDBOX_EWAYBILL_PASSWORD: "eway-password",
    SANDBOX_EWAYBILL_SELLER_LEGAL_NAME: "Acme Private Limited",
    SANDBOX_EWAYBILL_SELLER_ADDRESS1: "5th block",
    SANDBOX_EWAYBILL_SELLER_LOCATION: "Bengaluru",
    SANDBOX_EWAYBILL_SELLER_PIN: "560091",
});

function buildService(responseData: Record<string, unknown>) {
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const client = {
        request: jest.fn().mockResolvedValue({
            data: { data: responseData },
            transactionId: "tx-eway-auth-1",
        }),
    };
    const service = new EwayBillAuthService(logger, config, client as unknown as SandboxClient);

    return { service, client };
}

describe("EwayBillAuthService", () => {
    it("caches the E-Way Bill portal token", async () => {
        const { service, client } = buildService({ Status: 1, access_token: "eway-token", expiry: Date.now() + 3_600_000 });

        await expect(service.getAccessToken()).resolves.toBe("eway-token");
        await expect(service.getAccessToken()).resolves.toBe("eway-token");
        expect(client.request).toHaveBeenCalledTimes(1);
    });

    it("adds portal credential hints on authentication failure", async () => {
        const { service } = buildService({
            Status: 0,
            ErrorDetails: [{ ErrorCode: "1019", ErrorMessage: "Incorrect Password" }],
        });

        const error = await service.getAccessToken().catch((err: unknown) => err);

        expect(error).toBeInstanceOf(SandboxBusinessError);
        expect((error as SandboxBusinessError).providerCode).toBe("1019");
        expect((error as SandboxBusinessError).message).toContain("SANDBOX_EWAYBILL_PASSWORD");
    });
});
