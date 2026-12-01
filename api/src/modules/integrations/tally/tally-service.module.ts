import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import type { TallyConfig } from "@/config/tally.config";
import { TallyClient } from "./client/tally.client";
import { TallyDisabledError } from "./errors/tally.errors";
import { ImprestVoucherSource } from "./sources/imprest-voucher.source";
import { TALLY_CONFIG, TALLY_RATE_LIMITER, TALLY_REQUESTER } from "./tally.constants";
import { TallyStatusService } from "./tally-status.service";
import { TallyLedgersService } from "./ledgers/tally-ledgers.service";
import { TallyUserLedgersService } from "./ledgers/tally-user-ledgers.service";
import { TallyMastersService } from "./masters/tally-masters.service";
import { TallyVoucherPreflightService } from "./preflight/tally-voucher-preflight.service";
import { TallySyncLedgerStore } from "./posting/tally-sync-ledger.store";
import { TallyVoucherPostingService } from "./posting/tally-voucher-posting.service";
import { TallyVoucherQueueService } from "./posting/tally-voucher-queue.service";
import { TallyVoucherReconciler } from "./posting/tally-voucher-reconciler";
import { RateLimiter } from "./transport/rate-limiter";
import { createNodeTallyRequester, type TallyRequester } from "./transport/tally-http.transport";

/**
 * Service-only Tally context (no controllers) so the BullMQ worker and the
 * scheduler can use the integration without instantiating HTTP guards.
 */
@Module({
    imports: [ConfigModule],
    providers: [
        {
            provide: TALLY_CONFIG,
            inject: [ConfigService],
            useFactory: (config: ConfigService): TallyConfig => {
                const tally = config.get<TallyConfig>("tally");

                if (!tally) {
                    throw new Error("Tally config is not registered; add tallyConfig to ConfigModule.load");
                }

                return tally;
            },
        },
        {
            provide: TALLY_RATE_LIMITER,
            inject: [TALLY_CONFIG],
            useFactory: (config: TallyConfig): RateLimiter => new RateLimiter({ rps: config.rateLimitRps, maxConcurrency: config.maxConcurrency }),
        },
        {
            provide: TALLY_REQUESTER,
            inject: [TALLY_CONFIG, TALLY_RATE_LIMITER],
            useFactory: (config: TallyConfig, limiter: RateLimiter): TallyRequester => {
                if (!config.enabled) {
                    return () => Promise.reject(new TallyDisabledError());
                }

                const send = createNodeTallyRequester({ ca: config.caCertificate ?? undefined });

                return request => limiter.schedule(() => send(request));
            },
        },
        TallyClient,
        TallyMastersService,
        TallyStatusService,
        ImprestVoucherSource,
        TallyLedgersService,
        TallyUserLedgersService,
        TallySyncLedgerStore,
        TallyVoucherPostingService,
        TallyVoucherQueueService,
        TallyVoucherPreflightService,
        TallyVoucherReconciler,
    ],
    exports: [
        TALLY_CONFIG,
        TallyClient,
        TallyMastersService,
        TallyStatusService,
        ImprestVoucherSource,
        TallyLedgersService,
        TallyUserLedgersService,
        TallySyncLedgerStore,
        TallyVoucherPostingService,
        TallyVoucherQueueService,
        TallyVoucherPreflightService,
        TallyVoucherReconciler,
    ],
})
export class TallyServiceModule {}
