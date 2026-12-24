import { BadGatewayException, BadRequestException, ForbiddenException, HttpException, ServiceUnavailableException } from "@nestjs/common";
import {
    SandboxAuthError,
    SandboxBusinessError,
    SandboxForbiddenError,
    SandboxNotConfiguredError,
    SandboxProtocolError,
    SandboxRateLimited,
    SandboxServerError,
    SandboxTimeout,
    SandboxUnreachable,
    SandboxValidationError,
} from "./errors/sandbox.errors";

/**
 * Converts provider errors into HTTP responses without leaking credentials or
 * raw payloads. Already-mapped Nest exceptions are returned unchanged.
 */
export function toSandboxHttpException(error: unknown): HttpException {
    if (error instanceof HttpException) {
        return error;
    }

    if (error instanceof SandboxValidationError || error instanceof SandboxNotConfiguredError || error instanceof SandboxBusinessError) {
        const providerCode = error instanceof SandboxBusinessError ? error.providerCode : null;
        const message = providerCode && !error.message.includes(providerCode) ? `${error.message} (NIC ${providerCode})` : error.message;

        return new BadRequestException(message);
    }

    if (error instanceof SandboxForbiddenError) {
        return new ForbiddenException(error.message);
    }

    if (error instanceof SandboxProtocolError) {
        return new BadGatewayException(error.message);
    }

    if (
        error instanceof SandboxAuthError ||
        error instanceof SandboxRateLimited ||
        error instanceof SandboxTimeout ||
        error instanceof SandboxUnreachable ||
        error instanceof SandboxServerError
    ) {
        return new ServiceUnavailableException(error.message);
    }

    return new ServiceUnavailableException("Sandbox request failed");
}
