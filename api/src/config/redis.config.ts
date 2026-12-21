import { registerAs } from '@nestjs/config';
import { z } from 'zod';

const redisEnvSchema = z.object({
    REDIS_URL: z.string().optional(),
    REDIS_HOST: z.string().default('127.0.0.1'),
    REDIS_PORT: z.preprocess(v => Number(v) || 6379, z.number().int().positive()).default(6379),
    REDIS_USERNAME: z.string().optional(),
    REDIS_PASSWORD: z.string().optional(),
    REDIS_DB: z.preprocess(v => (v === undefined || v === '' ? undefined : Number(v)), z.number().int().nonnegative().optional()),
    REDIS_TLS: z.preprocess(v => v === true || v === 'true' || v === '1', z.boolean()).default(false),
});

export const validateRedisEnv = (config: Record<string, unknown>) => redisEnvSchema.parse(config);

type ParsedRedisEnv = z.infer<typeof redisEnvSchema>;

function resolveBaseConnection(env: ParsedRedisEnv): {
    host: string;
    port: number;
    username?: string;
    password?: string;
    db?: number;
    tls?: Record<string, never>;
} {
    let host = env.REDIS_HOST;
    let port = env.REDIS_PORT;
    let username = env.REDIS_USERNAME;
    let password = env.REDIS_PASSWORD;
    let db = env.REDIS_DB;
    let tls = env.REDIS_TLS ? {} : undefined;

    if (env.REDIS_URL) {
        try {
            const url = new URL(env.REDIS_URL);
            host = url.hostname || host;
            port = url.port ? Number(url.port) : port;
            if (url.username) username = decodeURIComponent(url.username);
            if (url.password) password = decodeURIComponent(url.password);
            const pathDb = url.pathname.replace(/^\//, '');
            if (pathDb !== '' && !Number.isNaN(Number(pathDb))) db = Number(pathDb);
            if (url.protocol === 'rediss:') tls = {};
        } catch {
            // Ignore malformed URL and fall back to host/port settings
        }
    }

    return {
        host,
        port,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
        ...(db !== undefined ? { db } : {}),
        ...(tls ? { tls } : {}),
    };
}

export default registerAs('redis', () => {
    const env = redisEnvSchema.parse(process.env);
    const base = resolveBaseConnection(env);

    return {
        host: base.host,
        port: base.port,
        username: base.username,
        password: base.password,
        db: base.db,
        tls: base.tls,
        /**
         * BullMQ connection options. `maxRetriesPerRequest: null` is required by
         * BullMQ for blocking worker connections. Plain options (not a shared
         * IORedis instance) let BullMQ manage its own connections per Queue/Worker.
         */
        bullConnection: {
            ...base,
            maxRetriesPerRequest: null,
        },
        /**
         * App-side cache/lock client: fail fast instead of hanging requests when
         * Redis is unavailable.
         */
        appClient: {
            ...base,
            maxRetriesPerRequest: 3,
            enableOfflineQueue: false,
            connectTimeout: 2000,
            retryStrategy: (times: number) => Math.min(times * 1000, 5000),
        },
    };
});
