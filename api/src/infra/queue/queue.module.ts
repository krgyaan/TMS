import { Global, Module } from "@nestjs/common";
import { BullModule, getQueueToken } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { BullConfigModule } from "./bull-config.module";
import { RedisModule } from "@/infra/redis/redis.module";
import {
    QUEUE_DEFINITIONS,
    QUEUE_REGISTRY,
    type QueueName,
    type QueueRegistry,
} from "./queue.constants";

/**
 * Global queue module for the API process (producers, schedulers, health,
 * monitoring). Registers every queue from the single `QUEUE_DEFINITIONS`
 * registry with its default job options and exposes the queues via
 * `@InjectQueue(QUEUE_NAMES.x)` as well as a `QUEUE_REGISTRY` map.
 */
@Global()
@Module({
    imports: [
        BullConfigModule,
        RedisModule,
        BullModule.registerQueue(
            ...QUEUE_DEFINITIONS.map(def => ({
                name: def.name,
                defaultJobOptions: def.defaultJobOptions,
            })),
        ),
    ],
    providers: [
        {
            provide: QUEUE_REGISTRY,
            inject: QUEUE_DEFINITIONS.map(def => getQueueToken(def.name)),
            useFactory: (...queues: Queue[]): QueueRegistry => {
                const registry: QueueRegistry = new Map();
                QUEUE_DEFINITIONS.forEach((def, index) => {
                    registry.set(def.name, queues[index]);
                });
                return registry;
            },
        },
    ],
    exports: [
        BullModule,
        RedisModule,
        QUEUE_REGISTRY,
        ...QUEUE_DEFINITIONS.map(def => getQueueToken(def.name)),
    ],
})
export class QueueModule {}
