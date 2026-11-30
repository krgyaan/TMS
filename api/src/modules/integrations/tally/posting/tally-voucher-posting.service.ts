import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { TallyConfig } from "@/config/tally.config";
import { TallyClient, type TallyLogger } from "../client/tally.client";
import { TallyDisabledError, TallyError, TallyValidationError } from "../errors/tally.errors";
import type { VoucherProblem, VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import { TALLY_CONFIG } from "../tally.constants";
import { buildVoucherMessage, DEFAULT_VOUCHER_TYPE } from "../xml/voucher-xml.builder";
import { TallySyncLedgerStore } from "./tally-sync-ledger.store";

export type TallyVoucherPostStatus = "posted" | "skipped" | "refused" | "blocked" | "failed" | "unknown_outcome";

export interface TallyVoucherPostResult {
    voucherId: number;
    voucherCode: string;
    status: TallyVoucherPostStatus;
    message: string;
    problems?: VoucherProblem[];
    tallyVoucherNumber?: string | null;
    tallyVoucherGuid?: string | null;
    errorCode?: string | null;
}

/**
 * Synchronous voucher posting for Phase 2.
 *
 * Order of operations: snapshot → idempotency check → XML → Tally import →
 * `tally_sync_ledger` (posted/failed/unknown_outcome) → `tally_status`.
 * Ambiguous network failures are reconciled by looking the voucher up before
 * recording an unknown outcome; the queue/retry layer is Phase 3.
 */
@Injectable()
export class TallyVoucherPostingService {
    constructor(
        private readonly source: ImprestVoucherSource,
        private readonly client: TallyClient,
        private readonly store: TallySyncLedgerStore,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: TallyLogger
    ) {}

    async postVoucher(voucherId: number): Promise<TallyVoucherPostResult> {
        const company = this.requireCompany();
        const snapshot = await this.source.getSnapshot(voucherId);

        if (!snapshot) {
            throw new TallyValidationError(`Voucher ${voucherId} not found`);
        }

        if (!snapshot.postable) {
            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "refused",
                message: "Voucher is not postable; resolve the problems first",
                problems: snapshot.problems,
            };
        }

        const existing = await this.store.findByVoucher(company, voucherId);

        if (existing?.status === "posted") {
            if (existing.sourceFingerprint === snapshot.fingerprint) {
                return {
                    voucherId,
                    voucherCode: snapshot.voucherCode,
                    status: "skipped",
                    message: "Voucher was already posted with the same source fingerprint",
                    tallyVoucherNumber: existing.tallyVoucherNumber,
                    tallyVoucherGuid: existing.tallyVoucherGuid,
                };
            }

            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "blocked",
                message: "Voucher was posted earlier but its source data has changed; manual review required",
                tallyVoucherNumber: existing.tallyVoucherNumber,
                tallyVoucherGuid: existing.tallyVoucherGuid,
            };
        }

        let message: string;

        try {
            message = buildVoucherMessage(snapshot);
        } catch (error) {
            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "refused",
                message: error instanceof Error ? error.message : "Voucher could not be rendered",
            };
        }

        const attempts = (existing?.attempts ?? 0) + 1;

        try {
            const result = await this.client.postVouchers([message]);
            const found = await this.tryFindVoucher(snapshot);
            const tallyVoucherNumber = found?.voucherNumber ?? snapshot.voucherCode;
            const tallyVoucherGuid = found?.guid ?? null;

            await this.store.recordPosted({
                company,
                voucherId,
                fingerprint: snapshot.fingerprint,
                amountPaise: snapshot.totalPaise,
                attempts,
                tallyVoucherNumber,
                tallyVoucherGuid,
            });

            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "posted",
                message: result.alreadyExists ? "Voucher already existed in Tally; recorded as posted" : "Voucher posted to Tally",
                tallyVoucherNumber,
                tallyVoucherGuid,
            };
        } catch (error) {
            const tallyError = error instanceof TallyError ? error : undefined;

            if (this.mayHaveBeenSent(tallyError)) {
                const found = await this.tryFindVoucher(snapshot);

                if (found) {
                    await this.store.recordPosted({
                        company,
                        voucherId,
                        fingerprint: snapshot.fingerprint,
                        amountPaise: snapshot.totalPaise,
                        attempts,
                        tallyVoucherNumber: found.voucherNumber ?? snapshot.voucherCode,
                        tallyVoucherGuid: found.guid,
                    });

                    return {
                        voucherId,
                        voucherCode: snapshot.voucherCode,
                        status: "posted",
                        message: "Voucher was found in Tally after an ambiguous response; recorded as posted",
                        tallyVoucherNumber: found.voucherNumber ?? snapshot.voucherCode,
                        tallyVoucherGuid: found.guid,
                    };
                }

                await this.store.recordFailure({
                    company,
                    voucherId,
                    fingerprint: snapshot.fingerprint,
                    amountPaise: snapshot.totalPaise,
                    status: "unknown_outcome",
                    errorCode: tallyError?.code ?? "UNKNOWN",
                    attempts,
                });

                return {
                    voucherId,
                    voucherCode: snapshot.voucherCode,
                    status: "unknown_outcome",
                    message: tallyError?.message ?? "Tally did not return a definitive result; reconcile before retrying",
                    errorCode: tallyError?.code ?? "UNKNOWN",
                };
            }

            await this.store.recordFailure({
                company,
                voucherId,
                fingerprint: snapshot.fingerprint,
                amountPaise: snapshot.totalPaise,
                status: "failed",
                errorCode: tallyError?.code ?? "UNKNOWN",
                attempts,
            });

            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "failed",
                message: tallyError?.message ?? "Voucher posting failed",
                errorCode: tallyError?.code ?? "UNKNOWN",
            };
        }
    }

    private requireCompany(): string {
        if (!this.config.enabled || !this.config.company) {
            throw new TallyDisabledError();
        }

        return this.config.company;
    }

    private mayHaveBeenSent(error: TallyError | undefined): boolean {
        if (!error) {
            return true;
        }

        return error.retryable || error.code === "PROTOCOL" || error.code === "UNKNOWN_OUTCOME";
    }

    private async tryFindVoucher(snapshot: VoucherSnapshot) {
        if (!snapshot.voucherDate) {
            return null;
        }

        try {
            return await this.client.findVoucher({
                voucherNumber: snapshot.voucherCode,
                date: snapshot.voucherDate,
                voucherType: DEFAULT_VOUCHER_TYPE,
            });
        } catch (error) {
            this.logger.warn("Voucher lookup failed while reconciling a post", {
                voucherId: snapshot.voucherId,
                error: error instanceof Error ? error.message : String(error),
            });

            return null;
        }
    }
}
