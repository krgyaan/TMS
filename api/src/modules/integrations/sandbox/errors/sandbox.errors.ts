export type SandboxErrorCode =
    "DISABLED" | "NOT_CONFIGURED" | "UNREACHABLE" | "TIMEOUT" | "AUTH" | "FORBIDDEN" | "RATE_LIMITED" | "PROTOCOL" | "VALIDATION" | "NOT_FOUND" | "SERVER" | "BUSINESS";

export interface SandboxErrorOptions {
    retryable?: boolean;
    details?: Record<string, unknown>;
    cause?: unknown;
    statusCode?: number;
    transactionId?: string | null;
    providerCode?: string | null;
}

/**
 * Base error for every Sandbox failure. Messages are safe to log: they never
 * include the API key, API secret or the request payload.
 */
export class SandboxError extends Error {
    readonly code: SandboxErrorCode;
    readonly retryable: boolean;
    readonly details?: Record<string, unknown>;
    readonly statusCode?: number;
    readonly transactionId: string | null;
    readonly providerCode: string | null;

    constructor(code: SandboxErrorCode, message: string, options: SandboxErrorOptions = {}) {
        super(message);
        this.name = new.target.name;
        this.code = code;
        this.retryable = options.retryable ?? false;
        this.details = options.details;
        this.statusCode = options.statusCode;
        this.transactionId = options.transactionId ?? null;
        this.providerCode = options.providerCode ?? null;

        if (options.cause !== undefined) {
            (this as { cause?: unknown }).cause = options.cause;
        }
    }
}

export class SandboxDisabledError extends SandboxError {
    constructor() {
        super("DISABLED", "Sandbox integration is disabled (SANDBOX_ENABLED=false)");
    }
}

export class SandboxNotConfiguredError extends SandboxError {
    constructor(message: string) {
        super("NOT_CONFIGURED", message);
    }
}

export class SandboxUnreachable extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("UNREACHABLE", message, { retryable: true, ...options });
    }
}

export class SandboxTimeout extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("TIMEOUT", message, { retryable: true, ...options });
    }
}

export class SandboxAuthError extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("AUTH", message, { retryable: false, ...options });
    }
}

export class SandboxForbiddenError extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("FORBIDDEN", message, { retryable: false, ...options });
    }
}

export class SandboxRateLimited extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("RATE_LIMITED", message, { retryable: true, ...options });
    }
}

export class SandboxProtocolError extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("PROTOCOL", message, { retryable: false, ...options });
    }
}

export class SandboxValidationError extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("VALIDATION", message, { retryable: false, ...options });
    }
}

export class SandboxNotFoundError extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("NOT_FOUND", message, { retryable: false, ...options });
    }
}

export class SandboxServerError extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("SERVER", message, { retryable: true, ...options });
    }
}

/**
 * A NIC/e-Invoice business rejection. These arrive as HTTP 200 with
 * `data.Status = 0` and an `ErrorDetails` array, so they are not retryable.
 */
export class SandboxBusinessError extends SandboxError {
    constructor(message: string, options: SandboxErrorOptions = {}) {
        super("BUSINESS", message, { retryable: false, ...options });
    }
}

export const isSandboxError = (error: unknown): error is SandboxError => error instanceof SandboxError;

export const isRetryableSandboxError = (error: unknown): boolean => isSandboxError(error) && error.retryable;
