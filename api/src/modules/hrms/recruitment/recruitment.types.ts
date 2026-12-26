export interface RecruitmentActivityLog {
    id: string;
    entityType: "vacancy" | "candidate";
    entityId: string;
    timestamp: string;
    formattedDate: string;
    initials: string;
    authorName: string;
    note: string;
}

export interface RecruitmentVacancyDto {
    id: string;
    vacancyCode: string;
    position: string;
    functionName: string;
    location: string | null;
    startDate: string;
    totalVacancies: number;
    reportingTo: string;
    salaryMin: number | null;
    salaryMax: number | null;
    salaryPeriod: string;
    status: string;
    jdStatus: string;
    jdFileName: string | null;
    assignedHr: string | null;
    initialRemarks: string | null;
    statusReason?: string | null;
    statusEffectiveDate?: string | null;
    overrideFilledReason?: string | null;
    progress?: Record<string, { status: string; note: string }>;
    searchStrings?: Record<string, string>;
    activityLog: RecruitmentActivityLog[];
    isSample?: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface RecruitmentCandidateDto {
    id: string;
    candidateCode: string;
    vacancyId: string | null;
    appliedRole: string;
    source: string;
    referrer: string | null;
    startDate: string;
    candidateName: string;
    employer: string | null;
    designation: string | null;
    contactNo: string;
    email: string;
    annualSalary: number | null;
    experience: number | null;
    currentLocation: string | null;
    preferredLocation: string | null;
    education: string | null;
    companyTurnover: string | null;
    cvFileName: string | null;
    currentCtc?: string | null;
    expectedCtc?: string | null;
    noticePeriod?: string | null;
    skills?: string[];
    summary?: string | null;
    resumeRawText?: string | null;
    resumeFilePath?: string | null;
    resumeExtractionMeta?: ResumeExtractionMetaDto | null;
    initialNote?: string | null;
    currentStatus: string;
    stageBucket: string;
    nextAction?: string | null;
    isClosed: boolean;
    assignedHr: string | null;
    assignedTl: string | null;
    screening: Record<string, unknown> | null;
    callLogs: Array<Record<string, unknown>>;
    interviews: Array<Record<string, unknown>>;
    offer: Record<string, unknown> | null;
    joining: Record<string, unknown> | null;
    closure: Record<string, unknown> | null;
    messagesSent: Array<Record<string, unknown>>;
    activityLog: RecruitmentActivityLog[];
    isSample?: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface RecruitmentReferralDto {
    id: string;
    candidateId: string;
    candidateCode: string;
    candidateName: string;
    appliedRole: string;
    referrer: string;
    referralAmount: number | null;
    joiningDate: string | null;
    paymentDueDate: string | null;
    paymentStatus: string;
    paymentDate: string | null;
    remarks: string | null;
    isSample?: boolean;
    updatedAt?: string;
}

export interface RecruitmentWhatsappTemplateDto {
    id: string;
    title: string;
    targetStatus: string;
    body: string;
    isSample?: boolean;
}

export interface RecruitmentTargetCompanyDto {
    id: string;
    companyName: string;
    industry: string;
    typicalRoles: string;
    headquarters: string;
    notes: string;
}

export interface RecruitmentSearchLogDto {
    id: string;
    loggedDate: string;
    vacancyCode: string;
    position: string;
    portal: string;
    booleanString: string;
    profilesFound: number;
    loggedBy: string;
}

export interface RecruitmentSnapshotDto {
    vacancies: RecruitmentVacancyDto[];
    candidates: RecruitmentCandidateDto[];
    referrals: RecruitmentReferralDto[];
    whatsappTemplates: RecruitmentWhatsappTemplateDto[];
    customFunctions: string[];
    targetCompanies: RecruitmentTargetCompanyDto[];
    searchLogs: RecruitmentSearchLogDto[];
}

export interface ResumeExtractionMetaDto {
    status: "success" | "partial" | "failed";
    extractionMethod: "native_pdf" | "docx" | "plain_text" | "ocr" | "none";
    ocrUsed: boolean;
    llmUsed: boolean;
    pageCount?: number;
    fieldConfidence: Record<string, "high" | "medium" | "low" | "missing">;
    missingFields: string[];
    warnings: string[];
}

export interface ResumeExtractResultDto {
    status: "success" | "partial" | "failed";
    filename: string;
    storedFileName: string | null;
    fileUrl: string | null;
    extractionMethod: "native_pdf" | "docx" | "plain_text" | "ocr" | "none";
    ocrUsed: boolean;
    llmUsed: boolean;
    pageCount: number;
    rawText: string;
    fields: {
        full_name: string | null;
        email: string | null;
        phone: string | null;
        current_location: string | null;
        total_experience_years: number | null;
        current_company: string | null;
        current_role: string | null;
        current_ctc: string | null;
        expected_ctc: string | null;
        notice_period: string | null;
        skills: string[];
        education: string[];
        summary: string | null;
    };
    fieldConfidence: Record<string, "high" | "medium" | "low" | "missing">;
    missingFields: string[];
    warnings: string[];
}

export interface OnboardingHandoffPayload {
    candidateId: string;
    candidateCode: string;
    candidateName: string;
    email: string;
    contactNo: string;
    employeeId?: string;
    department?: string;
    designation?: string;
    reportingManager?: string;
    joiningDate?: string;
    offeredSalary?: number | null;
}
