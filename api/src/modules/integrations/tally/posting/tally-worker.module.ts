import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import redisConfig from "@/config/redis.config";
import tallyConfig from "@/config/tally.config";
import { DatabaseModule } from "@/db/database.module";
import { LoggerModule } from "@/logger/logger.module";
import { TallyServiceModule } from "../tally-service.module";
import { TallyVoucherWorker } from "./tally-voucher.worker";

/**
 * Worker-only context for Tally jobs. It deliberately does not import
 * ScheduleModule, so the API's TallySyncScheduler does not run here.
 */
@Module({
    imports: [
        ConfigModule.forRoot({
            isGlobal: true,
            expandVariables: true,
            load: [redisConfig, tallyConfig],
        }),
        DatabaseModule,
        LoggerModule,
        TallyServiceModule,
    ],
    providers: [TallyVoucherWorker],
})
export class TallyWorkerModule {}
