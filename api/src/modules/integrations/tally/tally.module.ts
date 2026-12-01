import { Module } from "@nestjs/common";
import { TallyLedgersController } from "./ledgers/tally-ledgers.controller";
import { TallyServiceModule } from "./tally-service.module";

/**
 * HTTP-facing Tally module: the service context plus the admin ledger routes.
 * Workers and schedulers import `TallyServiceModule` directly so controllers
 * and their guards are never created outside the API.
 */
@Module({
    imports: [TallyServiceModule],
    controllers: [TallyLedgersController],
    exports: [TallyServiceModule],
})
export class TallyModule {}
