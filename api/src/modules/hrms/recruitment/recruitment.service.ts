import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { onboardingRequests } from "@/db/schemas/hrms/onboarding.schema";
import {
    recruitmentCandidates,
    recruitmentReference,
    recruitmentReferrals,
    recruitmentVacancies,
    recruitmentWhatsappTemplates,
    type RecruitmentCandidateRow,
    type RecruitmentReferralRow,
    type RecruitmentVacancyRow,
    type RecruitmentWhatsappTemplateRow,
} from "@/db/schemas/hrms/recruitment.schema";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { desc, eq } from "drizzle-orm";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import type { Logger } from "winston";
import type {
    OnboardingHandoffPayload,
    RecruitmentActivityLog,
    RecruitmentCandidateDto,
    RecruitmentReferralDto,
    RecruitmentSearchLogDto,
    RecruitmentSnapshotDto,
    RecruitmentTargetCompanyDto,
    RecruitmentVacancyDto,
    RecruitmentWhatsappTemplateDto,
} from "./recruitment.types";

const DEFAULT_FUNCTIONS = ["Admin.", "HVAC", "DC", "F&A"];

function toNullableNumber(val: string | number | null | undefined): number | null {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
}

function toNullableNumericString(val: number | string | null | undefined): string | null {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    return Number.isFinite(n) ? String(n) : null;
}

function mapVacancyRow(row: RecruitmentVacancyRow): RecruitmentVacancyDto {
    return {
        id: row.id,
        vacancyCode: row.vacancyCode,
        position: row.position,
        functionName: row.functionName,
        location: row.location ?? null,
        startDate: row.startDate,
        totalVacancies: row.totalVacancies,
        reportingTo: row.reportingTo,
        salaryMin: toNullableNumber(row.salaryMin),
        salaryMax: toNullableNumber(row.salaryMax),
        salaryPeriod: row.salaryPeriod,
        status: row.status,
        jdStatus: row.jdStatus,
        jdFileName: row.jdFileName ?? null,
        assignedHr: row.assignedHr ?? null,
        initialRemarks: row.initialRemarks ?? null,
        statusReason: row.statusReason ?? null,
        statusEffectiveDate: row.statusEffectiveDate ?? null,
        overrideFilledReason: row.overrideFilledReason ?? null,
        progress: (row.progress as Record<string, { status: string; note: string }>) ?? {},
        searchStrings: (row.searchStrings as Record<string, string>) ?? {},
        activityLog: (row.activityLog as RecruitmentActivityLog[]) ?? [],
        isSample: row.isSample,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

function mapCandidateRow(row: RecruitmentCandidateRow): RecruitmentCandidateDto {
    return {
        id: row.id,
        candidateCode: row.candidateCode,
        vacancyId: row.vacancyId ?? null,
        appliedRole: row.appliedRole,
        source: row.source,
        referrer: row.referrer ?? null,
        startDate: row.startDate,
        candidateName: row.candidateName,
        employer: row.employer ?? null,
        designation: row.designation ?? null,
        contactNo: row.contactNo,
        email: row.email,
        annualSalary: toNullableNumber(row.annualSalary),
        experience: toNullableNumber(row.experience),
        currentLocation: row.currentLocation ?? null,
        preferredLocation: row.preferredLocation ?? null,
        education: row.education ?? null,
        companyTurnover: row.companyTurnover ?? null,
        cvFileName: row.cvFileName ?? null,
        initialNote: row.initialNote ?? null,
        currentStatus: row.currentStatus,
        stageBucket: row.stageBucket,
        nextAction: row.nextAction ?? null,
        isClosed: row.isClosed,
        assignedHr: row.assignedHr ?? null,
        assignedTl: row.assignedTl ?? null,
        screening: (row.screening as Record<string, unknown> | null) ?? null,
        callLogs: (row.callLogs as Array<Record<string, unknown>>) ?? [],
        interviews: (row.interviews as Array<Record<string, unknown>>) ?? [],
        offer: (row.offer as Record<string, unknown> | null) ?? null,
        joining: (row.joining as Record<string, unknown> | null) ?? null,
        closure: (row.closure as Record<string, unknown> | null) ?? null,
        messagesSent: (row.messagesSent as Array<Record<string, unknown>>) ?? [],
        activityLog: (row.activityLog as RecruitmentActivityLog[]) ?? [],
        isSample: row.isSample,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

function mapReferralRow(row: RecruitmentReferralRow): RecruitmentReferralDto {
    return {
        id: row.id,
        candidateId: row.candidateId,
        candidateCode: row.candidateCode,
        candidateName: row.candidateName,
        appliedRole: row.appliedRole,
        referrer: row.referrer,
        referralAmount: toNullableNumber(row.referralAmount),
        joiningDate: row.joiningDate ?? null,
        paymentDueDate: row.paymentDueDate ?? null,
        paymentStatus: row.paymentStatus,
        paymentDate: row.paymentDate ?? null,
        remarks: row.remarks ?? null,
        isSample: row.isSample,
        updatedAt: row.updatedAt.toISOString(),
    };
}

function mapTemplateRow(row: RecruitmentWhatsappTemplateRow): RecruitmentWhatsappTemplateDto {
    return {
        id: row.id,
        title: row.title,
        targetStatus: row.targetStatus,
        body: row.body,
    };
}

@Injectable()
export class RecruitmentService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger
    ) {}

    async getSnapshot(): Promise<RecruitmentSnapshotDto> {
        const [vacancyRows, candidateRows, referralRows, templateRows, refRows] = await Promise.all([
            this.db.select().from(recruitmentVacancies).orderBy(desc(recruitmentVacancies.createdAt)),
            this.db.select().from(recruitmentCandidates).orderBy(desc(recruitmentCandidates.createdAt)),
            this.db.select().from(recruitmentReferrals).orderBy(desc(recruitmentReferrals.createdAt)),
            this.db.select().from(recruitmentWhatsappTemplates),
            this.db.select().from(recruitmentReference),
        ]);

        const refMap = new Map(refRows.map(r => [r.key, r.data]));

        return {
            vacancies: vacancyRows.map(mapVacancyRow),
            candidates: candidateRows.map(mapCandidateRow),
            referrals: referralRows.map(mapReferralRow),
            whatsappTemplates: templateRows.map(mapTemplateRow),
            customFunctions: (refMap.get("custom_functions") as string[] | undefined) ?? [...DEFAULT_FUNCTIONS],
            targetCompanies: (refMap.get("target_companies") as RecruitmentTargetCompanyDto[] | undefined) ?? [],
            searchLogs: (refMap.get("search_logs") as RecruitmentSearchLogDto[] | undefined) ?? [],
        };
    }

    async listVacancies(): Promise<RecruitmentVacancyDto[]> {
        const rows = await this.db.select().from(recruitmentVacancies).orderBy(desc(recruitmentVacancies.createdAt));
        return rows.map(mapVacancyRow);
    }

    async upsertVacancy(dto: RecruitmentVacancyDto): Promise<RecruitmentVacancyDto> {
        const now = new Date();
        const values = {
            id: dto.id,
            vacancyCode: dto.vacancyCode,
            position: dto.position,
            functionName: dto.functionName,
            location: dto.location ?? null,
            startDate: dto.startDate,
            totalVacancies: dto.totalVacancies,
            reportingTo: dto.reportingTo,
            salaryMin: toNullableNumericString(dto.salaryMin),
            salaryMax: toNullableNumericString(dto.salaryMax),
            salaryPeriod: dto.salaryPeriod,
            status: dto.status,
            jdStatus: dto.jdStatus,
            jdFileName: dto.jdFileName ?? null,
            assignedHr: dto.assignedHr ?? null,
            initialRemarks: dto.initialRemarks ?? null,
            statusReason: dto.statusReason ?? null,
            statusEffectiveDate: dto.statusEffectiveDate ?? null,
            overrideFilledReason: dto.overrideFilledReason ?? null,
            progress: dto.progress ?? {},
            searchStrings: dto.searchStrings ?? {},
            activityLog: dto.activityLog ?? [],
            isSample: Boolean(dto.isSample),
            updatedAt: now,
        };

        const [saved] = await this.db
            .insert(recruitmentVacancies)
            .values({
                ...values,
                createdAt: dto.createdAt ? new Date(dto.createdAt) : now,
            })
            .onConflictDoUpdate({
                target: recruitmentVacancies.id,
                set: values,
            })
            .returning();

        return mapVacancyRow(saved);
    }

    async listCandidates(): Promise<RecruitmentCandidateDto[]> {
        const rows = await this.db.select().from(recruitmentCandidates).orderBy(desc(recruitmentCandidates.createdAt));
        return rows.map(mapCandidateRow);
    }

    async upsertCandidate(dto: RecruitmentCandidateDto): Promise<RecruitmentCandidateDto> {
        const now = new Date();
        const values = {
            id: dto.id,
            candidateCode: dto.candidateCode,
            vacancyId: dto.vacancyId ?? null,
            appliedRole: dto.appliedRole,
            source: dto.source,
            referrer: dto.referrer ?? null,
            startDate: dto.startDate,
            candidateName: dto.candidateName,
            employer: dto.employer ?? null,
            designation: dto.designation ?? null,
            contactNo: dto.contactNo,
            email: dto.email,
            annualSalary: toNullableNumericString(dto.annualSalary),
            experience: toNullableNumericString(dto.experience),
            currentLocation: dto.currentLocation ?? null,
            preferredLocation: dto.preferredLocation ?? null,
            education: dto.education ?? null,
            companyTurnover: dto.companyTurnover ?? null,
            cvFileName: dto.cvFileName ?? null,
            initialNote: dto.initialNote ?? null,
            currentStatus: dto.currentStatus,
            stageBucket: dto.stageBucket,
            nextAction: dto.nextAction ?? null,
            isClosed: Boolean(dto.isClosed),
            assignedHr: dto.assignedHr ?? null,
            assignedTl: dto.assignedTl ?? null,
            screening: dto.screening ?? null,
            callLogs: dto.callLogs ?? [],
            interviews: dto.interviews ?? [],
            offer: dto.offer ?? null,
            joining: dto.joining ?? null,
            closure: dto.closure ?? null,
            messagesSent: dto.messagesSent ?? [],
            activityLog: dto.activityLog ?? [],
            isSample: Boolean(dto.isSample),
            updatedAt: now,
        };

        const [saved] = await this.db
            .insert(recruitmentCandidates)
            .values({
                ...values,
                createdAt: dto.createdAt ? new Date(dto.createdAt) : now,
            })
            .onConflictDoUpdate({
                target: recruitmentCandidates.id,
                set: values,
            })
            .returning();

        return mapCandidateRow(saved);
    }

    async listReferrals(): Promise<RecruitmentReferralDto[]> {
        const rows = await this.db.select().from(recruitmentReferrals).orderBy(desc(recruitmentReferrals.createdAt));
        return rows.map(mapReferralRow);
    }

    async upsertReferral(dto: RecruitmentReferralDto): Promise<RecruitmentReferralDto> {
        const now = new Date();
        const values = {
            id: dto.id,
            candidateId: dto.candidateId,
            candidateCode: dto.candidateCode,
            candidateName: dto.candidateName,
            appliedRole: dto.appliedRole,
            referrer: dto.referrer,
            referralAmount: toNullableNumericString(dto.referralAmount),
            joiningDate: dto.joiningDate ?? null,
            paymentDueDate: dto.paymentDueDate ?? null,
            paymentStatus: dto.paymentStatus,
            paymentDate: dto.paymentDate ?? null,
            remarks: dto.remarks ?? null,
            isSample: Boolean(dto.isSample),
            updatedAt: now,
        };

        const [saved] = await this.db
            .insert(recruitmentReferrals)
            .values({ ...values, createdAt: now })
            .onConflictDoUpdate({
                target: recruitmentReferrals.id,
                set: values,
            })
            .returning();

        return mapReferralRow(saved);
    }

    async listWhatsappTemplates(): Promise<RecruitmentWhatsappTemplateDto[]> {
        const rows = await this.db.select().from(recruitmentWhatsappTemplates);
        return rows.map(mapTemplateRow);
    }

    async getReference(): Promise<{
        customFunctions: string[];
        targetCompanies: RecruitmentTargetCompanyDto[];
        searchLogs: RecruitmentSearchLogDto[];
    }> {
        const rows = await this.db.select().from(recruitmentReference);
        const map = new Map(rows.map(r => [r.key, r.data]));
        return {
            customFunctions: (map.get("custom_functions") as string[] | undefined) ?? [...DEFAULT_FUNCTIONS],
            targetCompanies: (map.get("target_companies") as RecruitmentTargetCompanyDto[] | undefined) ?? [],
            searchLogs: (map.get("search_logs") as RecruitmentSearchLogDto[] | undefined) ?? [],
        };
    }

    async addCustomFunction(functionName: string): Promise<string[]> {
        const trimmed = functionName.trim();
        const ref = await this.getReference();
        if (trimmed && !ref.customFunctions.some(fn => fn.toLowerCase() === trimmed.toLowerCase())) {
            const next = [...ref.customFunctions, trimmed];
            await this.db
                .insert(recruitmentReference)
                .values({ key: "custom_functions", data: next, updatedAt: new Date() })
                .onConflictDoUpdate({
                    target: recruitmentReference.key,
                    set: { data: next, updatedAt: new Date() },
                });
            return next;
        }
        return ref.customFunctions;
    }

    async seedSnapshot(snapshot: RecruitmentSnapshotDto): Promise<RecruitmentSnapshotDto> {
        await this.db.transaction(async tx => {
            await tx.delete(recruitmentReferrals);
            await tx.delete(recruitmentCandidates);
            await tx.delete(recruitmentVacancies);
            await tx.delete(recruitmentWhatsappTemplates);

            const now = new Date();
            if (snapshot.vacancies.length > 0) {
                await tx.insert(recruitmentVacancies).values(
                    snapshot.vacancies.map(v => ({
                        id: v.id,
                        vacancyCode: v.vacancyCode,
                        position: v.position,
                        functionName: v.functionName,
                        location: v.location ?? null,
                        startDate: v.startDate,
                        totalVacancies: v.totalVacancies,
                        reportingTo: v.reportingTo,
                        salaryMin: toNullableNumericString(v.salaryMin),
                        salaryMax: toNullableNumericString(v.salaryMax),
                        salaryPeriod: v.salaryPeriod,
                        status: v.status,
                        jdStatus: v.jdStatus,
                        jdFileName: v.jdFileName ?? null,
                        assignedHr: v.assignedHr ?? null,
                        initialRemarks: v.initialRemarks ?? null,
                        statusReason: v.statusReason ?? null,
                        statusEffectiveDate: v.statusEffectiveDate ?? null,
                        overrideFilledReason: v.overrideFilledReason ?? null,
                        progress: v.progress ?? {},
                        searchStrings: v.searchStrings ?? {},
                        activityLog: v.activityLog ?? [],
                        isSample: Boolean(v.isSample),
                        createdAt: v.createdAt ? new Date(v.createdAt) : now,
                        updatedAt: v.updatedAt ? new Date(v.updatedAt) : now,
                    }))
                );
            }

            if (snapshot.candidates.length > 0) {
                await tx.insert(recruitmentCandidates).values(
                    snapshot.candidates.map(c => ({
                        id: c.id,
                        candidateCode: c.candidateCode,
                        vacancyId: c.vacancyId ?? null,
                        appliedRole: c.appliedRole,
                        source: c.source,
                        referrer: c.referrer ?? null,
                        startDate: c.startDate,
                        candidateName: c.candidateName,
                        employer: c.employer ?? null,
                        designation: c.designation ?? null,
                        contactNo: c.contactNo,
                        email: c.email,
                        annualSalary: toNullableNumericString(c.annualSalary),
                        experience: toNullableNumericString(c.experience),
                        currentLocation: c.currentLocation ?? null,
                        preferredLocation: c.preferredLocation ?? null,
                        education: c.education ?? null,
                        companyTurnover: c.companyTurnover ?? null,
                        cvFileName: c.cvFileName ?? null,
                        initialNote: c.initialNote ?? null,
                        currentStatus: c.currentStatus,
                        stageBucket: c.stageBucket,
                        nextAction: c.nextAction ?? null,
                        isClosed: Boolean(c.isClosed),
                        assignedHr: c.assignedHr ?? null,
                        assignedTl: c.assignedTl ?? null,
                        screening: c.screening ?? null,
                        callLogs: c.callLogs ?? [],
                        interviews: c.interviews ?? [],
                        offer: c.offer ?? null,
                        joining: c.joining ?? null,
                        closure: c.closure ?? null,
                        messagesSent: c.messagesSent ?? [],
                        activityLog: c.activityLog ?? [],
                        isSample: Boolean(c.isSample),
                        createdAt: c.createdAt ? new Date(c.createdAt) : now,
                        updatedAt: c.updatedAt ? new Date(c.updatedAt) : now,
                    }))
                );
            }

            if (snapshot.referrals.length > 0) {
                await tx.insert(recruitmentReferrals).values(
                    snapshot.referrals.map(r => ({
                        id: r.id,
                        candidateId: r.candidateId,
                        candidateCode: r.candidateCode,
                        candidateName: r.candidateName,
                        appliedRole: r.appliedRole,
                        referrer: r.referrer,
                        referralAmount: toNullableNumericString(r.referralAmount),
                        joiningDate: r.joiningDate ?? null,
                        paymentDueDate: r.paymentDueDate ?? null,
                        paymentStatus: r.paymentStatus,
                        paymentDate: r.paymentDate ?? null,
                        remarks: r.remarks ?? null,
                        isSample: Boolean(r.isSample),
                        createdAt: now,
                        updatedAt: now,
                    }))
                );
            }

            if (snapshot.whatsappTemplates.length > 0) {
                await tx.insert(recruitmentWhatsappTemplates).values(
                    snapshot.whatsappTemplates.map(t => ({
                        id: t.id,
                        title: t.title,
                        targetStatus: t.targetStatus,
                        body: t.body,
                        createdAt: now,
                        updatedAt: now,
                    }))
                );
            }

            const referenceEntries: Array<{ key: string; data: unknown }> = [
                { key: "custom_functions", data: snapshot.customFunctions ?? DEFAULT_FUNCTIONS },
                { key: "target_companies", data: snapshot.targetCompanies ?? [] },
                { key: "search_logs", data: snapshot.searchLogs ?? [] },
            ];
            for (const entry of referenceEntries) {
                await tx
                    .insert(recruitmentReference)
                    .values({ key: entry.key, data: entry.data, updatedAt: now })
                    .onConflictDoUpdate({
                        target: recruitmentReference.key,
                        set: { data: entry.data, updatedAt: now },
                    });
            }
        });

        return this.getSnapshot();
    }

    /**
     * Reuses the existing HRMS Onboarding module table (`hrms_onboarding_requests`)
     * when a recruitment candidate is marked as Joined.
     */
    async handoffToOnboarding(payload: OnboardingHandoffPayload): Promise<{ created: boolean; onboardingRequestId: number }> {
        const normalizedEmail = payload.email.trim().toLowerCase();
        const existing = await this.db.select({ id: onboardingRequests.id }).from(onboardingRequests).where(eq(onboardingRequests.email, normalizedEmail)).limit(1);

        if (existing.length > 0) {
            return { created: false, onboardingRequestId: existing[0].id };
        }

        const sanitizedPhone = payload.contactNo.replace(/\s+/g, "").slice(0, 20);
        const [inserted] = await this.db
            .insert(onboardingRequests)
            .values({
                requestType: "new_hire",
                name: payload.candidateName.trim(),
                email: normalizedEmail,
                phone: sanitizedPhone || null,
                status: "pending",
                hrStatus: "pending",
                profileStatus: "pending",
                bankStatus: "pending",
                educationStatus: "pending",
                experienceStatus: "pending",
                documentStatus: "pending",
                inductionStatus: "pending",
                progress: "pending",
            })
            .returning({ id: onboardingRequests.id });

        this.logger.info("Recruitment candidate handed off to HRMS Onboarding", {
            candidateCode: payload.candidateCode,
            onboardingRequestId: inserted.id,
        });

        return { created: true, onboardingRequestId: inserted.id };
    }

    recordNotification(event: string, payload: Record<string, unknown>): { ok: true; event: string } {
        this.logger.info(`Recruitment notification event: ${event}`, payload);
        return { ok: true, event };
    }

    async deleteVacancy(id: string): Promise<{ deleted: true; id: string }> {
        const deleted = await this.db.delete(recruitmentVacancies).where(eq(recruitmentVacancies.id, id)).returning({ id: recruitmentVacancies.id });
        if (deleted.length === 0) {
            throw new NotFoundException(`Vacancy ${id} not found`);
        }
        return { deleted: true, id };
    }

    async deleteCandidate(id: string): Promise<{ deleted: true; id: string }> {
        const deleted = await this.db.delete(recruitmentCandidates).where(eq(recruitmentCandidates.id, id)).returning({ id: recruitmentCandidates.id });
        if (deleted.length === 0) {
            throw new NotFoundException(`Candidate ${id} not found`);
        }
        return { deleted: true, id };
    }
}
