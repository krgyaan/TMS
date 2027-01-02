import { registerAs } from "@nestjs/config";
import { z } from "zod";
import { isValidGstin } from "@/utils/gst.util";

const boolFromEnv = (fallback = false) =>
    z
        .preprocess(value => {
            if (typeof value === "boolean") return value;
            if (value === undefined || value === null || value === "") return fallback;
            if (typeof value === "number") return value !== 0;
            if (typeof value === "string") return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());

            return fallback;
        }, z.boolean())
        .default(fallback);

const intFromEnv = (fallback: number, min = 1) =>
    z.preprocess(value => (value === undefined || value === null || value === "" ? fallback : Number(value)), z.number().int().min(min)).default(fallback);

const rpsFromEnv = z.preprocess(value => (value === undefined || value === null || value === "" ? 2 : Number(value)), z.number().positive()).default(2);

const SANDBOX_BASE_URLS = {
    test: "https://test-api.sandbox.co.in",
    production: "https://api.sandbox.co.in",
} as const;

export type SandboxEnvironment = keyof typeof SANDBOX_BASE_URLS;

const sandboxEnvSchema = z.object({
    SANDBOX_ENABLED: boolFromEnv(),
    SANDBOX_ENVIRONMENT: z.enum(["test", "production"]).default("test"),
    SANDBOX_TEST_API_KEY: z.string().trim().optional(),
    SANDBOX_TEST_API_SECRET: z.string().trim().optional(),
    SANDBOX_LIVE_API_KEY: z.string().trim().optional(),
    SANDBOX_LIVE_API_SECRET: z.string().trim().optional(),
    SANDBOX_API_VERSION: z.string().trim().default("1.0.0"),
    SANDBOX_CONNECT_TIMEOUT_MS: intFromEnv(5000),
    SANDBOX_HTTP_TIMEOUT_MS: intFromEnv(30000),
    SANDBOX_RATE_LIMIT_RPS: rpsFromEnv,
    SANDBOX_MAX_CONCURRENCY: intFromEnv(1),
    SANDBOX_MAX_RETRIES: intFromEnv(3, 0),
    SANDBOX_RETRY_BASE_DELAY_MS: intFromEnv(500, 0),
    SANDBOX_DRY_RUN: boolFromEnv(),
    SANDBOX_WEBHOOK_ENABLED: boolFromEnv(),
    SANDBOX_TEST_WEBHOOK_SECRET: z.string().trim().optional(),
    SANDBOX_LIVE_WEBHOOK_SECRET: z.string().trim().optional(),

    SANDBOX_EINVOICE_ENABLED: boolFromEnv(),
    SANDBOX_EINVOICE_GSTIN: z.string().trim().optional(),
    SANDBOX_EINVOICE_USERNAME: z.string().trim().optional(),
    SANDBOX_EINVOICE_PASSWORD: z.string().optional(),
    SANDBOX_EINVOICE_SELLER_LEGAL_NAME: z.string().trim().optional(),
    SANDBOX_EINVOICE_SELLER_TRADE_NAME: z.string().trim().optional(),
    SANDBOX_EINVOICE_SELLER_ADDRESS1: z.string().trim().optional(),
    SANDBOX_EINVOICE_SELLER_ADDRESS2: z.string().trim().optional(),
    SANDBOX_EINVOICE_SELLER_LOCATION: z.string().trim().optional(),
    SANDBOX_EINVOICE_SELLER_PIN: z.string().trim().optional(),
    SANDBOX_EINVOICE_SELLER_STATE_CODE: z.string().trim().optional(),
    SANDBOX_EINVOICE_AUTO_GENERATE: boolFromEnv(),

    SANDBOX_EWAYBILL_ENABLED: boolFromEnv(),
    SANDBOX_EWAYBILL_GSTIN: z.string().trim().optional(),
    SANDBOX_EWAYBILL_USERNAME: z.string().trim().optional(),
    SANDBOX_EWAYBILL_PASSWORD: z.string().optional(),
    SANDBOX_EWAYBILL_SELLER_LEGAL_NAME: z.string().trim().optional(),
    SANDBOX_EWAYBILL_SELLER_TRADE_NAME: z.string().trim().optional(),
    SANDBOX_EWAYBILL_SELLER_ADDRESS1: z.string().trim().optional(),
    SANDBOX_EWAYBILL_SELLER_ADDRESS2: z.string().trim().optional(),
    SANDBOX_EWAYBILL_SELLER_LOCATION: z.string().trim().optional(),
    SANDBOX_EWAYBILL_SELLER_PIN: z.string().trim().optional(),
    SANDBOX_EWAYBILL_SELLER_STATE_CODE: z.string().trim().optional(),
    SANDBOX_EWAYBILL_THRESHOLD: intFromEnv(50000, 0),
});

export type SandboxEnv = z.infer<typeof sandboxEnvSchema>;

export interface SandboxSellerConfig {
    gstin: string;
    legalName: string;
    tradeName: string;
    address1: string;
    address2: string | null;
    location: string;
    pin: string;
    stateCode: string;
}

export interface SandboxEInvoiceConfig {
    enabled: boolean;
    autoGenerate: boolean;
    credentials: {
        gstin: string;
        username: string;
        password: string;
    } | null;
    seller: SandboxSellerConfig | null;
}

export interface SandboxEwayBillConfig {
    enabled: boolean;
    credentials: {
        gstin: string;
        username: string;
        password: string;
    } | null;
    seller: SandboxSellerConfig | null;
    /** Consignment value above which an E-Way Bill is treated as mandatory. */
    threshold: number;
}

export interface SandboxWebhookConfig {
    enabled: boolean;
    secret: string | null;
}

export interface SandboxConfig {
    enabled: boolean;
    environment: SandboxEnvironment;
    baseUrl: string;
    apiKey: string | null;
    apiSecret: string | null;
    apiVersion: string;
    connectTimeoutMs: number;
    httpTimeoutMs: number;
    rateLimitRps: number;
    maxConcurrency: number;
    maxRetries: number;
    retryBaseDelayMs: number;
    dryRun: boolean;
    webhook: SandboxWebhookConfig;
    einvoice: SandboxEInvoiceConfig;
    ewaybill: SandboxEwayBillConfig;
}

const EINVOICE_REQUIRED = [
    "SANDBOX_EINVOICE_GSTIN",
    "SANDBOX_EINVOICE_USERNAME",
    "SANDBOX_EINVOICE_PASSWORD",
    "SANDBOX_EINVOICE_SELLER_LEGAL_NAME",
    "SANDBOX_EINVOICE_SELLER_ADDRESS1",
    "SANDBOX_EINVOICE_SELLER_LOCATION",
    "SANDBOX_EINVOICE_SELLER_PIN",
] as const;

const EWAYBILL_REQUIRED = ["SANDBOX_EWAYBILL_GSTIN", "SANDBOX_EWAYBILL_USERNAME", "SANDBOX_EWAYBILL_PASSWORD"] as const;

const REQUIRED_WHEN_ENABLED: Record<SandboxEnvironment, readonly [string, string]> = {
    test: ["SANDBOX_TEST_API_KEY", "SANDBOX_TEST_API_SECRET"],
    production: ["SANDBOX_LIVE_API_KEY", "SANDBOX_LIVE_API_SECRET"],
};

const API_KEY_VARIABLES: Record<SandboxEnvironment, { key: string; secret: string; prefix: string }> = {
    test: { key: "SANDBOX_TEST_API_KEY", secret: "SANDBOX_TEST_API_SECRET", prefix: "key_test" },
    production: { key: "SANDBOX_LIVE_API_KEY", secret: "SANDBOX_LIVE_API_SECRET", prefix: "key_live" },
};

const WEBHOOK_SECRET_VARIABLES: Record<SandboxEnvironment, string> = {
    test: "SANDBOX_TEST_WEBHOOK_SECRET",
    production: "SANDBOX_LIVE_WEBHOOK_SECRET",
};

const isPresent = (value: unknown): boolean => typeof value === "string" && value.trim().length > 0;

const readString = (env: Record<string, unknown>, key: string): string => (typeof env[key] === "string" ? env[key].trim() : "");

const formatIssues = (error: z.ZodError): string => error.issues.map(issue => `${issue.path.length ? issue.path.join(".") : "env"}: ${issue.message}`).join("; ");

const PIN_PATTERN = /^[1-9][0-9]{5}$/;

/**
 * Parses and validates the Sandbox configuration. Values are only required when
 * SANDBOX_ENABLED=true, so local/CI environments can leave the integration
 * inert. Error messages name the offending variable but never echo its value.
 */
export function parseSandboxEnv(env: Record<string, unknown>): SandboxConfig {
    const parsed = sandboxEnvSchema.safeParse(env);

    if (!parsed.success) {
        throw new Error(`Sandbox configuration invalid: ${formatIssues(parsed.error)}`);
    }

    const data = parsed.data;
    const environment = data.SANDBOX_ENVIRONMENT;

    const base: SandboxConfig = {
        enabled: data.SANDBOX_ENABLED,
        environment,
        baseUrl: SANDBOX_BASE_URLS[environment],
        apiKey: null,
        apiSecret: null,
        apiVersion: data.SANDBOX_API_VERSION,
        connectTimeoutMs: data.SANDBOX_CONNECT_TIMEOUT_MS,
        httpTimeoutMs: data.SANDBOX_HTTP_TIMEOUT_MS,
        rateLimitRps: data.SANDBOX_RATE_LIMIT_RPS,
        maxConcurrency: data.SANDBOX_MAX_CONCURRENCY,
        maxRetries: data.SANDBOX_MAX_RETRIES,
        retryBaseDelayMs: data.SANDBOX_RETRY_BASE_DELAY_MS,
        dryRun: data.SANDBOX_DRY_RUN,
        webhook: {
            enabled: false,
            secret: null,
        },
        einvoice: {
            enabled: data.SANDBOX_EINVOICE_ENABLED,
            autoGenerate: data.SANDBOX_EINVOICE_AUTO_GENERATE,
            credentials: null,
            seller: null,
        },
        ewaybill: {
            enabled: data.SANDBOX_EWAYBILL_ENABLED,
            credentials: null,
            seller: null,
            threshold: data.SANDBOX_EWAYBILL_THRESHOLD,
        },
    };

    if (!data.SANDBOX_ENABLED) {
        return base;
    }

    const missing = REQUIRED_WHEN_ENABLED[environment].filter(key => !isPresent(env[key]));

    if (missing.length > 0) {
        throw new Error(`Sandbox is enabled for ${environment} but missing required environment variable(s): ${missing.join(", ")}`);
    }

    const keyVariables = API_KEY_VARIABLES[environment];
    const apiKey = readString(env, keyVariables.key);
    const apiSecret = readString(env, keyVariables.secret);

    if (!apiKey.startsWith(keyVariables.prefix)) {
        throw new Error(`${keyVariables.key} must start with "${keyVariables.prefix}" when SANDBOX_ENVIRONMENT=${environment}`);
    }

    base.apiKey = apiKey;
    base.apiSecret = apiSecret;

    if (data.SANDBOX_WEBHOOK_ENABLED) {
        const webhookSecretVariable = WEBHOOK_SECRET_VARIABLES[environment];
        const webhookSecret = readString(env, webhookSecretVariable);

        if (!webhookSecret) {
            throw new Error(`Sandbox webhooks are enabled but ${webhookSecretVariable} is missing`);
        }

        base.webhook = { enabled: true, secret: webhookSecret };
    }

    if (data.SANDBOX_EINVOICE_ENABLED) {
        const missingEInvoice = EINVOICE_REQUIRED.filter(key => !isPresent(env[key]));

        if (missingEInvoice.length > 0) {
            throw new Error(`Sandbox e-Invoice is enabled but missing required environment variable(s): ${missingEInvoice.join(", ")}`);
        }

        const gstin = data.SANDBOX_EINVOICE_GSTIN!.toUpperCase();

        if (!isValidGstin(gstin)) {
            throw new Error("SANDBOX_EINVOICE_GSTIN must be a valid 15-character GSTIN");
        }

        const stateCode = data.SANDBOX_EINVOICE_SELLER_STATE_CODE?.trim() || gstin.slice(0, 2);

        if (!/^[0-9]{2}$/.test(stateCode) || stateCode !== gstin.slice(0, 2)) {
            throw new Error("SANDBOX_EINVOICE_SELLER_STATE_CODE must be the two-digit state code in SANDBOX_EINVOICE_GSTIN");
        }

        const pin = data.SANDBOX_EINVOICE_SELLER_PIN!.trim();

        if (!PIN_PATTERN.test(pin)) {
            throw new Error("SANDBOX_EINVOICE_SELLER_PIN must be a valid six-digit PIN code");
        }

        base.einvoice = {
            enabled: true,
            autoGenerate: data.SANDBOX_EINVOICE_AUTO_GENERATE,
            credentials: {
                gstin,
                username: data.SANDBOX_EINVOICE_USERNAME!,
                password: data.SANDBOX_EINVOICE_PASSWORD!,
            },
            seller: {
                gstin,
                legalName: data.SANDBOX_EINVOICE_SELLER_LEGAL_NAME!,
                tradeName: data.SANDBOX_EINVOICE_SELLER_TRADE_NAME?.trim() || data.SANDBOX_EINVOICE_SELLER_LEGAL_NAME!,
                address1: data.SANDBOX_EINVOICE_SELLER_ADDRESS1!,
                address2: data.SANDBOX_EINVOICE_SELLER_ADDRESS2?.trim() || null,
                location: data.SANDBOX_EINVOICE_SELLER_LOCATION!,
                pin,
                stateCode,
            },
        };
    }

    if (data.SANDBOX_EWAYBILL_ENABLED) {
        const missingEway = EWAYBILL_REQUIRED.filter(key => !isPresent(env[key]));

        if (missingEway.length > 0) {
            throw new Error(`Sandbox e-Way Bill is enabled but missing required environment variable(s): ${missingEway.join(", ")}`);
        }

        const gstin = data.SANDBOX_EWAYBILL_GSTIN!.toUpperCase();

        if (!isValidGstin(gstin)) {
            throw new Error("SANDBOX_EWAYBILL_GSTIN must be a valid 15-character GSTIN");
        }

        const stateCode = data.SANDBOX_EWAYBILL_SELLER_STATE_CODE?.trim() || gstin.slice(0, 2);

        if (!/^[0-9]{2}$/.test(stateCode) || stateCode !== gstin.slice(0, 2)) {
            throw new Error("SANDBOX_EWAYBILL_SELLER_STATE_CODE must be the two-digit state code in SANDBOX_EWAYBILL_GSTIN");
        }

        const pick = (specific: string | undefined, fallback: string | undefined, label: string): string => {
            const value = (specific ?? fallback ?? "").trim();

            if (!value) {
                throw new Error(`Sandbox e-Way Bill is enabled but missing ${label}`);
            }

            return value;
        };

        const legalName = pick(data.SANDBOX_EWAYBILL_SELLER_LEGAL_NAME, data.SANDBOX_EINVOICE_SELLER_LEGAL_NAME, "SANDBOX_EWAYBILL_SELLER_LEGAL_NAME");
        const address1 = pick(data.SANDBOX_EWAYBILL_SELLER_ADDRESS1, data.SANDBOX_EINVOICE_SELLER_ADDRESS1, "SANDBOX_EWAYBILL_SELLER_ADDRESS1");
        const location = pick(data.SANDBOX_EWAYBILL_SELLER_LOCATION, data.SANDBOX_EINVOICE_SELLER_LOCATION, "SANDBOX_EWAYBILL_SELLER_LOCATION");
        const pin = pick(data.SANDBOX_EWAYBILL_SELLER_PIN, data.SANDBOX_EINVOICE_SELLER_PIN, "SANDBOX_EWAYBILL_SELLER_PIN");

        if (!PIN_PATTERN.test(pin)) {
            throw new Error("SANDBOX_EWAYBILL_SELLER_PIN must be a valid six-digit PIN code");
        }

        base.ewaybill = {
            enabled: true,
            credentials: {
                gstin,
                username: data.SANDBOX_EWAYBILL_USERNAME!,
                password: data.SANDBOX_EWAYBILL_PASSWORD!,
            },
            seller: {
                gstin,
                legalName,
                tradeName: data.SANDBOX_EWAYBILL_SELLER_TRADE_NAME?.trim() || data.SANDBOX_EINVOICE_SELLER_TRADE_NAME?.trim() || legalName,
                address1,
                address2: data.SANDBOX_EWAYBILL_SELLER_ADDRESS2?.trim() || data.SANDBOX_EINVOICE_SELLER_ADDRESS2?.trim() || null,
                location,
                pin,
                stateCode,
            },
            threshold: data.SANDBOX_EWAYBILL_THRESHOLD,
        };
    }

    return base;
}

export const validateSandboxEnv = (env: Record<string, unknown>): Record<string, unknown> => {
    const config = parseSandboxEnv(env);

    if (!config.enabled) {
        return {};
    }

    return { ...sandboxEnvSchema.parse(env) };
};

export default registerAs("sandbox", (): SandboxConfig => parseSandboxEnv(process.env));
