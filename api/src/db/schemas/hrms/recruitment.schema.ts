import { pgTable, varchar, integer, numeric, boolean, text, jsonb, timestamp, index } from "drizzle-orm/pg-core";

export const recruitmentVacancies = pgTable(
    "hrms_recruitment_vacancies",
    {
        id: varchar("id", { length: 64 }).primaryKey(),
        vacancyCode: varchar("vacancy_code", { length: 32 }).notNull().unique(),
        position: varchar("position", { length: 255 }).notNull(),
        functionName: varchar("function_name", { length: 100 }).notNull(),
        location: varchar("location", { length: 255 }),
        startDate: varchar("start_date", { length: 32 }).notNull(),
        totalVacancies: integer("total_vacancies").notNull().default(1),
        reportingTo: varchar("reporting_to", { length: 255 }).notNull(),
        salaryMin: numeric("salary_min", { precision: 14, scale: 2 }),
        salaryMax: numeric("salary_max", { precision: 14, scale: 2 }),
        salaryPeriod: varchar("salary_period", { length: 32 }).notNull().default("Per Month"),
        status: varchar("status", { length: 32 }).notNull().default("Active"),
        jdStatus: varchar("jd_status", { length: 32 }).notNull().default("Not Started"),
        jdFileName: varchar("jd_file_name", { length: 255 }),
        assignedHr: varchar("assigned_hr", { length: 255 }),
        initialRemarks: text("initial_remarks"),
        statusReason: text("status_reason"),
        statusEffectiveDate: varchar("status_effective_date", { length: 32 }),
        overrideFilledReason: text("override_filled_reason"),
        progress: jsonb("progress").notNull(),
        searchStrings: jsonb("search_strings").notNull(),
        activityLog: jsonb("activity_log").notNull().default([]),
        isSample: boolean("is_sample").notNull().default(false),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [index("idx_hrms_recruitment_vacancies_status").on(table.status), index("idx_hrms_recruitment_vacancies_function").on(table.functionName)]
);

export const recruitmentCandidates = pgTable(
    "hrms_recruitment_candidates",
    {
        id: varchar("id", { length: 64 }).primaryKey(),
        candidateCode: varchar("candidate_code", { length: 32 }).notNull().unique(),
        vacancyId: varchar("vacancy_id", { length: 64 }).references(() => recruitmentVacancies.id, {
            onDelete: "set null",
        }),
        appliedRole: varchar("applied_role", { length: 255 }).notNull(),
        source: varchar("source", { length: 64 }).notNull(),
        referrer: varchar("referrer", { length: 255 }),
        startDate: varchar("start_date", { length: 32 }).notNull(),
        candidateName: varchar("candidate_name", { length: 255 }).notNull(),
        employer: varchar("employer", { length: 255 }),
        designation: varchar("designation", { length: 255 }),
        contactNo: varchar("contact_no", { length: 64 }).notNull(),
        email: varchar("email", { length: 255 }).notNull(),
        annualSalary: numeric("annual_salary", { precision: 14, scale: 2 }),
        experience: numeric("experience", { precision: 6, scale: 2 }),
        currentLocation: varchar("current_location", { length: 255 }),
        preferredLocation: varchar("preferred_location", { length: 255 }),
        education: varchar("education", { length: 255 }),
        companyTurnover: varchar("company_turnover", { length: 128 }),
        cvFileName: varchar("cv_file_name", { length: 255 }),
        currentCtc: varchar("current_ctc", { length: 64 }),
        expectedCtc: varchar("expected_ctc", { length: 64 }),
        noticePeriod: varchar("notice_period", { length: 64 }),
        skills: jsonb("skills").notNull().default([]),
        summary: text("summary"),
        resumeRawText: text("resume_raw_text"),
        resumeFilePath: varchar("resume_file_path", { length: 512 }),
        resumeExtractionMeta: jsonb("resume_extraction_meta"),
        initialNote: text("initial_note"),
        currentStatus: varchar("current_status", { length: 128 }).notNull(),
        stageBucket: varchar("stage_bucket", { length: 64 }).notNull(),
        nextAction: varchar("next_action", { length: 255 }),
        isClosed: boolean("is_closed").notNull().default(false),
        assignedHr: varchar("assigned_hr", { length: 255 }),
        assignedTl: varchar("assigned_tl", { length: 255 }),
        screening: jsonb("screening"),
        callLogs: jsonb("call_logs").notNull().default([]),
        interviews: jsonb("interviews").notNull().default([]),
        offer: jsonb("offer"),
        joining: jsonb("joining"),
        closure: jsonb("closure"),
        messagesSent: jsonb("messages_sent").notNull().default([]),
        activityLog: jsonb("activity_log").notNull().default([]),
        isSample: boolean("is_sample").notNull().default(false),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [
        index("idx_hrms_recruitment_candidates_vacancy").on(table.vacancyId),
        index("idx_hrms_recruitment_candidates_email").on(table.email),
        index("idx_hrms_recruitment_candidates_stage").on(table.stageBucket),
    ]
);

export const recruitmentReferrals = pgTable(
    "hrms_recruitment_referrals",
    {
        id: varchar("id", { length: 64 }).primaryKey(),
        candidateId: varchar("candidate_id", { length: 64 })
            .notNull()
            .references(() => recruitmentCandidates.id, { onDelete: "cascade" }),
        candidateCode: varchar("candidate_code", { length: 32 }).notNull(),
        candidateName: varchar("candidate_name", { length: 255 }).notNull(),
        appliedRole: varchar("applied_role", { length: 255 }).notNull(),
        referrer: varchar("referrer", { length: 255 }).notNull(),
        referralAmount: numeric("referral_amount", { precision: 14, scale: 2 }),
        joiningDate: varchar("joining_date", { length: 32 }),
        paymentDueDate: varchar("payment_due_date", { length: 32 }),
        paymentStatus: varchar("payment_status", { length: 32 }).notNull().default("Pending"),
        paymentDate: varchar("payment_date", { length: 32 }),
        remarks: text("remarks"),
        isSample: boolean("is_sample").notNull().default(false),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    table => [index("idx_hrms_recruitment_referrals_candidate").on(table.candidateId)]
);

export const recruitmentWhatsappTemplates = pgTable("hrms_recruitment_whatsapp_templates", {
    id: varchar("id", { length: 64 }).primaryKey(),
    title: varchar("title", { length: 255 }).notNull(),
    targetStatus: varchar("target_status", { length: 128 }).notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const recruitmentReference = pgTable("hrms_recruitment_reference", {
    key: varchar("key", { length: 64 }).primaryKey(),
    data: jsonb("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type RecruitmentVacancyRow = typeof recruitmentVacancies.$inferSelect;
export type RecruitmentCandidateRow = typeof recruitmentCandidates.$inferSelect;
export type RecruitmentReferralRow = typeof recruitmentReferrals.$inferSelect;
export type RecruitmentWhatsappTemplateRow = typeof recruitmentWhatsappTemplates.$inferSelect;
export type RecruitmentReferenceRow = typeof recruitmentReference.$inferSelect;
