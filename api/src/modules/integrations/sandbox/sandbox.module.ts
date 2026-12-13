import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import type { SandboxConfig } from "@/config/sandbox.config";
import { SandboxApiLogStore } from "./audit/sandbox-api-log.store";
import { SandboxAuthService } from "./client/sandbox-auth.service";
import { SandboxClient } from "./client/sandbox.client";
import { SandboxEInvoiceController } from "./controllers/sandbox-einvoice.controller";
import { SandboxStatusController } from "./controllers/sandbox-status.controller";
import { EInvoiceAuthService } from "./gst/einvoice/einvoice-auth.service";
import { EInvoiceService } from "./gst/einvoice/einvoice.service";
import { RateLimiter } from "../shared/rate-limiter";
import { SANDBOX_CONFIG, SANDBOX_RATE_LIMITER, SANDBOX_REQUESTER } from "./sandbox.constants";
import { SandboxStatusService } from "./sandbox-status.service";
import { nodeSandboxRequester, type SandboxRequester } from "./transport/sandbox-http.transport";

/**
 * Sandbox integration foundation plus GST e-Invoicing for sale invoices.
 *
 * When SANDBOX_ENABLED=false the module is inert: status reports disabled and
 * no outbound request is ever made.
 */
@Module({
    imports: [ConfigModule],
    controllers: [SandboxStatusController, SandboxEInvoiceController],
    providers: [
        {
            provide: SANDBOX_CONFIG,
            inject: [ConfigService],
            useFactory: (config: ConfigService): SandboxConfig => {
                const sandbox = config.get<SandboxConfig>("sandbox");

                if (!sandbox) {
                    throw new Error("Sandbox config is not registered; add sandboxConfig to ConfigModule.load");
                }

                return sandbox;
            },
        },
        {
            provide: SANDBOX_RATE_LIMITER,
            inject: [SANDBOX_CONFIG],
            useFactory: (config: SandboxConfig): RateLimiter => new RateLimiter({ rps: config.rateLimitRps, maxConcurrency: config.maxConcurrency }),
        },
        {
            provide: SANDBOX_REQUESTER,
            useFactory: (): SandboxRequester => nodeSandboxRequester,
        },
        SandboxApiLogStore,
        SandboxAuthService,
        SandboxClient,
        EInvoiceAuthService,
        EInvoiceService,
        SandboxStatusService,
    ],
    exports: [SandboxClient, SandboxAuthService, EInvoiceAuthService, EInvoiceService, SandboxStatusService],
})
export class SandboxModule {}
