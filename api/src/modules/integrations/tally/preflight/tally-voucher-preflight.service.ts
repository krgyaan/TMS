import { Inject, Injectable } from "@nestjs/common";
import { DRIZZLE } from "@/db/database.module";
import { tallyLedgers } from "@/db/schemas";
import type { DbInstance } from "@db";
import { and, eq, inArray } from "drizzle-orm";
import type { TallyConfig } from "@/config/tally.config";
import { TallyValidationError } from "../errors/tally.errors";
import { ImprestVoucherSource } from "../sources/imprest-voucher.source";
import type { VoucherSnapshot } from "../sources/voucher-snapshot.builder";
import { TALLY_CONFIG } from "../tally.constants";
import { collectLedgerNames, evaluatePreflight, ledgerLookupKeys, type PreflightProblem, type TallyVoucherPreflightResult } from "./preflight.plan";

/**
 * Ledger-only preflight checkpoint. Cost centres are not checked here: a
 * missing Tally cost centre is still rejected by the import with a LINEERROR.
 */
@Injectable()
export class TallyVoucherPreflightService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly source: ImprestVoucherSource,
        @Inject(TALLY_CONFIG) private readonly config: TallyConfig
    ) {}

    async check(voucherId: number): Promise<TallyVoucherPreflightResult> {
        const snapshot = await this.source.getSnapshot(voucherId);

        if (!snapshot) {
            throw new TallyValidationError(`Voucher ${voucherId} not found`);
        }

        return this.checkSnapshot(snapshot);
    }

    async checkSnapshot(snapshot: VoucherSnapshot): Promise<TallyVoucherPreflightResult> {
        if (!this.config.enabled || !this.config.company) {
            const problems: PreflightProblem[] = [
                ...snapshot.problems.map(problem => ({ code: problem.code, message: problem.message, imprestId: problem.imprestId })),
                { code: "TALLY_DISABLED", message: "Tally integration is disabled" },
            ];

            return {
                voucherId: snapshot.voucherId,
                voucherCode: snapshot.voucherCode,
                ready: false,
                problems,
                ledgers: [],
            };
        }

        const company = this.config.company;
        const keys = [...new Set(collectLedgerNames(snapshot).flatMap(ledgerLookupKeys))];
        const rows =
            keys.length > 0
                ? await this.db
                      .select({ name: tallyLedgers.name, isActive: tallyLedgers.isActive })
                      .from(tallyLedgers)
                      .where(and(eq(tallyLedgers.company, company), inArray(tallyLedgers.nameNormalized, keys)))
                : [];

        return evaluatePreflight(snapshot, rows);
    }
}
