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

export type TallyVoucherPostStatus = "posted" | "posted_optional" | "skipped" | "refused" | "blocked" | "failed" | "unknown_outcome";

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
        const alreadyCreated = existing?.status === "posted" || existing?.status === "posted_optional";

        if (alreadyCreated && existing) {
            const label = existing.status === "posted_optional" ? "created as optional" : "posted";

            // Rows written before the posting ledger joined the fingerprint only
            // match the legacy hash, so an unchanged voucher is still skipped.
            if (existing.sourceFingerprint === snapshot.fingerprint || existing.sourceFingerprint === snapshot.legacyFingerprint) {
                return {
                    voucherId,
                    voucherCode: snapshot.voucherCode,
                    status: "skipped",
                    message: `Voucher was already ${label} with the same source fingerprint`,
                    tallyVoucherNumber: existing.tallyVoucherNumber,
                    tallyVoucherGuid: existing.tallyVoucherGuid,
                };
            }

            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "blocked",
                message: `Voucher was ${label} earlier but its source data has changed; manual review required`,
                tallyVoucherNumber: existing.tallyVoucherNumber,
                tallyVoucherGuid: existing.tallyVoucherGuid,
            };
        }

        if (existing?.status === "unknown_outcome") {
            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "blocked",
                message: "A previous post has an unknown outcome; run Tally reconciliation before retrying",
                tallyVoucherNumber: existing.tallyVoucherNumber,
                tallyVoucherGuid: existing.tallyVoucherGuid,
            };
        }

        const optional = this.config.voucherOptional;
        let message: string;

        try {
            message = buildVoucherMessage(snapshot, { optional });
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
            const existingRecord = result.alreadyExists || !result.voucherNumber ? await this.tryFindVoucher(snapshot) : null;

            if (existingRecord == null && (result.alreadyExists || !result.voucherNumber)) {
                // Tally did not confirm which voucher it holds, so a posted
                // record (and an invented voucher number) would be a guess.
                return this.recordUnknownOutcome(snapshot, attempts, "UNVERIFIED");
            }

            const postedStatus = (existingRecord?.optional ?? optional) ? "posted_optional" : "posted";
            const tallyVoucherNumber = existingRecord?.voucherNumber ?? result.voucherNumber ?? snapshot.voucherCode;
            const tallyVoucherGuid = existingRecord?.guid ?? null;

            await this.store.recordPosted({
                company,
                voucherId,
                fingerprint: snapshot.fingerprint,
                amountPaise: snapshot.totalPaise,
                attempts,
                tallyVoucherNumber,
                tallyVoucherGuid,
                status: postedStatus,
            });

            return {
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: postedStatus,
                message: result.alreadyExists
                    ? "Voucher already existed in Tally; recorded without re-posting"
                    : postedStatus === "posted_optional"
                      ? "Voucher created as optional in Tally; regularize it in the Day Book"
                      : "Voucher posted to Tally",
                tallyVoucherNumber,
                tallyVoucherGuid,
            };
        } catch (error) {
            const tallyError = error instanceof TallyError ? error : undefined;

            if (this.mayHaveBeenSent(tallyError)) {
                const found = await this.tryFindVoucher(snapshot);

                if (found) {
                    const foundStatus = found.optional ? "posted_optional" : "posted";

                    await this.store.recordPosted({
                        company,
                        voucherId,
                        fingerprint: snapshot.fingerprint,
                        amountPaise: snapshot.totalPaise,
                        attempts,
                        tallyVoucherNumber: found.voucherNumber ?? snapshot.voucherCode,
                        tallyVoucherGuid: found.guid,
                        status: foundStatus,
                    });

                    return {
                        voucherId,
                        voucherCode: snapshot.voucherCode,
                        status: foundStatus,
                        message: found.optional
                            ? "Voucher was found in Tally as optional after an ambiguous response; recorded as optional"
                            : "Voucher was found in Tally after an ambiguous response; recorded as posted",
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

    private async recordUnknownOutcome(snapshot: VoucherSnapshot, attempts: number, errorCode: string): Promise<TallyVoucherPostResult> {
        await this.store.recordFailure({
            company: this.requireCompany(),
            voucherId: snapshot.voucherId,
            fingerprint: snapshot.fingerprint,
            amountPaise: snapshot.totalPaise,
            status: "unknown_outcome",
            errorCode,
            attempts,
        });

        return {
            voucherId: snapshot.voucherId,
            voucherCode: snapshot.voucherCode,
            status: "unknown_outcome",
            message: "Tally reported the import but the voucher could not be found; reconcile before retrying",
            errorCode,
        };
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

        const fallbackDate = snapshot.validFrom ? snapshot.validFrom.replace(/-/g, "") : undefined;

        try {
            return await this.client.findVoucher({
                reference: snapshot.voucherCode,
                voucherNumber: snapshot.voucherCode,
                date: snapshot.voucherDate,
                fallbackDate,
                voucherType: DEFAULT_VOUCHER_TYPE,
                preferOptional: this.config.voucherOptional,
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
