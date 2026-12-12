import { Logger } from "@nestjs/common";
import { createObserveModule, type ObserveOptions } from "@nestjs/observe";

export const { ObserveModule, ObserveInstrument } = createObserveModule();

const logger = new Logger("Observe");
const SERVICE_ID = "tms-vps";

/**
 * Strips whitespace and wrapping quotes, both common when values are pasted
 * into `.env`. Returns undefined for an empty value so it counts as unset.
 */
function normalise(value?: string): string | undefined {
    const cleaned = value
        ?.trim()
        .replace(/^["']|["']$/g, "")
        .trim();
    return cleaned ? cleaned : undefined;
}

/**
 * Reporting is opt-in per environment: explicitly via OBSERVE_ENABLED, or
 * implicitly in production. Local development never reaches the dashboard.
 */
function reportingEnabled(): boolean {
    if (process.env.OBSERVE_ENABLED === "false") return false;
    if (process.env.OBSERVE_ENABLED === "true") return true;
    return process.env.NODE_ENV === "production";
}

/**
 * One cheap preflight so a revoked pair becomes a warning instead of the
 * agent's hourly "Telemetry rejected (401)" error. Only an explicit auth
 * refusal disables reporting; anything else (offline, timeout, odd payload)
 * fails open and leaves the decision to the SDK.
 */
async function credentialsAccepted(appKey: string, appSecret: string): Promise<boolean> {
    const endpoint = process.env.OBSERVE_ENDPOINT ?? "https://observe-api.nestjs.com";

    try {
        const response = await fetch(`${endpoint}/applications/telemetry`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-api-key": appKey,
                "x-api-secret": appSecret,
            },
            body: "{}",
            signal: AbortSignal.timeout(2000),
        });

        return response.status !== 401 && response.status !== 403;
    } catch {
        return true;
    }
}

export async function observeOptions(): Promise<ObserveOptions> {
    if (!reportingEnabled()) {
        logger.log("Observe disabled: non-production environment (set OBSERVE_ENABLED=true to report).");
        return { enabled: false, serviceId: SERVICE_ID };
    }

    const appKey = normalise(process.env.OBSERVE_APP_KEY);
    const appSecret = normalise(process.env.OBSERVE_APP_SECRET);

    if (!appKey || !appSecret) {
        logger.warn("Observe disabled: OBSERVE_APP_KEY / OBSERVE_APP_SECRET are not set.");
        return { enabled: false, serviceId: SERVICE_ID };
    }

    if (!(await credentialsAccepted(appKey, appSecret))) {
        logger.warn("Observe disabled: the collector rejected these credentials (401). Fix them and restart.");
        return { enabled: false, serviceId: SERVICE_ID };
    }

    return {
        appKey,
        appSecret,
        serviceId: SERVICE_ID,
    };
}
