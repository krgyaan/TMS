import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import appConfig, { validateAppEnv } from "@/config/app.config";
import authConfig, { validateAuthEnv } from "@/config/auth.config";
import dbConfig, { validateDbEnv } from "@/config/db.config";
import redisConfig, { validateRedisEnv } from "@/config/redis.config";
import openwaConfig, { validateOpenwaEnv } from "@/config/openwa.config";
import { DatabaseModule } from "@/db/database.module";
import { LoggerModule } from "@/logger/logger.module";
import { NotificationsModule } from "@/modules/notifications/notifications.module";
import { PublicNotificationsModule } from "@/modules/public-notifications/public-notifications.module";
import { OpenwaModule } from "@/openwa/openwa.module";
import { OperationNotificationSender } from "./operation-notification.service";
import { OperationNotificationWorker } from "./operation-notification.worker";

/**
 * Worker context for operation notifications. Imports only what the sender
 * needs: the database, OpenWA, the JID resolver and the public-link builder.
 */
@Module({
    imports: [
        ConfigModule.forRoot({
            isGlobal: true,
            expandVariables: true,
            load: [appConfig, dbConfig, authConfig, redisConfig, openwaConfig],
            validate: env => ({
                ...validateAppEnv(env),
                ...validateDbEnv(env),
                ...validateAuthEnv(env),
                ...validateRedisEnv(env),
                ...validateOpenwaEnv(env),
            }),
        }),
        LoggerModule,
        DatabaseModule,
        NotificationsModule,
        PublicNotificationsModule,
        OpenwaModule,
    ],
    providers: [OperationNotificationSender, OperationNotificationWorker],
})
export class OperationNotificationWorkerModule {}
