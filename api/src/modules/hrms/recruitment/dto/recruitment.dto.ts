import { z } from "zod";

const ActivityLogSchema = z.object({
    id: z.string().min(1),
    entityType: z.enum(["vacancy", "candidate"]),
    entityId: z.string().min(1),
    timestamp: z.string(),
    formattedDate: z.string(),
    initials: z.string(),
    authorName: z.string(),
    note: z.string(),
});

export const UpsertVacancySchema = z.object({
    id: z.string().min(1),
    vacancyCode: z.string().min(1),
    position: z.string().min(1, "Position title is required"),
    functionName: z.string().min(1, "Function is required"),
    location: z.string().nullable().optional(),
    startDate: z.string().min(1, "Start date is required"),
    totalVacancies: z.coerce.number().int().min(1),
    reportingTo: z.string().min(1, "Reporting manager is required"),
    salaryMin: z.coerce.number().nullable().optional(),
    salaryMax: z.coerce.number().nullable().optional(),
    salaryPeriod: z.string().default("Per Month"),
    status: z.string().default("Active"),
    jdStatus: z.string().default("Not Started"),
    jdFileName: z.string().nullable().optional(),
    assignedHr: z.string().nullable().optional(),
    initialRemarks: z.string().nullable().optional(),
    statusReason: z.string().nullable().optional(),
    statusEffectiveDate: z.string().nullable().optional(),
    overrideFilledReason: z.string().nullable().optional(),
    progress: z.record(z.string(), z.object({ status: z.string(), note: z.string() })).default({}),
    searchStrings: z.record(z.string(), z.string()).default({}),
    activityLog: z.array(ActivityLogSchema).default([]),
    isSample: z.boolean().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

export const UpsertCandidateSchema = z.object({
    id: z.string().min(1),
    candidateCode: z.string().min(1),
    vacancyId: z.string().nullable().optional(),
    appliedRole: z.string().min(1, "Applied role is required"),
    source: z.string().min(1, "Candidate source is required"),
    referrer: z.string().nullable().optional(),
    startDate: z.string().min(1),
    candidateName: z.string().min(1, "Candidate name is required"),
    employer: z.string().nullable().optional(),
    designation: z.string().nullable().optional(),
    contactNo: z.string().min(1, "Contact number is required"),
    email: z.string().default(""),
    annualSalary: z.coerce.number().nullable().optional(),
    experience: z.coerce.number().nullable().optional(),
    currentLocation: z.string().nullable().optional(),
    preferredLocation: z.string().nullable().optional(),
    education: z.string().nullable().optional(),
    companyTurnover: z.string().nullable().optional(),
    cvFileName: z.string().nullable().optional(),
    initialNote: z.string().nullable().optional(),
    currentStatus: z.string().min(1),
    stageBucket: z.string().min(1),
    nextAction: z.string().nullable().optional(),
    isClosed: z.boolean().default(false),
    assignedHr: z.string().nullable().optional(),
    assignedTl: z.string().nullable().optional(),
    screening: z.record(z.string(), z.unknown()).nullable().optional(),
    callLogs: z.array(z.record(z.string(), z.unknown())).default([]),
    interviews: z.array(z.record(z.string(), z.unknown())).default([]),
    offer: z.record(z.string(), z.unknown()).nullable().optional(),
    joining: z.record(z.string(), z.unknown()).nullable().optional(),
    closure: z.record(z.string(), z.unknown()).nullable().optional(),
    messagesSent: z.array(z.record(z.string(), z.unknown())).default([]),
    activityLog: z.array(ActivityLogSchema).default([]),
    isSample: z.boolean().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

export const UpsertReferralSchema = z.object({
    id: z.string().min(1),
    candidateId: z.string().min(1),
    candidateCode: z.string().min(1),
    candidateName: z.string().min(1),
    appliedRole: z.string().min(1),
    referrer: z.string().min(1),
    referralAmount: z.coerce.number().nullable().optional(),
    joiningDate: z.string().nullable().optional(),
    paymentDueDate: z.string().nullable().optional(),
    paymentStatus: z.string().default("Pending"),
    paymentDate: z.string().nullable().optional(),
    remarks: z.string().nullable().optional(),
    isSample: z.boolean().optional(),
    updatedAt: z.string().optional(),
});

export const SeedSnapshotSchema = z.object({
    vacancies: z.array(UpsertVacancySchema),
    candidates: z.array(UpsertCandidateSchema),
    referrals: z.array(UpsertReferralSchema),
    whatsappTemplates: z.array(
        z.object({
            id: z.string().min(1),
            title: z.string().min(1),
            targetStatus: z.string().min(1),
            body: z.string(),
            isSample: z.boolean().optional(),
        })
    ),
    customFunctions: z.array(z.string()).default([]),
    targetCompanies: z
        .array(
            z.object({
                id: z.string().min(1),
                companyName: z.string(),
                industry: z.string(),
                typicalRoles: z.string(),
                headquarters: z.string(),
                notes: z.string(),
            })
        )
        .default([]),
    searchLogs: z
        .array(
            z.object({
                id: z.string().min(1),
                loggedDate: z.string(),
                vacancyCode: z.string(),
                position: z.string(),
                portal: z.string(),
                booleanString: z.string(),
                profilesFound: z.coerce.number().default(0),
                loggedBy: z.string(),
            })
        )
        .default([]),
});

export const AddCustomFunctionSchema = z.object({
    functionName: z.string().trim().min(1, "Function name is required").max(100),
});

export const OnboardingHandoffSchema = z.object({
    candidateId: z.string().min(1),
    candidateCode: z.string().min(1),
    candidateName: z.string().trim().min(1, "Candidate name is required"),
    email: z.string().trim().email("Valid email is required"),
    contactNo: z.string().default(""),
    employeeId: z.string().optional(),
    department: z.string().optional(),
    designation: z.string().optional(),
    reportingManager: z.string().optional(),
    joiningDate: z.string().optional(),
    offeredSalary: z.coerce.number().nullable().optional(),
});

export const RecruitmentNotifySchema = z.object({
    event: z.string().min(1),
    payload: z.record(z.string(), z.unknown()).default({}),
});
