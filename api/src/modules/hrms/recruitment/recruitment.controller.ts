import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put } from "@nestjs/common";
import { ZodError, type ZodType } from "zod";
import {
    AddCustomFunctionSchema,
    OnboardingHandoffSchema,
    RecruitmentNotifySchema,
    SeedSnapshotSchema,
    UpsertCandidateSchema,
    UpsertReferralSchema,
    UpsertVacancySchema,
} from "./dto/recruitment.dto";
import { RecruitmentService } from "./recruitment.service";
import type { OnboardingHandoffPayload, RecruitmentCandidateDto, RecruitmentReferralDto, RecruitmentSnapshotDto, RecruitmentVacancyDto } from "./recruitment.types";

function parseWithSchema<T>(schema: ZodType<T>, body: unknown): T {
    try {
        return schema.parse(body);
    } catch (err) {
        if (err instanceof ZodError) {
            const detail = err.issues.map(i => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
            throw new BadRequestException(detail || "Invalid request payload");
        }
        throw err;
    }
}

@Controller("hrms/recruitment")
export class RecruitmentController {
    constructor(private readonly recruitmentService: RecruitmentService) {}

    @Get("snapshot")
    getSnapshot() {
        return this.recruitmentService.getSnapshot();
    }

    @Post("seed")
    seedSnapshot(@Body() body: unknown) {
        const parsed = parseWithSchema(SeedSnapshotSchema, body);
        return this.recruitmentService.seedSnapshot(parsed as unknown as RecruitmentSnapshotDto);
    }

    @Get("vacancies")
    listVacancies() {
        return this.recruitmentService.listVacancies();
    }

    @Post("vacancies")
    createVacancy(@Body() body: unknown) {
        const parsed = parseWithSchema(UpsertVacancySchema, body);
        return this.recruitmentService.upsertVacancy(parsed as unknown as RecruitmentVacancyDto);
    }

    @Put("vacancies/:id")
    updateVacancy(@Param("id") id: string, @Body() body: unknown) {
        const parsed = parseWithSchema(UpsertVacancySchema, { ...(body as Record<string, unknown>), id });
        return this.recruitmentService.upsertVacancy(parsed as unknown as RecruitmentVacancyDto);
    }

    @Delete("vacancies/:id")
    deleteVacancy(@Param("id") id: string) {
        return this.recruitmentService.deleteVacancy(id);
    }

    @Get("candidates")
    listCandidates() {
        return this.recruitmentService.listCandidates();
    }

    @Post("candidates")
    createCandidate(@Body() body: unknown) {
        const parsed = parseWithSchema(UpsertCandidateSchema, body);
        return this.recruitmentService.upsertCandidate(parsed as unknown as RecruitmentCandidateDto);
    }

    @Put("candidates/:id")
    updateCandidate(@Param("id") id: string, @Body() body: unknown) {
        const parsed = parseWithSchema(UpsertCandidateSchema, { ...(body as Record<string, unknown>), id });
        return this.recruitmentService.upsertCandidate(parsed as unknown as RecruitmentCandidateDto);
    }

    @Delete("candidates/:id")
    deleteCandidate(@Param("id") id: string) {
        return this.recruitmentService.deleteCandidate(id);
    }

    @Get("referrals")
    listReferrals() {
        return this.recruitmentService.listReferrals();
    }

    @Put("referrals/:id")
    upsertReferral(@Param("id") id: string, @Body() body: unknown) {
        const parsed = parseWithSchema(UpsertReferralSchema, { ...(body as Record<string, unknown>), id });
        return this.recruitmentService.upsertReferral(parsed as unknown as RecruitmentReferralDto);
    }

    @Get("whatsapp-templates")
    listWhatsappTemplates() {
        return this.recruitmentService.listWhatsappTemplates();
    }

    @Get("reference")
    getReference() {
        return this.recruitmentService.getReference();
    }

    @Patch("reference/functions")
    addCustomFunction(@Body() body: unknown) {
        const { functionName } = parseWithSchema(AddCustomFunctionSchema, body);
        return this.recruitmentService.addCustomFunction(functionName);
    }

    @Post("onboarding-handoff")
    handoffToOnboarding(@Body() body: unknown) {
        const parsed = parseWithSchema(OnboardingHandoffSchema, body);
        return this.recruitmentService.handoffToOnboarding(parsed as OnboardingHandoffPayload);
    }

    @Post("notify")
    notify(@Body() body: unknown) {
        const { event, payload } = parseWithSchema(RecruitmentNotifySchema, body);
        return this.recruitmentService.recordNotification(event, payload ?? {});
    }
}
