import { Inject, Injectable } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { TallyConfig } from "@/config/tally.config";
import { TallyClient, type TallyLogger } from "../client/tally.client";
import { TallyDisabledError } from "../errors/tally.errors";
import { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import { TALLY_CONFIG } from "../tally.constants";
import { DEFAULT_VOUCHER_TYPE } from "../xml/voucher-xml.builder";
import { TallySyncLedgerStore } from "./tally-sync-ledger.store";

export interface TallyReconcileResult {
    voucherId: number;
    voucherCode: string | null;
    status: "posted" | "posted_optional" | "failed" | "skipped";
    message: string;
    tallyVoucherNumber?: string | null;
    tallyVoucherGuid?: string | null;
}

export interface ReconcileOptions {
    dryRun?: boolean;
}

/**
 * Resolves rows left in `unknown_outcome` by querying Tally for the voucher
 * before any retry. Never posts; it only confirms and records the outcome.
 */
@Injectable()
export class TallyVoucherReconciler {
    constructor(
        private readonly source: ImprestVoucherSource,
        private readonly client: TallyClient,
        private readonly store: TallySyncLedgerStore,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: TallyLogger
    ) {}

    async reconcileUnknownOutcomes(options: ReconcileOptions = {}): Promise<TallyReconcileResult[]> {
        const company = this.requireCompany();
        const rows = await this.store.listByStatus(company, ["unknown_outcome", "posted_optional"]);
        const results: TallyReconcileResult[] = [];

        for (const row of rows) {
            const voucherId = Number(row.entityId);

            if (!Number.isInteger(voucherId) || voucherId <= 0) {
                results.push({ voucherId, voucherCode: null, status: "failed", message: "Invalid voucher id in tally_sync_ledger" });
                continue;
            }

            const snapshot = await this.source.getSnapshot(voucherId);

            if (!snapshot || !snapshot.voucherDate) {
                if (row.status === "posted_optional") {
                    results.push({
                        voucherId,
                        voucherCode: null,
                        status: "skipped",
                        message: `Optional voucher ${voucherId} could not be loaded; left unchanged`,
                    });
                    continue;
                }

                const message = `Voucher ${voucherId} could not be loaded for reconciliation`;

                if (!options.dryRun) {
                    await this.store.recordFailure({
                        company,
                        voucherId,
                        fingerprint: row.sourceFingerprint,
                        amountPaise: row.amountPaise,
                        status: "failed",
                        errorCode: "VOUCHER_NOT_FOUND",
                        attempts: row.attempts,
                    });
                }

                results.push({ voucherId, voucherCode: snapshot?.voucherCode ?? null, status: "failed", message });
                continue;
            }

            const fallbackDate = snapshot.validFrom ? snapshot.validFrom.replace(/-/g, "") : undefined;
            const found = await this.client.findVoucher({
                reference: snapshot.voucherCode,
                voucherNumber: snapshot.voucherCode,
                date: snapshot.voucherDate,
                fallbackDate,
                voucherType: DEFAULT_VOUCHER_TYPE,
                preferOptional: row.status === "posted_optional" ? true : undefined,
            });

            if (found) {
                const foundStatus = found.optional ? "posted_optional" : "posted";

                if (!options.dryRun) {
                    await this.store.recordPosted({
                        company,
                        voucherId,
                        fingerprint: row.sourceFingerprint,
                        amountPaise: row.amountPaise,
                        attempts: row.attempts,
                        tallyVoucherNumber: found.voucherNumber ?? snapshot.voucherCode,
                        tallyVoucherGuid: found.guid,
                        status: foundStatus,
                    });
                }

                const regularized = row.status === "posted_optional" && foundStatus === "posted";

                results.push({
                    voucherId,
                    voucherCode: snapshot.voucherCode,
                    status: foundStatus,
                    message: regularized
                        ? "Optional voucher was regularized in Tally; marked as posted"
                        : found.optional
                          ? "Voucher exists in Tally as optional; marked as optional"
                          : "Voucher exists in Tally; marked as posted",
                    tallyVoucherNumber: found.voucherNumber ?? snapshot.voucherCode,
                    tallyVoucherGuid: found.guid,
                });
                continue;
            }

            if (row.status === "posted_optional") {
                results.push({
                    voucherId,
                    voucherCode: snapshot.voucherCode,
                    status: "skipped",
                    message: "Optional voucher was not found in Tally; left unchanged",
                });
                continue;
            }

            if (!options.dryRun) {
                await this.store.recordFailure({
                    company,
                    voucherId,
                    fingerprint: row.sourceFingerprint,
                    amountPaise: row.amountPaise,
                    status: "failed",
                    errorCode: "NOT_FOUND",
                    attempts: row.attempts,
                });
            }

            results.push({
                voucherId,
                voucherCode: snapshot.voucherCode,
                status: "failed",
                message: "Voucher was not found in Tally; marked as failed (safe to retry in Phase 3)",
            });
        }

        this.logger.info("Tally voucher reconciliation completed", {
            scanned: rows.length,
            posted: results.filter(result => result.status === "posted").length,
            postedOptional: results.filter(result => result.status === "posted_optional").length,
            failed: results.filter(result => result.status === "failed").length,
            dryRun: options.dryRun === true,
        });

        return results;
    }

    private requireCompany(): string {
        if (!this.config.enabled || !this.config.company) {
            throw new TallyDisabledError();
        }

        return this.config.company;
    }
}
