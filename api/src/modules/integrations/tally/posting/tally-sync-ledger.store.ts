import { Inject, Injectable } from "@nestjs/common";
import { DRIZZLE } from "@/db/database.module";
import { employeeImprests, employeeImprestVoucherItems, tallySyncLedger } from "@/db/schemas";
import type { TallySyncLedgerStatus } from "@/db/schemas/integrations/tally-sync.schema";
import type { DbInstance } from "@db";
import { and, eq, inArray, lt, notInArray } from "drizzle-orm";

type Tx = Parameters<Parameters<DbInstance["transaction"]>[0]>[0];

const ENTITY_TYPE = "imprest_voucher";

/** A row in these states is complete: its Tally identifiers must be preserved. */
const COMPLETED_STATUSES: TallySyncLedgerStatus[] = ["posted", "posted_optional"];

export interface TallySyncLedgerSnapshot {
    status: TallySyncLedgerStatus;
    sourceFingerprint: string;
    amountPaise: number;
    tallyVoucherNumber: string | null;
    tallyVoucherGuid: string | null;
    attempts: number;
    lastErrorCode: string | null;
}

export interface TallySyncLedgerRow {
    entityId: string;
    status: TallySyncLedgerStatus;
    sourceFingerprint: string;
    amountPaise: number;
    attempts: number;
}

export interface RecordSyncLedgerParams {
    company: string;
    voucherId: number;
    fingerprint: string;
    amountPaise: number;
    attempts: number;
}

interface SyncLedgerValues {
    company: string;
    entityId: string;
    sourceFingerprint: string;
    amountPaise: number;
    status: TallySyncLedgerStatus;
    tallyVoucherNumber: string | null;
    tallyVoucherGuid: string | null;
    attempts: number;
    lastErrorCode: string | null;
    postedAt: Date | null;
}

/**
 * Owns the `tally_sync_ledger` row for a voucher and the resulting
 * `employee_imprests.tally_status` flag. The row is the single source of truth
 * for idempotency and for the "already posted" lock.
 */
@Injectable()
export class TallySyncLedgerStore {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    async findByVoucher(company: string, voucherId: number): Promise<TallySyncLedgerSnapshot | null> {
        const [row] = await this.db
            .select({
                status: tallySyncLedger.status,
                sourceFingerprint: tallySyncLedger.sourceFingerprint,
                amountPaise: tallySyncLedger.amountPaise,
                tallyVoucherNumber: tallySyncLedger.tallyVoucherNumber,
                tallyVoucherGuid: tallySyncLedger.tallyVoucherGuid,
                attempts: tallySyncLedger.attempts,
                lastErrorCode: tallySyncLedger.lastErrorCode,
            })
            .from(tallySyncLedger)
            .where(this.whereVoucher(company, voucherId))
            .limit(1);

        return row ? { ...row, status: row.status as TallySyncLedgerStatus } : null;
    }

    async recordPosted(params: RecordSyncLedgerParams & { tallyVoucherNumber: string; tallyVoucherGuid: string | null; status?: "posted" | "posted_optional" }): Promise<void> {
        const status = params.status ?? "posted";

        await this.db.transaction(async tx => {
            await this.upsert(tx, {
                company: params.company,
                entityId: String(params.voucherId),
                sourceFingerprint: params.fingerprint,
                amountPaise: params.amountPaise,
                status,
                tallyVoucherNumber: params.tallyVoucherNumber,
                tallyVoucherGuid: params.tallyVoucherGuid,
                attempts: params.attempts,
                lastErrorCode: null,
                postedAt: new Date(),
            });

            if (status === "posted") {
                await this.markImprestsPosted(tx, params.voucherId);
            }
        });
    }

    async tryMarkQueued(params: RecordSyncLedgerParams): Promise<boolean> {
        const now = new Date();
        const [row] = await this.db
            .insert(tallySyncLedger)
            .values({
                company: params.company,
                entityType: ENTITY_TYPE,
                entityId: String(params.voucherId),
                sourceFingerprint: params.fingerprint,
                amountPaise: params.amountPaise,
                status: "queued",
                tallyVoucherNumber: null,
                tallyVoucherGuid: null,
                attempts: params.attempts,
                lastErrorCode: null,
                postedAt: null,
                createdAt: now,
                updatedAt: now,
            })
            .onConflictDoUpdate({
                target: [tallySyncLedger.company, tallySyncLedger.entityType, tallySyncLedger.entityId],
                set: {
                    sourceFingerprint: params.fingerprint,
                    amountPaise: params.amountPaise,
                    status: "queued",
                    lastErrorCode: null,
                    postedAt: null,
                    updatedAt: now,
                },
                setWhere: notInArray(tallySyncLedger.status, ["queued", "processing", "unknown_outcome", ...COMPLETED_STATUSES]),
            })
            .returning({ id: tallySyncLedger.id });

        return Boolean(row);
    }

    async markProcessing(company: string, voucherId: number): Promise<void> {
        await this.db
            .update(tallySyncLedger)
            .set({ status: "processing", updatedAt: new Date() })
            .where(and(this.whereVoucher(company, voucherId), eq(tallySyncLedger.status, "queued")));
    }

    /**
     * Marks only an in-flight queue row as failed. A late worker error must not
     * overwrite a posted or unknown_outcome row written by another attempt.
     */
    async failQueued(company: string, voucherId: number, errorCode: string): Promise<void> {
        await this.db
            .update(tallySyncLedger)
            .set({ status: "failed", lastErrorCode: errorCode, updatedAt: new Date() })
            .where(and(this.whereVoucher(company, voucherId), inArray(tallySyncLedger.status, ["queued", "processing"])));
    }

    async recordFailure(params: RecordSyncLedgerParams & { status: "failed" | "unknown_outcome"; errorCode: string | null }): Promise<void> {
        await this.upsert(
            this.db,
            {
                company: params.company,
                entityId: String(params.voucherId),
                sourceFingerprint: params.fingerprint,
                amountPaise: params.amountPaise,
                status: params.status,
                tallyVoucherNumber: null,
                tallyVoucherGuid: null,
                attempts: params.attempts,
                lastErrorCode: params.errorCode,
                postedAt: null,
            },
            // A late failure from a concurrent attempt must not clear a row that
            // has already been confirmed in Tally.
            COMPLETED_STATUSES
        );
    }

    async listByStatus(company: string, statuses: readonly TallySyncLedgerStatus[]): Promise<TallySyncLedgerRow[]> {
        if (statuses.length === 0) {
            return [];
        }

        const rows = await this.db
            .select({
                entityId: tallySyncLedger.entityId,
                status: tallySyncLedger.status,
                sourceFingerprint: tallySyncLedger.sourceFingerprint,
                amountPaise: tallySyncLedger.amountPaise,
                attempts: tallySyncLedger.attempts,
            })
            .from(tallySyncLedger)
            .where(and(eq(tallySyncLedger.company, company), eq(tallySyncLedger.entityType, ENTITY_TYPE), inArray(tallySyncLedger.status, [...statuses])));

        return rows.map(row => ({ ...row, status: row.status as TallySyncLedgerStatus }));
    }

    async listStaleQueued(company: string, updatedBefore: Date): Promise<TallySyncLedgerRow[]> {
        const rows = await this.db
            .select({
                entityId: tallySyncLedger.entityId,
                status: tallySyncLedger.status,
                sourceFingerprint: tallySyncLedger.sourceFingerprint,
                amountPaise: tallySyncLedger.amountPaise,
                attempts: tallySyncLedger.attempts,
            })
            .from(tallySyncLedger)
            .where(
                and(
                    eq(tallySyncLedger.company, company),
                    eq(tallySyncLedger.entityType, ENTITY_TYPE),
                    eq(tallySyncLedger.status, "queued"),
                    lt(tallySyncLedger.updatedAt, updatedBefore)
                )
            );

        return rows.map(row => ({ ...row, status: row.status as TallySyncLedgerStatus }));
    }

    private whereVoucher(company: string, voucherId: number) {
        return and(eq(tallySyncLedger.company, company), eq(tallySyncLedger.entityType, ENTITY_TYPE), eq(tallySyncLedger.entityId, String(voucherId)));
    }

    private async markImprestsPosted(tx: Tx, voucherId: number): Promise<void> {
        const links = await tx
            .select({ imprestId: employeeImprestVoucherItems.imprestId })
            .from(employeeImprestVoucherItems)
            .where(eq(employeeImprestVoucherItems.voucherId, voucherId));

        if (links.length === 0) {
            return;
        }

        await tx
            .update(employeeImprests)
            .set({ tallyStatus: 1, updatedAt: new Date() })
            .where(
                inArray(
                    employeeImprests.id,
                    links.map(link => link.imprestId)
                )
            );
    }

    private async upsert(executor: DbInstance | Tx, values: SyncLedgerValues, skipStatuses?: readonly TallySyncLedgerStatus[]): Promise<void> {
        const now = new Date();

        await executor
            .insert(tallySyncLedger)
            .values({
                company: values.company,
                entityType: ENTITY_TYPE,
                entityId: values.entityId,
                sourceFingerprint: values.sourceFingerprint,
                amountPaise: values.amountPaise,
                status: values.status,
                tallyVoucherNumber: values.tallyVoucherNumber,
                tallyVoucherGuid: values.tallyVoucherGuid,
                attempts: values.attempts,
                lastErrorCode: values.lastErrorCode,
                postedAt: values.postedAt,
                createdAt: now,
                updatedAt: now,
            })
            .onConflictDoUpdate({
                target: [tallySyncLedger.company, tallySyncLedger.entityType, tallySyncLedger.entityId],
                set: {
                    sourceFingerprint: values.sourceFingerprint,
                    amountPaise: values.amountPaise,
                    status: values.status,
                    tallyVoucherNumber: values.tallyVoucherNumber,
                    tallyVoucherGuid: values.tallyVoucherGuid,
                    attempts: values.attempts,
                    lastErrorCode: values.lastErrorCode,
                    postedAt: values.postedAt,
                    updatedAt: now,
                },
                ...(skipStatuses && skipStatuses.length > 0 ? { setWhere: notInArray(tallySyncLedger.status, [...skipStatuses]) } : {}),
            });
    }
}
