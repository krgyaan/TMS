import { Inject, Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { sql } from "drizzle-orm";
import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import type IORedis from "ioredis";
import { Queue } from "bullmq";
import { ClaudeUsageService } from "@/modules/master/claude-usage/claude-usage.service";

export interface WorkerHeartbeat {
    pid?: number;
    startedAt?: string;
    lastSeen?: string;
    queue?: string;
}

export interface HealthResult {
    status: "ok" | "degraded" | "down";
    data: Record<string, unknown>;
}

const WORKER_KEYS: Record<string, string> = {
    followup: "worker:followup",
    accountChecklist: "worker:account-checklist",
    videoProcessing: "worker:video-processing",
    genericMail: "worker:generic-mail",
    tally: "worker:tally",
};

const QUEUE_DEFINITIONS: { key: string; token: string }[] = [
    { key: "followup-mail-queue", token: "FOLLOWUP_QUEUE" },
    { key: "checklist-mail-queue", token: "CHECKLIST_QUEUE" },
    { key: "video-processing-queue", token: "VIDEO_PROCESSING_QUEUE" },
    { key: "generic-mail-queue", token: "GENERIC_QUEUE" },
];

@Injectable()
export class HealthService implements OnApplicationBootstrap {
    private readonly logger = new Logger(HealthService.name);

    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject("REDIS_CONNECTION") private readonly redis: IORedis | null,
        @Inject("FOLLOWUP_QUEUE") private readonly followupQueue: Queue,
        @Inject("CHECKLIST_QUEUE") private readonly checklistQueue: Queue,
        @Inject("VIDEO_PROCESSING_QUEUE") private readonly videoProcessingQueue: Queue,
        @Inject("GENERIC_QUEUE") private readonly genericQueue: Queue,
        private readonly claudeUsageService: ClaudeUsageService,
        private readonly configService: ConfigService,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.verifyRequiredTablesStartup();
    }

    async verifyRequiredTablesStartup(): Promise<{ missingTables: string[]; existingTables: string[] }> {
        const requiredTables = ['tender_extractions', 'claude_token_usage'];
        try {
            const result = await this.db.execute<{ table_name: string }>(sql`
                SELECT table_name 
                FROM information_schema.tables 
                WHERE table_schema = 'public' 
                  AND table_name IN ('tender_extractions', 'claude_token_usage')
            `);

            const rows = Array.isArray(result) ? result : (result as any)?.rows || [];
            const existing = new Set<string>(rows.map((r: any) => String(r.table_name)));
            const missing = requiredTables.filter((t) => !existing.has(t));

            if (missing.length > 0) {
                this.logger.error(
                    `[CRITICAL DATABASE INTEGRITY ERROR] Required table(s) missing from database: [${missing.join(', ')}]. ` +
                    `Auto-extraction result persistence and Claude token usage tracking WILL FAIL until database migrations are applied!`,
                );
            } else {
                this.logger.log(`[DatabaseIntegrity] Required AI extraction tables verified: [${requiredTables.join(', ')}]`);
            }

            return {
                missingTables: missing,
                existingTables: Array.from(existing),
            };
        } catch (err: unknown) {
            const errMsg = err instanceof Error ? err.message : String(err);
            this.logger.error(`[DatabaseIntegrity] Failed to check required database tables on startup: ${errMsg}`);
            return {
                missingTables: requiredTables,
                existingTables: [],
            };
        }
    }

    private queues(): Record<string, Queue> {
        return {
            "followup-mail-queue": this.followupQueue,
            "checklist-mail-queue": this.checklistQueue,
            "video-processing-queue": this.videoProcessingQueue,
            "generic-mail-queue": this.genericQueue,
        };
    }

    async getHealth(): Promise<HealthResult> {
        const [api, database, redis, queues, workers, email, claude, volksAi] = await Promise.all([
            Promise.resolve(this.checkApi()),
            this.checkDatabase(),
            this.checkRedis(),
            this.checkQueues(),
            this.checkWorkers(),
            this.checkEmail(),
            this.checkClaude(),
            this.checkVolksAi(),
        ]);

        const volksAiHealth: HealthResult = {
            status: volksAi.status === "healthy" ? "ok" : "down",
            data: volksAi,
        };

        const results = { api, database, redis, queues, workers, email, claude, volksAi: volksAiHealth };
        const statuses = [api.status, database.status, redis.status, queues.status, workers.status, email.status, claude.status, volksAiHealth.status];

        const status: "ok" | "degraded" | "down" = statuses.includes("down") ? "down" : statuses.includes("degraded") ? "degraded" : "ok";

        return { status, data: results };
    }

    /**
     * Verifies connectivity to VOLKS_AI_SERVICE_URL and returns only status and latency.
     */
    async checkVolksAi(): Promise<{ status: "healthy" | "unhealthy"; latencyMs?: number }> {
        const serviceUrl =
            this.configService.get<string>('volksAi.serviceUrl') ||
            this.configService.get<string>('volksAi.VOLKS_AI_SERVICE_URL') ||
            'http://localhost:8001';
        const endpoint = `${serviceUrl.replace(/\/+$/, '')}/health`;
        const startTime = Date.now();

        try {
            const res = await fetch(endpoint, {
                method: 'GET',
                signal: AbortSignal.timeout(5000),
            });
            const latencyMs = Date.now() - startTime;
            if (res.ok) {
                return { status: 'healthy', latencyMs };
            }
            return { status: 'unhealthy', latencyMs };
        } catch {
            return { status: 'unhealthy' };
        }
    }

    private async checkClaude(): Promise<HealthResult> {
        try {
            const currentTpm = await this.claudeUsageService.getCurrentTpm();
            return {
                status: "ok",
                data: {
                    currentTpm,
                    status: "healthy",
                    models: ["claude-haiku-4-5-20251001", "claude-sonnet-5-5"],
                },
            };
        } catch (err: unknown) {
            return {
                status: "degraded",
                data: { error: (err as Error).message },
            };
        }
    }


    private checkApi(): HealthResult {
        const startedAt = new Date().toISOString();
        return {
            status: "ok",
            data: {
                processId: process.pid,
                uptimeSeconds: Math.round(process.uptime()),
                version: "1.0.1",
                timestamp: startedAt,
            },
        };
    }

    private async checkDatabase(): Promise<HealthResult> {
        const startedAt = Date.now();
        try {
            await this.db.execute(sql`SELECT 1`);
            const tableCheck = await this.verifyRequiredTablesStartup();

            if (tableCheck.missingTables.length > 0) {
                return {
                    status: "degraded",
                    data: {
                        latencyMs: Date.now() - startedAt,
                        error: `Required database table(s) missing: ${tableCheck.missingTables.join(', ')}`,
                        missingTables: tableCheck.missingTables,
                        requiredTables: ['tender_extractions', 'claude_token_usage'],
                    },
                };
            }

            return {
                status: "ok",
                data: {
                    latencyMs: Date.now() - startedAt,
                    verifiedTables: tableCheck.existingTables,
                },
            };
        } catch (err: unknown) {
            return {
                status: "down",
                data: { error: err instanceof Error ? err.message : String(err) },
            };
        }
    }

    private async checkRedis(): Promise<HealthResult> {
        if (!this.redis || this.redis.status !== 'ready') {
            return { status: "down", data: { error: "redis connection unavailable" } };
        }
        try {
            const pong = await this.redis.ping();
            return {
                status: pong === "PONG" ? "ok" : "degraded",
                data: { ping: pong },
            };
        } catch (err: unknown) {
            return {
                status: "down",
                data: { error: err instanceof Error ? err.message : String(err) },
            };
        }
    }

    private async checkQueues(): Promise<HealthResult> {
        if (!this.redis || this.redis.status !== 'ready') {
            const details: Record<string, { status: string; error: string }> = {};
            for (const def of QUEUE_DEFINITIONS) {
                details[def.key] = { status: "down", error: "redis connection unavailable" };
            }
            return { status: "down", data: details };
        }

        const queues = this.queues();
        const details: Record<string, Record<string, number | string | undefined>> = {};
        let degraded = false;

        for (const def of QUEUE_DEFINITIONS) {
            const queue = queues[def.key];
            try {
                const counts = (await queue.getJobCounts("waiting", "active", "delayed", "failed", "completed")) as Record<string, number | undefined>;
                details[def.key] = { ...counts };
                if ((counts.failed ?? 0) > 0 || (counts.active ?? 0) > 0) {
                    degraded = true;
                }
            } catch (err: unknown) {
                details[def.key] = {
                    error: err instanceof Error ? err.message : String(err),
                };
                degraded = true;
            }
        }

        return {
            status: degraded ? "degraded" : "ok",
            data: details,
        };
    }

    private async checkWorkers(): Promise<HealthResult> {
        if (!this.redis || this.redis.status !== 'ready') {
            const details: Record<string, { status: string; error: string }> = {};
            for (const key of Object.keys(WORKER_KEYS)) {
                details[key] = { status: "down", error: "redis connection unavailable" };
            }
            return { status: "down", data: details };
        }

        const details: Record<string, { status: "up" | "stale" | "down"; lastSeen?: string; pid?: number; queue?: string; error?: string }> = {};
        let degraded = false;

        for (const [name, redisKey] of Object.entries(WORKER_KEYS)) {
            try {
                const raw = await this.redis.get(redisKey);
                if (!raw) {
                    details[name] = { status: "down" };
                    degraded = true;
                    continue;
                }
                const parsed = JSON.parse(raw) as WorkerHeartbeat;
                const lastSeen = parsed.lastSeen ? Date.parse(parsed.lastSeen) : NaN;
                const stale = Number.isNaN(lastSeen) || Date.now() - lastSeen > 30_000;
                details[name] = {
                    status: stale ? "stale" : "up",
                    lastSeen: parsed.lastSeen,
                    pid: parsed.pid,
                    queue: parsed.queue,
                };
                if (stale) degraded = true;
            } catch (err: unknown) {
                details[name] = {
                    status: "down",
                    error: err instanceof Error ? err.message : String(err),
                };
                degraded = true;
            }
        }

        return {
            status: degraded ? "degraded" : "ok",
            data: details,
        };
    }

    private async checkEmail(): Promise<HealthResult> {
        try {
            const counts = await this.db.execute(sql`
                SELECT
                    COUNT(*) FILTER (WHERE status = 'pending')::int  AS pending,
                    COUNT(*) FILTER (WHERE status = 'sending')::int  AS sending,
                    COUNT(*) FILTER (WHERE status = 'sent')::int     AS sent,
                    COUNT(*) FILTER (WHERE status = 'failed')::int   AS failed,
                    MAX(last_attempt_at)                             AS last_attempt_at
                FROM email_logs
            `);
            const rows = counts.rows as Array<{
                pending?: number;
                sending?: number;
                sent?: number;
                failed?: number;
                last_attempt_at?: string | Date;
            }>;
            const row = rows[0] ?? {};
            const failed = row.failed ?? 0;
            return {
                status: failed > 0 ? "degraded" : "ok",
                data: {
                    pending: row.pending ?? 0,
                    sending: row.sending ?? 0,
                    sent: row.sent ?? 0,
                    failed,
                    lastAttemptAt: row.last_attempt_at ?? null,
                },
            };
        } catch (err: unknown) {
            return {
                status: "down",
                data: { error: err instanceof Error ? err.message : String(err) },
            };
        }
    }
}
