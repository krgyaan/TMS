import { createHmac, timingSafeEqual } from "node:crypto";

const expectedSignature = (payload: string, secret: string): Buffer => createHmac("sha256", secret).update(payload).digest();

/**
 * Sandbox sends a base64-encoded HMAC-SHA256 in x-sandbox-signature. Their
 * examples sign JSON.stringify(parsedBody), while an HMAC proxy may sign the
 * exact raw bytes, so both are accepted.
 */
export function verifySandboxWebhookSignature(rawBody: string | null, parsedBody: unknown, signature: string | null | undefined, secret: string): boolean {
    if (!signature || signature.trim().length === 0 || secret.length === 0) {
        return false;
    }

    let provided: Buffer;

    try {
        provided = Buffer.from(signature.trim(), "base64");
    } catch {
        return false;
    }

    if (provided.length === 0) {
        return false;
    }

    const candidates = new Set<string>();

    if (rawBody) {
        candidates.add(rawBody);
    }

    try {
        candidates.add(JSON.stringify(parsedBody ?? {}));
    } catch {
        // Circular payloads cannot be canonicalised; raw-body verification may still pass.
    }

    for (const candidate of candidates) {
        const expected = expectedSignature(candidate, secret);

        if (expected.length === provided.length && timingSafeEqual(expected, provided)) {
            return true;
        }
    }

    return false;
}
