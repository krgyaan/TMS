import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import axiosInstance from "@/lib/axios";
import { useCurrentUser } from "@/hooks/api/useAuth";
import { useUsers } from "@/hooks/api/useUsers";
import {
    recruitmentRepository,
    SAMPLE_EMPLOYEES,
    type RecruitmentStoreSnapshot,
} from "./repository";
import type {
    Candidate,
    ChangeVacancyStatusPayload,
    CreateCandidateProfilePayload,
    CreateVacancyPayload,
    Referral,
    SaveCallLogPayload,
    SaveClosurePayload,
    SaveInterviewPayload,
    SaveJoiningPayload,
    SaveOfferPayload,
    SaveReferralPayload,
    SaveScreeningPayload,
    UpdateVacancyPayload,
    Vacancy,
    WhatsAppTemplate,
} from "./types";

export const RECRUITMENT_QUERY_KEY = ["hrms", "recruitment"] as const;

const SAMPLE_EMPLOYEE_NAMES = SAMPLE_EMPLOYEES.map(e => e.name);
const SAMPLE_HR_NAMES = SAMPLE_EMPLOYEES.filter(e => e.role === "HR").map(e => e.name);
const SAMPLE_DIRECTOR_NAMES = SAMPLE_EMPLOYEES.filter(e => e.role === "Director").map(
    e => e.name
);

function getErrorMessage(err: unknown, fallback: string): string {
    if (err && typeof err === "object") {
        const responseMsg = (err as { response?: { data?: { message?: string | string[] } } })
            .response?.data?.message;
        if (Array.isArray(responseMsg) && responseMsg.length > 0) {
            return responseMsg.join(", ");
        }
        if (typeof responseMsg === "string" && responseMsg.trim()) {
            return responseMsg.trim();
        }
    }
    if (err instanceof Error && err.message && !err.message.startsWith("Request failed with")) {
        return err.message;
    }
    return fallback;
}

export function useRecruitmentSnapshot() {
    return useQuery({
        queryKey: [...RECRUITMENT_QUERY_KEY, "snapshot"],
        queryFn: () => recruitmentRepository.getSnapshot(),
        staleTime: 30_000,
    });
}

export function useRecruitmentCandidateDetail(id: string | undefined) {
    const qc = useQueryClient();
    return useQuery({
        queryKey: [...RECRUITMENT_QUERY_KEY, "candidate", id],
        enabled: Boolean(id),
        staleTime: 15_000,
        placeholderData: () => {
            if (!id) return undefined;
            const snap = qc.getQueryData<RecruitmentStoreSnapshot>([
                ...RECRUITMENT_QUERY_KEY,
                "snapshot",
            ]);
            const candidate = snap?.candidates.find(c => c.id === id);
            if (!candidate) return undefined;
            return {
                candidate,
                vacancy: snap?.vacancies.find(v => v.id === candidate.vacancyId) ?? null,
                referral: snap?.referrals.find(r => r.candidateId === candidate.id) ?? null,
                whatsappTemplates: snap?.whatsappTemplates ?? [],
            };
        },
        queryFn: async () => {
            const res = await axiosInstance.get<{
                candidate: Candidate;
                vacancy: Vacancy | null;
                referral: Referral | null;
                whatsappTemplates: WhatsAppTemplate[];
            }>(`/hrms/recruitment/candidates/${encodeURIComponent(id!)}`);
            return res.data;
        },
    });
}

export function useRecruitmentVacancyDetail(id: string | undefined) {
    const qc = useQueryClient();
    return useQuery({
        queryKey: [...RECRUITMENT_QUERY_KEY, "vacancy", id],
        enabled: Boolean(id),
        staleTime: 15_000,
        placeholderData: () => {
            if (!id) return undefined;
            const snap = qc.getQueryData<RecruitmentStoreSnapshot>([
                ...RECRUITMENT_QUERY_KEY,
                "snapshot",
            ]);
            const vacancy = snap?.vacancies.find(v => v.id === id);
            if (!vacancy) return undefined;
            return {
                vacancy,
                candidates: snap?.candidates.filter(c => c.vacancyId === vacancy.id) ?? [],
            };
        },
        queryFn: async () => {
            const res = await axiosInstance.get<{
                vacancy: Vacancy;
                candidates: Candidate[];
            }>(`/hrms/recruitment/vacancies/${encodeURIComponent(id!)}`);
            return res.data;
        },
    });
}

/**
 * Read-only reuse of Employee list (Section 3 Step 0 & Section 9),
 * merged with sample fallback records in a single O(n) pass using native Sets.
 */
export function useRecruitmentMasterOptions() {
    const { data: liveUsers = [] } = useUsers();

    return useMemo(() => {
        const names = new Set<string>(SAMPLE_EMPLOYEE_NAMES);
        const hrs = new Set<string>(SAMPLE_HR_NAMES);
        const dirs = new Set<string>(SAMPLE_DIRECTOR_NAMES);

        for (const u of liveUsers) {
            const rawName = u.name?.trim();
            if (!rawName || rawName === "-") continue;

            names.add(rawName);

            const team = (u.team?.name || "").toLowerCase();
            if (team.includes("hr")) {
                hrs.add(rawName);
            }

            const role = (u.role?.name || "").toLowerCase();
            if (role.includes("director") || role === "super user") {
                dirs.add(rawName);
            }
        }

        return {
            employeeOptions: Array.from(names),
            hrOptions: Array.from(hrs),
            directorOptions: Array.from(dirs),
        };
    }, [liveUsers]);
}

export function useRecruitmentMutations() {
    const qc = useQueryClient();
    const { data: currentUser } = useCurrentUser();
    const authorName =
        currentUser?.name && currentUser.name !== "-"
            ? currentUser.name
            : "Mamta (MK - HR)";

    const invalidate = useCallback(
        () => qc.invalidateQueries({ queryKey: RECRUITMENT_QUERY_KEY }),
        [qc]
    );

    const createVacancy = useMutation({
        mutationFn: (payload: CreateVacancyPayload) =>
            recruitmentRepository.createVacancy(payload, authorName),
        onSuccess: v => {
            toast.success(`Vacancy ${v.vacancyCode} (${v.position}) created`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to create vacancy")),
    });

    const updateVacancy = useMutation({
        mutationFn: ({ id, data }: { id: string; data: UpdateVacancyPayload }) =>
            recruitmentRepository.updateVacancy(id, data, authorName),
        onSuccess: v => {
            toast.success(`Vacancy ${v.vacancyCode} updated`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update vacancy")),
    });

    const changeVacancyStatus = useMutation({
        mutationFn: (payload: ChangeVacancyStatusPayload) =>
            recruitmentRepository.changeVacancyStatus(payload, authorName),
        onSuccess: v => {
            toast.success(`Vacancy ${v.vacancyCode} status changed to ${v.status}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to change vacancy status")),
    });

    const assignVacancyHr = useMutation({
        mutationFn: ({ vacancyId, assignedHr }: { vacancyId: string; assignedHr: string }) =>
            recruitmentRepository.assignVacancyHr(vacancyId, assignedHr, authorName),
        onSuccess: v => {
            toast.success(`Assigned HR updated for ${v.vacancyCode}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to assign HR")),
    });

    const addVacancyNote = useMutation({
        mutationFn: ({ vacancyId, note }: { vacancyId: string; note: string }) =>
            recruitmentRepository.addVacancyNote(vacancyId, note, authorName),
        onSuccess: () => {
            toast.success("Activity log note added");
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to add note")),
    });

    const deleteVacancy = useMutation({
        mutationFn: (id: string) => recruitmentRepository.deleteVacancy(id),
        onSuccess: () => {
            toast.success("Vacancy deleted");
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete vacancy")),
    });

    const deleteCandidate = useMutation({
        mutationFn: (id: string) => recruitmentRepository.deleteCandidate(id),
        onSuccess: () => {
            toast.success("Candidate deleted");
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete candidate")),
    });

    const addCustomFunction = useMutation({
        mutationFn: (functionName: string) =>
            recruitmentRepository.addCustomFunction(functionName),
        onSuccess: () => {
            toast.success("Function added to list");
            invalidate();
        },
    });

    const createCandidate = useMutation({
        mutationFn: (payload: CreateCandidateProfilePayload) =>
            recruitmentRepository.createCandidate(payload, authorName),
        onSuccess: c => {
            toast.success(`Candidate ${c.candidateCode} (${c.candidateName}) enrolled`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to add candidate")),
    });

    const updateCandidateProfile = useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: string;
            data: Partial<CreateCandidateProfilePayload>;
        }) => recruitmentRepository.updateCandidateProfile(id, data, authorName),
        onSuccess: c => {
            toast.success(`Candidate ${c.candidateCode} updated`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update candidate")),
    });

    const saveScreening = useMutation({
        mutationFn: (payload: SaveScreeningPayload) =>
            recruitmentRepository.saveScreening(payload, authorName),
        onSuccess: c => {
            toast.success(
                `Step 2 Screening saved for ${c.candidateCode} (${c.currentStatus})`
            );
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to save screening")),
    });

    const saveCallLog = useMutation({
        mutationFn: (payload: SaveCallLogPayload) =>
            recruitmentRepository.saveCallLog(payload, authorName),
        onSuccess: c => {
            toast.success(`Step 3 Call outcome saved (${c.currentStatus})`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to save call log")),
    });

    const rescheduleCallBack = useMutation({
        mutationFn: ({
            candidateId,
            callbackDate,
            callbackTime,
            reason,
        }: {
            candidateId: string;
            callbackDate: string;
            callbackTime: string;
            reason: string;
        }) =>
            recruitmentRepository.rescheduleCallBack(
                candidateId,
                callbackDate,
                callbackTime,
                reason,
                authorName
            ),
        onSuccess: c => {
            toast.success(`Callback rescheduled for ${c.candidateCode}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to reschedule call")),
    });

    const saveInterview = useMutation({
        mutationFn: (payload: SaveInterviewPayload) =>
            recruitmentRepository.saveInterview(payload, authorName),
        onSuccess: c => {
            toast.success(`Interview updated for ${c.candidateCode}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to save interview")),
    });

    const saveOffer = useMutation({
        mutationFn: (payload: SaveOfferPayload) =>
            recruitmentRepository.saveOffer(payload, authorName),
        onSuccess: c => {
            toast.success(`Offer letter saved for ${c.candidateCode}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to save offer")),
    });

    const saveJoining = useMutation({
        mutationFn: (payload: SaveJoiningPayload) =>
            recruitmentRepository.saveJoining(payload, authorName),
        onSuccess: c => {
            toast.success(`Joining & onboarding updated for ${c.candidateCode}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to save joining details")),
    });

    const saveClosure = useMutation({
        mutationFn: (payload: SaveClosurePayload) =>
            recruitmentRepository.saveClosure(payload, authorName),
        onSuccess: c => {
            toast.success(`Recruitment closed for ${c.candidateCode}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to close recruitment")),
    });

    const reopenCandidate = useMutation({
        mutationFn: ({ candidateId, reason }: { candidateId: string; reason: string }) =>
            recruitmentRepository.reopenCandidate(candidateId, reason, authorName),
        onSuccess: c => {
            toast.success(`Candidate ${c.candidateCode} reopened`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to reopen candidate")),
    });

    const logWhatsAppMessage = useMutation({
        mutationFn: ({
            candidateId,
            templateTitle,
            recipient,
            body,
        }: {
            candidateId: string;
            templateTitle: string;
            recipient: string;
            body: string;
        }) =>
            recruitmentRepository.logWhatsAppMessage(
                candidateId,
                templateTitle,
                recipient,
                body,
                authorName
            ),
        onSuccess: () => {
            toast.success("WhatsApp message logged");
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to log WhatsApp message")),
    });

    const addCandidateNote = useMutation({
        mutationFn: ({ candidateId, note }: { candidateId: string; note: string }) =>
            recruitmentRepository.addCandidateNote(candidateId, note, authorName),
        onSuccess: () => {
            toast.success("Activity log note added");
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to add note")),
    });

    const updateReferral = useMutation({
        mutationFn: (payload: SaveReferralPayload) =>
            recruitmentRepository.updateReferral(payload, authorName),
        onSuccess: r => {
            toast.success(`Referral payout updated for ${r.candidateCode}`);
            invalidate();
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update referral")),
    });

    const patchCandidate = useMutation({
        mutationFn: async ({ id, patch }: { id: string; patch: Partial<Candidate> }) => {
            const res = await axiosInstance.patch<Candidate>(
                `/hrms/recruitment/candidates/${id}`,
                patch
            );
            return res.data;
        },
        onMutate: async ({ id, patch }) => {
            const snapshotKey = [...RECRUITMENT_QUERY_KEY, "snapshot"];
            await qc.cancelQueries({ queryKey: snapshotKey });
            const prev = qc.getQueryData<RecruitmentStoreSnapshot>(snapshotKey);
            if (prev) {
                qc.setQueryData<RecruitmentStoreSnapshot>(snapshotKey, {
                    ...prev,
                    candidates: prev.candidates.map(c =>
                        c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c
                    ),
                });
            }
            return { prev };
        },
        onError: (e, _vars, ctx) => {
            if (ctx?.prev) {
                qc.setQueryData([...RECRUITMENT_QUERY_KEY, "snapshot"], ctx.prev);
            }
            toast.error(getErrorMessage(e, "Failed to save change"));
        },
        onSuccess: saved => {
            const snapshotKey = [...RECRUITMENT_QUERY_KEY, "snapshot"];
            const prev = qc.getQueryData<RecruitmentStoreSnapshot>(snapshotKey);
            if (prev) {
                qc.setQueryData<RecruitmentStoreSnapshot>(snapshotKey, {
                    ...prev,
                    candidates: prev.candidates.map(c => (c.id === saved.id ? saved : c)),
                });
            }
        },
    });

    const patchVacancy = useMutation({
        mutationFn: async ({ id, patch }: { id: string; patch: Partial<Vacancy> }) => {
            const res = await axiosInstance.patch<Vacancy>(
                `/hrms/recruitment/vacancies/${id}`,
                patch
            );
            return res.data;
        },
        onMutate: async ({ id, patch }) => {
            const snapshotKey = [...RECRUITMENT_QUERY_KEY, "snapshot"];
            await qc.cancelQueries({ queryKey: snapshotKey });
            const prev = qc.getQueryData<RecruitmentStoreSnapshot>(snapshotKey);
            if (prev) {
                qc.setQueryData<RecruitmentStoreSnapshot>(snapshotKey, {
                    ...prev,
                    vacancies: prev.vacancies.map(v =>
                        v.id === id ? { ...v, ...patch, updatedAt: new Date().toISOString() } : v
                    ),
                });
            }
            return { prev };
        },
        onError: (e, _vars, ctx) => {
            if (ctx?.prev) {
                qc.setQueryData([...RECRUITMENT_QUERY_KEY, "snapshot"], ctx.prev);
            }
            toast.error(getErrorMessage(e, "Failed to save requisition change"));
        },
        onSuccess: saved => {
            const snapshotKey = [...RECRUITMENT_QUERY_KEY, "snapshot"];
            const prev = qc.getQueryData<RecruitmentStoreSnapshot>(snapshotKey);
            if (prev) {
                qc.setQueryData<RecruitmentStoreSnapshot>(snapshotKey, {
                    ...prev,
                    vacancies: prev.vacancies.map(v => (v.id === saved.id ? saved : v)),
                });
            }
        },
    });

    const createCandidateDirect = useMutation({
        mutationFn: async (candidate: Candidate) => {
            const res = await axiosInstance.post<Candidate>(
                "/hrms/recruitment/candidates",
                candidate
            );
            return res.data;
        },
        onSuccess: saved => {
            const snapshotKey = [...RECRUITMENT_QUERY_KEY, "snapshot"];
            const prev = qc.getQueryData<RecruitmentStoreSnapshot>(snapshotKey);
            if (prev) {
                qc.setQueryData<RecruitmentStoreSnapshot>(snapshotKey, {
                    ...prev,
                    candidates: [saved, ...prev.candidates.filter(c => c.id !== saved.id)],
                });
            } else {
                invalidate();
            }
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to add candidate")),
    });

    const resetSampleData = useMutation({
        mutationFn: () => recruitmentRepository.resetToSampleData(),
        onSuccess: () => {
            toast.success("Sample seed data restored");
            invalidate();
        },
    });

    return {
        authorName,
        createVacancy,
        updateVacancy,
        changeVacancyStatus,
        assignVacancyHr,
        addVacancyNote,
        deleteVacancy,
        deleteCandidate,
        addCustomFunction,
        createCandidate,
        updateCandidateProfile,
        saveScreening,
        saveCallLog,
        rescheduleCallBack,
        saveInterview,
        saveOffer,
        saveJoining,
        saveClosure,
        reopenCandidate,
        logWhatsAppMessage,
        addCandidateNote,
        updateReferral,
        patchCandidate,
        patchVacancy,
        createCandidateDirect,
        resetSampleData,
    };
}
