import IORedis from "ioredis";

const DEFAULT_TTL_SECONDS = 30;
const DEFAULT_INTERVAL_MS = 10_000;

export interface HeartbeatMeta {
    pid: number;
    startedAt: string;
    lastSeen?: string;
    queue?: string;
}

export interface StartHeartbeatOptions {
    key: string;
    queue?: string;
    /** Shared Redis client to reuse (preferred; avoids one socket per worker). */
    redis?: IORedis | null;
    /** Fallback connection options used only when `redis` is not supplied. */
    host?: string;
    port?: number;
    ttlSeconds?: number;
    intervalMs?: number;
}

export interface HeartbeatHandle {
    stop(): void;
}

/**
 * Writes a best-effort liveness key (`worker:*`) to Redis on an interval.
 * Returns a handle so the owning worker can stop the timer on shutdown.
 */
export function startHeartbeat(options: StartHeartbeatOptions): HeartbeatHandle {
    const {
        key,
        queue,
        redis,
        host,
        port,
        ttlSeconds = DEFAULT_TTL_SECONDS,
        intervalMs = DEFAULT_INTERVAL_MS,
    } = options;

    let client: IORedis | null = redis ?? null;
    let ownsClient = false;

    if (!client) {
        if (!host || !port) {
            return { stop: () => {} };
        }
        try {
            client = new IORedis({ host, port, maxRetriesPerRequest: null });
            ownsClient = true;
            client.on("error", () => {
                // Suppress unhandled error crash when Redis is offline in local development
            });
        } catch {
            return { stop: () => {} };
        }
    }

    const activeClient = client;
    const write = (): void => {
        const meta: HeartbeatMeta = {
            pid: process.pid,
            startedAt: new Date().toISOString(),
            lastSeen: new Date().toISOString(),
            ...(queue ? { queue } : {}),
        };
        try {
            activeClient.set(key, JSON.stringify(meta), "EX", ttlSeconds).catch(() => {});
        } catch {
            // heartbeat write is best-effort; do not crash the worker
        }
    };

    write();
    const timer = setInterval(write, intervalMs);
    timer.unref();

    let stopped = false;
    const stop = (): void => {
        if (stopped) return;
        stopped = true;
        clearInterval(timer);
        if (ownsClient) {
            try {
                activeClient.disconnect();
            } catch {
                // ignore
            }
        }
    };

    process.once("exit", stop);
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);

    return { stop };
}
