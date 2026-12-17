import type {
    ActivityLog,
    CallOutcome,
    Candidate,
    CandidateCurrentStatus,
    CandidateListItemDto,
    CandidateStageBucket,
    ClosureFinalStatus,
    DirectorDecision,
    HrRecommendation,
    Interview,
    InterviewRound,
    JoiningOutcomeStatus,
    ScreeningDecision,
    TechnicalRecommendation,
    Vacancy,
    VacancyListItemDto,
    VacancySeatSummary,
} from "./types";

/**
 * Returns today's date as ISO YYYY-MM-DD
 */
export function todayIsoDate(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

/**
 * Formats an ISO date string (YYYY-MM-DD or full ISO) to DD-MM-YYYY (Section 4)
 */
export function formatDdMmYyyy(isoDate: string | null | undefined): string {
    if (!isoDate) return "—";
    const clean = String(isoDate).trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
        const [y, m, d] = clean.split("-");
        return `${d}-${m}-${y}`;
    }
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return "—";
    const d = String(parsed.getDate()).padStart(2, "0");
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const y = parsed.getFullYear();
    return `${d}-${m}-${y}`;
}

/**
 * Formats an ISO date or Date to DD.MM.YY for Activity Logs (Section 8)
 */
export function formatActivityDate(isoOrDate?: string | Date): string {
    const d = isoOrDate ? new Date(isoOrDate) : new Date();
    const valid = Number.isNaN(d.getTime()) ? new Date() : d;
    const day = String(valid.getDate()).padStart(2, "0");
    const month = String(valid.getMonth() + 1).padStart(2, "0");
    const year = String(valid.getFullYear()).slice(-2);
    return `${day}.${month}.${year}`;
}

/**
 * Extracts 2-3 character initials from an author's full name
 */
export function getInitials(name: string | null | undefined): string {
    if (!name || !name.trim() || name.trim() === "-") return "HR";
    const parts = name
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (parts.length === 1) {
        return parts[0]!.slice(0, 2).toUpperCase();
    }
    return parts
        .slice(0, 3)
        .map(p => p[0]!.toUpperCase())
        .join("");
}

/**
 * Builds an ActivityLog entry formatted as "DD.MM.YY: Initials: Note" (Section 8)
 */
export function createActivityLogEntry(
    entityType: "vacancy" | "candidate",
    entityId: string,
    authorName: string,
    note: string,
    timestampIso?: string
): ActivityLog {
    const ts = timestampIso || new Date().toISOString();
    const formattedDate = formatActivityDate(ts);
    const initials = getInitials(authorName);
    return {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        entityType,
        entityId,
        timestamp: ts,
        formattedDate,
        initials,
        authorName: authorName || "HR",
        note: note.trim(),
    };
}

/**
 * Formats a single ActivityLog line per Section 8: "DD.MM.YY: Initials: Note"
 */
export function formatActivityLogLine(log: ActivityLog): string {
    return `${log.formattedDate}: ${log.initials}: ${log.note}`;
}

/**
 * Auto-calculates Days Open from startDate to today (or 0 if future)
 */
export function calculateDaysOpen(startDateIso: string, status?: string): number {
    if (!startDateIso) return 0;
    const clean = startDateIso.slice(0, 10);
    const [y, m, d] = clean.split("-").map(Number);
    if (!y || !m || !d) return 0;
    const start = new Date(y, m - 1, d);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffMs = today.getTime() - start.getTime();
    if (diffMs <= 0) return 0;
    if (status === "Filled") return Math.max(1, Math.floor(diffMs / 86_400_000));
    return Math.floor(diffMs / 86_400_000);
}

/**
 * Calculates filled and open seat counts for a vacancy based on joined candidates (or status === 'Filled').
 * Accepts either a precomputed joinedCount number (O(1)) or the candidates array (O(n)).
 */
export function getVacancySeatSummary(
    vacancy: Pick<Vacancy, "id" | "totalVacancies" | "status">,
    candidatesOrJoinedCount: Array<Pick<Candidate, "vacancyId" | "currentStatus">> | number
): VacancySeatSummary {
    const totalSeats = Math.max(1, vacancy.totalVacancies || 1);
    let joinedForVacancy = 0;
    if (typeof candidatesOrJoinedCount === "number") {
        joinedForVacancy = candidatesOrJoinedCount;
    } else {
        for (const c of candidatesOrJoinedCount) {
            if (c.vacancyId === vacancy.id && c.currentStatus === "Joined") {
                joinedForVacancy += 1;
            }
        }
    }
    const filledSeats =
        vacancy.status === "Filled"
            ? Math.max(totalSeats, joinedForVacancy)
            : Math.min(totalSeats, joinedForVacancy);
    const openSeats = Math.max(0, totalSeats - filledSeats);
    return { filledSeats, totalSeats, openSeats };
}

/**
 * Builds an O(1) lookup Map of VacancySeatSummary across all vacancies in O(V + C) time.
 */
export function buildVacancySeatSummaryMap(
    vacancies: Array<Pick<Vacancy, "id" | "totalVacancies" | "status">>,
    candidates: Array<Pick<Candidate, "vacancyId" | "currentStatus">>
): Map<string, VacancySeatSummary> {
    const joinedCountByVacancyId = new Map<string, number>();
    for (const c of candidates) {
        if (c.currentStatus === "Joined") {
            joinedCountByVacancyId.set(
                c.vacancyId,
                (joinedCountByVacancyId.get(c.vacancyId) || 0) + 1
            );
        }
    }
    const summaryMap = new Map<string, VacancySeatSummary>();
    for (const v of vacancies) {
        summaryMap.set(
            v.id,
            getVacancySeatSummary(v, joinedCountByVacancyId.get(v.id) || 0)
        );
    }
    return summaryMap;
}

/**
 * Builds an O(1) entity lookup Map keyed by `id` in a single O(n) pass.
 */
export function buildEntityByIdMap<T extends { id: string }>(items: T[]): Map<string, T> {
    const map = new Map<string, T>();
    for (const item of items) {
        map.set(item.id, item);
    }
    return map;
}

/**
 * Pure DTO mapper flattening Vacancy + Candidate seat/pipeline counts in O(V + C) time.
 */
export function mapToVacancyListDtos(
    vacancies: Vacancy[],
    candidates: Array<Pick<Candidate, "vacancyId" | "currentStatus">>
): VacancyListItemDto[] {
    const totalCountByVacancy = new Map<string, number>();
    const joinedCountByVacancy = new Map<string, number>();

    for (const c of candidates) {
        totalCountByVacancy.set(
            c.vacancyId,
            (totalCountByVacancy.get(c.vacancyId) || 0) + 1
        );
        if (c.currentStatus === "Joined") {
            joinedCountByVacancy.set(
                c.vacancyId,
                (joinedCountByVacancy.get(c.vacancyId) || 0) + 1
            );
        }
    }

    return vacancies.map(v => {
        const seat = getVacancySeatSummary(v, joinedCountByVacancy.get(v.id) || 0);
        return {
            ...v,
            filledSeats: seat.filledSeats,
            totalSeats: seat.totalSeats,
            openSeats: seat.openSeats,
            seatsLabel: `${seat.filledSeats} / ${seat.totalSeats}`,
            daysOpen: calculateDaysOpen(v.startDate, v.status),
            salaryRangeLabel: formatSalaryRangeDisplay(
                v.salaryMin,
                v.salaryMax,
                v.salaryPeriod,
                v.isSample
            ),
            candidatesCount: totalCountByVacancy.get(v.id) || 0,
            assignedHrLabel: v.assignedHr || "Unassigned",
        };
    });
}

/**
 * Pure DTO mapper flattening Candidate + Vacancy code & closure fields in O(C) time via O(1) Map lookup.
 */
export function mapToCandidateListDtos(
    candidates: Candidate[],
    vacanciesById: Map<string, Vacancy>
): CandidateListItemDto[] {
    return candidates.map(c => {
        const overallScore = c.screening ? c.screening.overallScore : null;
        return {
            ...c,
            vacancyCode: vacanciesById.get(c.vacancyId)?.vacancyCode || "",
            overallScore,
            relevanceScoreLabel:
                overallScore !== null ? `${overallScore.toFixed(1)} / 5` : "Pending",
            closureDateLabel: formatDdMmYyyy(
                c.closure?.closureDate || c.joining?.joiningDate || c.updatedAt
            ),
            closedByLabel: c.closure?.closedBy || c.assignedHr || "HR",
            closingRemarksLabel: c.closure?.closingRemarks || "—",
        };
    });
}

/**
 * Generates next VC-### code for vacancies (Section 8)
 */
export function generateNextVacancyCode(existingCodes: string[]): string {
    let maxNum = 0;
    for (const code of existingCodes) {
        const match = /^VC-(\d+)$/i.exec(code.trim());
        if (match) {
            const num = parseInt(match[1]!, 10);
            if (num > maxNum) maxNum = num;
        }
    }
    return `VC-${String(maxNum + 1).padStart(3, "0")}`;
}

/**
 * Generates next RC-### code for candidates (Section 8)
 */
export function generateNextCandidateCode(existingCodes: string[]): string {
    let maxNum = 0;
    for (const code of existingCodes) {
        const match = /^RC-(\d+)$/i.exec(code.trim());
        if (match) {
            const num = parseInt(match[1]!, 10);
            if (num > maxNum) maxNum = num;
        }
    }
    return `RC-${String(maxNum + 1).padStart(3, "0")}`;
}

/**
 * Formats salary range or placeholder [AMOUNT] (Section 11)
 */
export function formatSalaryRangeDisplay(
    min: number | null | undefined,
    max: number | null | undefined,
    period: string = "Per Month",
    isSample?: boolean
): string {
    const shortPeriod = period === "Per Annum" ? "P.A." : "P.M.";
    if ((min === null || min === undefined) && (max === null || max === undefined)) {
        return isSample ? `[AMOUNT] ${shortPeriod}` : "—";
    }
    const fmt = (n: number) => `₹${n.toLocaleString("en-IN")}`;
    if (min !== null && min !== undefined && max !== null && max !== undefined) {
        return `${fmt(min)} – ${fmt(max)} ${shortPeriod}`;
    }
    if (min !== null && min !== undefined) return `From ${fmt(min)} ${shortPeriod}`;
    if (max !== null && max !== undefined) return `Up to ${fmt(max)} ${shortPeriod}`;
    return "—";
}

/**
 * Formats a single currency amount or returns "[AMOUNT]" for unset sample records (Section 11)
 */
export function formatAmountOrPlaceholder(
    amount: number | null | undefined,
    isSample?: boolean
): string {
    if (amount === null || amount === undefined) {
        return isSample ? "[AMOUNT]" : "—";
    }
    return `₹${Number(amount).toLocaleString("en-IN")}`;
}

/**
 * Calculates overall screening score (average of primary & secondary to 1 decimal) (Section 6 Step 2)
 */
export function calculateOverallScreeningScore(primary: number, secondary: number): number {
    const avg = (Number(primary) + Number(secondary)) / 2;
    return Math.round(avg * 10) / 10;
}

/**
 * Role dropdown eligibility rule (Section 6 Step 1 & Section 8):
 * "Only Active vacancies with a Finalized JD appear in the candidate Role dropdown and referral list."
 */
export function getEligibleVacanciesForCandidateRole(vacancies: Vacancy[]): Vacancy[] {
    return vacancies.filter(v => v.status === "Active" && v.jdStatus === "Finalized");
}

/**
 * Precomputes a Set of normalized open role titles for O(1) uniqueness checks.
 */
export function buildOpenPositionsSet(
    vacancies: Vacancy[],
    excludeVacancyId?: string
): Set<string> {
    const openPositions = new Set<string>();
    for (const v of vacancies) {
        if (v.id !== excludeVacancyId && v.status !== "Filled") {
            const norm = v.position.trim().toLowerCase();
            if (norm) openPositions.add(norm);
        }
    }
    return openPositions;
}

/**
 * Checks if a vacancy position title is unique among open (Active / On Hold) roles (Section 5)
 */
export function isPositionUniqueAmongOpenRoles(
    position: string,
    vacanciesOrOpenSet: Vacancy[] | Set<string>,
    excludeVacancyId?: string
): boolean {
    const target = position.trim().toLowerCase();
    if (!target) return false;
    if (vacanciesOrOpenSet instanceof Set) {
        return !vacanciesOrOpenSet.has(target);
    }
    for (const v of vacanciesOrOpenSet) {
        if (
            v.id !== excludeVacancyId &&
            v.status !== "Filled" &&
            v.position.trim().toLowerCase() === target
        ) {
            return false;
        }
    }
    return true;
}

/**
 * Referral due date calculation (Section 8 & Section 6 Step 9):
 * "Joining Date + 90 days, only when the candidate Joined and Source is Employee Referral. Never calculate it for blank dates."
 */
export function calculateReferralPaymentDueDate(
    joiningDateIso: string | null | undefined,
    joiningStatus: JoiningOutcomeStatus | CandidateCurrentStatus | null | undefined,
    source: string
): string | null {
    if (source !== "Employee Referral") return null;
    if (joiningStatus !== "Joined") return null;
    if (!joiningDateIso || !joiningDateIso.trim()) return null;

    const clean = joiningDateIso.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;

    const [y, m, d] = clean.split("-").map(Number);
    if (!y || !m || !d) return null;
    const dt = new Date(y, m - 1, d);
    if (Number.isNaN(dt.getTime())) return null;

    dt.setDate(dt.getDate() + 90);
    const ry = dt.getFullYear();
    const rm = String(dt.getMonth() + 1).padStart(2, "0");
    const rd = String(dt.getDate()).padStart(2, "0");
    return `${ry}-${rm}-${rd}`;
}

/**
 * Checks if a referral due date is due within the next 7 days (or overdue and unpaid) (Section 6 Step 9)
 */
export function isReferralDueWithin7Days(
    paymentDueDateIso: string | null | undefined,
    paymentStatus: string
): boolean {
    if (paymentStatus === "Paid" || !paymentDueDateIso) return false;
    const clean = paymentDueDateIso.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
    const [y, m, d] = clean.split("-").map(Number);
    if (!y || !m || !d) return false;
    const due = new Date(y, m - 1, d);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.floor((due.getTime() - today.getTime()) / 86_400_000);
    return diffDays <= 7;
}

/**
 * Derives Candidate Current Status, Stage Bucket, Next Action, and Closed flag from stage outcomes (Section 6)
 */
export function deriveCandidateState(params: {
    screeningDecision?: ScreeningDecision | null;
    latestCallOutcome?: CallOutcome | null;
    hrRecommendation?: HrRecommendation | null;
    technicalRecommendation?: TechnicalRecommendation | null;
    directorDecision?: DirectorDecision | null;
    hasTechnicalInterviewScheduled?: boolean;
    hasDirectorInterviewScheduled?: boolean;
    offerReleased?: boolean;
    offerResponse?: string | null;
    joiningStatus?: JoiningOutcomeStatus | null;
    closureStatus?: ClosureFinalStatus | null;
}): {
    currentStatus: CandidateCurrentStatus;
    stageBucket: CandidateStageBucket;
    nextAction: string;
    isClosed: boolean;
} {
    // 1. Explicit Closure
    if (params.closureStatus) {
        const isJoined = params.closureStatus === "Joined";
        return {
            currentStatus: params.closureStatus,
            stageBucket: isJoined ? "Joined" : "Closed",
            nextAction: "Process Closed",
            isClosed: true,
        };
    }

    // 2. Joining stage
    if (params.joiningStatus) {
        if (params.joiningStatus === "Joined") {
            return {
                currentStatus: "Joined",
                stageBucket: "Joined",
                nextAction: "Onboarding Completed",
                isClosed: true,
            };
        }
        if (params.joiningStatus === "Did Not Join") {
            return {
                currentStatus: "Did Not Join",
                stageBucket: "Closed",
                nextAction: "Close / Reopen Vacancy",
                isClosed: true,
            };
        }
        return {
            currentStatus: "Deferred Joining",
            stageBucket: "Offered",
            nextAction: "Confirm Revised Joining Date",
            isClosed: false,
        };
    }

    // 3. Offer stage
    if (params.offerReleased) {
        if (params.offerResponse === "Rejected") {
            return {
                currentStatus: "Offer Declined",
                stageBucket: "Closed",
                nextAction: "Close Candidate",
                isClosed: true,
            };
        }
        return {
            currentStatus: "Offer Released",
            stageBucket: "Offered",
            nextAction:
                params.offerResponse === "Accepted"
                    ? "Mark Joined (Step 8)"
                    : "Await Candidate Offer Acceptance",
            isClosed: false,
        };
    }

    // 4. Director Interview stage
    if (params.directorDecision) {
        if (params.directorDecision === "Selected") {
            return {
                currentStatus: "Selected",
                stageBucket: "Selected",
                nextAction: "Release Offer Letter (Step 7)",
                isClosed: false,
            };
        }
        if (params.directorDecision === "Rejected") {
            return {
                currentStatus: "Rejected",
                stageBucket: "Rejected",
                nextAction: "Closed (Rejected by Director)",
                isClosed: true,
            };
        }
        return {
            currentStatus: "On Hold",
            stageBucket: "With Director",
            nextAction: "Review Director Hold",
            isClosed: false,
        };
    }

    if (params.hasDirectorInterviewScheduled) {
        return {
            currentStatus: "Selected for Director Interview",
            stageBucket: "With Director",
            nextAction: "Complete Director Interview (Step 6)",
            isClosed: false,
        };
    }

    // 5. Technical / Team Leader Interview stage
    if (params.technicalRecommendation) {
        if (params.technicalRecommendation === "Selected for Director Interview") {
            return {
                currentStatus: "Selected for Director Interview",
                stageBucket: "With Director",
                nextAction: "Schedule Director Interview (Step 6)",
                isClosed: false,
            };
        }
        if (params.technicalRecommendation === "Reject") {
            return {
                currentStatus: "Rejected",
                stageBucket: "Rejected",
                nextAction: "Closed (Rejected in Technical Round)",
                isClosed: true,
            };
        }
        return {
            currentStatus: "On Hold",
            stageBucket: "With Team Leader",
            nextAction: "Review Technical Hold",
            isClosed: false,
        };
    }

    if (params.hasTechnicalInterviewScheduled) {
        return {
            currentStatus: "Shortlisted",
            stageBucket: "With Team Leader",
            nextAction: "Complete Technical Interview (Step 5)",
            isClosed: false,
        };
    }

    // 6. HR Interview stage
    if (params.hrRecommendation) {
        if (params.hrRecommendation === "Shortlist for Technical Interview") {
            return {
                currentStatus: "Shortlisted",
                stageBucket: "HR Shortlisted",
                nextAction: "Schedule Technical Interview (Step 5)",
                isClosed: false,
            };
        }
        if (params.hrRecommendation === "Reject") {
            return {
                currentStatus: "Rejected",
                stageBucket: "Rejected",
                nextAction: "Closed (Rejected in HR Round)",
                isClosed: true,
            };
        }
        return {
            currentStatus: "On Hold",
            stageBucket: "HR Shortlisted",
            nextAction: "Review HR Hold",
            isClosed: false,
        };
    }

    // 7. Screening Call stage
    if (params.latestCallOutcome) {
        const outcome = params.latestCallOutcome;
        if (outcome === "Not Interested") {
            return {
                currentStatus: "Not Interested",
                stageBucket: "Rejected",
                nextAction: "Closed (Not Interested)",
                isClosed: true,
            };
        }
        if (outcome === "Interested") {
            return {
                currentStatus: "Interested",
                stageBucket: "Interested",
                nextAction: "Schedule HR Interview (Step 4)",
                isClosed: false,
            };
        }
        if (outcome === "Semi Interested") {
            return {
                currentStatus: "Semi Interested",
                stageBucket: "Called",
                nextAction: "Follow-up Screening Call",
                isClosed: false,
            };
        }
        if (outcome === "Call Back") {
            return {
                currentStatus: "Call Back",
                stageBucket: "Called",
                nextAction: "Call Back on Scheduled Time",
                isClosed: false,
            };
        }
        return {
            currentStatus: outcome,
            stageBucket: "Called",
            nextAction: outcome === "Not Reachable" ? "Retry Call" : "Closed / Archive Check",
            isClosed: false,
        };
    }

    // 8. Screening (Pruning) stage
    if (params.screeningDecision) {
        if (params.screeningDecision === "Pruning Rejected") {
            return {
                currentStatus: "Pruning Rejected",
                stageBucket: "Rejected",
                nextAction: "Closed (Pruning Rejected)",
                isClosed: true,
            };
        }
        return {
            currentStatus: "Pruning Cleared",
            stageBucket: "Pruning",
            nextAction: "Log Screening Call (Step 3)",
            isClosed: false,
        };
    }

    return {
        currentStatus: "Pruning Cleared",
        stageBucket: "Pruning",
        nextAction: "Score Profile (Step 2)",
        isClosed: false,
    };
}

export interface DuplicateCandidateIndex {
    byEmail: Map<string, Candidate>;
    byPhone: Map<string, Candidate>;
}

/**
 * Builds O(1) Email and 10-digit Phone lookup Maps in a single O(n) pass.
 */
export function buildDuplicateCandidateIndex(
    candidates: Candidate[],
    excludeCandidateId?: string
): DuplicateCandidateIndex {
    const byEmail = new Map<string, Candidate>();
    const byPhone = new Map<string, Candidate>();

    for (const c of candidates) {
        if (excludeCandidateId && c.id === excludeCandidateId) continue;
        const cleanEmail = c.email.trim().toLowerCase();
        if (cleanEmail && !byEmail.has(cleanEmail)) {
            byEmail.set(cleanEmail, c);
        }
        const cleanPhone = c.contactNo.replace(/\D/g, "").slice(-10);
        if (cleanPhone.length >= 10 && !byPhone.has(cleanPhone)) {
            byPhone.set(cleanPhone, c);
        }
    }

    return { byEmail, byPhone };
}

/**
 * Duplicate Check on Email or Contact No. (Section 6 Step 1).
 * Supports O(1) lookup when passed a prebuilt DuplicateCandidateIndex, or O(n) single pass.
 */
export function findDuplicateCandidate(
    candidatesOrIndex: Candidate[] | DuplicateCandidateIndex,
    email: string,
    contactNo: string,
    excludeCandidateId?: string
): Candidate | null {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPhone = contactNo.replace(/\D/g, "").slice(-10);

    if (!Array.isArray(candidatesOrIndex)) {
        if (cleanEmail) {
            const byEmail = candidatesOrIndex.byEmail.get(cleanEmail);
            if (byEmail) return byEmail;
        }
        if (cleanPhone.length >= 10) {
            const byPhone = candidatesOrIndex.byPhone.get(cleanPhone);
            if (byPhone) return byPhone;
        }
        return null;
    }

    for (const c of candidatesOrIndex) {
        if (excludeCandidateId && c.id === excludeCandidateId) continue;
        if (cleanEmail && c.email.trim().toLowerCase() === cleanEmail) {
            return c;
        }
        if (cleanPhone.length >= 10 && c.contactNo.replace(/\D/g, "").slice(-10) === cleanPhone) {
            return c;
        }
    }
    return null;
}

/**
 * Checks if a gated step (Steps 4..10) is naturally unlocked or requires an HR override reason (Section 6 & 8)
 */
export function checkStepGateStatus(
    candidate: Candidate,
    targetStep: 4 | 5 | 6 | 7 | 8 | 9 | 10
): { allowed: boolean; reasonIfGated: string } {
    const latestCall = candidate.callLogs[candidate.callLogs.length - 1];
    const interviewsByRound = new Map<InterviewRound, Interview>();
    for (const int of candidate.interviews) {
        interviewsByRound.set(int.round, int);
    }
    const hrInterview = interviewsByRound.get("HR");
    const techInterview = interviewsByRound.get("Technical");
    const dirInterview = interviewsByRound.get("Director");

    switch (targetStep) {
        case 4: {
            const ok =
                latestCall?.outcome === "Interested" ||
                latestCall?.outcome === "Semi Interested" ||
                candidate.currentStatus === "Interested";
            return {
                allowed: ok,
                reasonIfGated:
                    "Step 4 (HR Interview) requires Screening Call outcome to be 'Interested'. Provide an HR override reason to proceed.",
            };
        }
        case 5: {
            const ok =
                hrInterview?.hrRecommendation === "Shortlist for Technical Interview" ||
                candidate.currentStatus === "Shortlisted" ||
                candidate.stageBucket === "With Team Leader";
            return {
                allowed: ok,
                reasonIfGated:
                    "Step 5 (Technical Interview) requires HR Interview recommendation 'Shortlist for Technical Interview'. Provide an HR override reason to proceed.",
            };
        }
        case 6: {
            const ok =
                techInterview?.technicalRecommendation === "Selected for Director Interview" ||
                candidate.currentStatus === "Selected for Director Interview" ||
                candidate.stageBucket === "With Director";
            return {
                allowed: ok,
                reasonIfGated:
                    "Step 6 (Director Interview) requires Technical Interview recommendation 'Selected for Director Interview'. Provide an HR override reason to proceed.",
            };
        }
        case 7: {
            const ok =
                dirInterview?.directorDecision === "Selected" ||
                candidate.currentStatus === "Selected" ||
                candidate.stageBucket === "Selected" ||
                candidate.stageBucket === "Offered";
            return {
                allowed: ok,
                reasonIfGated:
                    "Step 7 (Offer Letter) requires Director Interview decision 'Selected'. Provide an HR override reason to proceed.",
            };
        }
        case 8: {
            const ok =
                Boolean(candidate.offer) ||
                candidate.currentStatus === "Offer Released" ||
                candidate.stageBucket === "Offered" ||
                candidate.stageBucket === "Joined";
            return {
                allowed: ok,
                reasonIfGated:
                    "Step 8 (Joining & Onboarding) requires an Offer Letter to be released first. Provide an HR override reason to proceed.",
            };
        }
        case 9: {
            const ok = candidate.source === "Employee Referral";
            return {
                allowed: ok,
                reasonIfGated: "Step 9 (Referral Management) is only for Employee Referral candidates.",
            };
        }
        case 10:
            return { allowed: true, reasonIfGated: "" };
    }
}

/**
 * Fills WhatsApp template placeholders and generates a wa.me URL (Section 8)
 */
export function interpolateWhatsAppTemplate(
    templateBody: string,
    vars: {
        candidateName?: string;
        role?: string;
        interviewTime?: string;
        amount?: string;
        company?: string;
    }
): string {
    const candidateName = vars.candidateName || "Candidate";
    const role = vars.role || "the applied position";
    const interviewTime = vars.interviewTime || "the scheduled slot";
    const amount = vars.amount || "[AMOUNT]";
    const company = vars.company || "Volks Energie Pvt. Ltd.";

    return templateBody
        .replace(/\{\{candidateName\}\}|\[Candidate Name\]|\[candidate name\]/g, candidateName)
        .replace(/\{\{role\}\}|\[Job Title\]|\[Position Name\]|\[Position\]|\[Role\]/g, role)
        .replace(
            /\{\{interviewTime\}\}|\[Day\/Date & Time\]|\[Date & Time\]|\[Date\]/g,
            interviewTime
        )
        .replace(/\{\{amount\}\}/g, amount)
        .replace(/\{\{company\}\}/g, company);
}

export function buildWaMeUrl(phone: string, text: string): string {
    const digits = phone.replace(/\D/g, "");
    const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
    return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(text)}`;
}

/**
 * Downloads filtered rows as a UTF-8 CSV file (Section 8)
 */
export function downloadRecruitmentCsv(
    filename: string,
    headers: string[],
    rows: Array<Array<string | number | null | undefined>>
): void {
    const escapeCell = (v: string | number | null | undefined) => {
        const s = v === null || v === undefined ? "" : String(v);
        if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
        return s;
    };
    const lines = [
        headers.map(escapeCell).join(","),
        ...rows.map(r => r.map(escapeCell).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
