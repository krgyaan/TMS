import { createHmac } from "node:crypto";
import { parseSandboxWebhookBody } from "./sandbox-webhook.handler";
import { verifySandboxWebhookSignature } from "./sandbox-webhook.signature";

const secret = "test-webhook-secret";

const sign = (payload: string): string => createHmac("sha256", secret).update(payload).digest("base64");

describe("verifySandboxWebhookSignature", () => {
    it("accepts a signature over the raw body", () => {
        const raw = JSON.stringify({ event: "tds.206-ab.done", transaction_id: "tx-1" });

        expect(verifySandboxWebhookSignature(raw, JSON.parse(raw), sign(raw), secret)).toBe(true);
    });

    it("accepts a signature over canonical parsed JSON", () => {
        const canonical = JSON.stringify({ event: "tds.206-ab.done", transaction_id: "tx-1" });
        const raw = `{\n  "event": "tds.206-ab.done",\n  "transaction_id": "tx-1"\n}`;

        expect(verifySandboxWebhookSignature(raw, JSON.parse(raw), sign(canonical), secret)).toBe(true);
    });

    it("rejects a wrong, missing or malformed signature", () => {
        const raw = JSON.stringify({ event: "x" });

        expect(verifySandboxWebhookSignature(raw, JSON.parse(raw), sign("other"), secret)).toBe(false);
        expect(verifySandboxWebhookSignature(raw, JSON.parse(raw), null, secret)).toBe(false);
        expect(verifySandboxWebhookSignature(raw, JSON.parse(raw), "not-base64!", secret)).toBe(false);
        expect(verifySandboxWebhookSignature(raw, JSON.parse(raw), sign(raw), "")).toBe(false);
    });
});

describe("parseSandboxWebhookBody", () => {
    it("extracts event and identifiers", () => {
        expect(
            parseSandboxWebhookBody({
                event: "tds.206-ab.done",
                transaction_id: "tx-1",
                data: { job_id: "job-9" },
            })
        ).toMatchObject({ event: "tds.206-ab.done", transactionId: "tx-1", providerJobId: "job-9" });
    });

    it("falls back to type and root-level job id", () => {
        expect(parseSandboxWebhookBody({ type: "gst.e-invoice.done", job_id: "job-1" })).toMatchObject({
            event: "gst.e-invoice.done",
            providerJobId: "job-1",
        });
    });

    it("uses a safe default when the event is absent", () => {
        expect(parseSandboxWebhookBody({}).event).toBe("unknown");
    });
});
