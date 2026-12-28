import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { SandboxConfig } from "@/config/sandbox.config";
import { SandboxApiLogStore, type SandboxLogger } from "../audit/sandbox-api-log.store";
import {
    SandboxAuthError,
    SandboxForbiddenError,
    SandboxNotFoundError,
    SandboxProtocolError,
    SandboxRateLimited,
    SandboxServerError,
    SandboxTimeout,
    SandboxUnreachable,
    SandboxValidationError,
    isSandboxError,
} from "../errors/sandbox.errors";
import { SANDBOX_CONFIG, SANDBOX_MAX_RESPONSE_BYTES, SANDBOX_RATE_LIMITER, SANDBOX_REQUESTER } from "../sandbox.constants";
import type { RateLimiter } from "../../shared/rate-limiter";
import type { SandboxRequester } from "../transport/sandbox-http.transport";
import { SandboxAuthService } from "./sandbox-auth.service";

export type SandboxQueryValue = string | number | boolean | null | undefined;

export interface SandboxRequestOptions {
    operation: string;
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    path: string;
    query?: Record<string, SandboxQueryValue>;
    body?: unknown;
    headers?: Record<string, string>;
    /** "sandbox" injects the platform JWT; "none" uses the caller's token. */
    auth?: "sandbox" | "none";
    /** Explicit token for IRP calls (or to override the platform token). */
    authorization?: string;
    /** Skip audit persistence for high-frequency auth/status probes. */
    audit?: boolean;
    maxResponseBytes?: number;
}

export interface SandboxResponse<T> {
    data: T;
    transactionId: string | null;
    statusCode: number;
}

@Injectable()
export class SandboxClient {
    constructor(
        @Inject(SANDBOX_CONFIG) private readonly config: SandboxConfig,
        @Inject(SANDBOX_REQUESTER) private readonly requester: SandboxRequester,
        @Inject(SANDBOX_RATE_LIMITER) private readonly limiter: RateLimiter,
        private readonly authService: SandboxAuthService,
        private readonly logStore: SandboxApiLogStore,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger
    ) {}

    /**
     * Sends one Sandbox request with rate limiting, a single 401 refresh, typed
     * error mapping and bounded retries for transient failures.
     */
    async request<T>(options: SandboxRequestOptions): Promise<SandboxResponse<T>> {
        if (!this.config.enabled) {
            throw new SandboxAuthError("Sandbox integration is disabled (SANDBOX_ENABLED=false)");
        }

        const method = options.method ?? "POST";
        const url = this.buildUrl(options.path, options.query);
        const audit = options.audit ?? true;
        const startedAt = Date.now();
        let attempt = 0;
        let refreshed = false;
        let lastError: unknown;

        while (attempt <= this.config.maxRetries) {
            let authorization: string | undefined;

            try {
                authorization = options.authorization;

                if (!authorization && (options.auth ?? "sandbox") === "sandbox") {
                    authorization = await this.authService.getAccessToken();
                }

                const response = await this.limiter.schedule(() =>
                    this.requester({
                        url,
                        method,
                        headers: {
                            Accept: "application/json",
                            ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
                            "x-api-key": this.config.apiKey ?? "",
                            "x-api-version": this.config.apiVersion,
                            ...(authorization ? { authorization } : {}),
                            ...options.headers,
                        },
                        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
                        connectTimeoutMs: this.config.connectTimeoutMs,
                        readTimeoutMs: this.config.httpTimeoutMs,
                        maxResponseBytes: options.maxResponseBytes ?? SANDBOX_MAX_RESPONSE_BYTES,
                    })
                );

                const transactionId = this.transactionId(response.body);

                if (response.statusCode === 401 && !refreshed && (options.auth ?? "sandbox") === "sandbox") {
                    this.authService.invalidate();
                    refreshed = true;
                    attempt += 1;
                    continue;
                }

                if (response.statusCode < 200 || response.statusCode >= 300) {
                    throw this.mapHttpError(response.statusCode, response.body, transactionId);
                }

                let data: T;

                try {
                    data = response.body.trim().length > 0 ? (JSON.parse(response.body) as T) : ({} as T);
                } catch (error) {
                    throw new SandboxProtocolError("Sandbox returned invalid JSON", {
                        cause: error,
                        statusCode: response.statusCode,
                        transactionId,
                    });
                }

                this.logger.info("Sandbox request completed", {
                    operation: options.operation,
                    method,
                    statusCode: response.statusCode,
                    durationMs: Date.now() - startedAt,
                    transactionId,
                });

                if (audit) {
                    await this.logStore.record({
                        environment: this.config.environment,
                        operation: options.operation,
                        endpoint: options.path,
                        method,
                        status: "success",
                        httpStatus: response.statusCode,
                        latencyMs: Date.now() - startedAt,
                        providerTransactionId: transactionId,
                    });
                }

                return { data, transactionId, statusCode: response.statusCode };
            } catch (error) {
                lastError = error;
                const normalised = this.normaliseError(error);
                const retryable = normalised.retryable && attempt < this.config.maxRetries;

                if (retryable) {
                    const delay = this.config.retryBaseDelayMs * 2 ** attempt;
                    attempt += 1;

                    this.logger.warn("Sandbox request failed; retrying", {
                        operation: options.operation,
                        attempt,
                        delayMs: delay,
                        code: normalised.code,
                    });

                    await new Promise(resolve => setTimeout(resolve, delay));
                    continue;
                }

                this.logger.error("Sandbox request failed", {
                    operation: options.operation,
                    method,
                    durationMs: Date.now() - startedAt,
                    code: normalised.code,
                    statusCode: normalised.statusCode,
                    transactionId: normalised.transactionId,
                    error: normalised.message,
                });

                if (audit) {
                    await this.logStore.record({
                        environment: this.config.environment,
                        operation: options.operation,
                        endpoint: options.path,
                        method,
                        status: "failed",
                        httpStatus: normalised.statusCode ?? null,
                        latencyMs: Date.now() - startedAt,
                        providerTransactionId: normalised.transactionId,
                        errorCode: normalised.providerCode ?? normalised.code,
                        errorMessage: normalised.message,
                    });
                }

                throw normalised;
            }
        }

        throw this.normaliseError(lastError);
    }

    private buildUrl(path: string, query?: Record<string, SandboxQueryValue>): URL {
        const url = new URL(`${this.config.baseUrl}${path.startsWith("/") ? path : `/${path}`}`);

        for (const [key, value] of Object.entries(query ?? {})) {
            if (value !== undefined && value !== null) {
                url.searchParams.set(key, String(value));
            }
        }

        return url;
    }

    private transactionId(body: string): string | null {
        try {
            const parsed = JSON.parse(body) as { transaction_id?: unknown };

            return typeof parsed.transaction_id === "string" ? parsed.transaction_id : null;
        } catch {
            return null;
        }
    }

    private mapHttpError(statusCode: number, body: string, transactionId: string | null): Error {
        const providerCode = this.providerErrorCode(body);
        const message = this.providerErrorMessage(body) ?? `Sandbox returned HTTP ${statusCode}`;

        if (statusCode === 400 || statusCode === 422) {
            return new SandboxValidationError(message, { statusCode, transactionId, providerCode });
        }

        if (statusCode === 401) {
            return new SandboxAuthError(message, { statusCode, transactionId, providerCode });
        }

        if (statusCode === 403) {
            return new SandboxForbiddenError(message, { statusCode, transactionId, providerCode });
        }

        if (statusCode === 404) {
            return new SandboxNotFoundError(message, { statusCode, transactionId, providerCode });
        }

        if (statusCode === 429) {
            return new SandboxRateLimited(message, { statusCode, transactionId, providerCode });
        }

        if (statusCode >= 500) {
            return new SandboxServerError(message, { statusCode, transactionId, providerCode });
        }

        return new SandboxProtocolError(message, { statusCode, transactionId, providerCode });
    }

    private providerErrorCode(body: string): string | null {
        try {
            const parsed = JSON.parse(body) as { error?: { error_cd?: string }; data?: { ErrorDetails?: Array<{ ErrorCode?: string }> } };

            return parsed.error?.error_cd ?? parsed.data?.ErrorDetails?.[0]?.ErrorCode ?? null;
        } catch {
            return null;
        }
    }

    private providerErrorMessage(body: string): string | null {
        try {
            const parsed = JSON.parse(body) as {
                message?: string;
                error?: { message?: string };
                data?: { ErrorDetails?: Array<{ ErrorMessage?: string }>; error?: { message?: string } };
            };

            return parsed.data?.ErrorDetails?.[0]?.ErrorMessage ?? parsed.data?.error?.message ?? parsed.error?.message ?? parsed.message ?? null;
        } catch {
            return null;
        }
    }

    private normaliseError(error: unknown): import("../errors/sandbox.errors").SandboxError {
        if (isSandboxError(error)) {
            return error;
        }

        if (error instanceof Error) {
            if (error.name === "AbortError" || /timed? ?out/i.test(error.message)) {
                return new SandboxTimeout("Sandbox request timed out", { cause: error });
            }

            return new SandboxUnreachable("Sandbox request failed", { cause: error });
        }

        return new SandboxUnreachable("Sandbox request failed");
    }
}
