import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type Resolver } from "react-hook-form";
import {
    AlertTriangle,
    FileText,
    MessageSquare,
    Plus,
    ShieldAlert,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QuickFilter } from "@/components/ui/quick-filter";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { DateInput } from "@/components/form/DateInput";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { NumberInput } from "@/components/form/NumberInput";
import {
    Combobox,
    SelectField,
    type SelectOption,
} from "@/components/form/SelectField";
import {
    CLOSURE_FINAL_STATUSES,
    DEFAULT_DOCUMENT_CHECKLIST,
    DIRECTOR_DECISIONS,
    HR_RECOMMENDATIONS,
    INTERVIEW_MODES,
    INTERVIEW_STATUSES,
    JOINING_STATUSES,
    OFFER_RESPONSES,
    REFERRAL_PAYMENT_STATUSES,
    TECHNICAL_RECOMMENDATIONS,
} from "../constants";
import type {
    Candidate,
    ClosureFinalStatus,
    DirectorDecision,
    DocumentChecklistItem,
    HrRecommendation,
    InterviewMode,
    InterviewRound,
    InterviewStatus,
    JoiningOutcomeStatus,
    OfferResponseStatus,
    RecruitmentRole,
    Referral,
    ReferralPaymentStatus,
    TechnicalRecommendation,
    Vacancy,
    WhatsAppTemplate,
} from "../types";
import type { useRecruitmentMutations } from "../useRecruitment";
import {
    buildEntityByIdMap,
    buildWaMeUrl,
    calculateReferralPaymentDueDate,
    checkStepGateStatus,
    formatDdMmYyyy,
    interpolateWhatsAppTemplate,
    todayIsoDate,
} from "../utils";
import { RatingInput } from "./RatingInput";
import { SideDrawerForm } from "./SideDrawerForm";
import { StatusPill } from "./StatusPill";

export type CandidateStageDrawerState =
    | { type: "closed" }
    | { type: "step-4-hr"; candidate: Candidate }
    | { type: "step-5-technical"; candidate: Candidate }
    | { type: "step-6-director"; candidate: Candidate }
    | { type: "step-7-offer"; candidate: Candidate }
    | {
          type: "step-8-joining";
          candidate: Candidate;
          focusDocumentsOnly?: boolean;
      }
    | {
          type: "step-9-referral";
          referral: Referral;
          candidate?: Candidate | null;
      }
    | { type: "step-10-closure"; candidate: Candidate }
    | {
          type: "reschedule-call";
          candidate: Candidate;
      }
    | {
          type: "send-whatsapp";
          candidate: Candidate;
          defaultTemplateTitle?: string;
      };

interface CandidateStageDrawersProps {
    drawer: CandidateStageDrawerState;
    onClose: () => void;
    activeRole: RecruitmentRole;
    vacancies: Vacancy[];
    employeeOptions: string[];
    hrOptions: string[];
    directorOptions: string[];
    whatsappTemplates: WhatsAppTemplate[];
    mutations: ReturnType<typeof useRecruitmentMutations>;
    onOpenNextStage?: (next: CandidateStageDrawerState) => void;
}

const InterviewFormSchema = z.object({
    interviewDate: z.string().min(1, { message: "Interview Date is required" }),
    interviewTime: z.string().min(1, { message: "Interview Time is required" }),
    mode: z.string().optional(),
    interviewer: z.string().min(1, { message: "Interviewer is required" }),
    status: z.string().min(1, { message: "Status is required" }),
    rescheduleReason: z.string().optional(),
    overallRating: z.number().min(1).max(5).nullable().optional(),
    technicalRating: z.number().min(1).max(5).nullable().optional(),
    communicationRating: z.number().min(1).max(5).nullable().optional(),
    domainKnowledgeRating: z.number().min(1).max(5).nullable().optional(),
    decisionOrRecommendation: z.string().optional(),
    remarks: z.string().optional(),
    overrideGateReason: z.string().optional(),
});

type InterviewFormValues = z.infer<typeof InterviewFormSchema>;

const OfferFormSchema = z.object({
    offeredPosition: z.string().min(1, { message: "Offered Position is required" }),
    offeredSalary: z.number().nullable().optional(),
    joiningDate: z.string().min(1, { message: "Joining Date is required" }),
    offerExpiryDate: z.string().min(1, { message: "Offer Expiry Date is required" }),
    hrRemarks: z.string().optional(),
    offerLetterMode: z.enum(["Generated PDF", "Uploaded File"]),
    candidateResponse: z.enum(["Accepted", "Rejected", "Pending"]),
    overrideGateReason: z.string().optional(),
});

type OfferFormValues = z.infer<typeof OfferFormSchema>;

const JoiningFormSchema = z.object({
    joiningDate: z.string().min(1, { message: "Joining Date is required" }),
    employeeId: z.string().min(1, { message: "Employee ID is required" }),
    joiningStatus: z.enum(["Joined", "Did Not Join", "Deferred Joining"]),
    remarks: z.string().optional(),
    overrideGateReason: z.string().optional(),
});

type JoiningFormValues = z.infer<typeof JoiningFormSchema>;

const ReferralFormSchema = z.object({
    referralAmount: z.number().nullable().optional(),
    paymentDueDate: z.string().optional(),
    paymentStatus: z.enum(["Pending", "Approved", "Paid"]),
    paymentDate: z.string().optional(),
    remarks: z.string().optional(),
});

type ReferralFormValues = z.infer<typeof ReferralFormSchema>;

const ClosureFormSchema = z.object({
    finalStatus: z.enum([
        "Joined",
        "Rejected",
        "Offer Declined",
        "Position Closed",
        "Did Not Join",
    ]),
    closingRemarks: z.string().min(1, { message: "Closing Remarks are required" }),
});

type ClosureFormValues = z.infer<typeof ClosureFormSchema>;

const RescheduleCallSchema = z.object({
    callbackDate: z.string().min(1, { message: "Callback Date is required" }),
    callbackTime: z.string().min(1, { message: "Callback Time is required" }),
    reason: z.string().min(1, { message: "Reason is required" }),
});

type RescheduleCallValues = z.infer<typeof RescheduleCallSchema>;

export function CandidateStageDrawers({
    drawer,
    onClose,
    activeRole,
    vacancies,
    employeeOptions,
    hrOptions,
    directorOptions,
    whatsappTemplates,
    mutations,
    onOpenNextStage,
}: CandidateStageDrawersProps) {
    const [formError, setFormError] = useState<string | null>(null);
    const [offerFileName, setOfferFileName] = useState<string | null>(null);
    const [checklist, setChecklist] = useState<DocumentChecklistItem[]>(
        DEFAULT_DOCUMENT_CHECKLIST
    );
    const [newDocLabel, setNewDocLabel] = useState("");
    const [selectedTemplateId, setSelectedTemplateId] = useState("");
    const [whatsAppBody, setWhatsAppBody] = useState("");

    const interviewForm = useForm<InterviewFormValues>({
        resolver: zodResolver(InterviewFormSchema) as unknown as Resolver<InterviewFormValues>,
        defaultValues: {
            interviewDate: todayIsoDate(),
            interviewTime: "11:00",
            mode: "Offline",
            interviewer: "",
            status: "Scheduled",
            rescheduleReason: "",
            overallRating: 4,
            technicalRating: 4,
            communicationRating: 4,
            domainKnowledgeRating: 4,
            decisionOrRecommendation: "",
            remarks: "",
            overrideGateReason: "",
        },
    });

    const offerForm = useForm<OfferFormValues>({
        resolver: zodResolver(OfferFormSchema) as unknown as Resolver<OfferFormValues>,
        defaultValues: {
            offeredPosition: "",
            offeredSalary: null,
            joiningDate: todayIsoDate(),
            offerExpiryDate: todayIsoDate(),
            hrRemarks: "",
            offerLetterMode: "Generated PDF",
            candidateResponse: "Pending",
            overrideGateReason: "",
        },
    });

    const joiningForm = useForm<JoiningFormValues>({
        resolver: zodResolver(JoiningFormSchema) as unknown as Resolver<JoiningFormValues>,
        defaultValues: {
            joiningDate: todayIsoDate(),
            employeeId: "EMP-110",
            joiningStatus: "Joined",
            remarks: "",
            overrideGateReason: "",
        },
    });

    const referralForm = useForm<ReferralFormValues>({
        resolver: zodResolver(ReferralFormSchema) as unknown as Resolver<ReferralFormValues>,
        defaultValues: {
            referralAmount: null,
            paymentDueDate: "",
            paymentStatus: "Pending",
            paymentDate: "",
            remarks: "",
        },
    });

    const closureForm = useForm<ClosureFormValues>({
        resolver: zodResolver(ClosureFormSchema) as unknown as Resolver<ClosureFormValues>,
        defaultValues: {
            finalStatus: "Rejected",
            closingRemarks: "",
        },
    });

    const rescheduleCallForm = useForm<RescheduleCallValues>({
        resolver: zodResolver(RescheduleCallSchema) as unknown as Resolver<RescheduleCallValues>,
        defaultValues: {
            callbackDate: todayIsoDate(),
            callbackTime: "15:00",
            reason: "",
        },
    });

    const activeCandidate =
        "candidate" in drawer && drawer.candidate ? drawer.candidate : null;

    const vacanciesById = useMemo(
        () => buildEntityByIdMap(vacancies),
        [vacancies]
    );

    const { templatesById, templatesByTitle, templatesByTargetStatus } = useMemo(() => {
        const byId = new Map<string, WhatsAppTemplate>();
        const byTitle = new Map<string, WhatsAppTemplate>();
        const byStatus = new Map<string, WhatsAppTemplate>();
        for (const tpl of whatsappTemplates) {
            byId.set(tpl.id, tpl);
            if (!byTitle.has(tpl.title)) byTitle.set(tpl.title, tpl);
            if (!byStatus.has(tpl.targetStatus)) byStatus.set(tpl.targetStatus, tpl);
        }
        return {
            templatesById: byId,
            templatesByTitle: byTitle,
            templatesByTargetStatus: byStatus,
        };
    }, [whatsappTemplates]);

    const candidateVacancy = useMemo(
        () =>
            activeCandidate
                ? vacanciesById.get(activeCandidate.vacancyId) ?? null
                : null,
        [activeCandidate, vacanciesById]
    );

    const activeRound: InterviewRound | null =
        drawer.type === "step-4-hr"
            ? "HR"
            : drawer.type === "step-5-technical"
              ? "Technical"
              : drawer.type === "step-6-director"
                ? "Director"
                : null;

    // Gate check for Steps 4..8 (Section 6 & Section 8)
    const gateInfo = useMemo(() => {
        if (!activeCandidate) return { allowed: true, reasonIfGated: "" };
        if (drawer.type === "step-4-hr")
            return checkStepGateStatus(activeCandidate, 4);
        if (drawer.type === "step-5-technical")
            return checkStepGateStatus(activeCandidate, 5);
        if (drawer.type === "step-6-director")
            return checkStepGateStatus(activeCandidate, 6);
        if (drawer.type === "step-7-offer")
            return checkStepGateStatus(activeCandidate, 7);
        if (drawer.type === "step-8-joining")
            return checkStepGateStatus(activeCandidate, 8);
        return { allowed: true, reasonIfGated: "" };
    }, [drawer.type, activeCandidate]);

    useEffect(() => {
        setFormError(null);

        if (
            (drawer.type === "step-4-hr" ||
                drawer.type === "step-5-technical" ||
                drawer.type === "step-6-director") &&
            activeRound
        ) {
            const c = drawer.candidate;
            const vac = vacanciesById.get(c.vacancyId);
            const existing = c.interviews.find(i => i.round === activeRound);

            const defaultInterviewer =
                existing?.interviewer ||
                (activeRound === "HR"
                    ? c.assignedHr || hrOptions[0] || "Mamta (MK - HR)"
                    : activeRound === "Technical"
                      ? vac?.reportingTo ||
                        employeeOptions[0] ||
                        "Rajesh Menon (TL - HVAC)"
                      : directorOptions[0] || "Arvind Pairan (Director)");

            const existingDecision =
                activeRound === "HR"
                    ? existing?.hrRecommendation || ""
                    : activeRound === "Technical"
                      ? existing?.technicalRecommendation || ""
                      : existing?.directorDecision || "";

            interviewForm.reset({
                interviewDate: existing?.interviewDate || todayIsoDate(),
                interviewTime: existing?.interviewTime || "11:00",
                mode: existing?.mode || "Offline",
                interviewer: defaultInterviewer,
                status: existing?.status || "Scheduled",
                rescheduleReason: existing?.rescheduleReason || "",
                overallRating: existing?.overallRating ?? 4,
                technicalRating: existing?.technicalRating ?? 4,
                communicationRating: existing?.communicationRating ?? 4,
                domainKnowledgeRating: existing?.domainKnowledgeRating ?? 4,
                decisionOrRecommendation: existingDecision,
                remarks: existing?.remarks || "",
                overrideGateReason: "",
            });
        } else if (drawer.type === "step-7-offer") {
            const c = drawer.candidate;
            setOfferFileName(
                c.offer?.offerLetterFileName ||
                    `Offer_Letter_${c.candidateCode}_${c.candidateName.replace(/\s+/g, "_")}.pdf`
            );
            offerForm.reset({
                offeredPosition: c.offer?.offeredPosition || c.appliedRole,
                offeredSalary: c.offer?.offeredSalary ?? null,
                joiningDate: c.offer?.joiningDate || todayIsoDate(),
                offerExpiryDate: c.offer?.offerExpiryDate || todayIsoDate(),
                hrRemarks: c.offer?.hrRemarks || "",
                offerLetterMode: c.offer?.offerLetterMode || "Generated PDF",
                candidateResponse: c.offer?.candidateResponse || "Pending",
                overrideGateReason: "",
            });
        } else if (drawer.type === "step-8-joining") {
            const c = drawer.candidate;
            setChecklist(
                c.joining?.documentsSubmitted?.length
                    ? structuredClone(c.joining.documentsSubmitted)
                    : structuredClone(DEFAULT_DOCUMENT_CHECKLIST)
            );
            setNewDocLabel("");
            joiningForm.reset({
                joiningDate:
                    c.joining?.joiningDate ||
                    c.offer?.joiningDate ||
                    todayIsoDate(),
                employeeId:
                    c.joining?.employeeId ||
                    `EMP-${String(100 + Number(c.candidateCode.replace(/\D/g, "") || 10)).padStart(3, "0")}`,
                joiningStatus: c.joining?.joiningStatus || "Joined",
                remarks: c.joining?.remarks || "",
                overrideGateReason: "",
            });
        } else if (drawer.type === "step-9-referral") {
            const ref = drawer.referral;
            const cand = drawer.candidate;
            const autoDueDate =
                ref.paymentDueDate ||
                calculateReferralPaymentDueDate(
                    cand?.joining?.joiningDate || ref.joiningDate,
                    cand?.currentStatus === "Joined" ? "Joined" : null,
                    "Employee Referral"
                ) ||
                "";
            referralForm.reset({
                referralAmount: ref.referralAmount,
                paymentDueDate: autoDueDate,
                paymentStatus: ref.paymentStatus,
                paymentDate: ref.paymentDate || "",
                remarks: ref.remarks || "",
            });
        } else if (drawer.type === "step-10-closure") {
            const c = drawer.candidate;
            closureForm.reset({
                finalStatus: c.closure?.finalStatus || "Rejected",
                closingRemarks: c.closure?.closingRemarks || "",
            });
        } else if (drawer.type === "reschedule-call") {
            const c = drawer.candidate;
            const latestCall = c.callLogs[c.callLogs.length - 1];
            rescheduleCallForm.reset({
                callbackDate: latestCall?.callbackDate || todayIsoDate(),
                callbackTime: latestCall?.callbackTime || "15:00",
                reason: "",
            });
        } else if (drawer.type === "send-whatsapp") {
            const c = drawer.candidate;
            const matching =
                (drawer.defaultTemplateTitle
                    ? templatesByTitle.get(drawer.defaultTemplateTitle)
                    : undefined) ||
                templatesByTargetStatus.get(c.currentStatus) ||
                whatsappTemplates[0];
            const tplId = matching?.id || "";
            setSelectedTemplateId(tplId);
            const latestInt = c.interviews[c.interviews.length - 1];
            const intSlot = latestInt
                ? `${formatDdMmYyyy(latestInt.interviewDate)} at ${latestInt.interviewTime}`
                : "the scheduled slot";
            setWhatsAppBody(
                interpolateWhatsAppTemplate(matching?.body || "", {
                    candidateName: c.candidateName,
                    role: c.appliedRole,
                    interviewTime: intSlot,
                })
            );
        }
    }, [
        drawer,
        activeRound,
        vacanciesById,
        templatesByTitle,
        templatesByTargetStatus,
        hrOptions,
        employeeOptions,
        directorOptions,
        whatsappTemplates,
        interviewForm,
        offerForm,
        joiningForm,
        referralForm,
        closureForm,
        rescheduleCallForm,
    ]);

    // SelectOption lists
    const modeOptions = useMemo<SelectOption[]>(
        () => INTERVIEW_MODES.map(m => ({ id: m, name: m })),
        []
    );
    const interviewStatusOptions = useMemo<SelectOption[]>(
        () => INTERVIEW_STATUSES.map(s => ({ id: s, name: s })),
        []
    );
    const hrInterviewerOptions = useMemo<SelectOption[]>(
        () => hrOptions.map(h => ({ id: h, name: h })),
        [hrOptions]
    );
    const tlInterviewerOptions = useMemo<SelectOption[]>(
        () => employeeOptions.map(e => ({ id: e, name: e })),
        [employeeOptions]
    );
    const directorSelectOptions = useMemo<SelectOption[]>(
        () => directorOptions.map(d => ({ id: d, name: d })),
        [directorOptions]
    );
    const hrRecOptions = useMemo<SelectOption[]>(
        () => HR_RECOMMENDATIONS.map(r => ({ id: r, name: r })),
        []
    );
    const techRecOptions = useMemo<SelectOption[]>(
        () => TECHNICAL_RECOMMENDATIONS.map(r => ({ id: r, name: r })),
        []
    );
    const dirDecisionOptions = useMemo<SelectOption[]>(
        () => DIRECTOR_DECISIONS.map(d => ({ id: d, name: d })),
        []
    );
    const offerResponseOptions = useMemo<SelectOption[]>(
        () => OFFER_RESPONSES.map(r => ({ id: r, name: r })),
        []
    );
    const joiningStatusOptions = useMemo<SelectOption[]>(
        () => JOINING_STATUSES.map(s => ({ id: s, name: s })),
        []
    );
    const referralPaymentStatusOptions = useMemo<SelectOption[]>(
        () => REFERRAL_PAYMENT_STATUSES.map(s => ({ id: s, name: s })),
        []
    );
    const closureStatusOptions = useMemo<SelectOption[]>(
        () => CLOSURE_FINAL_STATUSES.map(s => ({ id: s, name: s })),
        []
    );
    const templateSelectOptions = useMemo<SelectOption[]>(
        () =>
            whatsappTemplates.map(t => ({
                id: t.id,
                name: t.title,
                description: t.targetStatus,
            })),
        [whatsappTemplates]
    );

    const watchedInterviewStatus = interviewForm.watch("status");
    const watchedOverallRating = interviewForm.watch("overallRating");
    const watchedTechRating = interviewForm.watch("technicalRating");
    const watchedCommRating = interviewForm.watch("communicationRating");
    const watchedDomainRating = interviewForm.watch("domainKnowledgeRating");
    const watchedOfferMode = offerForm.watch("offerLetterMode");
    const watchedReferralStatus = referralForm.watch("paymentStatus");

    const handleSaveInterview = async (
        values: InterviewFormValues,
        sendReminderAfterSave = false
    ) => {
        if (!activeCandidate || !activeRound) return;
        setFormError(null);

        if (!gateInfo.allowed) {
            if (activeRole !== "HR") {
                setFormError(
                    "This stage is gated by the previous round. Only HR can override with a mandatory reason."
                );
                return;
            }
            if (!values.overrideGateReason?.trim()) {
                setFormError(
                    "This step is gated. Please enter an HR Override Reason to proceed."
                );
                return;
            }
        }

        if (
            values.status === "Rescheduled" &&
            !values.rescheduleReason?.trim()
        ) {
            setFormError(
                "A reason is mandatory when rescheduling an interview."
            );
            return;
        }

        try {
            const updated = await mutations.saveInterview.mutateAsync({
                candidateId: activeCandidate.id,
                round: activeRound,
                interviewDate: values.interviewDate,
                interviewTime: values.interviewTime,
                mode: (values.mode as InterviewMode) || "Offline",
                interviewer: values.interviewer,
                status: values.status as InterviewStatus,
                rescheduleReason:
                    values.status === "Rescheduled"
                        ? values.rescheduleReason?.trim() || null
                        : null,
                overallRating:
                    activeRound === "HR" || activeRound === "Director"
                        ? values.overallRating ?? null
                        : null,
                technicalRating:
                    activeRound === "Technical"
                        ? values.technicalRating ?? null
                        : null,
                communicationRating:
                    activeRound === "Technical"
                        ? values.communicationRating ?? null
                        : null,
                domainKnowledgeRating:
                    activeRound === "Technical"
                        ? values.domainKnowledgeRating ?? null
                        : null,
                hrRecommendation:
                    activeRound === "HR" && values.decisionOrRecommendation
                        ? (values.decisionOrRecommendation as HrRecommendation)
                        : null,
                technicalRecommendation:
                    activeRound === "Technical" && values.decisionOrRecommendation
                        ? (values.decisionOrRecommendation as TechnicalRecommendation)
                        : null,
                directorDecision:
                    activeRound === "Director" && values.decisionOrRecommendation
                        ? (values.decisionOrRecommendation as DirectorDecision)
                        : null,
                remarks: values.remarks?.trim() || "",
                overrideGateReason: values.overrideGateReason?.trim() || null,
            });

            if (sendReminderAfterSave) {
                const intSlot = `${formatDdMmYyyy(values.interviewDate)} at ${values.interviewTime}`;
                const targetStatusKey =
                    activeRound === "HR"
                        ? "Interested"
                        : activeRound === "Technical"
                          ? "Shortlisted"
                          : "Selected for Director Interview";
                const tpl =
                    templatesByTargetStatus.get(targetStatusKey) ||
                    whatsappTemplates[2];
                const body = interpolateWhatsAppTemplate(
                    tpl?.body ||
                        "Dear {{candidateName}}, your interview for {{role}} is scheduled on {{interviewTime}}.",
                    {
                        candidateName: updated.candidateName,
                        role: updated.appliedRole,
                        interviewTime: intSlot,
                    }
                );
                await mutations.logWhatsAppMessage.mutateAsync({
                    candidateId: updated.id,
                    templateTitle: tpl?.title || `${activeRound} Interview Reminder`,
                    recipient: updated.contactNo,
                    body,
                });
                window.open(
                    buildWaMeUrl(updated.contactNo, body),
                    "_blank",
                    "noopener,noreferrer"
                );
            }

            onClose();

            // If Director selected the candidate, optionally open Step 7 Offer Letter
            if (
                activeRound === "Director" &&
                values.decisionOrRecommendation === "Selected" &&
                onOpenNextStage
            ) {
                onOpenNextStage({ type: "step-7-offer", candidate: updated });
            }
        } catch (err) {
            setFormError(
                err instanceof Error ? err.message : "Failed to save interview"
            );
        }
    };

    const handleSaveOffer = async (
        values: OfferFormValues,
        sendWhatsAppOnSave = false
    ) => {
        if (!activeCandidate) return;
        setFormError(null);

        if (!gateInfo.allowed && !values.overrideGateReason?.trim()) {
            setFormError(
                "Step 7 (Offer Letter) is gated. Please enter an HR Override Reason to proceed."
            );
            return;
        }

        try {
            const updated = await mutations.saveOffer.mutateAsync({
                candidateId: activeCandidate.id,
                offeredPosition: values.offeredPosition,
                offeredSalary:
                    values.offeredSalary !== null &&
                    values.offeredSalary !== undefined
                        ? Number(values.offeredSalary)
                        : null,
                joiningDate: values.joiningDate,
                offerExpiryDate: values.offerExpiryDate,
                hrRemarks: values.hrRemarks?.trim() || "",
                offerLetterMode: values.offerLetterMode,
                offerLetterFileName: offerFileName,
                candidateResponse: values.candidateResponse as OfferResponseStatus,
                overrideGateReason: values.overrideGateReason?.trim() || null,
            });

            if (sendWhatsAppOnSave) {
                const tpl = templatesByTargetStatus.get("Offer Released");
                const amountDisplay =
                    values.offeredSalary !== null &&
                    values.offeredSalary !== undefined
                        ? `₹${Number(values.offeredSalary).toLocaleString("en-IN")}`
                        : "[AMOUNT]";
                const body = interpolateWhatsAppTemplate(
                    tpl?.body ||
                        "Dear {{candidateName}}, congratulations! Your Offer Letter for {{role}} at {{company}} ({{amount}}) has been released.",
                    {
                        candidateName: updated.candidateName,
                        role: updated.appliedRole,
                        amount: amountDisplay,
                    }
                );
                await mutations.logWhatsAppMessage.mutateAsync({
                    candidateId: updated.id,
                    templateTitle: tpl?.title || "Offer Letter Released",
                    recipient: updated.contactNo,
                    body,
                });
                window.open(
                    buildWaMeUrl(updated.contactNo, body),
                    "_blank",
                    "noopener,noreferrer"
                );
            }

            onClose();
        } catch (err) {
            setFormError(
                err instanceof Error ? err.message : "Failed to save offer letter"
            );
        }
    };

    const handleSaveJoining = async (values: JoiningFormValues) => {
        if (!activeCandidate) return;
        setFormError(null);

        if (!gateInfo.allowed && !values.overrideGateReason?.trim()) {
            setFormError(
                "Step 8 (Joining & Onboarding) is gated. Please enter an HR Override Reason to proceed."
            );
            return;
        }

        try {
            await mutations.saveJoining.mutateAsync({
                candidateId: activeCandidate.id,
                joiningDate: values.joiningDate,
                employeeId: values.employeeId.trim(),
                joiningStatus: values.joiningStatus as JoiningOutcomeStatus,
                documentsSubmitted: checklist,
                remarks: values.remarks?.trim() || "",
                overrideGateReason: values.overrideGateReason?.trim() || null,
            });
            onClose();
        } catch (err) {
            setFormError(
                err instanceof Error
                    ? err.message
                    : "Failed to save joining & onboarding"
            );
        }
    };

    const handleSaveReferral = async (values: ReferralFormValues) => {
        if (drawer.type !== "step-9-referral") return;
        setFormError(null);

        try {
            await mutations.updateReferral.mutateAsync({
                referralId: drawer.referral.id,
                referralAmount:
                    values.referralAmount !== null &&
                    values.referralAmount !== undefined
                        ? Number(values.referralAmount)
                        : null,
                paymentDueDate: values.paymentDueDate || null,
                paymentStatus: values.paymentStatus as ReferralPaymentStatus,
                paymentDate: values.paymentDate || null,
                remarks: values.remarks?.trim() || "",
            });
            onClose();
        } catch (err) {
            setFormError(
                err instanceof Error
                    ? err.message
                    : "Failed to update referral payout"
            );
        }
    };

    const handleSaveClosure = async (values: ClosureFormValues) => {
        if (drawer.type !== "step-10-closure") return;
        setFormError(null);

        try {
            await mutations.saveClosure.mutateAsync({
                candidateId: drawer.candidate.id,
                finalStatus: values.finalStatus as ClosureFinalStatus,
                closingRemarks: values.closingRemarks.trim(),
            });
            onClose();
        } catch (err) {
            setFormError(
                err instanceof Error ? err.message : "Failed to close candidate"
            );
        }
    };

    const handleSaveRescheduleCall = async (values: RescheduleCallValues) => {
        if (drawer.type !== "reschedule-call") return;
        await mutations.rescheduleCallBack.mutateAsync({
            candidateId: drawer.candidate.id,
            callbackDate: values.callbackDate,
            callbackTime: values.callbackTime,
            reason: values.reason.trim(),
        });
        onClose();
    };

    const handleSendWhatsAppSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (drawer.type !== "send-whatsapp") return;
        const tpl = templatesById.get(selectedTemplateId);
        await mutations.logWhatsAppMessage.mutateAsync({
            candidateId: drawer.candidate.id,
            templateTitle: tpl?.title || "Custom WhatsApp Message",
            recipient: drawer.candidate.contactNo,
            body: whatsAppBody.trim(),
        });
        window.open(
            buildWaMeUrl(drawer.candidate.contactNo, whatsAppBody.trim()),
            "_blank",
            "noopener,noreferrer"
        );
        onClose();
    };

    return (
        <>
            {/* ================================================================= */}
            {/* STEPS 4, 5, 6: INTERVIEW DRAWER (HR / Technical / Director)       */}
            {/* ================================================================= */}
            <SideDrawerForm
                open={
                    drawer.type === "step-4-hr" ||
                    drawer.type === "step-5-technical" ||
                    drawer.type === "step-6-director"
                }
                onOpenChange={open => !open && onClose()}
                title={
                    drawer.type === "step-4-hr"
                        ? `Step 4: HR Interview — ${drawer.candidate.candidateCode}`
                        : drawer.type === "step-5-technical"
                          ? `Step 5: Team Leader / Technical Interview — ${drawer.candidate.candidateCode}`
                          : drawer.type === "step-6-director"
                            ? `Step 6: Director Interview — ${drawer.candidate.candidateCode}`
                            : "Interview Feedback"
                }
                description={
                    activeCandidate
                        ? `${activeCandidate.candidateName} · Applied for ${activeCandidate.appliedRole}`
                        : ""
                }
                size="lg"
                footer={
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <div className="flex items-center gap-2">
                            {activeRole === "HR" && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    disabled={mutations.saveInterview.isPending}
                                    onClick={interviewForm.handleSubmit(v =>
                                        handleSaveInterview(v, true)
                                    )}
                                >
                                    <MessageSquare className="mr-1.5 h-4 w-4" />
                                    Save &amp; WhatsApp Reminder
                                </Button>
                            )}
                            <Button
                                type="submit"
                                form="rec-interview-stage-form"
                                disabled={mutations.saveInterview.isPending}
                            >
                                Save {activeRound} Interview
                            </Button>
                        </div>
                    </div>
                }
            >
                {activeCandidate && activeRound && (
                    <Form {...interviewForm}>
                        <form
                            id="rec-interview-stage-form"
                            onSubmit={interviewForm.handleSubmit(v =>
                                handleSaveInterview(v, false)
                            )}
                            className="space-y-4"
                        >
                            {formError && (
                                <Alert variant="destructive">
                                    <AlertDescription>{formError}</AlertDescription>
                                </Alert>
                            )}

                            {/* Step Gate Warning & Mandatory HR Override Reason (Section 6 & 8) */}
                            {!gateInfo.allowed && (
                                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2">
                                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                                        <ShieldAlert className="h-4 w-4 shrink-0" />
                                        <span>Stage Gated — HR Override Required</span>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {gateInfo.reasonIfGated}
                                    </p>
                                    {activeRole === "HR" && (
                                        <FieldWrapper<
                                            InterviewFormValues,
                                            "overrideGateReason"
                                        >
                                            control={interviewForm.control}
                                            name="overrideGateReason"
                                            label="HR Override Reason (Mandatory) *"
                                        >
                                            {field => (
                                                <Input
                                                    placeholder="Reason for overriding stage gate..."
                                                    value={field.value ?? ""}
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        </FieldWrapper>
                                    )}
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                <FieldWrapper<InterviewFormValues, "interviewDate">
                                    control={interviewForm.control}
                                    name="interviewDate"
                                    label="Interview Date *"
                                >
                                    {field => (
                                        <DateInput
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>

                                <FieldWrapper<InterviewFormValues, "interviewTime">
                                    control={interviewForm.control}
                                    name="interviewTime"
                                    label="Interview Time *"
                                >
                                    {field => <Input type="time" {...field} />}
                                </FieldWrapper>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                {activeRound === "HR" ? (
                                    <SelectField<InterviewFormValues, "mode">
                                        control={interviewForm.control}
                                        name="mode"
                                        label="Interview Mode *"
                                        options={modeOptions}
                                        placeholder="Select Mode"
                                        valueType="string"
                                    />
                                ) : (
                                    <SelectField<InterviewFormValues, "mode">
                                        control={interviewForm.control}
                                        name="mode"
                                        label="Interview Mode"
                                        options={modeOptions}
                                        placeholder="Select Mode"
                                        valueType="string"
                                    />
                                )}

                                <SelectField<InterviewFormValues, "interviewer">
                                    control={interviewForm.control}
                                    name="interviewer"
                                    label={
                                        activeRound === "Director"
                                            ? "Director *"
                                            : activeRound === "Technical"
                                              ? "Interviewer (Defaults to Vacancy Reporting To) *"
                                              : "Interviewer *"
                                    }
                                    options={
                                        activeRound === "Director"
                                            ? directorSelectOptions
                                            : activeRound === "Technical"
                                              ? tlInterviewerOptions
                                              : hrInterviewerOptions
                                    }
                                    placeholder="Select Interviewer"
                                    valueType="string"
                                />
                            </div>

                            <SelectField<InterviewFormValues, "status">
                                control={interviewForm.control}
                                name="status"
                                label="Interview Status *"
                                options={interviewStatusOptions}
                                placeholder="Select Status"
                                valueType="string"
                            />

                            {watchedInterviewStatus === "Rescheduled" && (
                                <FieldWrapper<
                                    InterviewFormValues,
                                    "rescheduleReason"
                                >
                                    control={interviewForm.control}
                                    name="rescheduleReason"
                                    label="Reschedule Reason (Mandatory) *"
                                >
                                    {field => (
                                        <Input
                                            placeholder="Reason for rescheduling the interview..."
                                            value={field.value ?? ""}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>
                            )}

                            <Separator />

                            {/* Round-Specific Ratings */}
                            {activeRound === "Technical" ? (
                                <div className="space-y-3">
                                    <RatingInput
                                        label="Technical Rating (1–5)"
                                        required
                                        value={watchedTechRating ?? 4}
                                        onChange={v =>
                                            interviewForm.setValue(
                                                "technicalRating",
                                                v
                                            )
                                        }
                                    />
                                    <RatingInput
                                        label="Communication Rating (1–5)"
                                        required
                                        value={watchedCommRating ?? 4}
                                        onChange={v =>
                                            interviewForm.setValue(
                                                "communicationRating",
                                                v
                                            )
                                        }
                                    />
                                    <RatingInput
                                        label="Domain Knowledge (1–5)"
                                        required
                                        value={watchedDomainRating ?? 4}
                                        onChange={v =>
                                            interviewForm.setValue(
                                                "domainKnowledgeRating",
                                                v
                                            )
                                        }
                                    />
                                </div>
                            ) : (
                                <RatingInput
                                    label="Overall Rating (1–5)"
                                    required
                                    value={watchedOverallRating ?? 4}
                                    onChange={v =>
                                        interviewForm.setValue("overallRating", v)
                                    }
                                />
                            )}

                            <SelectField<
                                InterviewFormValues,
                                "decisionOrRecommendation"
                            >
                                control={interviewForm.control}
                                name="decisionOrRecommendation"
                                label={
                                    activeRound === "Director"
                                        ? "Final Decision (Selected / Hold / Rejected) *"
                                        : "Recommendation *"
                                }
                                options={
                                    activeRound === "HR"
                                        ? hrRecOptions
                                        : activeRound === "Technical"
                                          ? techRecOptions
                                          : dirDecisionOptions
                                }
                                placeholder={
                                    activeRound === "Director"
                                        ? "Select Final Decision"
                                        : "Select Recommendation"
                                }
                                valueType="string"
                            />

                            <FieldWrapper<InterviewFormValues, "remarks">
                                control={interviewForm.control}
                                name="remarks"
                                label="Remarks"
                            >
                                {field => (
                                    <Textarea
                                        rows={3}
                                        placeholder={`Enter ${activeRound} interview evaluation remarks...`}
                                        value={field.value ?? ""}
                                        onChange={field.onChange}
                                    />
                                )}
                            </FieldWrapper>
                        </form>
                    </Form>
                )}
            </SideDrawerForm>

            {/* ================================================================= */}
            {/* STEP 7: OFFER LETTER DRAWER                                       */}
            {/* ================================================================= */}
            <SideDrawerForm
                open={drawer.type === "step-7-offer"}
                onOpenChange={open => !open && onClose()}
                title={
                    drawer.type === "step-7-offer"
                        ? `Step 7: Offer Letter — ${drawer.candidate.candidateCode}`
                        : "Step 7: Offer Letter"
                }
                description="Prepare offer compensation, joining date, PDF generation/upload, and release offer via WhatsApp & Email."
                size="lg"
                footer={
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="secondary"
                                disabled={mutations.saveOffer.isPending}
                                onClick={offerForm.handleSubmit(v =>
                                    handleSaveOffer(v, true)
                                )}
                            >
                                <MessageSquare className="mr-1.5 h-4 w-4" />
                                Release Offer &amp; Send WhatsApp
                            </Button>
                            <Button
                                type="submit"
                                form="rec-offer-stage-form"
                                disabled={mutations.saveOffer.isPending}
                            >
                                Save Offer Letter
                            </Button>
                        </div>
                    </div>
                }
            >
                {drawer.type === "step-7-offer" && (
                    <Form {...offerForm}>
                        <form
                            id="rec-offer-stage-form"
                            onSubmit={offerForm.handleSubmit(v =>
                                handleSaveOffer(v, false)
                            )}
                            className="space-y-4"
                        >
                            {formError && (
                                <Alert variant="destructive">
                                    <AlertDescription>{formError}</AlertDescription>
                                </Alert>
                            )}

                            {!gateInfo.allowed && (
                                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2">
                                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                                        <ShieldAlert className="h-4 w-4 shrink-0" />
                                        <span>Stage Gated — HR Override Required</span>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {gateInfo.reasonIfGated}
                                    </p>
                                    <FieldWrapper<
                                        OfferFormValues,
                                        "overrideGateReason"
                                    >
                                        control={offerForm.control}
                                        name="overrideGateReason"
                                        label="HR Override Reason (Mandatory) *"
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Reason for releasing offer before Director decision..."
                                                value={field.value ?? ""}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                <FieldWrapper<OfferFormValues, "offeredPosition">
                                    control={offerForm.control}
                                    name="offeredPosition"
                                    label="Offered Position (Auto)"
                                >
                                    {field => <Input {...field} readOnly />}
                                </FieldWrapper>

                                <FieldWrapper<OfferFormValues, "offeredSalary">
                                    control={offerForm.control}
                                    name="offeredSalary"
                                    label="Offered Salary (₹)"
                                >
                                    {field => (
                                        <NumberInput
                                            step={1000}
                                            placeholder="[AMOUNT]"
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                <FieldWrapper<OfferFormValues, "joiningDate">
                                    control={offerForm.control}
                                    name="joiningDate"
                                    label="Joining Date *"
                                >
                                    {field => (
                                        <DateInput
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>

                                <FieldWrapper<OfferFormValues, "offerExpiryDate">
                                    control={offerForm.control}
                                    name="offerExpiryDate"
                                    label="Offer Expiry Date *"
                                >
                                    {field => (
                                        <DateInput
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>
                            </div>

                            <div className="rounded-md border bg-muted/20 p-3 space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <Label className="text-xs font-semibold">
                                        Offer Letter (Generate PDF or Upload File)
                                    </Label>
                                    <QuickFilter
                                        options={[
                                            {
                                                value: "Generated PDF",
                                                label: "Generate PDF",
                                            },
                                            {
                                                value: "Uploaded File",
                                                label: "Upload File",
                                            },
                                        ]}
                                        value={watchedOfferMode}
                                        onChange={v =>
                                            offerForm.setValue(
                                                "offerLetterMode",
                                                v as
                                                    | "Generated PDF"
                                                    | "Uploaded File"
                                            )
                                        }
                                    />
                                </div>

                                {watchedOfferMode === "Generated PDF" ? (
                                    <div className="flex items-center justify-between rounded border bg-background px-3 py-2 text-xs">
                                        <span className="flex items-center gap-1.5 font-mono text-primary">
                                            <FileText className="h-4 w-4" />
                                            {offerFileName}
                                        </span>
                                        <Badge variant="secondary">Auto-Generated</Badge>
                                    </div>
                                ) : (
                                    <Input
                                        type="file"
                                        accept=".pdf,.doc,.docx"
                                        onChange={e => {
                                            const f = e.target.files?.[0];
                                            if (f) setOfferFileName(f.name);
                                        }}
                                    />
                                )}
                            </div>

                            <SelectField<OfferFormValues, "candidateResponse">
                                control={offerForm.control}
                                name="candidateResponse"
                                label="Candidate Response *"
                                options={offerResponseOptions}
                                placeholder="Select Response"
                                valueType="string"
                            />

                            <FieldWrapper<OfferFormValues, "hrRemarks">
                                control={offerForm.control}
                                name="hrRemarks"
                                label="HR Remarks"
                            >
                                {field => (
                                    <Textarea
                                        rows={3}
                                        placeholder="Compensation breakdown or joining conditions..."
                                        value={field.value ?? ""}
                                        onChange={field.onChange}
                                    />
                                )}
                            </FieldWrapper>
                        </form>
                    </Form>
                )}
            </SideDrawerForm>

            {/* ================================================================= */}
            {/* STEP 8: JOINING AND ONBOARDING DRAWER                             */}
            {/* ================================================================= */}
            <SideDrawerForm
                open={drawer.type === "step-8-joining"}
                onOpenChange={open => !open && onClose()}
                title={
                    drawer.type === "step-8-joining"
                        ? drawer.focusDocumentsOnly
                            ? `Upload & Verify Documents — ${drawer.candidate.candidateCode}`
                            : `Step 8: Joining & Onboarding — ${drawer.candidate.candidateCode}`
                        : "Step 8: Joining & Onboarding"
                }
                description="Record joining status, verify onboarding document checklist, and trigger Employee Master handoff."
                size="lg"
                footer={
                    <div className="flex w-full items-center justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            form="rec-joining-stage-form"
                            disabled={mutations.saveJoining.isPending}
                        >
                            Save Joining &amp; Documents
                        </Button>
                    </div>
                }
            >
                {drawer.type === "step-8-joining" && (
                    <Form {...joiningForm}>
                        <form
                            id="rec-joining-stage-form"
                            onSubmit={joiningForm.handleSubmit(handleSaveJoining)}
                            className="space-y-4"
                        >
                            {formError && (
                                <Alert variant="destructive">
                                    <AlertDescription>{formError}</AlertDescription>
                                </Alert>
                            )}

                            {!gateInfo.allowed && (
                                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2">
                                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                                        <ShieldAlert className="h-4 w-4 shrink-0" />
                                        <span>Stage Gated — HR Override Required</span>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {gateInfo.reasonIfGated}
                                    </p>
                                    <FieldWrapper<
                                        JoiningFormValues,
                                        "overrideGateReason"
                                    >
                                        control={joiningForm.control}
                                        name="overrideGateReason"
                                        label="HR Override Reason (Mandatory) *"
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Reason for marking joined without prior offer release..."
                                                value={field.value ?? ""}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3 text-xs">
                                <div>
                                    <div className="text-muted-foreground">
                                        Department (Auto)
                                    </div>
                                    <div className="mt-0.5 font-semibold text-sm">
                                        {candidateVacancy?.functionName || "Operations"}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-muted-foreground">
                                        Reporting Manager (Auto)
                                    </div>
                                    <div className="mt-0.5 font-semibold text-sm">
                                        {candidateVacancy?.reportingTo ||
                                            "Reporting Manager"}
                                    </div>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-start">
                                <FieldWrapper<JoiningFormValues, "joiningDate">
                                    control={joiningForm.control}
                                    name="joiningDate"
                                    label="Joining Date *"
                                >
                                    {field => (
                                        <DateInput
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>

                                <FieldWrapper<JoiningFormValues, "employeeId">
                                    control={joiningForm.control}
                                    name="employeeId"
                                    label="Employee ID (Auto)"
                                >
                                    {field => (
                                        <Input
                                            className="font-mono"
                                            {...field}
                                        />
                                    )}
                                </FieldWrapper>

                                <SelectField<JoiningFormValues, "joiningStatus">
                                    control={joiningForm.control}
                                    name="joiningStatus"
                                    label="Joining Status *"
                                    options={joiningStatusOptions}
                                    placeholder="Select Status"
                                    valueType="string"
                                />
                            </div>

                            {/* Configurable Documents Submitted Checklist (Section 6 Step 8) */}
                            <div className="rounded-md border bg-muted/15 p-3.5 space-y-3">
                                <div className="flex items-center justify-between">
                                    <Label className="text-xs font-semibold">
                                        Documents Submitted (Configurable Checklist)
                                    </Label>
                                    <Badge variant="outline">
                                        {checklist.filter(d => d.submitted).length} /{" "}
                                        {checklist.length} Submitted
                                    </Badge>
                                </div>

                                <div className="divide-y rounded border bg-background">
                                    {checklist.map((item, idx) => (
                                        <div
                                            key={item.key}
                                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                                        >
                                            <label className="flex items-center gap-2 cursor-pointer font-medium">
                                                <Checkbox
                                                    checked={item.submitted}
                                                    onCheckedChange={checked => {
                                                        setChecklist(prev =>
                                                            prev.map((d, i) =>
                                                                i === idx
                                                                    ? {
                                                                          ...d,
                                                                          submitted:
                                                                              Boolean(
                                                                                  checked
                                                                              ),
                                                                      }
                                                                    : d
                                                            )
                                                        );
                                                    }}
                                                />
                                                <span>{item.label}</span>
                                            </label>
                                            <Input
                                                type="file"
                                                className="h-7 w-48 text-[11px]"
                                                onChange={e => {
                                                    const f = e.target.files?.[0];
                                                    if (!f) return;
                                                    setChecklist(prev =>
                                                        prev.map((d, i) =>
                                                            i === idx
                                                                ? {
                                                                      ...d,
                                                                      submitted: true,
                                                                      fileName: f.name,
                                                                  }
                                                                : d
                                                        )
                                                    );
                                                }}
                                            />
                                        </div>
                                    ))}
                                </div>

                                <div className="flex items-center gap-2">
                                    <Input
                                        value={newDocLabel}
                                        onChange={e => setNewDocLabel(e.target.value)}
                                        placeholder="Add custom checklist document item..."
                                        className="h-8 text-xs"
                                    />
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="secondary"
                                        onClick={() => {
                                            const trimmed = newDocLabel.trim();
                                            if (!trimmed) return;
                                            setChecklist(prev => [
                                                ...prev,
                                                {
                                                    key: `custom-${Date.now()}`,
                                                    label: trimmed,
                                                    submitted: true,
                                                },
                                            ]);
                                            setNewDocLabel("");
                                        }}
                                    >
                                        <Plus className="mr-1 h-3.5 w-3.5" />
                                        Add Item
                                    </Button>
                                </div>
                            </div>

                            <FieldWrapper<JoiningFormValues, "remarks">
                                control={joiningForm.control}
                                name="remarks"
                                label="Remarks"
                            >
                                {field => (
                                    <Textarea
                                        rows={2}
                                        placeholder="Onboarding notes..."
                                        value={field.value ?? ""}
                                        onChange={field.onChange}
                                    />
                                )}
                            </FieldWrapper>
                        </form>
                    </Form>
                )}
            </SideDrawerForm>

            {/* ================================================================= */}
            {/* STEP 9: REFERRAL MANAGEMENT DRAWER                                */}
            {/* ================================================================= */}
            <SideDrawerForm
                open={drawer.type === "step-9-referral"}
                onOpenChange={open => !open && onClose()}
                title={
                    drawer.type === "step-9-referral"
                        ? `Step 9: Referral Management — ${drawer.referral.candidateCode}`
                        : "Step 9: Referral Management"
                }
                description="Track employee referral payout amount, 90-day post-joining due date, and payment status."
                size="md"
                footer={
                    <div className="flex w-full items-center justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            form="rec-referral-stage-form"
                            disabled={mutations.updateReferral.isPending}
                        >
                            Save Referral Payout
                        </Button>
                    </div>
                }
            >
                {drawer.type === "step-9-referral" && (
                    <Form {...referralForm}>
                        <form
                            id="rec-referral-stage-form"
                            onSubmit={referralForm.handleSubmit(handleSaveReferral)}
                            className="space-y-4"
                        >
                            {formError && (
                                <Alert variant="destructive">
                                    <AlertDescription>{formError}</AlertDescription>
                                </Alert>
                            )}

                            <div className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3 text-xs">
                                <div>
                                    <div className="text-muted-foreground">Referrer</div>
                                    <div className="mt-0.5 font-semibold text-sm">
                                        {drawer.referral.referrer}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-muted-foreground">
                                        Candidate (Auto)
                                    </div>
                                    <div className="mt-0.5 font-semibold text-sm">
                                        {drawer.referral.candidateCode} ·{" "}
                                        {drawer.referral.candidateName}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-muted-foreground">
                                        Applied Role
                                    </div>
                                    <div className="mt-0.5 font-medium">
                                        {drawer.referral.appliedRole}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-muted-foreground">
                                        Joining Date
                                    </div>
                                    <div className="mt-0.5 font-medium">
                                        {formatDdMmYyyy(drawer.referral.joiningDate)}
                                    </div>
                                </div>
                            </div>

                            <FieldWrapper<ReferralFormValues, "referralAmount">
                                control={referralForm.control}
                                name="referralAmount"
                                label="Referral Amount (₹)"
                            >
                                {field => (
                                    <NumberInput
                                        step={1000}
                                        placeholder="[AMOUNT]"
                                        value={field.value}
                                        onChange={field.onChange}
                                    />
                                )}
                            </FieldWrapper>

                            <FieldWrapper<ReferralFormValues, "paymentDueDate">
                                control={referralForm.control}
                                name="paymentDueDate"
                                label="Payment Due Date (Defaults to Joining Date + 90 Days)"
                                description={
                                    !drawer.referral.joiningDate
                                        ? "Calculated automatically only after the candidate has Joined."
                                        : "90 days from candidate Joining Date."
                                }
                            >
                                {field => (
                                    <DateInput
                                        value={field.value}
                                        onChange={field.onChange}
                                        disabled={!drawer.referral.joiningDate}
                                    />
                                )}
                            </FieldWrapper>

                            <SelectField<ReferralFormValues, "paymentStatus">
                                control={referralForm.control}
                                name="paymentStatus"
                                label="Payment Status *"
                                options={referralPaymentStatusOptions}
                                placeholder="Select Payment Status"
                                valueType="string"
                            />

                            {watchedReferralStatus === "Paid" && (
                                <FieldWrapper<ReferralFormValues, "paymentDate">
                                    control={referralForm.control}
                                    name="paymentDate"
                                    label="Payment Date *"
                                >
                                    {field => (
                                        <DateInput
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>
                            )}

                            <FieldWrapper<ReferralFormValues, "remarks">
                                control={referralForm.control}
                                name="remarks"
                                label="Remarks"
                            >
                                {field => (
                                    <Textarea
                                        rows={2}
                                        placeholder="Approval or payroll payout notes..."
                                        value={field.value ?? ""}
                                        onChange={field.onChange}
                                    />
                                )}
                            </FieldWrapper>
                        </form>
                    </Form>
                )}
            </SideDrawerForm>

            {/* ================================================================= */}
            {/* STEP 10: RECRUITMENT CLOSURE DRAWER                               */}
            {/* ================================================================= */}
            <SideDrawerForm
                open={drawer.type === "step-10-closure"}
                onOpenChange={open => !open && onClose()}
                title={
                    drawer.type === "step-10-closure"
                        ? `Step 10: Recruitment Closure — ${drawer.candidate.candidateCode}`
                        : "Step 10: Recruitment Closure"
                }
                description="Close the candidate recruitment lifecycle and archive the record to the Filled Archive."
                size="md"
                footer={
                    <div className="flex w-full items-center justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="destructive"
                            form="rec-closure-stage-form"
                            disabled={mutations.saveClosure.isPending}
                        >
                            Close Candidate &amp; Archive
                        </Button>
                    </div>
                }
            >
                {drawer.type === "step-10-closure" && (
                    <Form {...closureForm}>
                        <form
                            id="rec-closure-stage-form"
                            onSubmit={closureForm.handleSubmit(handleSaveClosure)}
                            className="space-y-4"
                        >
                            {formError && (
                                <Alert variant="destructive">
                                    <AlertDescription>{formError}</AlertDescription>
                                </Alert>
                            )}

                            <div className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3 text-xs">
                                <div>
                                    <div className="text-muted-foreground">
                                        Closure Date (Auto)
                                    </div>
                                    <div className="mt-0.5 font-semibold">
                                        {formatDdMmYyyy(todayIsoDate())}
                                    </div>
                                </div>
                                <div>
                                    <div className="text-muted-foreground">
                                        Closed By (Auto)
                                    </div>
                                    <div className="mt-0.5 font-semibold">
                                        {mutations.authorName}
                                    </div>
                                </div>
                            </div>

                            <SelectField<ClosureFormValues, "finalStatus">
                                control={closureForm.control}
                                name="finalStatus"
                                label="Final Status *"
                                options={closureStatusOptions}
                                placeholder="Select Final Status"
                                valueType="string"
                            />

                            <FieldWrapper<ClosureFormValues, "closingRemarks">
                                control={closureForm.control}
                                name="closingRemarks"
                                label="Closing Remarks *"
                            >
                                {field => (
                                    <Textarea
                                        rows={3}
                                        placeholder="Mandatory remarks before moving to Filled Archive..."
                                        {...field}
                                    />
                                )}
                            </FieldWrapper>

                            <div className="flex items-center gap-2 rounded-md border bg-muted/30 p-2.5 text-xs text-muted-foreground">
                                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                                <span>
                                    The candidate will move to the{" "}
                                    <strong>Filled Archive</strong> and become read-only
                                    unless reopened by HR.
                                </span>
                            </div>
                        </form>
                    </Form>
                )}
            </SideDrawerForm>

            {/* ================================================================= */}
            {/* RESCHEDULE CALL BACK DRAWER (Used from Today's Calls Tab)         */}
            {/* ================================================================= */}
            <SideDrawerForm
                open={drawer.type === "reschedule-call"}
                onOpenChange={open => !open && onClose()}
                title={
                    drawer.type === "reschedule-call"
                        ? `Reschedule Call — ${drawer.candidate.candidateCode}`
                        : "Reschedule Call"
                }
                description={
                    drawer.type === "reschedule-call"
                        ? `${drawer.candidate.candidateName} (${drawer.candidate.contactNo})`
                        : ""
                }
                size="md"
                footer={
                    <div className="flex w-full items-center justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            form="rec-reschedule-call-form"
                            disabled={mutations.rescheduleCallBack.isPending}
                        >
                            Save Rescheduled Call
                        </Button>
                    </div>
                }
            >
                {drawer.type === "reschedule-call" && (
                    <Form {...rescheduleCallForm}>
                        <form
                            id="rec-reschedule-call-form"
                            onSubmit={rescheduleCallForm.handleSubmit(
                                handleSaveRescheduleCall
                            )}
                            className="space-y-4"
                        >
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                <FieldWrapper<RescheduleCallValues, "callbackDate">
                                    control={rescheduleCallForm.control}
                                    name="callbackDate"
                                    label="New Callback Date *"
                                >
                                    {field => (
                                        <DateInput
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>

                                <FieldWrapper<RescheduleCallValues, "callbackTime">
                                    control={rescheduleCallForm.control}
                                    name="callbackTime"
                                    label="New Callback Time *"
                                >
                                    {field => <Input type="time" {...field} />}
                                </FieldWrapper>
                            </div>

                            <FieldWrapper<RescheduleCallValues, "reason">
                                control={rescheduleCallForm.control}
                                name="reason"
                                label="Reschedule Reason *"
                            >
                                {field => (
                                    <Textarea
                                        rows={2}
                                        placeholder="Reason for rescheduling callback..."
                                        {...field}
                                    />
                                )}
                            </FieldWrapper>
                        </form>
                    </Form>
                )}
            </SideDrawerForm>

            {/* ================================================================= */}
            {/* SEND WHATSAPP DRAWER (Review & Send via wa.me link - Section 8)   */}
            {/* ================================================================= */}
            <SideDrawerForm
                open={drawer.type === "send-whatsapp"}
                onOpenChange={open => !open && onClose()}
                title={
                    drawer.type === "send-whatsapp"
                        ? `Send WhatsApp — ${drawer.candidate.candidateName}`
                        : "Send WhatsApp"
                }
                description="Choose a template, review the auto-filled message, and open WhatsApp (wa.me). Every send is logged."
                size="md"
                footer={
                    <div className="flex w-full items-center justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            form="rec-send-whatsapp-form"
                            disabled={!whatsAppBody.trim()}
                        >
                            <MessageSquare className="mr-1.5 h-4 w-4" />
                            Send via WhatsApp (wa.me)
                        </Button>
                    </div>
                }
            >
                {drawer.type === "send-whatsapp" && (
                    <form
                        id="rec-send-whatsapp-form"
                        onSubmit={handleSendWhatsAppSubmit}
                        className="space-y-4"
                    >
                        <div className="flex items-center justify-between rounded-md border bg-muted/20 px-3 py-2 text-xs">
                            <div>
                                Recipient:{" "}
                                <strong>{drawer.candidate.candidateName}</strong> (
                                <span className="font-mono">
                                    {drawer.candidate.contactNo}
                                </span>
                                )
                            </div>
                            <StatusPill status={drawer.candidate.currentStatus} />
                        </div>

                        <div className="space-y-1.5">
                            <Label>WhatsApp Template</Label>
                            <Combobox
                                value={selectedTemplateId}
                                onChange={id => {
                                    setSelectedTemplateId(id);
                                    const tpl = templatesById.get(id);
                                    if (tpl) {
                                        const latestInt =
                                            drawer.candidate.interviews[
                                                drawer.candidate.interviews.length - 1
                                            ];
                                        const intSlot = latestInt
                                            ? `${formatDdMmYyyy(latestInt.interviewDate)} at ${latestInt.interviewTime}`
                                            : "the scheduled slot";
                                        setWhatsAppBody(
                                            interpolateWhatsAppTemplate(tpl.body, {
                                                candidateName:
                                                    drawer.candidate.candidateName,
                                                role: drawer.candidate.appliedRole,
                                                interviewTime: intSlot,
                                            })
                                        );
                                    }
                                }}
                                options={templateSelectOptions}
                                placeholder="Select Template"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="rec-wa-message-body">
                                Message Text (Editable before sending) *
                            </Label>
                            <Textarea
                                id="rec-wa-message-body"
                                rows={5}
                                value={whatsAppBody}
                                onChange={e => setWhatsAppBody(e.target.value)}
                                required
                            />
                        </div>
                    </form>
                )}
            </SideDrawerForm>
        </>
    );
}
