import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { DRIZZLE } from "@/db/database.module";
import { sandboxApiLogs, type NewSandboxApiLog } from "@/db/schemas/integrations/sandbox.schema";
import type { DbInstance } from "@db";

export interface SandboxLogger {
    info(message: string, meta?: Record<string, unknown>): void;
    warn(message: string, meta?: Record<string, unknown>): void;
    error(message: string, meta?: Record<string, unknown>): void;
}

/**
 * Best-effort audit trail for Sandbox calls. A logging failure must never break
 * a verification or an e-invoice request.
 */
@Injectable()
export class SandboxApiLogStore {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger
    ) {}

    async record(entry: NewSandboxApiLog): Promise<void> {
        try {
            await this.db.insert(sandboxApiLogs).values(entry);
        } catch (error) {
            this.logger.warn("Failed to write Sandbox API log", {
                operation: entry.operation,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
}
