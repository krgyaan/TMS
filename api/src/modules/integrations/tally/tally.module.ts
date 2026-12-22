import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TallyDisabledError } from "./errors/tally.errors";
import { TALLY_CONFIG, TALLY_RATE_LIMITER, TALLY_REQUESTER } from "./tally.constants";
import { RateLimiter } from "../shared/rate-limiter";
import { createNodeTallyRequester, type TallyRequester } from "./transport/tally-http.transport";
import { TallyClient } from "./client/tally.client";
import { TallyMastersService } from "./masters/tally-masters.service";
import { TallyStatusService } from "./tally-status.service";
import { ImprestVoucherSource } from "./sources/imprest-voucher.source";
import { TallyLedgersController } from "./ledgers/tally-ledgers.controller";
import { TallyServiceModule } from "./tally-service.module";
import { QueueModule } from "@/infra/queue/queue.module";

/**
 * HTTP-facing Tally module: the service context plus the admin ledger routes.
 * Workers and schedulers import `TallyServiceModule` directly so controllers
 * and their guards are never created outside the API.
 */
@Module({
    imports: [QueueModule, TallyServiceModule],
    controllers: [TallyLedgersController],
    exports: [TallyServiceModule],
})
export class TallyModule {}
