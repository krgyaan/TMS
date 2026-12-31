import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { SandboxConfig } from "@/config/sandbox.config";
import type { SandboxLogger } from "./audit/sandbox-api-log.store";
import { SandboxAuthService } from "./client/sandbox-auth.service";
import { EInvoiceAuthService } from "./gst/einvoice/einvoice-auth.service";
import { EwayBillAuthService } from "./gst/ewaybill/ewaybill-auth.service";
import { SandboxError, SandboxForbiddenError, SandboxRateLimited, SandboxTimeout, SandboxUnreachable } from "./errors/sandbox.errors";
import { SANDBOX_CONFIG } from "./sandbox.constants";

export const SANDBOX_STATUS_CACHE_TTL_MS = 60_000;

export type SandboxStatusState = "disabled" | "ok" | "degraded" | "down";

export interface SandboxStatusFailure {
    code: string;
    message: string;
    at: string;
}

export interface SandboxStatusConnection {
    enabled: boolean;
    environment: string;
    sandboxAuthOk: boolean;
    irpAuthOk: boolean | null;
    latencyMs: number | null;
    tokenExpiresAt: string | null;
    irpTokenExpiresAt: string | null;
    ewaybillAuthOk: boolean | null;
    ewaybillTokenExpiresAt: string | null;
}

export interface SandboxStatusSnapshot {
    status: SandboxStatusState;
    message: string;
    checkedAt: string;
    stale: boolean;
    connection: SandboxStatusConnection;
    lastSuccessAt: string | null;
    lastFailure: SandboxStatusFailure | null;
}

interface CachedStatus {
    snapshot: SandboxStatusSnapshot;
    expiresAt: number;
}

@Injectable()
export class SandboxStatusService {
    private cache: CachedStatus | null = null;
    private inFlight: Promise<void> | null = null;
    private lastSuccessAt: string | null = null;
    private lastFailure: SandboxStatusFailure | null = null;

    constructor(
        @Inject(SANDBOX_CONFIG) private readonly config: SandboxConfig,
        private readonly auth: SandboxAuthService,
        private readonly einvoiceAuth: EInvoiceAuthService,
        private readonly ewaybillAuth: EwayBillAuthService,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger
    ) {}

    async getStatus(): Promise<SandboxStatusSnapshot> {
        if (!this.config.enabled) {
            return this.disabledSnapshot();
        }

        const now = Date.now();

        if (this.cache && this.cache.expiresAt > now) {
            return this.cache.snapshot;
        }

        if (!this.inFlight) {
            this.inFlight = this.runCheck().finally(() => {
                this.inFlight = null;
            });
        }

        await this.inFlight;

        return this.cache ? this.cache.snapshot : this.disabledSnapshot();
    }

    private async runCheck(): Promise<void> {
        const startedAt = Date.now();
        const snapshot = await this.buildSnapshot(startedAt);

        this.cache = { snapshot, expiresAt: startedAt + SANDBOX_STATUS_CACHE_TTL_MS };
    }

    private async buildSnapshot(startedAt: number): Promise<SandboxStatusSnapshot> {
        const checkedAt = new Date().toISOString();
        const base = (): SandboxStatusSnapshot => ({
            status: "ok",
            message: "",
            checkedAt,
            stale: false,
            connection: {
                enabled: true,
                environment: this.config.environment,
                sandboxAuthOk: true,
                irpAuthOk: this.config.einvoice.enabled ? true : null,
                latencyMs: Date.now() - startedAt,
                tokenExpiresAt: this.auth.tokenExpiry() ? new Date(this.auth.tokenExpiry()!).toISOString() : null,
                irpTokenExpiresAt: this.einvoiceAuth.tokenExpiry() ? new Date(this.einvoiceAuth.tokenExpiry()!).toISOString() : null,
                ewaybillAuthOk: this.config.ewaybill.enabled ? true : null,
                ewaybillTokenExpiresAt: this.ewaybillAuth.tokenExpiry() ? new Date(this.ewaybillAuth.tokenExpiry()!).toISOString() : null,
            },
            lastSuccessAt: this.lastSuccessAt,
            lastFailure: null,
        });

        try {
            await this.auth.getAccessToken();

            if (this.config.einvoice.enabled) {
                await this.einvoiceAuth.getAccessToken();
            }

            if (this.config.ewaybill.enabled) {
                await this.ewaybillAuth.getAccessToken();
            }

            this.lastSuccessAt = checkedAt;
            this.lastFailure = null;

            const sessions = [this.config.einvoice.enabled ? "IRP" : null, this.config.ewaybill.enabled ? "e-Way Bill" : null].filter(Boolean);

            return {
                ...base(),
                message: sessions.length > 0 ? `Connected; Sandbox and ${sessions.join(" + ")} sessions are active.` : "Connected to Sandbox.",
            };
        } catch (error) {
            const mapped = this.mapError(error);
            const failure: SandboxStatusFailure = { code: mapped.code, message: mapped.message, at: checkedAt };

            this.lastFailure = failure;
            this.logger.warn("Sandbox status check failed", { code: mapped.code });

            return {
                status: mapped.status,
                message: mapped.message,
                checkedAt,
                stale: this.lastSuccessAt !== null,
                connection: {
                    enabled: true,
                    environment: this.config.environment,
                    sandboxAuthOk: mapped.sandboxAuthOk,
                    irpAuthOk: mapped.irpAuthOk,
                    latencyMs: Date.now() - startedAt,
                    tokenExpiresAt: this.auth.tokenExpiry() ? new Date(this.auth.tokenExpiry()!).toISOString() : null,
                    irpTokenExpiresAt: this.einvoiceAuth.tokenExpiry() ? new Date(this.einvoiceAuth.tokenExpiry()!).toISOString() : null,
                    ewaybillAuthOk: this.config.ewaybill.enabled ? mapped.ewaybillAuthOk : null,
                    ewaybillTokenExpiresAt: this.ewaybillAuth.tokenExpiry() ? new Date(this.ewaybillAuth.tokenExpiry()!).toISOString() : null,
                },
                lastSuccessAt: this.lastSuccessAt,
                lastFailure: failure,
            };
        }
    }

    private mapError(error: unknown): {
        status: "down" | "degraded";
        code: string;
        message: string;
        sandboxAuthOk: boolean;
        irpAuthOk: boolean | null;
        ewaybillAuthOk: boolean | null;
    } {
        if (error instanceof SandboxTimeout || error instanceof SandboxUnreachable) {
            return { status: "down", code: "UNREACHABLE", message: "Sandbox is unreachable.", sandboxAuthOk: false, irpAuthOk: false, ewaybillAuthOk: false };
        }

        if (error instanceof SandboxForbiddenError) {
            return {
                status: "degraded",
                code: "FORBIDDEN",
                message: "Sandbox denied access. Check permissions, credits or quota.",
                sandboxAuthOk: true,
                irpAuthOk: null,
                ewaybillAuthOk: null,
            };
        }

        if (error instanceof SandboxRateLimited) {
            return { status: "degraded", code: "RATE_LIMITED", message: "Sandbox is rate-limiting requests.", sandboxAuthOk: true, irpAuthOk: null, ewaybillAuthOk: null };
        }

        if (error instanceof SandboxError) {
            return {
                status: "degraded",
                code: error.code,
                message: error.message,
                sandboxAuthOk: error.code !== "AUTH",
                irpAuthOk: error.code === "BUSINESS" ? false : null,
                ewaybillAuthOk: error.code === "BUSINESS" ? false : null,
            };
        }

        return { status: "down", code: "UNKNOWN", message: "Sandbox health check failed.", sandboxAuthOk: false, irpAuthOk: null, ewaybillAuthOk: null };
    }

    private disabledSnapshot(): SandboxStatusSnapshot {
        return {
            status: "disabled",
            message: "Sandbox integration is disabled (SANDBOX_ENABLED=false).",
            checkedAt: new Date().toISOString(),
            stale: false,
            connection: {
                enabled: false,
                environment: this.config.environment,
                sandboxAuthOk: false,
                irpAuthOk: null,
                latencyMs: null,
                tokenExpiresAt: null,
                irpTokenExpiresAt: null,
                ewaybillAuthOk: null,
                ewaybillTokenExpiresAt: null,
            },
            lastSuccessAt: this.lastSuccessAt,
            lastFailure: this.lastFailure,
        };
    }
}
