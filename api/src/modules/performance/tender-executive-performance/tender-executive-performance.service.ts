import { Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray, between, lte, desc, sql, gte } from "drizzle-orm";
import { PerformanceQueryDto } from "./zod/performance-query.dto";
import { StagePerformance } from "./zod/stage-performance.type";
import { TenderInfo, tenderInfos } from "@db/schemas/tendering/tenders.schema";
import { timerTrackers } from "@db/schemas/workflow/timer.schema";
import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";
import { STAGE_CONFIG } from "../config/stage-config";
import { tenderResultDetails } from "@/db/schemas/tendering/tender-result-details.schema";
import { tenderResults } from "@/db/schemas/tendering/tender-result.schema";
import { bidSubmissions } from "@/db/schemas/tendering/bid-submissions.schema";
import { TenderListQuery } from "./zod/tender.dto";
import { TenderOutcomeStatus } from "./zod/stage-performance.type";
import { fa } from "zod/v4/locales";
import { paymentInstruments, paymentRequests, reverseAuctions, tenderCostingSheets, tenderInformation, tenderQueries, users, leadEnquiries } from "@/db/schemas";
import type { TenderKpiBucket } from "./zod/tender-buckets.type";
import { TenderMeta } from "./zod/tender.types";
import { StageBacklogQueryDto } from "./zod/stage-backlog-query.dto";
import { EmdBalanceQueryDto } from "./zod/emd-balance-query.dto";
import { STAGE_BACKLOG_CONFIG, STAGE_BACKLOG_KPI_RANK } from "../config/stage-backlog.config";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { rfqs, physicalDocs } from "@/db/schemas";
import { tenderDocumentChecklists } from "@db/schemas/tendering/tender-document-checklists.schema";

function isWon(status: number) {
    return [25, 26, 27, 28].includes(status);
}

function isLost(status: number) {
    return [18, 21, 22, 24].includes(status);
}

function isDisqualified(status: number) {
    return [33, 38, 39, 41].includes(status);
}

function resolvePeriod(type: "MONTH" | "QUARTER" | "FY", year: number, month?: number, quarter?: number): Period {
    if (type === "MONTH") {
        const from = new Date(Date.UTC(year, month! - 1, 1));
        const to = new Date(Date.UTC(year, month!, 0, 23, 59, 59));
        return { from, to, label: `${from.toLocaleString("en", { month: "short" })} ${year}` };
    }

    if (type === "QUARTER") {
        const qStartMonth = (quarter! - 1) * 3;
        const from = new Date(Date.UTC(year, qStartMonth, 1));
        const to = new Date(Date.UTC(year, qStartMonth + 3, 0, 23, 59, 59));
        return { from, to, label: `Q${quarter} ${year}` };
    }

    const from = new Date(Date.UTC(year, 3, 1));
    const to = new Date(Date.UTC(year + 1, 2, 31, 23, 59, 59));
    return { from, to, label: `FY ${year}-${year + 1}` };
}

type Period = {
    from: Date;
    to: Date;
    label: string;
};

type Bucket = {
    count: number;
    value: number;
    drilldown: any[];
};

const emptyBucket = (): Bucket => ({
    count: 0,
    value: 0,
    drilldown: [],
});

const EMD_OVERDUE_GRACE_DAYS = 14;

export interface TenderListRow {
    id: number;
    tenderNo: string;
    tenderName: string;
    organizationName?: string | null;
    value: number;
    dueDate: Date;
    status: TenderOutcomeStatus;
}

interface StageDrilldownItem {
    tenderId: number;
    tenderNo?: string;
    tenderName?: string;

    stageKey: string;

    deadline?: Date | null;
    completedAt?: Date | null;
    daysOverdue?: number | null;

    meta?: Record<string, any>;

    value?: number;
    status?: string | null;
}

function getExecutiveStages() {
    return STAGE_CONFIG.filter(s => !s.tlStage);
}

function getWeekNumber(date: Date): number {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil(((+d - +yearStart) / 86400000 + 1) / 7);
}

function mapStatusToKpi(statusCode: number): TenderKpiBucket {
    if ([25, 26, 27, 28].includes(statusCode)) return "WON";

    if ([18, 21, 22, 24].includes(statusCode)) return "LOST";

    if ([33, 38, 39, 41].includes(statusCode)) return "DISQUALIFIED";

    if ([8, 16, 36].includes(statusCode)) return "MISSED";

    if ([9, 10, 11, 12, 13, 14, 15, 31, 32, 34, 35].includes(statusCode)) return "REJECTED";

    if ([17, 19, 20, 23, 37, 40].includes(statusCode)) return "RESULT_AWAITED";

    if ([1, 2, 3, 4, 5, 6, 7, 29, 30].includes(statusCode)) return "PENDING";

    return "ALLOCATED";
}

const APP_OFFSET = "+05:30";

function istDayBounds(fromDate: string, toDate: string): { start: Date; end: Date } {
    return {
        start: new Date(`${fromDate}T00:00:00${APP_OFFSET}`),
        end: new Date(`${toDate}T23:59:59.999${APP_OFFSET}`),
    };
}

function classifyStage(row?: StagePerformance): StageState {
    if (!row || !row.applicable) {
        return "NOT_APPLICABLE";
    }

    if (row.completed) {
        return "DONE";
    }

    return "PENDING";
}

type EmdFinancialState = "LOCKED" | "RETURNED" | "SETTLED";

function resolveEmdFinancialState(instrumentType: string, action: number | null): EmdFinancialState {
    switch (instrumentType) {
        case "Portal Payment":
        case "Bank Transfer":
            if (action === 3) return "RETURNED";
            if (action === 4) return "SETTLED";
            return "LOCKED";

        case "DD":
        case "FDR":
            if ([3, 4, 5].includes(action ?? -1)) return "RETURNED";
            if ([6, 7].includes(action ?? -1)) return "SETTLED";
            return "LOCKED";

        case "BG":
            if (action === 6) return "RETURNED";
            if ([8, 9].includes(action ?? -1)) return "SETTLED";
            return "LOCKED";

        default:
            return "LOCKED";
    }
}
const TERMINAL_KPI: TenderKpiBucket[] = ["WON", "LOST", "DISQUALIFIED", "MISSED", "REJECTED"];

const GATED_STAGES = new Set(["rfq_sent", "emd_requested", "physical_docs"]);

const MATRIX_STAGE_EXCLUSIONS = new Set(["tq", "ra", "result"]);

function timerDeadline(timerRow: { deadlineAt?: Date | string | null } | undefined, stage: (typeof STAGE_CONFIG)[number], tender: TenderInfo): Date | null {
    const deadline = timerRow?.deadlineAt ?? stage.resolveDeadline(tender);
    return deadline ? new Date(deadline) : null;
}

type StageArtifactFlags = { exists: boolean; inPeriod: boolean; byEnd: boolean };

type TenderFacts = Record<string, StageArtifactFlags | boolean | string | Date | null | undefined>;

function factString(value: unknown): string | null {
    return typeof value === "string" ? value : null;
}

type StageState = "DONE" | "PENDING" | "NOT_APPLICABLE";

type DrilldownDateMode = "assigned" | "infoFilled" | "approved" | "bidSubmitted" | "resultEval" | "resultUploaded" | "tenderUpdated";

@Injectable()
export class TenderExecutiveService {
    constructor(
        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger: Logger,

        @Inject(DRIZZLE)
        private readonly db: DbInstance
    ) {}

    async getContext(query: PerformanceQueryDto) {
        const { userId, fromDate, toDate } = query;

        return {
            user: {
                id: userId,
                name: "TBD",
                team: "TBD",
            },
            dateRange: { from: fromDate, to: toDate },
            tenderCount: 0,
        };
    }

    async getStagePerformance(query: PerformanceQueryDto): Promise<StagePerformance[]> {
        const { userId, fromDate, toDate } = query;

        const activeStages = getExecutiveStages();

        const period = istDayBounds(fromDate.toISOString().slice(0, 10), toDate.toISOString().slice(0, 10));
        const periodEnd = period.end;
        const periodStart = period.start;

        const existedByPeriod = (row?: { createdAt?: Date | string | null } | null) => {
            if (!row) return false;
            if (!row.createdAt) return true;
            return new Date(row.createdAt) <= periodEnd;
        };

        const fromDay = fromDate.toISOString().slice(0, 10);
        const toDay = toDate.toISOString().slice(0, 10);
        const fromTz = `'${period.start.toISOString()}'`;
        const toTz = `'${period.end.toISOString()}'`;
        const toUtc = toTz;
        const fromLocal = `(DATE '${fromDay}' + TIME '00:00:00')`;
        const toLocal = `(DATE '${toDay}' + TIME '23:59:59.999')`;

        const tenders = (
            await this.db.execute(
                sql.raw(`
        SELECT DISTINCT ti.*,
            ti.tender_no   AS "tenderNo",
            ti.tender_name AS "tenderName",
            ti.due_date    AS "dueDate",
            ti.created_at  AS "createdAt"
        FROM tender_infos ti
        WHERE ti.team_member = ${userId}
        AND ti.delete_status = 0
        AND ti.created_at <= ${toTz}
        AND (
                ti.created_at BETWEEN ${fromTz} AND ${toTz}
            OR EXISTS (SELECT 1 FROM tender_information x WHERE x.tender_id = ti.id AND x.created_at BETWEEN ${fromLocal} AND ${toLocal})
            OR EXISTS (SELECT 1 FROM rfqs r WHERE r.tender_id = ti.id AND r.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM payment_requests p WHERE p.tender_id = ti.id AND p.purpose = 'EMD' AND p.created_at BETWEEN ${fromLocal} AND ${toLocal})
            OR EXISTS (SELECT 1 FROM physical_docs d WHERE d.tender_id = ti.id AND d.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM tender_document_checklists c WHERE c.tender_id = ti.id AND c.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM tender_costing_sheets s WHERE s.tender_id = ti.id AND s.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM tender_costing_details tcd JOIN tender_costing_sheets tcs ON tcs.id = tcd.tender_costing_sheets_id WHERE tcs.tender_id = ti.id AND tcd.submitted_final_price IS NOT NULL AND tcd.submitted_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM bid_submissions b WHERE b.tender_id = ti.id AND b.status = 'Bid Submitted' AND COALESCE(b.submission_datetime, b.created_at) BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM timers t WHERE t.entity_id = ti.id AND t.entity_type = 'TENDER' AND t.stage IN ('tender_info_sheet','rfq_sent','emd_requested','physical_docs','document_checklist','costing_sheets','bid_submission') AND t.ended_at BETWEEN ${fromTz} AND ${toTz})
            OR NOT EXISTS (SELECT 1 FROM tender_information x WHERE x.tender_id = ti.id AND x.created_at <= ${toLocal})
        )
    `)
            )
        ).rows as TenderInfo[];

        if (tenders.length === 0) return [];

        const tenderIds = tenders.map(t => t.id);

        const timerNames = activeStages.filter(s => s.type === "timer" && s.timerName).map(s => s.timerName!);

        const timers = await this.db
            .select()
            .from(timerTrackers)
            .where(and(inArray(timerTrackers.entityId, tenderIds), inArray(timerTrackers.stage, timerNames)));

        const timerMap = new Map<string, (typeof timers)[number]>();
        for (const t of timers) {
            timerMap.set(`${t.entityId}:${t.stage}`, t);
        }

        const artifactFlags = (key: string, table: string, alias: string, columnExpr: string, from: string, to: string, extra = "") => `
        EXISTS (SELECT 1 FROM ${table} ${alias} WHERE ${alias}.tender_id = ti.id ${extra}) AS "${key}Exists",
        EXISTS (SELECT 1 FROM ${table} ${alias} WHERE ${alias}.tender_id = ti.id ${extra} AND ${columnExpr} BETWEEN ${from} AND ${to}) AS "${key}In",
        EXISTS (SELECT 1 FROM ${table} ${alias} WHERE ${alias}.tender_id = ti.id ${extra} AND ${columnExpr} <= ${to}) AS "${key}ByEnd"`;

        type ArtifactRow = Record<string, string | number | boolean | null> & { id: number };

        const artifactRows = (
            await this.db.execute(
                sql.raw(`
        SELECT
            ti.id,
            st.tender_category AS "tenderCategory",
            EXISTS (SELECT 1 FROM lead_enquiries le WHERE le.tender_id = ti.id) AS "isEnquiry",
            (ti.tl_status = 1) AS "tlApproved",
            (ti.tl_approval_timestamp IS NULL OR ti.tl_approval_timestamp <= ${toUtc}) AS "approvedByEnd",
            ti.rfq_required AS "rfqRequired",
            (SELECT tn.emd_required FROM tender_information tn WHERE tn.tender_id = ti.id ORDER BY tn.created_at NULLS LAST LIMIT 1) AS "emdRequired",
            (SELECT tn.physical_docs_required FROM tender_information tn WHERE tn.tender_id = ti.id ORDER BY tn.created_at NULLS LAST LIMIT 1) AS "physicalDocsRequired",
            (SELECT tn.physical_doc_type FROM tender_information tn WHERE tn.tender_id = ti.id ORDER BY tn.created_at NULLS LAST LIMIT 1) AS "physicalDocType",
            (SELECT MIN(tn.created_at) FROM tender_information tn WHERE tn.tender_id = ti.id) AS "infoFilledAt",
            (SELECT MIN(r.created_at) FROM rfqs r WHERE r.tender_id = ti.id) AS "rfqSentAt",
            (SELECT MIN(p.created_at) FROM physical_docs p WHERE p.tender_id = ti.id) AS "physicalDocsSentAt",
            (SELECT MIN(cl.created_at) FROM tender_document_checklists cl WHERE cl.tender_id = ti.id) AS "checklistSubmittedAt",
            (SELECT MIN(tcd.submitted_at) FROM tender_costing_details tcd JOIN tender_costing_sheets tcs ON tcs.id = tcd.tender_costing_sheets_id WHERE tcs.tender_id = ti.id AND tcd.submitted_final_price IS NOT NULL) AS "costingSubmittedAt",
            EXISTS (SELECT 1 FROM tender_costing_details tcd JOIN tender_costing_sheets tcs ON tcs.id = tcd.tender_costing_sheets_id WHERE tcs.tender_id = ti.id AND tcd.status = 'Approved') AS "costingApproved",
            (SELECT MIN(COALESCE(b.submission_datetime, b.created_at)) FROM bid_submissions b WHERE b.tender_id = ti.id AND b.status = 'Bid Submitted') AS "bidSubmittedAt",
            EXISTS (SELECT 1 FROM bid_submissions tm WHERE tm.tender_id = ti.id AND tm.status = 'Tender Missed') AS "isMissed",
            (EXISTS (SELECT 1 FROM tender_information x WHERE x.tender_id = ti.id AND x.created_at BETWEEN ${fromLocal} AND ${toLocal})
            OR EXISTS (SELECT 1 FROM rfqs r WHERE r.tender_id = ti.id AND r.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM payment_requests p WHERE p.tender_id = ti.id AND p.purpose = 'EMD' AND p.created_at BETWEEN ${fromLocal} AND ${toLocal})
            OR EXISTS (SELECT 1 FROM physical_docs d WHERE d.tender_id = ti.id AND d.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM tender_document_checklists c WHERE c.tender_id = ti.id AND c.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM tender_costing_sheets s WHERE s.tender_id = ti.id AND s.created_at BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM bid_submissions b WHERE b.tender_id = ti.id AND b.status = 'Bid Submitted' AND COALESCE(b.submission_datetime, b.created_at) BETWEEN ${fromTz} AND ${toTz})
            OR EXISTS (SELECT 1 FROM timers t WHERE t.entity_id = ti.id AND t.entity_type = 'TENDER' AND t.stage IN ('tender_info_sheet','rfq_sent','emd_requested','physical_docs','document_checklist','costing_sheets','bid_submission') AND t.ended_at BETWEEN ${fromTz} AND ${toTz})
            ) AS "activeInPeriod",
            ${artifactFlags("info", "tender_information", "ti_n", "ti_n.created_at", fromLocal, toLocal)},
            ${artifactFlags("rfq", "rfqs", "ti_r", "ti_r.created_at", fromTz, toTz)},
            ${artifactFlags("emd", "payment_requests", "ti_e", "ti_e.created_at", fromLocal, toLocal, "AND ti_e.purpose = 'EMD'")},
            ${artifactFlags("phys", "physical_docs", "ti_p", "ti_p.created_at", fromTz, toTz)},
            ${artifactFlags("chk", "tender_document_checklists", "ti_c", "ti_c.created_at", fromTz, toTz)},
            ${artifactFlags("cost", "tender_costing_sheets", "ti_s", "ti_s.created_at", fromTz, toTz)},
            ${artifactFlags("bid", "bid_submissions", "ti_b", "COALESCE(ti_b.submission_datetime, ti_b.created_at)", fromTz, toTz, "AND ti_b.status = 'Bid Submitted'")},
            EXISTS (SELECT 1 FROM bid_submissions ti_m WHERE ti_m.tender_id = ti.id AND ti_m.status = 'Tender Missed' AND ti_m.created_at < ${fromTz}) AS "missedBeforeStart",
            EXISTS (SELECT 1 FROM bid_submissions ti_m WHERE ti_m.tender_id = ti.id AND ti_m.status = 'Tender Missed' AND ti_m.created_at BETWEEN ${fromTz} AND ${toTz}) AS "missedInPeriod"
        FROM tender_infos ti
        LEFT JOIN statuses st ON st.id = ti.status
        WHERE ti.id IN (${tenderIds.join(",")})
    `)
            )
        ).rows as ArtifactRow[];

        const artifactMap = new Map<number, TenderFacts>();

        const ARTIFACT_STAGE: Record<string, string> = {
            tender_info_sheet: "info",
            rfq_sent: "rfq",
            emd_requested: "emd",
            physical_docs: "phys",
            document_checklist: "chk",
            costing_sheets: "cost",
            bid_submission: "bid",
        };

        for (const row of artifactRows) {
            const facts: TenderFacts = {
                tenderCategory: factString(row.tenderCategory),
                isEnquiry: Boolean(row.isEnquiry),
                tlApproved: Boolean(row.tlApproved),
                approvedByEnd: Boolean(row.approvedByEnd),
                missedBeforeStart: Boolean(row.missedBeforeStart),
                missedInPeriod: Boolean(row.missedInPeriod),
                isMissed: Boolean(row.isMissed),
                rfqRequired: factString(row.rfqRequired),
                emdRequired: factString(row.emdRequired),
                physicalDocsRequired: factString(row.physicalDocsRequired),
                physicalDocType: factString(row.physicalDocType),
                activeInPeriod: Boolean(row.activeInPeriod),
                infoFilledAt: row.infoFilledAt ? new Date(row.infoFilledAt as string) : null,
                rfqSentAt: row.rfqSentAt ? new Date(row.rfqSentAt as string) : null,
                physicalDocsSentAt: row.physicalDocsSentAt ? new Date(row.physicalDocsSentAt as string) : null,
                checklistSubmittedAt: row.checklistSubmittedAt ? new Date(row.checklistSubmittedAt as string) : null,
                costingSubmittedAt: row.costingSubmittedAt ? new Date(row.costingSubmittedAt as string) : null,
                costingApproved: Boolean(row.costingApproved),
                bidSubmittedAt: row.bidSubmittedAt ? new Date(row.bidSubmittedAt as string) : null,
            };

            for (const [stageKey, key] of Object.entries(ARTIFACT_STAGE)) {
                facts[stageKey] = { exists: Boolean(row[`${key}Exists`]), inPeriod: Boolean(row[`${key}In`]), byEnd: Boolean(row[`${key}ByEnd`]) };
            }

            artifactMap.set(Number(row.id), facts);
        }

        const resultsRows = await this.db.select().from(tenderResults).where(inArray(tenderResults.tenderId, tenderIds));
        const resultMap = new Map<number, (typeof resultsRows)[number]>();
        resultsRows.forEach(r => resultMap.set(Number(r.tenderId), r));

        const tqs = await this.db.select().from(tenderQueries).where(inArray(tenderQueries.tenderId, tenderIds));
        const tqMap = new Map<number, (typeof tqs)[number]>();
        tqs.forEach(tq => tqMap.set(Number(tq.tenderId), tq));

        const raResults = await this.db.select().from(reverseAuctions).where(inArray(reverseAuctions.tenderId, tenderIds));
        const raMap = new Map<number, (typeof raResults)[number]>();
        raResults.forEach(ra => raMap.set(Number(ra.tenderId), ra));

        const output: StagePerformance[] = [];

        for (const tender of tenders) {
            const bucket = mapStatusToKpi(Number(tender.status));
            const hasBid = ["RESULT_AWAITED", "WON", "LOST", "DISQUALIFIED"].includes(bucket);
            const facts = artifactMap.get(tender.id);

            for (const stage of activeStages) {
                let applicable = false;
                let hidden = false;
                let completed = false;
                let onTime: boolean | null = null;
                let startTime: Date | null = null;
                let endTime: Date | null = null;
                let resolvedDeadline: Date | null = null;

                const infoFilledAt = facts?.infoFilledAt instanceof Date ? (facts.infoFilledAt as Date) : null;
                const gatedStage = GATED_STAGES.has(stage.stageKey);
                const infoFilledInPeriod = infoFilledAt !== null && infoFilledAt >= periodStart && infoFilledAt <= periodEnd;

                if (gatedStage && !infoFilledInPeriod) {
                    continue;
                }

                if (stage.stageKey === "document_checklist" && (facts?.isEnquiry || !facts?.tlApproved || infoFilledAt === null)) {
                    continue;
                }

                if (stage.stageKey === "costing_sheets" && !facts?.tlApproved) {
                    continue;
                }

                if (stage.stageKey === "bid_submission") {
                    if (!facts?.tlApproved) {
                        continue;
                    }

                    const bidSubmittedAtGate = facts?.bidSubmittedAt instanceof Date ? (facts.bidSubmittedAt as Date) : null;

                    if (!bidSubmittedAtGate && !facts?.isMissed && !facts?.costingApproved) {
                        continue;
                    }
                }

                const timerRow = stage.type === "timer" && stage.timerName ? timerMap.get(`${tender.id}:${stage.timerName}`) : undefined;
                const tenderForGate = {
                    ...tender,
                    rfqRequired: facts?.rfqRequired ?? null,
                    emdRequired: facts?.emdRequired ?? null,
                    physicalDocsRequired: facts?.physicalDocsRequired ?? null,
                };

                if (stage.stageKey === "tender_info_sheet") {
                    const computedDeadline = stage.resolveDeadline(tender);
                    resolvedDeadline = computedDeadline ? new Date(computedDeadline) : null;
                    const approvalCompleted = facts?.tlApproved === true;

                    completed = infoFilledAt !== null && infoFilledAt >= periodStart && infoFilledAt <= periodEnd;

                    if (completed) {
                        applicable = true;
                        startTime = tender.createdAt ? new Date(tender.createdAt) : null;
                        endTime = infoFilledAt;
                        onTime = resolvedDeadline !== null ? (infoFilledAt as Date) <= resolvedDeadline : null;
                    } else if (infoFilledAt !== null && infoFilledAt < periodStart) {
                        applicable = false;
                    } else if (approvalCompleted) {
                        applicable = false;
                    } else {
                        applicable = Number(tender.status) === 1;
                        startTime = tender.createdAt ? new Date(tender.createdAt) : null;
                        endTime = null;
                        onTime = applicable && resolvedDeadline !== null && periodEnd > resolvedDeadline ? false : null;
                    }
                } else if (stage.type === "timer") {
                    const deadlineAt = timerDeadline(timerRow, stage, tender);
                    resolvedDeadline = deadlineAt;
                    const startedAt = timerRow?.startedAt ? new Date(timerRow.startedAt) : null;
                    const timerEndedAt = timerRow?.endedAt ? new Date(timerRow.endedAt) : null;
                    const rfqSentAt = facts?.rfqSentAt instanceof Date ? (facts.rfqSentAt as Date) : null;
                    const physicalDocsSentAt = facts?.physicalDocsSentAt instanceof Date ? (facts.physicalDocsSentAt as Date) : null;
                    const checklistSubmittedAt = facts?.checklistSubmittedAt instanceof Date ? (facts.checklistSubmittedAt as Date) : null;
                    const costingSubmittedAt = facts?.costingSubmittedAt instanceof Date ? (facts.costingSubmittedAt as Date) : null;
                    const bidSubmittedAt = facts?.bidSubmittedAt instanceof Date ? (facts.bidSubmittedAt as Date) : null;

                    const endedAt =
                        stage.stageKey === "rfq_sent"
                            ? (rfqSentAt ?? timerEndedAt)
                            : stage.stageKey === "physical_docs"
                              ? (physicalDocsSentAt ?? timerEndedAt)
                              : stage.stageKey === "document_checklist"
                                ? (checklistSubmittedAt ?? timerEndedAt)
                                : stage.stageKey === "costing_sheets"
                                  ? (costingSubmittedAt ?? timerEndedAt)
                                  : stage.stageKey === "bid_submission"
                                    ? (bidSubmittedAt ?? timerEndedAt)
                                    : timerEndedAt;

                    let na = false;

                    if (stage.stageKey === "rfq_sent") {
                        const rfqRequiredRaw = facts?.rfqRequired;
                        const rfqRequiredYes = rfqRequiredRaw === "yes" || rfqRequiredRaw === "Yes" || rfqRequiredRaw === "YES";
                        na = gatedStage && !rfqRequiredYes;
                    } else if (stage.stageKey === "physical_docs") {
                        const physicalDocsRequiredRaw = facts?.physicalDocsRequired;
                        const physicalDocsRequiredYes = physicalDocsRequiredRaw === "Yes" || physicalDocsRequiredRaw === "YES";
                        const physicalDocType = facts?.physicalDocType;
                        const physicalDocTypeOk = physicalDocType !== "ONLY_EMD";
                        na = gatedStage && !(physicalDocsRequiredYes && physicalDocTypeOk);
                    } else if (stage.stageKey === "emd_requested") {
                        const rawFlag = facts?.emdRequired;
                        const flagSpecified = typeof rawFlag === "string" && rawFlag.trim().length > 0;
                        const flagOk = !gatedStage || !flagSpecified || (stage.isApplicable ? stage.isApplicable(tenderForGate) : false);
                        na = gatedStage && flagSpecified && !flagOk;
                    } else if (stage.stageKey === "document_checklist") {
                        na = Boolean(facts?.isMissed) || facts?.tenderCategory === "lost";
                    } else if (stage.stageKey === "costing_sheets") {
                        na = Boolean(facts?.isMissed) || facts?.tenderCategory === "lost";
                    } else if (stage.stageKey === "bid_submission") {
                        na = Boolean(facts?.isMissed) || facts?.tenderCategory === "lost";
                    }

                    const closedInPeriod = endedAt !== null && endedAt >= periodStart && endedAt <= periodEnd;
                    const completedBeforeStart = endedAt !== null && endedAt < periodStart;

                    if (gatedStage && completedBeforeStart) {
                        continue;
                    }

                    if (na) {
                        applicable = false;
                    } else if (completedBeforeStart) {
                        applicable = false;
                    } else {
                        applicable = true;
                        completed = closedInPeriod;
                        startTime = startedAt;
                        endTime = closedInPeriod ? endedAt : null;
                        onTime = closedInPeriod ? (deadlineAt !== null ? (endedAt as Date) <= deadlineAt : null) : deadlineAt !== null && periodEnd > deadlineAt ? false : null;
                    }
                } else if (stage.stageKey === "tq" || stage.stageKey === "ra" || stage.stageKey === "result") {
                    const source = (stage.stageKey === "tq" ? tqMap.get(tender.id) : stage.stageKey === "ra" ? raMap.get(tender.id) : resultMap.get(tender.id)) as
                        { createdAt?: Date | string | null } | undefined;
                    const createdAt = source?.createdAt ? new Date(source.createdAt) : null;
                    const createdInPeriod = createdAt !== null && createdAt >= periodStart && createdAt <= periodEnd;
                    applicable = stage.stageKey === "result" ? hasBid : existedByPeriod(source);
                    completed = applicable && Boolean(source) && createdInPeriod;
                    if (applicable && createdAt !== null && createdAt < periodStart) applicable = false;
                    startTime = createdAt;
                    endTime = completed ? createdAt : null;
                    onTime = null;
                }

                output.push({
                    tenderId: tender.id,
                    tenderNo: tender.tenderNo ?? null,
                    tenderName: tender.tenderName ?? null,
                    stageKey: stage.stageKey,
                    applicable,
                    hidden,
                    completed,
                    onTime,
                    startTime,
                    endTime: completed ? endTime : null,
                    deadline: stage.stageKey === "tender_info_sheet" ? resolvedDeadline : timerDeadline(timerRow, stage, tender),
                });
            }
        }

        return output;
    }

    async getSummary(query: PerformanceQueryDto) {
        const stagePerformances = await this.getStagePerformance(query);

        const tenderSet = new Set<number>();
        for (const stage of stagePerformances) {
            tenderSet.add(stage.tenderId);
        }

        let applicableStages = 0;
        let completedStages = 0;
        let pendingStages = 0;
        let onTimeStages = 0;
        let lateStages = 0;

        for (const stage of stagePerformances) {
            if (!stage.applicable) {
                continue;
            }

            applicableStages++;

            if (stage.completed) {
                completedStages++;

                if (stage.onTime === true) {
                    onTimeStages++;
                }

                if (stage.onTime === false) {
                    lateStages++;
                }
            } else {
                pendingStages++;
            }
        }

        const completionRate = applicableStages > 0 ? Math.round((completedStages / applicableStages) * 100) : 0;

        const onTimeRate = completedStages > 0 ? Math.round((onTimeStages / completedStages) * 100) : 0;

        return {
            tendersHandled: tenderSet.size,

            stagesApplicable: applicableStages,
            stagesCompleted: completedStages,
            stagesPending: pendingStages,

            stagesOnTime: onTimeStages,
            stagesLate: lateStages,

            completionRate,
            onTimeRate,
        };
    }

    async getOutcomes(query: PerformanceQueryDto) {
        const { userId, fromDate, toDate } = query;

        const period = istDayBounds(fromDate.toISOString().slice(0, 10), toDate.toISOString().slice(0, 10));

        const tenders = await this.db
            .select()
            .from(tenderInfos)
            .where(and(eq(tenderInfos.teamMember, userId), eq(tenderInfos.deleteStatus, 0), gte(tenderInfos.createdAt, period.start), lte(tenderInfos.createdAt, period.end)));

        const counters = {
            allocated: 0,

            pending: 0,
            approved: 0,
            rejected: 0,

            bid: 0,
            missed: 0,

            resultAwaited: 0,
            won: 0,
            lost: 0,

            disqualified: 0,
        };

        const tendersByKpi: Record<TenderKpiBucket, TenderMeta[]> = {
            ALLOCATED: [],
            PENDING: [],
            APPROVED: [],
            REJECTED: [],
            BID: [],
            MISSED: [],
            DISQUALIFIED: [],
            RESULT_AWAITED: [],
            LOST: [],
            WON: [],
        };

        if (tenders.length === 0) return counters;

        for (const t of tenders) {
            const bucket = mapStatusToKpi(Number(t.status));

            const meta: TenderMeta = {
                id: t.id,
                tenderNo: t.tenderNo ?? null,
                tenderName: t.tenderName ?? null,
                organizationName: String(t.organization) ?? null,
                dueDate: t.dueDate,
                value: Number(t.gstValues ?? 0),
                statusBucket: bucket,
            };

            counters.allocated++;
            tendersByKpi.ALLOCATED.push(meta);

            if (bucket === "PENDING" || bucket === "ALLOCATED") {
                counters.pending++;
                tendersByKpi.PENDING.push(meta);
                continue;
            }

            if (bucket === "REJECTED") {
                counters.rejected++;
                tendersByKpi.REJECTED.push(meta);
                continue;
            }

            counters.approved++;
            tendersByKpi.APPROVED.push(meta);

            if (bucket === "MISSED") {
                counters.missed++;
                tendersByKpi.MISSED.push(meta);
                continue;
            }

            counters.bid++;
            tendersByKpi.BID.push(meta);

            if (bucket === "RESULT_AWAITED") {
                counters.resultAwaited++;
                tendersByKpi.RESULT_AWAITED.push(meta);
                continue;
            }

            if (bucket === "WON") {
                counters.won++;
                tendersByKpi.WON.push(meta);
                continue;
            }

            if (bucket === "LOST") {
                counters.lost++;
                tendersByKpi.LOST.push(meta);
                continue;
            }

            if (bucket === "DISQUALIFIED") {
                counters.disqualified++;
                tendersByKpi.DISQUALIFIED.push(meta);
                continue;
            }
        }

        return { ...counters, tendersByKpi };
    }

    async getStageMatrix(query: PerformanceQueryDto) {
        const stages = (await this.getStagePerformance(query)).filter(s => !MATRIX_STAGE_EXCLUSIONS.has(s.stageKey));

        const periodEnd = istDayBounds(query.fromDate.toISOString().slice(0, 10), query.toDate.toISOString().slice(0, 10)).end;

        const stageTenderIds = Array.from(new Set(stages.map(s => s.tenderId)));
        const tenderDetails = new Map<number, { value: number; status: string | null }>();

        if (stageTenderIds.length) {
            const detailRows = (
                await this.db.execute(
                    sql.raw(`
            SELECT
                ti.id,
                ti.gst_values AS "value",
                s.name AS "status"
            FROM tender_infos ti
            LEFT JOIN statuses s ON s.id = ti.status
            WHERE ti.id IN (${stageTenderIds.join(",")})
        `)
                )
            ).rows as any[];

            for (const row of detailRows) {
                tenderDetails.set(Number(row.id), { value: Number(row.value ?? 0), status: row.status ?? null });
            }
        }

        const stageKeys = getExecutiveStages()
            .map(s => s.stageKey)
            .filter(k => !MATRIX_STAGE_EXCLUSIONS.has(k));

        const counters = new Map<
            string,
            {
                done: number;
                onTime: number;
                late: number;
                pending: number;
                notApplicable: number;
                drilldown: {
                    done: any[];
                    onTime: any[];
                    late: any[];
                    pending: any[];
                    notApplicable: any[];
                };
            }
        >();

        for (const key of stageKeys) {
            counters.set(key, {
                done: 0,
                onTime: 0,
                late: 0,
                pending: 0,
                notApplicable: 0,
                drilldown: {
                    done: [],
                    onTime: [],
                    late: [],
                    pending: [],
                    notApplicable: [],
                },
            });
        }

        for (const stage of stages) {
            const counter = counters.get(stage.stageKey);

            if (!counter) {
                continue;
            }

            const tenderMeta: StageDrilldownItem = {
                value: tenderDetails.get(stage.tenderId)?.value ?? 0,
                status: tenderDetails.get(stage.tenderId)?.status ?? null,
                tenderId: stage.tenderId,
                stageKey: stage.stageKey,
                tenderNo: stage.tenderNo,
                tenderName: stage.tenderName,
                deadline: stage.deadline ?? null,
                completedAt: stage.endTime ?? null,
                daysOverdue: null,
                meta: {},
            };

            switch (stage.stageKey) {
                case "emd_requested":
                    tenderMeta.meta = {
                        emdStatus: stage.completed ? "Paid" : "Pending",
                    };
                    break;

                case "ra":
                    tenderMeta.meta = {
                        raApplicable: stage.applicable,
                        raCompleted: stage.completed,
                    };
                    break;

                case "tq":
                    tenderMeta.meta = {
                        tqRaised: stage.applicable,
                        tqCompleted: stage.completed,
                    };
                    break;

                case "result":
                    tenderMeta.meta = {
                        resultStatus: stage.completed ? "Declared" : "Awaited",
                    };
                    break;

                default:
                    tenderMeta.meta = {};
            }

            const gated = GATED_STAGES.has(stage.stageKey);

            if (!stage.applicable) {
                if (gated) {
                    counter.notApplicable++;
                    counter.drilldown.notApplicable.push(tenderMeta);
                }
                continue;
            }

            if (!stage.completed) {
                counter.pending++;
                counter.drilldown.pending.push(tenderMeta);
                continue;
            }

            counter.done++;
            counter.drilldown.done.push(tenderMeta);

            if (stage.onTime === true) {
                counter.onTime++;
                counter.drilldown.onTime.push(tenderMeta);
            }

            if (stage.onTime === false) {
                counter.late++;
                counter.drilldown.late.push(tenderMeta);
            }
        }

        const rows = [
            {
                key: "done",
                label: "Done",
                data: stageKeys.map(k => counters.get(k)!.done),
                drilldown: stageKeys.map(k => counters.get(k)!.drilldown.done),
            },
            {
                key: "onTime",
                label: "On Time",
                data: stageKeys.map(k => counters.get(k)!.onTime),
                drilldown: stageKeys.map(k => counters.get(k)!.drilldown.onTime),
            },
            {
                key: "late",
                label: "Late",
                data: stageKeys.map(k => counters.get(k)!.late),
                drilldown: stageKeys.map(k => counters.get(k)!.drilldown.late),
            },
            {
                key: "pending",
                label: "Pending",
                data: stageKeys.map(k => counters.get(k)!.pending),
                drilldown: stageKeys.map(k => counters.get(k)!.drilldown.pending),
            },
            {
                key: "notApplicable",
                label: "Not Applicable",
                data: stageKeys.map(k => counters.get(k)!.notApplicable),
                drilldown: stageKeys.map(k => counters.get(k)!.drilldown.notApplicable),
            },
        ];

        return {
            stages: stageKeys,
            rows,
        };
    }

    async getTenderList(query: TenderListQuery) {
        const { userId, fromDate, toDate, kpi } = query;

        const { start: from, end: to } = istDayBounds(fromDate, toDate);

        const tenders = await this.db
            .select({
                id: tenderInfos.id,
                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                dueDate: tenderInfos.dueDate,
                value: tenderInfos.emd,
                organization: tenderInfos.organization,
                statusCode: tenderInfos.status,
            })
            .from(tenderInfos)
            .where(and(eq(tenderInfos.teamMember, userId), eq(tenderInfos.deleteStatus, 0), between(tenderInfos.createdAt, from, to)));

        if (tenders.length === 0) return [];

        return tenders
            .map(t => {
                const bucket = mapStatusToKpi(Number(t.statusCode));

                return {
                    id: t.id,
                    tenderNo: t.tenderNo,
                    tenderName: t.tenderName,
                    organizationName: t.organization ?? null,
                    value: Number(t.value ?? 0),
                    dueDate: t.dueDate,
                    statusBucket: bucket,
                };
            })
            .filter(row => {
                if (!kpi) return true;
                return row.statusBucket === kpi;
            });
    }

    async getTrends(query: PerformanceQueryDto & { bucket?: "week" | "month" }) {
        const { userId, fromDate, toDate, bucket = "week" } = query;

        const stageData = await this.getStagePerformance(query);

        if (stageData.length === 0) return [];

        const stagesByTender = new Map<number, StagePerformance[]>();
        for (const s of stageData) {
            if (!stagesByTender.has(s.tenderId)) {
                stagesByTender.set(s.tenderId, []);
            }
            stagesByTender.get(s.tenderId)!.push(s);
        }

        const tenders = await this.db
            .select({
                id: tenderInfos.id,
                createdAt: tenderInfos.createdAt,
            })
            .from(tenderInfos)
            .where(and(eq(tenderInfos.teamMember, userId), eq(tenderInfos.deleteStatus, 0), between(tenderInfos.createdAt, new Date(fromDate), new Date(toDate))));

        const buckets = new Map<
            string,
            {
                applicable: number;
                completed: number;
                onTime: number;
            }
        >();

        for (const tender of tenders) {
            const date = tender.createdAt;
            const label = bucket === "month" ? `${date.getFullYear()}-${date.getMonth() + 1}` : `Week ${getWeekNumber(date)}`;

            if (!buckets.has(label)) {
                buckets.set(label, { applicable: 0, completed: 0, onTime: 0 });
            }

            const bucketStats = buckets.get(label)!;
            const stages = stagesByTender.get(tender.id) ?? [];

            for (const stage of stages) {
                if (!stage.applicable) continue;

                bucketStats.applicable++;

                if (stage.completed) {
                    bucketStats.completed++;
                    if (stage.onTime === true) {
                        bucketStats.onTime++;
                    }
                }
            }
        }

        return Array.from(buckets.entries()).map(([label, stats]) => ({
            label,
            completion: stats.applicable > 0 ? Math.round((stats.completed / stats.applicable) * 100) : 0,
            onTime: stats.completed > 0 ? Math.round((stats.onTime / stats.completed) * 100) : 0,
        }));
    }

    async getScoring(query: PerformanceQueryDto) {
        const summary = await this.getSummary(query);
        const outcomes = await this.getOutcomes(query);

        const velocityScore = summary.completionRate;
        const accuracyScore = summary.onTimeRate;

        const outcomeScore = outcomes.resultAwaited > 0 ? Math.round((outcomes.won / outcomes.resultAwaited) * 100) : 0;

        const total = Math.round(velocityScore * 0.4 + accuracyScore * 0.4 + outcomeScore * 0.2);

        return {
            workCompletion: velocityScore,
            onTimeWork: accuracyScore,
            winRate: outcomeScore,
            total,
        };
    }

    async getStageBacklog(query: StageBacklogQueryDto) {
        const from = new Date(`${query.fromDate}T00:00:00.000Z`);
        const to = new Date(`${query.toDate}T23:59:59.999Z`);

        const conditions = [eq(tenderInfos.deleteStatus, 0), between(tenderInfos.createdAt, new Date("2000-01-01"), to)];

        if (query.view === "user" && query.userId) {
            conditions.push(eq(tenderInfos.teamMember, query.userId));
        }

        if (query.view === "team" && query.teamId) {
            conditions.push(eq(tenderInfos.team, query.teamId));
        }

        const tenders = await this.db
            .select()
            .from(tenderInfos)
            .where(and(...conditions));

        if (!tenders.length) return [];

        const stageMatrix =
            query.view === "user" && query.userId
                ? await this.getStagePerformance({
                      userId: query.userId,
                      fromDate: from,
                      toDate: to,
                  })
                : query.view === "team" && query.teamId
                  ? await this.getStagePerformanceForTeamAggregated(query.teamId, from, to)
                  : [];

        const stageMatrixMap = new Map<string, StagePerformance>();
        for (const row of stageMatrix) {
            stageMatrixMap.set(`${row.tenderId}:${row.stageKey}`, row);
        }

        return STAGE_BACKLOG_CONFIG.map(stage => {
            const metrics = {
                opening: { count: 0, value: 0, drilldown: [] as any[] },
                current: { count: 0, value: 0, drilldown: [] as any[] },
                completed: { count: 0, value: 0, drilldown: [] as any[] },
                pending: { count: 0, value: 0, drilldown: [] as any[] },
            };

            for (const tender of tenders) {
                const bucket = mapStatusToKpi(Number(tender.status));

                if (TERMINAL_KPI.includes(bucket)) {
                    continue;
                }

                const matrixRow = stageMatrixMap.get(`${tender.id}:${stage.stageKey}`);
                const startedInStageMatrix = Boolean(matrixRow);

                const isOldTender = tender.createdAt < from || !startedInStageMatrix;

                const value = Number(tender.gstValues ?? 0);

                const meta = {
                    tenderId: tender.id,
                    tenderNo: tender.tenderNo ?? null,
                    tenderName: tender.tenderName ?? null,
                    value,
                    status: bucket,
                    deadline: matrixRow?.deadline ?? null,
                };

                if (isOldTender) {
                    const applicable = stage.isApplicable?.(tender) ?? true;

                    const completedByStatus = STAGE_BACKLOG_KPI_RANK[bucket] >= STAGE_BACKLOG_KPI_RANK[stage.autoCompleteAfter];

                    if (applicable && !completedByStatus) {
                        metrics.opening.count++;
                        metrics.opening.value += value;
                        metrics.opening.drilldown.push(meta);
                    }
                    continue;
                }

                if (!isOldTender) {
                    const state = classifyStage(matrixRow);

                    if (state === "NOT_APPLICABLE") {
                        continue;
                    }

                    metrics.current.count++;
                    metrics.current.value += value;
                    metrics.current.drilldown.push(meta);

                    if (state === "DONE") {
                        metrics.completed.count++;
                        metrics.completed.value += value;
                        metrics.completed.drilldown.push(meta);
                    }

                    if (state === "PENDING") {
                        metrics.pending.count++;
                        metrics.pending.value += value;
                        metrics.pending.drilldown.push(meta);
                    }
                }
            }

            return {
                stageKey: stage.stageKey,
                label: stage.label,
                metrics,
            };
        });
    }

    private async evaluateStagePerformance(tenders: TenderInfo[], mode: "user" | "team", userId?: number): Promise<StagePerformance[]> {
        const activeStages = getExecutiveStages();
        const tenderIds = tenders.map(t => t.id);

        if (!tenderIds.length) return [];

        const enquiryTenderRows = await this.db.select({ tenderId: leadEnquiries.tenderId }).from(leadEnquiries).where(inArray(leadEnquiries.tenderId, tenderIds));
        const enquiryTenderIds = new Set(enquiryTenderRows.map(row => Number(row.tenderId)));

        let timerMap = new Map<string, any>();

        const timerNames = activeStages.filter(s => s.type === "timer" && s.timerName).map(s => s.timerName!);

        const timerConditions = [inArray(timerTrackers.entityId, tenderIds), inArray(timerTrackers.stage, timerNames)];

        if (mode === "user" && userId) {
            timerConditions.push(eq(timerTrackers.createdByUserId, userId));
        }

        const timers = await this.db
            .select()
            .from(timerTrackers)
            .where(and(...timerConditions));

        timers.forEach(t => {
            timerMap.set(`${t.entityId}:${t.stage}`, t);
        });

        const [resultsRows, tqs, raResults, infoRows] = await Promise.all([
            this.db.select().from(tenderResults).where(inArray(tenderResults.tenderId, tenderIds)),
            this.db.select().from(tenderQueries).where(inArray(tenderQueries.tenderId, tenderIds)),
            this.db.select().from(reverseAuctions).where(inArray(reverseAuctions.tenderId, tenderIds)),
            this.db
                .select({
                    tenderId: tenderInformation.tenderId,
                    createdAt: tenderInformation.createdAt,
                    emdRequired: tenderInformation.emdRequired,
                    physicalDocsRequired: tenderInformation.physicalDocsRequired,
                    physicalDocType: tenderInformation.physicalDocType,
                })
                .from(tenderInformation)
                .where(inArray(tenderInformation.tenderId, tenderIds)),
        ]);

        const resultMap = new Map(resultsRows.map(r => [Number(r.tenderId), r]));
        const tqMap = new Map(tqs.map(tq => [Number(tq.tenderId), tq]));
        const raMap = new Map(raResults.map(ra => [Number(ra.tenderId), ra]));
        const infoMap = new Map(infoRows.map(row => [row.tenderId, row]));

        const output: StagePerformance[] = [];

        for (const tender of tenders) {
            const info = infoMap.get(tender.id);
            const infoFilledAt = info?.createdAt ?? null;

            const facts = {
                ...tender,
                infoFilledAt,
                emdRequired: info?.emdRequired ?? null,
                physicalDocsRequired: info?.physicalDocsRequired ?? null,
                physicalDocType: info?.physicalDocType ?? null,
            };

            for (const stage of activeStages) {
                const bucket = mapStatusToKpi(Number(tender.status));
                const hasBid = ["RESULT_AWAITED", "WON", "LOST", "DISQUALIFIED"].includes(bucket);

                // Enquiry tenders are exempt from the document-checklist stage.
                if (stage.stageKey === "document_checklist" && enquiryTenderIds.has(Number(tender.id))) {
                    continue;
                }

                if (GATED_STAGES.has(stage.stageKey) && infoFilledAt === null) {
                    continue;
                }

                let applicable: boolean;

                if (GATED_STAGES.has(stage.stageKey)) {
                    applicable = stage.isApplicable(facts);
                } else if (stage.stageKey === "tq") {
                    applicable = tqMap.has(tender.id);
                } else if (stage.stageKey === "result") {
                    applicable = hasBid;
                } else {
                    applicable = stage.isApplicable(facts);
                }

                let completed = false;
                let onTime: boolean | null = null;
                let startTime: Date | null = null;
                let endTime: Date | null = null;
                const deadline = stage.resolveDeadline(facts);

                if (applicable && stage.stageKey === "tender_info_sheet") {
                    endTime = infoFilledAt;
                    completed = infoFilledAt !== null;
                    if (completed && deadline) {
                        onTime = endTime! <= deadline;
                    }
                } else if (applicable && mode === "user" && stage.type === "timer" && stage.timerName) {
                    const timer = timerMap.get(`${tender.id}:${stage.timerName}`);
                    if (timer) {
                        startTime = timer.startedAt;
                        endTime = timer.endedAt ?? null;

                        if (timer.status === "completed") {
                            completed = true;
                            onTime = deadline ? endTime! <= deadline : null;
                        } else {
                            onTime = deadline && new Date() > deadline ? false : null;
                        }
                    }
                }

                if (applicable && stage.type === "existence") {
                    if (stage.stageKey === "result") {
                        completed = Boolean(resultMap.get(tender.id)?.status);
                    }
                    if (stage.stageKey === "ra") {
                        completed = raMap.has(tender.id);
                    }
                    if (stage.stageKey === "tq") {
                        completed = tqMap.has(tender.id);
                    }
                    onTime = null;
                }

                output.push({
                    tenderId: tender.id,
                    tenderNo: tender.tenderNo ?? null,
                    tenderName: tender.tenderName ?? null,
                    stageKey: stage.stageKey,
                    applicable,
                    completed,
                    onTime,
                    startTime,
                    endTime,
                    deadline,
                });
            }
        }

        return output;
    }

    async getStagePerformanceForTeamAggregated(teamId: number, fromDate: Date, toDate: Date): Promise<StagePerformance[]> {
        const teamUsers = await this.db.select({ id: users.id }).from(users).where(eq(users.team, teamId));

        if (!teamUsers.length) return [];

        const aggregated: StagePerformance[] = [];

        for (const user of teamUsers) {
            const userStages = await this.getStagePerformance({
                userId: user.id,
                fromDate,
                toDate,
            });

            aggregated.push(...userStages);
        }

        return aggregated;
    }

    private mapDrilldown(rows: any[], dateMode: DrilldownDateMode = "assigned") {
        const pick: Record<DrilldownDateMode, (t: any) => unknown> = {
            assigned: t => t.created_at,
            infoFilled: t => t.info_filled_at,
            approved: t => t.tl_approval_timestamp ?? t.info_filled_at,
            bidSubmitted: t => t.bid_submitted_at ?? t.missed_at,
            resultEval: t => t.result_created_at ?? t.bid_submitted_at,
            resultUploaded: t => t.result_resolved_at,
            tenderUpdated: t => t.updated_at,
        };

        return rows.map(t => ({
            tenderId: t.id,
            tenderNo: t.tender_no ?? t.tenderNo,
            tenderName: t.tender_name ?? t.tenderName,
            value: Number(t.effective_value ?? t.gst_values ?? 0),
            status: t.status_name ?? null,
            date: (pick[dateMode](t) as string | undefined) ?? null,
        }));
    }

    async getStageBacklogV2(query: { view: "user" | "team" | "all"; userId?: number; teamId?: number; fromDate: string; toDate: string }) {
        const backlogPeriod = istDayBounds(query.fromDate.slice(0, 10), query.toDate.slice(0, 10));

        const fromTz = `'${backlogPeriod.start.toISOString()}'`;
        const toTz = `'${backlogPeriod.end.toISOString()}'`;

        const fromUtc = `'${backlogPeriod.start.toISOString()}'`;
        const toUtc = `'${backlogPeriod.end.toISOString()}'`;

        const fromLocal = `(('${query.fromDate}'::date + TIME '00:00:00'))`;
        const toLocal = `(('${query.toDate}'::date + TIME '23:59:59.999'))`;

        const baseWhere = () => {
            let w = `ti.delete_status = 0`;
            if (query.view === "user" && query.userId) {
                w += ` AND ti.team_member = ${query.userId}`;
            }
            if (query.view === "team" && query.teamId) {
                w += ` AND ti.team = ${query.teamId}`;
            }
            return w;
        };

        const exec = async (sqlText: string) => (await this.db.execute(sql.raw(sqlText))).rows as any[];

        const baseSelect = `
        SELECT
            ti.*,
            CASE
                WHEN EXISTS (
                    SELECT 1
                    FROM bid_submissions bs
                    WHERE bs.tender_id = ti.id
                    AND bs.status = 'Bid Submitted'
                )
                THEN COALESCE(tcd.final_price, ti.gst_values)
                ELSE ti.gst_values
            END AS effective_value,
            (
                SELECT MIN(tin.created_at)
                FROM tender_information tin
                WHERE tin.tender_id = ti.id
            ) AS info_filled_at,
            (
                SELECT MIN(bs.submission_datetime)
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
            ) AS bid_submitted_at,
            (
                SELECT MIN(bs.created_at)
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND bs.status = 'Tender Missed'
            ) AS missed_at,
            (
                SELECT MIN(tr.created_at)
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
            ) AS result_created_at,
            (
                SELECT COALESCE(MAX(tr.result_uploaded_at), MAX(tr.updated_at))
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
            ) AS result_resolved_at,
            sst.name AS status_name
        FROM tender_infos ti
        LEFT JOIN LATERAL (
            SELECT tcd.final_price
            FROM tender_costing_sheets tcs
            INNER JOIN tender_costing_details tcd
                ON tcd.tender_costing_sheets_id = tcs.id
            WHERE tcs.tender_id = ti.id
            AND tcd.status = 'Approved'
            ORDER BY tcd.approved_at DESC NULLS LAST, tcd.id DESC
            LIMIT 1
        ) tcd ON true
        LEFT JOIN statuses sst ON sst.id = ti.status
    `;

        const dnb = [8, 9, 10, 11, 12, 13, 14, 15, 16, 31, 32, 34, 35, 36];
        const disqualified = [33, 39, 41];
        const excludedStatuses = [...dnb, ...disqualified];
        const resolvedResultStatuses = "'won','lost','disqualified','cancelled','lost - h1 elimination'";
        const receivedResultStatuses = "'won','lost','cancelled','lost - h1 elimination'";

        const assignedOpening = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.created_at < ${fromTz}
        AND ti.status = 1
        `);

        const assignedDuringTotal = await exec(`
            ${baseSelect}
            WHERE ${baseWhere()}
            AND ti.created_at BETWEEN ${fromTz} AND ${toTz}
            `);

        const assignedDuringCompleted = await exec(`
            ${baseSelect}
            WHERE ${baseWhere()}
            AND (
                EXISTS (
                    SELECT 1
                    FROM tender_information tin
                    WHERE tin.tender_id = ti.id
                    AND tin.created_at BETWEEN ${fromLocal} AND ${toLocal}
                )
                OR (
                    ti.created_at BETWEEN ${fromTz} AND ${toTz}
                    AND NOT EXISTS (
                        SELECT 1
                        FROM tender_information tin
                        WHERE tin.tender_id = ti.id
                    )
                    AND ti.status <> 1
                )
            )
            `);

        const assignedClosingPending = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.created_at <= ${toTz}
        AND ti.status = 1
        `);

        const assignedTotal = assignedClosingPending;

        const approvedOpening = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND EXISTS (
            SELECT 1
            FROM tender_information tin
            WHERE tin.tender_id = ti.id
                AND tin.created_at < ${fromLocal}
        )
        AND (
            ti.tl_status IN (0,3)
            OR (
                ti.tl_status IN (1,2)
                AND ti.tl_approval_timestamp >= ${fromUtc}
            )
        )
    `);

        const approvedDuringAccepted = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.tl_approval_timestamp BETWEEN ${fromUtc} AND ${toUtc}
        AND EXISTS (
            SELECT 1
            FROM tender_information tin
            WHERE tin.tender_id = ti.id
        )
        AND ti.tl_status = 1
        `);

        const approvedDuringRejected = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.tl_approval_timestamp BETWEEN ${fromUtc} AND ${toUtc}
        AND EXISTS (
            SELECT 1
            FROM tender_information tin
            WHERE tin.tender_id = ti.id
        )
        AND ti.tl_status = 2
        `);

        const approvedTotal = await exec(`
        ${baseSelect}
        JOIN tender_information tin ON tin.tender_id = ti.id
        WHERE ${baseWhere()}
        AND tin.created_at <= ${toLocal}
        AND (
            ti.tl_status IN (0,3)
            OR (
                ti.tl_status IN (1,2)
                AND ti.tl_approval_timestamp > ${toUtc}
            )
        )
    `);

        const bidOpening = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.tl_status = 1
        AND (ti.tl_approval_timestamp IS NULL OR ti.tl_approval_timestamp < ${fromUtc})
        AND NOT EXISTS (
                SELECT 1
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND (
                        (bs.status = 'Bid Submitted'
                        AND COALESCE(bs.submission_datetime, bs.created_at) < ${fromTz})
                    OR (bs.status = 'Tender Missed'
                        AND bs.created_at < ${fromTz})
                )
        )
    `);

        const bidDuringTotal = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.tl_approval_timestamp BETWEEN ${fromUtc} AND ${toUtc}
        AND EXISTS (
                SELECT 1
                FROM tender_information tin
                WHERE tin.tender_id = ti.id
        )
        AND ti.tl_status = 1
    `);

        const bidDuringCompleted = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.tl_status = 1
        AND EXISTS (
                SELECT 1
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND bs.status = 'Bid Submitted'
                AND COALESCE(bs.submission_datetime, bs.created_at) BETWEEN ${fromTz} AND ${toTz}
        )
    `);

        const dnbDuringCompleted = await exec(`
        ${baseSelect}
        JOIN statuses st ON st.id = ti.status
        WHERE ${baseWhere()}
        AND ti.tl_status = 1
        AND NOT EXISTS (
                SELECT 1
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND bs.status = 'Bid Submitted'
                AND COALESCE(bs.submission_datetime, bs.created_at) <= ${toTz}
        )
        AND st.tender_category = 'dnb'
        AND COALESCE(
                (SELECT MIN(bs.created_at)
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                    AND bs.status = 'Tender Missed'),
                ti.updated_at
            ) BETWEEN ${fromTz} AND ${toTz}
    `);

        const bidTotal = await exec(`
        ${baseSelect}
        JOIN statuses st ON st.id = ti.status
        WHERE ${baseWhere()}
        AND ti.tl_status = 1
        AND (ti.tl_approval_timestamp IS NULL OR ti.tl_approval_timestamp <= ${toUtc})
        AND st.tender_category NOT IN ('won', 'lost')
        AND NOT EXISTS (
                SELECT 1
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND (
                        (bs.status = 'Bid Submitted' AND COALESCE(bs.submission_datetime, bs.created_at) <= ${toTz})
                    OR (bs.status = 'Tender Missed'    AND bs.created_at <= ${toTz})
                )
        )
    `);

        const resultAwaitedOpening = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND EXISTS (
                SELECT 1
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND bs.status = 'Bid Submitted'
                AND COALESCE(bs.submission_datetime, bs.created_at) < ${fromTz}
        )
        AND NOT EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) IN (${resolvedResultStatuses})
                AND COALESCE(tr.result_uploaded_at, tr.updated_at) <= ${fromTz}
        )
    `);

        const resultAwaitedDuringTotal = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND EXISTS (
                SELECT 1
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND bs.status = 'Bid Submitted'
                AND COALESCE(bs.submission_datetime, bs.created_at) BETWEEN ${fromTz} AND ${toTz}
        )
    `);

        const wonDuringCompleted = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.status NOT IN (${excludedStatuses})
        AND EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) = 'won'
                AND COALESCE(tr.result_uploaded_at, tr.updated_at) BETWEEN ${fromTz} AND ${toTz}
        )
    `);

        const lostDuringCompleted = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.status NOT IN (${excludedStatuses})
        AND EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) IN ('lost', 'lost - h1 elimination')
                AND COALESCE(tr.result_uploaded_at, tr.updated_at) BETWEEN ${fromTz} AND ${toTz}
        )
    `);

        const resultAwaitedDuringCompleted = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) IN (${receivedResultStatuses})
                AND COALESCE(tr.result_uploaded_at, tr.updated_at) BETWEEN ${fromTz} AND ${toTz}
        )
    `);

        const disqualifiedDuringCompleted = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) = 'disqualified'
                AND tr.created_at BETWEEN ${fromTz} AND ${toTz}
        )
    `);

        const resultAwaitedClosing = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND EXISTS (
                SELECT 1
                FROM bid_submissions bs
                WHERE bs.tender_id = ti.id
                AND bs.status = 'Bid Submitted'
                AND COALESCE(bs.submission_datetime, bs.created_at) <= ${toTz}
        )
        AND NOT EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) IN (${resolvedResultStatuses})
                AND COALESCE(tr.result_uploaded_at, tr.updated_at) <= ${toTz}
        )
    `);

        const wonOpening = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.status NOT IN (${excludedStatuses})
        AND EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) = 'won'
                AND COALESCE(tr.result_uploaded_at, tr.updated_at) < ${fromTz}
        )
    `);

        const lostOpening = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.status NOT IN (${excludedStatuses})
        AND EXISTS (
                SELECT 1
                FROM tender_results tr
                WHERE tr.tender_id = ti.id
                AND LOWER(TRIM(tr.status)) IN ('lost', 'lost - h1 elimination')
                AND COALESCE(tr.result_uploaded_at, tr.updated_at) < ${fromTz}
        )
    `);

        const cancelledOpening = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.status = 18
        AND ti.updated_at < ${fromTz}
    `);

        const cancelledDuringCompleted = await exec(`
        ${baseSelect}
        WHERE ${baseWhere()}
        AND ti.status = 18
        AND ti.updated_at BETWEEN ${fromTz} AND ${toTz}
    `);

        const wonTotalSet = new Map();
        [...wonOpening, ...wonDuringCompleted].forEach(t => {
            wonTotalSet.set(t.id, t);
        });
        const wonTotal = Array.from(wonTotalSet.values());

        const lostTotalSet = new Map();
        [...lostOpening, ...lostDuringCompleted].forEach(t => {
            lostTotalSet.set(t.id, t);
        });
        const lostTotal = Array.from(lostTotalSet.values());

        const cancelledTotalSet = new Map();
        [...cancelledOpening, ...cancelledDuringCompleted].forEach(t => {
            cancelledTotalSet.set(t.id, t);
        });
        const cancelledTotal = Array.from(cancelledTotalSet.values());

        return {
            from: new Date(`${query.fromDate}T00:00:00+05:30`),
            to: new Date(`${query.toDate}T23:59:59.999+05:30`),
            stages: {
                assigned: {
                    opening: {
                        count: assignedOpening.length,
                        value: this.sumValue(assignedOpening),
                        drilldown: this.mapDrilldown(assignedOpening),
                    },

                    total: {
                        count: assignedTotal.length,
                        value: this.sumValue(assignedTotal),
                        drilldown: this.mapDrilldown(assignedTotal),
                    },

                    during: {
                        total: {
                            count: assignedDuringTotal.length,
                            value: this.sumValue(assignedDuringTotal),
                            drilldown: this.mapDrilldown(assignedDuringTotal),
                        },

                        completed: {
                            count: assignedDuringCompleted.length,
                            value: this.sumValue(assignedDuringCompleted),
                            drilldown: this.mapDrilldown(assignedDuringCompleted, "infoFilled"),
                        },

                        pending: {
                            count: assignedClosingPending.length,
                            value: this.sumValue(assignedClosingPending),
                            drilldown: this.mapDrilldown(assignedClosingPending),
                        },
                    },
                },

                approved: {
                    opening: {
                        count: approvedOpening.length,
                        value: this.sumValue(approvedOpening),
                        drilldown: this.mapDrilldown(approvedOpening, "infoFilled"),
                    },
                    total: {
                        count: approvedTotal.length,
                        value: this.sumValue(approvedTotal),
                        drilldown: this.mapDrilldown(approvedTotal, "infoFilled"),
                    },
                    during: {
                        total: {
                            count: assignedDuringCompleted.length,
                            value: this.sumValue(assignedDuringCompleted),
                            drilldown: this.mapDrilldown(assignedDuringCompleted, "infoFilled"),
                        },
                        completed: {
                            count: approvedDuringAccepted.length,
                            value: this.sumValue(approvedDuringAccepted),
                            drilldown: this.mapDrilldown(approvedDuringAccepted, "approved"),
                        },
                        rejected: {
                            count: approvedDuringRejected.length,
                            value: this.sumValue(approvedDuringRejected),
                            drilldown: this.mapDrilldown(approvedDuringRejected, "approved"),
                        },
                    },
                },

                bid: {
                    opening: {
                        count: bidOpening.length,
                        value: this.sumValue(bidOpening),
                        drilldown: this.mapDrilldown(bidOpening, "bidSubmitted"),
                    },
                    total: {
                        count: bidTotal.length,
                        value: this.sumValue(bidTotal),
                        drilldown: this.mapDrilldown(bidTotal, "bidSubmitted"),
                    },
                    during: {
                        total: {
                            count: bidDuringTotal.length,
                            value: this.sumValue(bidDuringTotal),
                            drilldown: this.mapDrilldown(bidDuringTotal, "approved"),
                        },
                        completed: {
                            count: bidDuringCompleted.length,
                            value: this.sumValue(bidDuringCompleted),
                            drilldown: this.mapDrilldown(bidDuringCompleted, "bidSubmitted"),
                        },
                        pending: {
                            count: dnbDuringCompleted.length,
                            value: this.sumValue(dnbDuringCompleted),
                            drilldown: this.mapDrilldown(dnbDuringCompleted, "tenderUpdated"),
                        },
                    },
                },
                resultAwaited: {
                    opening: {
                        count: resultAwaitedOpening.length,
                        value: this.sumValue(resultAwaitedOpening),
                        drilldown: this.mapDrilldown(resultAwaitedOpening, "resultEval"),
                    },

                    total: {
                        count: resultAwaitedClosing.length,
                        value: this.sumValue(resultAwaitedClosing),
                        drilldown: this.mapDrilldown(resultAwaitedClosing, "resultEval"),
                    },

                    during: {
                        total: {
                            count: resultAwaitedDuringTotal.length,
                            value: this.sumValue(resultAwaitedDuringTotal),
                            drilldown: this.mapDrilldown(resultAwaitedDuringTotal, "bidSubmitted"),
                        },
                        disqualified: {
                            count: disqualifiedDuringCompleted.length,
                            value: this.sumValue(disqualifiedDuringCompleted),
                            drilldown: this.mapDrilldown(disqualifiedDuringCompleted, "resultUploaded"),
                        },
                        received: {
                            count: resultAwaitedDuringCompleted.length,
                            value: this.sumValue(resultAwaitedDuringCompleted),
                            drilldown: this.mapDrilldown(resultAwaitedDuringCompleted, "resultUploaded"),
                        },
                    },
                },

                won: {
                    opening: {
                        count: wonOpening.length,
                        value: this.sumValue(wonOpening),
                        drilldown: this.mapDrilldown(wonOpening, "resultUploaded"),
                    },
                    total: {
                        count: wonTotal.length,
                        value: this.sumValue(wonTotal),
                        drilldown: this.mapDrilldown(wonTotal, "resultUploaded"),
                    },
                    during: {
                        completed: {
                            count: wonDuringCompleted.length,
                            value: this.sumValue(wonDuringCompleted),
                            drilldown: this.mapDrilldown(wonDuringCompleted, "resultUploaded"),
                        },
                        pending: { count: 0, value: 0, drilldown: [] },
                    },
                },

                lost: {
                    opening: {
                        count: lostOpening.length,
                        value: this.sumValue(lostOpening),
                        drilldown: this.mapDrilldown(lostOpening, "resultUploaded"),
                    },
                    total: {
                        count: lostTotal.length,
                        value: this.sumValue(lostTotal),
                        drilldown: this.mapDrilldown(lostTotal, "resultUploaded"),
                    },
                    during: {
                        completed: {
                            count: lostDuringCompleted.length,
                            value: this.sumValue(lostDuringCompleted),
                            drilldown: this.mapDrilldown(lostDuringCompleted, "resultUploaded"),
                        },
                        pending: { count: 0, value: 0, drilldown: [] },
                    },
                },

                cancelled: {
                    opening: {
                        count: cancelledOpening.length,
                        value: this.sumValue(cancelledOpening),
                        drilldown: this.mapDrilldown(cancelledOpening, "resultUploaded"),
                    },
                    total: {
                        count: cancelledTotal.length,
                        value: this.sumValue(cancelledTotal),
                        drilldown: this.mapDrilldown(cancelledTotal, "resultUploaded"),
                    },
                    during: {
                        completed: {
                            count: cancelledDuringCompleted.length,
                            value: this.sumValue(cancelledDuringCompleted),
                            drilldown: this.mapDrilldown(cancelledDuringCompleted, "resultUploaded"),
                        },
                        pending: { count: 0, value: 0, drilldown: [] },
                    },
                },
            },
        };
    }

    async resolveEffectiveTeamId(userId: number): Promise<number | null> {
        const rows = await this.db
            .select({ teamId: sql<number | null>`COALESCE(${users.primaryTeamId}, ${users.team})` })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1);

        return rows[0]?.teamId ?? null;
    }

    private sumValue(rows: any[]) {
        return rows.reduce((sum, r) => sum + Number(r.effective_value ?? r.gst_values ?? 0), 0);
    }

    private async resolveTenderIdsForView(view: "user" | "team" | "all", userId?: number, teamId?: number): Promise<number[]> {
        const conditions = [eq(tenderInfos.deleteStatus, 0)];

        if (view === "user" && userId) {
            conditions.push(eq(tenderInfos.teamMember, userId));
        }

        if (view === "team" && teamId) {
            conditions.push(eq(tenderInfos.team, teamId));
        }

        const tenders = await this.db
            .select({ id: tenderInfos.id })
            .from(tenderInfos)
            .where(and(...conditions));

        return tenders.map(t => t.id);
    }

    private async fetchEmdRequestsForTenders(tenderIds: number[], to: Date) {
        if (!tenderIds.length) return [];

        return this.db
            .select({
                requestId: paymentRequests.id,
                tenderId: paymentRequests.tenderId,
                amount: paymentRequests.amountRequired,
                createdAt: paymentRequests.createdAt,
                dueDate: paymentRequests.dueDate,

                instrumentType: paymentInstruments.instrumentType,
                action: paymentInstruments.action,
                status: paymentInstruments.status,
                statusUpdatedAt: paymentInstruments.updatedAt,

                tenderNo: tenderInfos.tenderNo,
                tenderName: tenderInfos.tenderName,
                tenderStatus: tenderInfos.status,

                resultDeclaredAt: sql`(SELECT MAX(${tenderResultDetails.resultUploadedAt}) FROM ${tenderResultDetails} WHERE ${tenderResultDetails.tenderResultId} = ${tenderResults.id})`,
            })
            .from(paymentRequests)
            .innerJoin(paymentInstruments, eq(paymentInstruments.requestId, paymentRequests.id))
            .innerJoin(tenderInfos, eq(tenderInfos.id, paymentRequests.tenderId))
            .leftJoin(tenderResults, eq(tenderResults.tenderId, paymentRequests.tenderId))
            .where(
                and(
                    inArray(paymentRequests.tenderId, tenderIds),
                    eq(paymentRequests.purpose, "EMD"),
                    lte(paymentRequests.createdAt, to),

                    inArray(paymentInstruments.instrumentType, ["DD", "FDR", "Bank Transfer", "Portal Payment", "BG"])
                )
            );
    }

    async getEmdBalance(query: EmdBalanceQueryDto) {
        const from = new Date(`${query.fromDate}T00:00:00.000Z`);
        const to = new Date(`${query.toDate}T23:59:59.999Z`);

        const tenderIds = await this.resolveTenderIdsForView(query.view, query.userId, query.teamId);

        if (!tenderIds.length) {
            return this.emptyEmdBalance();
        }

        const rows = await this.fetchEmdRequestsForTenders(tenderIds, to);

        if (!rows.length) {
            return this.emptyEmdBalance();
        }

        return this.aggregateEmdBalance(rows, from, to);
    }

    private emptyEmdBalance() {
        const bucket = () => ({ count: 0, value: 0, drilldown: [] as any[] });

        return {
            opening: bucket(),
            requested: bucket(),
            returned: bucket(),
            settled: bucket(),
            closing: bucket(),
            overdue: bucket(),
        };
    }

    private isTenderWon(statusCode: number | null): boolean {
        if (statusCode === null || statusCode === undefined) return false;

        return [25, 26, 27, 28].includes(Number(statusCode));
    }

    private aggregateEmdBalance(rows: any[], from: Date, to: Date) {
        const result = this.emptyEmdBalance();

        for (const r of rows) {
            const state = resolveEmdFinancialState(r.instrumentType, r.action);
            const weWonTender = this.isTenderWon(r.tenderStatus);

            const meta = {
                tenderId: r.tenderId,
                tenderNo: r.tenderNo,
                tenderName: r.tenderName,
                instrumentType: r.instrumentType,
                amount: Number(r.amount),
                status: r.status,
                requestedAt: r.createdAt,
                lastUpdatedAt: r.statusUpdatedAt,
                resultDeclaredAt: r.resultDeclaredAt,
                daysLocked: state === "LOCKED" ? Math.ceil((to.getTime() - r.createdAt.getTime()) / 86400000) : null,
            };

            if (r.createdAt < from && state === "LOCKED") {
                this.add(result.opening, meta);
            }

            if (r.createdAt >= from && r.createdAt <= to) {
                this.add(result.requested, meta);
            }

            if (state === "RETURNED" && r.statusUpdatedAt && r.statusUpdatedAt >= from && r.statusUpdatedAt <= to) {
                this.add(result.returned, meta);
            }

            if (state === "SETTLED" && r.statusUpdatedAt && r.statusUpdatedAt >= from && r.statusUpdatedAt <= to) {
                this.add(result.settled, meta);
            }

            if (state === "LOCKED") {
                this.add(result.closing, meta);

                if (r.resultDeclaredAt && !weWonTender && new Date(r.resultDeclaredAt.getTime() + EMD_OVERDUE_GRACE_DAYS * 86400000) < to) {
                    this.add(result.overdue, meta);
                }
            }
        }

        return result;
    }

    private add(bucket, meta) {
        bucket.count += 1;
        bucket.value += meta.amount;
        bucket.drilldown.push(meta);
    }

    async getEmdCashFlow(query: { view: "user" | "team" | "all"; userId?: number; teamId?: number; fromDate: string; toDate: string }) {
        const from = `${query.fromDate}T00:00:00.000Z`;
        const to = `${query.toDate}T23:59:59.999Z`;

        const baseWhere = () => {
            let w = `pr.purpose = 'EMD'`;
            if (query.view === "user" && query.userId) {
                w += ` AND ti.team_member = ${query.userId}`;
            }
            if (query.view === "team" && query.teamId) {
                w += ` AND ti.team = ${query.teamId}`;
            }
            return w;
        };

        const exec = async (sqlText: string) => (await this.db.execute(sql.raw(sqlText))).rows as any[];

        const sumValue = (rows: any[]) => rows.reduce((s, r) => s + Number(r.value ?? 0), 0);

        const emdCte = `
        WITH emd AS (
            SELECT
                pi.id                    AS instrument_id,
                pr.tender_id             AS tender_id,
                pi.amount                AS value,
                sst.name                 AS status,
                pi.instrument_type       AS instrument_type,
                pi.action                AS action,
                pi.status                AS instrument_status,
                pi.transfer_date         AS transfer_date,
                itd.return_transfer_date AS return_date,
                itd.return_utr           AS return_utr,
                itd.reason               AS return_reason,
                (itd.return_transfer_date IS NULL) AS return_date_derived,
                COALESCE(ti.tender_no, '-') AS tender_no,
                COALESCE(ti.tender_name, pr.project_name) AS tender_name,
                COALESCE(
                    CASE pi.instrument_type
                        WHEN 'DD'             THEN idd.dd_date
                        WHEN 'FDR'            THEN ifd.fdr_date
                        WHEN 'BG'             THEN ibd.bg_date
                        WHEN 'Cheque'         THEN icd.cheque_date
                        WHEN 'Bank Transfer'  THEN itd.transaction_date
                        WHEN 'Portal Payment' THEN itd.transaction_date
                    END,
                    pi.transfer_date,
                    itd.transaction_date,
                    pr.created_at
                ) AS paid_at,
                COALESCE(itd.return_transfer_date, pi.transfer_date, pi.updated_at) AS returned_at,
                (
                    (pi.instrument_type IN ('DD','FDR')                      AND pi.action IN (3,4,7))
                    OR (pi.instrument_type IN ('Bank Transfer','Portal Payment') AND pi.action IN (3,4))
                    OR (pi.instrument_type = 'BG'                               AND pi.action IN (6,8,9))
                ) AS has_return,
                CASE
                    WHEN (pi.instrument_type IN ('DD','FDR')                      AND pi.action IN (3,4,7))
                    OR (pi.instrument_type IN ('Bank Transfer','Portal Payment') AND pi.action IN (3))
                    OR (pi.instrument_type = 'BG'                               AND pi.action IN (6,8,9)) THEN 'RETURNED'
                    WHEN (pi.instrument_type IN ('DD','FDR')                      AND pi.action IN (5))
                    OR (pi.instrument_type IN ('Bank Transfer','Portal Payment') AND pi.action IN (4))
                    OR (pi.instrument_type = 'Cheque'                           AND pi.action IN (4,5))        THEN 'SETTLED'
                    ELSE 'PAID'
                END AS emd_state
            FROM payment_requests pr
            JOIN payment_instruments pi ON pi.request_id = pr.id
            LEFT JOIN tender_infos ti ON ti.id = pr.tender_id
            LEFT JOIN statuses sst ON sst.id = ti.status
            LEFT JOIN instrument_dd_details idd ON idd.instrument_id = pi.id
            LEFT JOIN instrument_fdr_details ifd ON ifd.instrument_id = pi.id
            LEFT JOIN instrument_bg_details ibd ON ibd.instrument_id = pi.id
            LEFT JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id
            LEFT JOIN instrument_transfer_details itd ON itd.instrument_id = pi.id
            WHERE ${baseWhere()}
            AND ti.delete_status NOT IN (1)
            AND pi.status NOT ILIKE '%rejected%'
            AND pi.status NOT ILIKE '%pending%'
            AND NOT (
                pi.instrument_type = 'Cheque'
                AND (icd.linked_dd_id IS NOT NULL OR icd.linked_fdr_id IS NOT NULL)
            )
        )`;

        const opening = await exec(`${emdCte}
        SELECT
            instrument_id AS "instrumentId",
            tender_id AS "tenderId",
            value,
            status,
            instrument_type AS "instrumentType",
            tender_no AS "tenderNo",
            tender_name AS "tenderName",
            transfer_date AS "transferDate",
            paid_at AS "date",
            paid_at AS "paidDate",
            returned_at AS "returnedAt",
            return_date AS "returnDate",
            return_utr AS "returnUtr",
            return_reason AS "returnReason",
            return_date_derived AS "returnDateDerived",
            emd_state AS "emdState"
        FROM emd
        WHERE paid_at < '${from}'
        AND (NOT has_return OR returned_at > '${to}')
        `);

        const paidDuring = await exec(`${emdCte}
        SELECT
            instrument_id AS "instrumentId",
            tender_id AS "tenderId",
            value,
            status,
            instrument_type AS "instrumentType",
            tender_no AS "tenderNo",
            tender_name AS "tenderName",
            transfer_date AS "transferDate",
            paid_at AS "date",
            paid_at AS "paidDate",
            returned_at AS "returnedAt",
            return_date AS "returnDate",
            return_utr AS "returnUtr",
            return_reason AS "returnReason",
            return_date_derived AS "returnDateDerived",
            emd_state AS "emdState"
        FROM emd
        WHERE paid_at BETWEEN '${from}' AND '${to}'
        `);

        const receivedForPrior = await exec(`${emdCte}
        SELECT
            instrument_id AS "instrumentId",
            tender_id AS "tenderId",
            value,
            status,
            instrument_type AS "instrumentType",
            tender_no AS "tenderNo",
            tender_name AS "tenderName",
            transfer_date AS "transferDate",
            returned_at AS "date",
            paid_at AS "paidDate",
            returned_at AS "returnedAt",
            return_date AS "returnDate",
            return_utr AS "returnUtr",
            return_reason AS "returnReason",
            return_date_derived AS "returnDateDerived",
            emd_state AS "emdState"
        FROM emd
        WHERE paid_at < '${from}'
        AND has_return
        AND returned_at BETWEEN '${from}' AND '${to}'
        `);

        const receivedForDuring = await exec(`${emdCte}
        SELECT
            instrument_id AS "instrumentId",
            tender_id AS "tenderId",
            value,
            status,
            instrument_type AS "instrumentType",
            tender_no AS "tenderNo",
            tender_name AS "tenderName",
            transfer_date AS "transferDate",
            returned_at AS "date",
            paid_at AS "paidDate",
            returned_at AS "returnedAt",
            return_date AS "returnDate",
            return_utr AS "returnUtr",
            return_reason AS "returnReason",
            return_date_derived AS "returnDateDerived",
            emd_state AS "emdState"
        FROM emd
        WHERE paid_at BETWEEN '${from}' AND '${to}'
        AND has_return
        AND returned_at BETWEEN '${from}' AND '${to}'
        `);

        const closing = await exec(`${emdCte}
        SELECT
            instrument_id AS "instrumentId",
            tender_id AS "tenderId",
            value,
            status,
            instrument_type AS "instrumentType",
            tender_no AS "tenderNo",
            tender_name AS "tenderName",
            transfer_date AS "transferDate",
            paid_at AS "date",
            paid_at AS "paidDate",
            returned_at AS "returnedAt",
            return_date AS "returnDate",
            return_utr AS "returnUtr",
            return_reason AS "returnReason",
            return_date_derived AS "returnDateDerived",
            emd_state AS "emdState"
        FROM emd
        WHERE paid_at < '${to}'
        AND (NOT has_return OR returned_at >= '${to}')
        `);

        type EmdLifetimeRow = {
            instrumentId: number;
            tenderId: number | null;
            value: number | null;
            status: string | null;
            instrumentType: string | null;
            tenderNo: string | null;
            tenderName: string | null;
            transferDate: string | null;
            date: string | null;
            paidDate: string | null;
            returnedAt: string | null;
            returnDate: string | null;
            returnUtr: string | null;
            returnReason: string | null;
            returnDateDerived: boolean | null;
            emdState: string | null;
        };

        const lifetime = (await exec(`${emdCte}
        SELECT
            instrument_id AS "instrumentId",
            tender_id AS "tenderId",
            value,
            status,
            instrument_type AS "instrumentType",
            tender_no AS "tenderNo",
            tender_name AS "tenderName",
            transfer_date AS "transferDate",
            paid_at AS "date",
            paid_at AS "paidDate",
            returned_at AS "returnedAt",
            return_date AS "returnDate",
            return_utr AS "returnUtr",
            return_reason AS "returnReason",
            return_date_derived AS "returnDateDerived",
            emd_state AS "emdState"
        FROM emd
        `)) as EmdLifetimeRow[];

        const lifetimePaid = {
            count: lifetime.length,
            value: Number(sumValue(lifetime)),
            drilldown: lifetime,
        };

        const lifetimeReceivedRows = lifetime.filter(r => r.emdState === "RETURNED").map(r => ({ ...r, date: r.returnedAt ?? r.date }));

        const lifetimeReceived = {
            count: lifetimeReceivedRows.length,
            value: Number(sumValue(lifetimeReceivedRows)),
            drilldown: lifetimeReceivedRows,
        };

        let otherThanTms: any[] | null = null;

        if (query.view === "team" && query.teamId === 1) {
            const specialIds = [318, 322, 328, 320];

            const rows = await exec(`
        SELECT
            pr.id               AS "requestId",
            pr.project_name     AS "name",
            pi.amount           AS "value",
            pi.instrument_type  AS "instrumentType",
            pi.status           AS "status",
            pi.action           AS "action"
        FROM payment_requests pr
        JOIN payment_instruments pi ON pi.request_id = pr.id
        WHERE pr.id IN (${specialIds.join(",")})
        AND pi.status NOT ILIKE '%rejected%'
    `);

            otherThanTms = rows;
        }

        return {
            from: new Date(from),
            to: new Date(to),

            paidPriorNotReceived: {
                count: opening.length,
                value: sumValue(opening),
                drilldown: opening,
            },

            paidDuring: {
                count: paidDuring.length,
                value: sumValue(paidDuring),
                drilldown: paidDuring,
            },

            receivedForPrior: {
                count: receivedForPrior.length,
                value: sumValue(receivedForPrior),
                drilldown: receivedForPrior,
            },

            receivedForDuring: {
                count: receivedForDuring.length,
                value: sumValue(receivedForDuring),
                drilldown: receivedForDuring,
            },

            pendingAtEnd: {
                count: closing.length,
                value: sumValue(closing),
                drilldown: closing,
            },

            otherThanTms,

            lifetime: {
                paid: lifetimePaid,
                received: lifetimeReceived,
            },
        };
    }
}
