import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { BullModule } from "@nestjs/bullmq";
import redisConfig from "@/config/redis.config";
import tallyConfig from "@/config/tally.config";
import { DatabaseModule } from "@/db/database.module";
import { LoggerModule } from "@/logger/logger.module";
import { BullConfigModule } from "@/infra/queue/bull-config.module";
import { QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { RedisModule } from "@/infra/redis/redis.module";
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
        BullConfigModule,
        BullModule.registerQueue({ name: QUEUE_NAMES.tallyVoucher }),
        RedisModule,
        DatabaseModule,
        LoggerModule,
        TallyServiceModule,
    ],
    providers: [TallyVoucherWorker],
})
export class TallyWorkerModule {}
