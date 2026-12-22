import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BullModule } from "@nestjs/bullmq";

/**
 * Shared BullMQ root configuration (connection options only).
 *
 * Kept separate from `QueueModule` so worker-only application contexts can
 * import the shared connection config and register only the single queue they
 * consume, instead of instantiating producer queues for every queue.
 *
 * BullMQ creates and manages its own Redis connections from these plain
 * options (with `maxRetriesPerRequest: null`, which blocking worker
 * connections require). The app-level cache/lock client is a separate
 * connection provided by `RedisModule`.
 */
@Global()
@Module({
    imports: [
        BullModule.forRootAsync({
            inject: [ConfigService],
            useFactory: (configService: ConfigService) => ({
                connection: configService.getOrThrow("redis.bullConnection"),
            }),
        }),
    ],
    exports: [BullModule],
})
export class BullConfigModule {}
