import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { SandboxConfig } from "@/config/sandbox.config";
import { SandboxAuthError, SandboxForbiddenError, SandboxProtocolError, SandboxRateLimited, SandboxServerError, SandboxUnreachable } from "../errors/sandbox.errors";
import { SANDBOX_CONFIG, SANDBOX_MAX_RESPONSE_BYTES, SANDBOX_RATE_LIMITER, SANDBOX_REQUESTER } from "../sandbox.constants";
import type { SandboxLogger } from "../audit/sandbox-api-log.store";
import type { RateLimiter } from "../../shared/rate-limiter";
import type { SandboxRequester } from "../transport/sandbox-http.transport";

interface AuthenticateResponse {
    code?: number;
    data?: { access_token?: string };
    transaction_id?: string;
}

interface CachedToken {
    token: string;
    expiresAt: number;
}

const TOKEN_SAFETY_WINDOW_MS = 60_000;
const FALLBACK_TOKEN_TTL_MS = 23 * 60 * 60 * 1000;

function jwtExpiry(token: string): number | null {
    const parts = token.split(".");

    if (parts.length !== 3) {
        return null;
    }

    try {
        const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: number };

        return typeof payload.exp === "number" ? payload.exp * 1000 : null;
    } catch {
        return null;
    }
}

/**
 * Owns the Sandbox platform JWT. One refresh is shared by every concurrent
 * caller so a burst of requests cannot stampede /authenticate.
 */
@Injectable()
export class SandboxAuthService {
    private cached: CachedToken | null = null;
    private inFlight: Promise<CachedToken> | null = null;

    constructor(
        @Inject(SANDBOX_CONFIG) private readonly config: SandboxConfig,
        @Inject(SANDBOX_REQUESTER) private readonly requester: SandboxRequester,
        @Inject(SANDBOX_RATE_LIMITER) private readonly limiter: RateLimiter,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger
    ) {}

    isConfigured(): boolean {
        return Boolean(this.config.enabled && this.config.apiKey && this.config.apiSecret);
    }

    tokenExpiry(): number | null {
        return this.cached?.expiresAt ?? null;
    }

    invalidate(): void {
        this.cached = null;
    }

    async getAccessToken(force = false): Promise<string> {
        if (!this.config.enabled || !this.config.apiKey || !this.config.apiSecret) {
            throw new SandboxAuthError("Sandbox credentials are not configured");
        }

        const now = Date.now();

        if (!force && this.cached && this.cached.expiresAt - TOKEN_SAFETY_WINDOW_MS > now) {
            return this.cached.token;
        }

        if (!this.inFlight) {
            this.inFlight = this.authenticate().finally(() => {
                this.inFlight = null;
            });
        }

        const token = await this.inFlight;

        return token.token;
    }

    private async authenticate(): Promise<CachedToken> {
        const startedAt = Date.now();
        const url = new URL(`${this.config.baseUrl}/authenticate`);

        const response = await this.limiter.schedule(() =>
            this.requester({
                url,
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json",
                    "x-api-key": this.config.apiKey!,
                    "x-api-secret": this.config.apiSecret!,
                    "x-api-version": this.config.apiVersion,
                },
                body: JSON.stringify({}),
                connectTimeoutMs: this.config.connectTimeoutMs,
                readTimeoutMs: this.config.httpTimeoutMs,
                maxResponseBytes: SANDBOX_MAX_RESPONSE_BYTES,
            })
        );

        if (response.statusCode === 401) {
            throw new SandboxAuthError("Sandbox rejected the API key/secret (HTTP 401)", { statusCode: 401 });
        }

        if (response.statusCode === 403) {
            throw new SandboxForbiddenError("Sandbox access is forbidden. Check permissions, credits or quota (HTTP 403)", { statusCode: 403 });
        }

        if (response.statusCode === 429) {
            throw new SandboxRateLimited("Sandbox rate-limited the authentication request (HTTP 429)", { statusCode: 429 });
        }

        if (response.statusCode >= 500) {
            throw new SandboxServerError(`Sandbox authentication failed (HTTP ${response.statusCode})`, { statusCode: response.statusCode });
        }

        if (response.statusCode < 200 || response.statusCode >= 300) {
            throw new SandboxProtocolError(`Sandbox authentication returned HTTP ${response.statusCode}`, { statusCode: response.statusCode });
        }

        let parsed: AuthenticateResponse;

        try {
            parsed = JSON.parse(response.body) as AuthenticateResponse;
        } catch (error) {
            throw new SandboxProtocolError("Sandbox authentication returned invalid JSON", { cause: error });
        }

        const token = parsed.data?.access_token;

        if (!token) {
            throw new SandboxAuthError("Sandbox authentication did not return an access token", {
                transactionId: parsed.transaction_id ?? null,
            });
        }

        const expiresAt = jwtExpiry(token) ?? Date.now() + FALLBACK_TOKEN_TTL_MS;

        this.logger.info("Sandbox authentication completed", {
            durationMs: Date.now() - startedAt,
            transactionId: parsed.transaction_id,
            expiresAt: new Date(expiresAt).toISOString(),
        });

        this.cached = { token, expiresAt };

        return this.cached;
    }
}

export const isSandboxUnreachable = (error: unknown): error is SandboxUnreachable => error instanceof SandboxUnreachable;
