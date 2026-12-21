import type { DefaultJobOptions } from "bullmq";

/**
 * Single source of truth for every BullMQ queue in the system.
 * Producers, workers, health checks, monitoring and maintenance scripts
 * all read from this registry instead of duplicating queue names.
 */
export const QUEUE_NAMES = {
    followup: "followup-mail-queue",
    checklist: "checklist-mail-queue",
    videoProcessing: "video-processing-queue",
    genericMail: "generic-mail-queue",
    leadFollowup: "lead-followup-mail-queue",
    pdfExtraction: "pdf-extraction-queue",
    operationNotification: "operation-notification-queue",
    tallyVoucher: "tally-voucher-queue",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export interface QueueDefinition {
    name: QueueName;
    displayName: string;
    heartbeatKey: string;
    defaultJobOptions: DefaultJobOptions;
}

const RETAIN_COMPLETED: DefaultJobOptions["removeOnComplete"] = { count: 1000, age: 7 * 24 * 3600 };
const RETAIN_FAILED: DefaultJobOptions["removeOnFail"] = { count: 5000, age: 30 * 24 * 3600 };

export const QUEUE_DEFINITIONS: QueueDefinition[] = [
    {
        name: QUEUE_NAMES.followup,
        displayName: "Follow-up Mail",
        heartbeatKey: "worker:followup",
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 30000 },
            removeOnComplete: RETAIN_COMPLETED,
            removeOnFail: RETAIN_FAILED,
        },
    },
    {
        name: QUEUE_NAMES.checklist,
        displayName: "Account Checklist",
        heartbeatKey: "worker:account-checklist",
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 10000 },
            removeOnComplete: RETAIN_COMPLETED,
            removeOnFail: RETAIN_FAILED,
        },
    },
    {
        name: QUEUE_NAMES.videoProcessing,
        displayName: "Video Processing",
        heartbeatKey: "worker:video-processing",
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 10000 },
            removeOnComplete: RETAIN_COMPLETED,
            removeOnFail: RETAIN_FAILED,
        },
    },
    {
        name: QUEUE_NAMES.genericMail,
        displayName: "Generic Mail",
        heartbeatKey: "worker:generic-mail",
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 30000 },
            removeOnComplete: RETAIN_COMPLETED,
            removeOnFail: RETAIN_FAILED,
        },
    },
    {
        name: QUEUE_NAMES.leadFollowup,
        displayName: "Lead Follow-up Mail",
        heartbeatKey: "worker:lead-followup",
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 30000 },
            removeOnComplete: RETAIN_COMPLETED,
            removeOnFail: RETAIN_FAILED,
        },
    },
    {
        name: QUEUE_NAMES.pdfExtraction,
        displayName: "PDF Extraction",
        heartbeatKey: "worker:pdf-extraction",
        defaultJobOptions: {
            attempts: 2,
            backoff: { type: "exponential", delay: 5000 },
            removeOnComplete: { count: 1000, age: 24 * 3600 },
            removeOnFail: { count: 5000, age: 7 * 24 * 3600 },
        },
    },
    {
        name: QUEUE_NAMES.operationNotification,
        displayName: "Operation Notifications",
        heartbeatKey: "worker:operation-notification",
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 5000 },
            removeOnComplete: RETAIN_COMPLETED,
            removeOnFail: RETAIN_FAILED,
        },
    },
    {
        name: QUEUE_NAMES.tallyVoucher,
        displayName: "Tally Voucher",
        heartbeatKey: "worker:tally",
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: "exponential", delay: 30000 },
            removeOnComplete: RETAIN_COMPLETED,
            removeOnFail: RETAIN_FAILED,
        },
    },
];

export const QUEUE_DEFINITION_BY_NAME = new Map<QueueName, QueueDefinition>(
    QUEUE_DEFINITIONS.map(def => [def.name, def]),
);

/** Injection token for the `Map<QueueName, Queue>` registry. */
export const QUEUE_REGISTRY = "QUEUE_REGISTRY";
export type QueueRegistry = Map<QueueName, import("bullmq").Queue>;
