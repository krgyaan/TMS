import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { BullModule } from "@nestjs/bullmq";
import appConfig, { validateAppEnv } from "@/config/app.config";
import authConfig, { validateAuthEnv } from "@/config/auth.config";
import dbConfig, { validateDbEnv } from "@/config/db.config";
import googleConfig, { validateGoogleEnv } from "@/config/google.config";
import redisConfig, { validateRedisEnv } from "@/config/redis.config";
import { GenericMailWorker } from "./generic-mail.worker";
import { LoggerModule } from "@/logger/logger.module";
import { PaymentRequestsNotificationServiceModule } from "@/modules/tendering/payment-requests/payment-requests-notification-service.module";
import { BullConfigModule } from "@/infra/queue/bull-config.module";
import { QUEUE_NAMES } from "@/infra/queue/queue.constants";
import { RedisModule } from "@/infra/redis/redis.module";

@Module({
    imports: [
        ConfigModule.forRoot({
            isGlobal: true,
            expandVariables: true,
            load: [appConfig, dbConfig, googleConfig, authConfig, redisConfig],
            validate: env => ({
                ...validateAppEnv(env),
                ...validateDbEnv(env),
                ...validateGoogleEnv(env),
                ...validateAuthEnv(env),
                ...validateRedisEnv(env),
            }),
        }),
        BullConfigModule,
        BullModule.registerQueue({ name: QUEUE_NAMES.genericMail }),
        RedisModule,
        LoggerModule,
        PaymentRequestsNotificationServiceModule,
    ],
    providers: [GenericMailWorker],
})
export class GenericMailWorkerModule {}