import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { SandboxConfig } from "@/config/sandbox.config";
import type { SandboxLogger } from "../../audit/sandbox-api-log.store";
import { SandboxAuthError, SandboxBusinessError } from "../../errors/sandbox.errors";
import { SandboxClient } from "../../client/sandbox.client";
import { SANDBOX_CONFIG } from "../../sandbox.constants";

interface IrpAuthenticateResponse {
    code?: number;
    data?: {
        Status?: number;
        access_token?: string;
        expiry?: number;
        ErrorDetails?: Array<{ ErrorCode?: string; ErrorMessage?: string }> | null;
    };
    transaction_id?: string;
}

interface CachedIrpToken {
    token: string;
    expiresAt: number;
}

const TOKEN_SAFETY_WINDOW_MS = 60_000;
const FALLBACK_TOKEN_TTL_MS = 5 * 60 * 60 * 1000;

/**
 * Owns the IRP (e-Invoice portal) session token. It is separate from the
 * Sandbox platform JWT: the platform JWT authorises the call to Sandbox, while
 * the IRP token authorises e-invoice and e-way-bill operations.
 */
@Injectable()
export class EInvoiceAuthService {
    private cached: CachedIrpToken | null = null;
    private inFlight: Promise<CachedIrpToken> | null = null;

    constructor(
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger,
        @Inject(SANDBOX_CONFIG) private readonly config: SandboxConfig,
        private readonly client: SandboxClient
    ) {}

    isConfigured(): boolean {
        return Boolean(this.config.enabled && this.config.einvoice.enabled && this.config.einvoice.credentials);
    }

    tokenExpiry(): number | null {
        return this.cached?.expiresAt ?? null;
    }

    invalidate(): void {
        this.cached = null;
    }

    async getAccessToken(force = false): Promise<string> {
        const credentials = this.config.einvoice.credentials;

        if (!this.isConfigured() || !credentials) {
            throw new SandboxAuthError("Sandbox e-Invoice credentials are not configured");
        }

        const now = Date.now();

        if (!force && this.cached && this.cached.expiresAt - TOKEN_SAFETY_WINDOW_MS > now) {
            return this.cached.token;
        }

        if (!this.inFlight) {
            this.inFlight = this.authenticate(credentials.gstin, credentials.username, credentials.password).finally(() => {
                this.inFlight = null;
            });
        }

        const token = await this.inFlight;

        return token.token;
    }

    private async authenticate(gstin: string, username: string, password: string): Promise<CachedIrpToken> {
        const startedAt = Date.now();
        const response = await this.client.request<IrpAuthenticateResponse>({
            operation: "einvoice.authenticate",
            path: "/gst/compliance/e-invoice/tax-payer/authenticate",
            query: { force: "true" },
            body: { gstin, username, password },
            auth: "sandbox",
        });

        const data = response.data.data;
        const error = data?.ErrorDetails?.[0];

        if (!data || data.Status !== 1 || !data.access_token) {
            const providerCode = error?.ErrorCode ?? null;
            const nicMessage = error?.ErrorMessage ?? "e-Invoice authentication failed";
            const hint =
                providerCode === "1017"
                    ? "Check SANDBOX_EINVOICE_USERNAME (the e-Invoice portal API username) and that it belongs to the configured GSTIN/environment."
                    : providerCode === "1019"
                      ? "Check SANDBOX_EINVOICE_PASSWORD."
                      : providerCode === "1015"
                        ? "Check that SANDBOX_EINVOICE_GSTIN matches the e-Invoice API user."
                        : null;
            const message = `${nicMessage}${providerCode ? ` (NIC ${providerCode})` : ""}${hint ? ` — ${hint}` : ""}`;

            throw new SandboxBusinessError(message, {
                transactionId: response.transactionId,
                providerCode,
                details: { providerCode, operation: "einvoice.authenticate" },
            });
        }

        const expiresAt = typeof data.expiry === "number" && data.expiry > Date.now() ? data.expiry : Date.now() + FALLBACK_TOKEN_TTL_MS;

        this.logger.info("e-Invoice IRP authentication completed", {
            durationMs: Date.now() - startedAt,
            gstin,
            transactionId: response.transactionId,
            expiresAt: new Date(expiresAt).toISOString(),
        });

        this.cached = { token: data.access_token, expiresAt };

        return this.cached;
    }
}
