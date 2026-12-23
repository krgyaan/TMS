// Recruitment Module — Isolated Stubs for Cross-Module & External Integrations
// Rule 4 & Rule 7: Expose clearly named stub functions with TODOs; do not write into other modules or call external services.

import axiosInstance from "@/lib/axios";

export interface CandidateJoinedPayload {
    candidateId: string;
    candidateCode: string;
    candidateName: string;
    email: string;
    contactNo: string;
    employeeId: string;
    department: string;
    designation: string;
    reportingManager: string;
    joiningDate: string;
    offeredSalary: number | null;
}

/**
 * Triggered when a candidate is marked as Joined in Step 8.
 * Reuses the existing HRMS Onboarding module (`hrms_onboarding_requests`) via POST /hrms/recruitment/onboarding-handoff.
 */
export function onCandidateJoined(payload: CandidateJoinedPayload): void {
    void axiosInstance.post("/hrms/recruitment/onboarding-handoff", payload).catch(() => {
        // Non-blocking handoff; onboarding can also be initiated from HRMS Onboarding dashboard.
    });
}

export type RecruitmentNotificationEvent =
    | "VACANCY_ON_HOLD"
    | "TECHNICAL_INTERVIEW_COMPLETED"
    | "DIRECTOR_INTERVIEW_COMPLETED"
    | "OFFER_LETTER_RELEASED"
    | "CANDIDATE_JOINED"
    | "REFERRAL_PAYOUT_UPDATED";

/**
 * Dispatches recruitment lifecycle notifications to backend POST /hrms/recruitment/notify.
 */
export function notify(
    event: RecruitmentNotificationEvent,
    payload: Record<string, unknown>
): void {
    void axiosInstance.post("/hrms/recruitment/notify", { event, payload }).catch(() => {
        // Non-blocking notification dispatch.
    });
}

export interface ParsedResumeResult {
    status: "success" | "partial" | "failed";
    filename: string;
    storedFileName: string | null;
    fileUrl: string | null;
    extractionMethod: "native_pdf" | "docx" | "plain_text" | "ocr" | "none";
    ocrUsed: boolean;
    llmUsed: boolean;
    pageCount: number;
    rawText: string;
    candidateName: string;
    email: string;
    contactNo: string;
    currentLocation: string;
    employer: string;
    designation: string;
    experience: number;
    currentCtc: string;
    expectedCtc: string;
    noticePeriod: string;
    skills: string[];
    education: string;
    educationList: string[];
    summary: string;
    fieldConfidence: Record<string, "high" | "medium" | "low" | "missing">;
    missingFields: string[];
    warnings: string[];
    autoFilledFields: string[];
}

/**
 * Calls the backend POST /hrms/recruitment/resume/extract endpoint, which
 * persists the file and delegates parsing to volksAi (PyMuPDF/python-docx fast
 * path -> PaddleOCR/Tesseract fallback -> Claude LLM gateway structured JSON).
 */
export async function parseResume(file: File): Promise<ParsedResumeResult> {
    const formData = new FormData();
    formData.append("file", file);

    try {
        const res = await axiosInstance.post<Record<string, unknown>>(
            "/hrms/recruitment/resume/extract",
            formData,
            {
                headers: { "Content-Type": "multipart/form-data" },
                timeout: 90_000,
            }
        );

        const data = res.data || {};
        const fields = (data.fields as Record<string, unknown>) || {};
        const confidence =
            (data.fieldConfidence as Record<string, "high" | "medium" | "low" | "missing">) || {};
        const missingFields = Array.isArray(data.missingFields)
            ? data.missingFields.map(String)
            : [];
        const warnings = Array.isArray(data.warnings) ? data.warnings.map(String) : [];
        const skills = Array.isArray(fields.skills) ? fields.skills.map(String) : [];
        const educationList = Array.isArray(fields.education)
            ? fields.education.map(String)
            : [];

        const candidateName = String(fields.full_name ?? "").trim();
        const email = String(fields.email ?? "").trim();
        const contactNo = String(fields.phone ?? "").trim();
        const currentLocation = String(fields.current_location ?? "").trim();
        const employer = String(fields.current_company ?? "").trim();
        const designation = String(fields.current_role ?? "").trim();
        const experience =
            fields.total_experience_years !== null &&
            fields.total_experience_years !== undefined &&
            Number.isFinite(Number(fields.total_experience_years))
                ? Number(fields.total_experience_years)
                : 0;
        const currentCtc = String(fields.current_ctc ?? "").trim();
        const expectedCtc = String(fields.expected_ctc ?? "").trim();
        const noticePeriod = String(fields.notice_period ?? "").trim();
        const summary = String(fields.summary ?? "").trim();

        const autoFilledFields: string[] = [];
        if (candidateName) autoFilledFields.push("candidateName");
        if (email) autoFilledFields.push("email");
        if (contactNo) autoFilledFields.push("contactNo");
        if (currentLocation) autoFilledFields.push("currentLocation");
        if (employer) autoFilledFields.push("employer");
        if (designation) autoFilledFields.push("designation");
        if (experience > 0) autoFilledFields.push("experience");
        if (currentCtc) autoFilledFields.push("currentCtc");
        if (expectedCtc) autoFilledFields.push("expectedCtc");
        if (noticePeriod) autoFilledFields.push("noticePeriod");
        if (educationList.length > 0) autoFilledFields.push("education");
        if (skills.length > 0) autoFilledFields.push("skills");
        if (summary) autoFilledFields.push("summary");

        return {
            status: (data.status as ParsedResumeResult["status"]) || "partial",
            filename: String(data.filename ?? file.name),
            storedFileName: (data.storedFileName as string | null) ?? null,
            fileUrl: (data.fileUrl as string | null) ?? null,
            extractionMethod:
                (data.extractionMethod as ParsedResumeResult["extractionMethod"]) || "none",
            ocrUsed: Boolean(data.ocrUsed),
            llmUsed: Boolean(data.llmUsed),
            pageCount: Number(data.pageCount ?? 0),
            rawText: String(data.rawText ?? ""),
            candidateName,
            email,
            contactNo,
            currentLocation,
            employer,
            designation,
            experience,
            currentCtc,
            expectedCtc,
            noticePeriod,
            skills,
            education: educationList.join(" | "),
            educationList,
            summary,
            fieldConfidence: confidence,
            missingFields,
            warnings,
            autoFilledFields,
        };
    } catch (err) {
        const message =
            err instanceof Error ? err.message : "Resume extraction request failed.";
        return {
            status: "failed",
            filename: file.name,
            storedFileName: null,
            fileUrl: null,
            extractionMethod: "none",
            ocrUsed: false,
            llmUsed: false,
            pageCount: 0,
            rawText: "",
            candidateName: "",
            email: "",
            contactNo: "",
            currentLocation: "",
            employer: "",
            designation: "",
            experience: 0,
            currentCtc: "",
            expectedCtc: "",
            noticePeriod: "",
            skills: [],
            education: "",
            educationList: [],
            summary: "",
            fieldConfidence: {},
            missingFields: [
                "full_name",
                "email",
                "phone",
                "current_location",
                "total_experience_years",
                "current_company",
                "current_role",
                "current_ctc",
                "expected_ctc",
                "notice_period",
                "skills",
                "education",
                "summary",
            ],
            warnings: [`Could not reach resume parser (${message}). Enter fields manually.`],
            autoFilledFields: [],
        };
    }
}
