import { Global, Inject, Injectable, Module, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import IORedis, { type RedisOptions } from "ioredis";

/**
 * Application Redis connection used for cache, distributed locks and TPM
 * counters. Deliberately separate from BullMQ's connections: BullMQ requires
 * `maxRetriesPerRequest: null` on blocking connections, whereas app-side
 * commands should fail fast instead of hanging an HTTP request forever.
 */
export const REDIS_CONNECTION = "REDIS_CONNECTION";

@Injectable()
class RedisConnectionCloser implements OnModuleDestroy {
    constructor(@Inject(REDIS_CONNECTION) private readonly client: IORedis) {}

    async onModuleDestroy(): Promise<void> {
        try {
            await this.client.quit();
        } catch {
            this.client.disconnect();
        }
    }
}

@Global()
@Module({
    providers: [
        {
            provide: REDIS_CONNECTION,
            inject: [ConfigService],
            useFactory: (configService: ConfigService) => {
                const options = configService.get<RedisOptions>("redis.appClient") ?? {
                    host: configService.get<string>("redis.host") || "127.0.0.1",
                    port: configService.get<number>("redis.port") || 6379,
                    maxRetriesPerRequest: 3,
                    enableOfflineQueue: false,
                    connectTimeout: 2000,
                };
                const client = new IORedis(options);
                client.on("error", () => {
                    // Suppress unhandled error crash when Redis is offline in local development
                });
                return client;
            },
        },
        RedisConnectionCloser,
    ],
    exports: [REDIS_CONNECTION],
})
export class RedisModule {}
