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
    candidateName: string;
    email: string;
    contactNo: string;
    employer: string;
    designation: string;
    experience: number;
    education: string;
    autoFilledFields: string[];
}

/**
 * Local CV parser behind parseResume(file) interface (Section 6 Step 1).
 * Reads text/filename heuristics locally without calling any external service.
 * TODO: Swap with backend OCR/ML resume parser endpoint if provided later.
 */
export async function parseResume(file: File): Promise<ParsedResumeResult> {
    const rawBase = file.name
        .replace(/\.(pdf|docx?|txt)$/i, "")
        .replace(/[_-]+/g, " ")
        .replace(/\b(cv|resume|profile|updated|final|\d{4})\b/gi, "")
        .trim();

    let textContent = "";
    try {
        if (file.size < 2 * 1024 * 1024) {
            textContent = await file.text();
        }
    } catch {
        textContent = "";
    }

    const emailMatch = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.exec(textContent);
    const phoneMatch = /(?:\+?91[-\s]?)?[6-9]\d{9}/.exec(textContent);
    const expMatch = /(\d{1,2}(?:\.\d)?)\+?\s*(?:years?|yrs?)/i.exec(textContent);

    const inferredName =
        rawBase.length >= 3
            ? rawBase
                  .split(/\s+/)
                  .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
                  .join(" ")
            : "";

    const email = emailMatch ? emailMatch[0] : "";
    const contactNo = phoneMatch ? phoneMatch[0].replace(/\s+/g, "") : "";
    const experience = expMatch ? Number(expMatch[1]) : 0;

    const autoFilledFields: string[] = [];
    if (inferredName) autoFilledFields.push("candidateName");
    if (email) autoFilledFields.push("email");
    if (contactNo) autoFilledFields.push("contactNo");
    if (experience > 0) autoFilledFields.push("experience");

    return {
        candidateName: inferredName,
        email,
        contactNo,
        employer: "",
        designation: "",
        experience,
        education: "",
        autoFilledFields,
    };
}
