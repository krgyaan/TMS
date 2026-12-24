import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type Resolver } from "react-hook-form";
import {
    CalendarClock,
    CheckCircle2,
    FileUp,
    Loader2,
    Sparkles,
    UserCheck,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { QuickFilter } from "@/components/ui/quick-filter";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { DateInput } from "@/components/form/DateInput";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { NumberInput } from "@/components/form/NumberInput";
import { SelectField, type SelectOption } from "@/components/form/SelectField";
import {
    CALL_OUTCOMES,
    CANDIDATE_SOURCES,
    SCREENING_DECISIONS,
} from "../constants";
import { parseResume } from "../stubs";
import type {
    CallOutcome,
    Candidate,
    CandidateSource,
    ScreeningDecision,
    Vacancy,
} from "../types";
import type { useRecruitmentMutations } from "../useRecruitment";
import {
    buildDuplicateCandidateIndex,
    buildEntityByIdMap,
    calculateOverallScreeningScore,
    findDuplicateCandidate,
    getEligibleVacanciesForCandidateRole,
    todayIsoDate,
} from "../utils";
import { DuplicateCandidateDialog } from "./DuplicateCandidateDialog";
import { RatingInput } from "./RatingInput";
import { SideDrawerForm } from "./SideDrawerForm";

export type CandidateStepperDrawerState =
    | { type: "closed" }
    | {
          type: "open";
          initialStep: 1 | 2 | 3;
          candidate?: Candidate;
          presetVacancyId?: string;
      };

interface CandidateStepperDrawerProps {
    drawer: CandidateStepperDrawerState;
    onClose: () => void;
    vacancies: Vacancy[];
    candidates: Candidate[];
    employeeOptions: string[];
    hrOptions: string[];
    mutations: ReturnType<typeof useRecruitmentMutations>;
    onOpenExistingCandidate: (candidateId: string) => void;
    onScheduleHrInterview?: (candidate: Candidate) => void;
}

const Step1ProfileSchema = z.object({
    vacancyId: z.string().min(1, { message: "Role is required" }),
    source: z.string().min(1, { message: "Source is required" }),
    referrer: z.string().optional(),
    startDate: z.string().min(1, { message: "Start Date is required" }),
    candidateName: z.string().min(1, { message: "Candidate Name is required" }),
    contactNo: z
        .string()
        .min(10, { message: "Enter a valid WhatsApp-enabled phone number" }),
    email: z.string().email({ message: "Enter a valid email address" }),
    employer: z.string().min(1, { message: "Current Employer is required" }),
    designation: z.string().min(1, { message: "Current Designation is required" }),
    companyTurnover: z.string().optional(),
    annualSalary: z.number().nullable().optional(),
    experience: z.coerce.number().min(0, { message: "Enter valid experience in years" }),
    education: z.string().optional(),
    currentLocation: z.string().optional().default(""),
    preferredLocation: z.string().optional().default(""),
    assignedHr: z.string().optional(),
    initialNote: z.string().optional(),
});

type Step1ProfileValues = z.infer<typeof Step1ProfileSchema>;

const Step2ScreeningSchema = z.object({
    primaryRelevance: z.number().min(1).max(5),
    secondaryRelevance: z.number().min(1).max(5),
    decision: z.enum(["Pruning Cleared", "Pruning Rejected"]),
    remarks: z.string().optional(),
    rejectionReason: z.string().optional(),
});

type Step2ScreeningValues = z.infer<typeof Step2ScreeningSchema>;

const Step3CallSchema = z.object({
    callDate: z.string().min(1, { message: "Call Date is required" }),
    callTime: z.string().optional(),
    outcome: z.enum([
        "Interested",
        "Semi Interested",
        "Call Back",
        "Not Reachable",
        "Perpetually Not Reachable",
        "Not Interested",
    ]),
    remarks: z.string().optional(),
    callbackDate: z.string().optional(),
    callbackTime: z.string().optional(),
    currentSalary: z.number().nullable().optional(),
    expectedSalary: z.number().nullable().optional(),
    noticePeriod: z.string().optional(),
    reasonForChange: z.string().optional(),
});

type Step3CallValues = z.infer<typeof Step3CallSchema>;

export function CandidateStepperDrawer({
    drawer,
    onClose,
    vacancies,
    candidates,
    employeeOptions,
    hrOptions,
    mutations,
    onOpenExistingCandidate,
    onScheduleHrInterview,
}: CandidateStepperDrawerProps) {
    const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);
    const [activeCandidate, setActiveCandidate] = useState<Candidate | null>(null);
    const [entryMode, setEntryMode] = useState<"upload" | "bulk" | "manual">("upload");
    const [bulkRunning, setBulkRunning] = useState(false);
    const [bulkItems, setBulkItems] = useState<
        Array<{ fileName: string; status: "queued" | "extracting" | "added" | "failed"; detail: string }>
    >([]);
    const [cvFileName, setCvFileName] = useState<string | null>(null);
    const [autoFilledFields, setAutoFilledFields] = useState<string[]>([]);
    const [cvParsedBanner, setCvParsedBanner] = useState(false);
    const [cvParseInfo, setCvParseInfo] = useState<{
        method: string;
        ocrUsed: boolean;
        llmUsed: boolean;
        warnings: string[];
        missingFields: string[];
    } | null>(null);
    const [parsedExtra, setParsedExtra] = useState<Partial<Candidate>>({});
    const [parsingCv, setParsingCv] = useState(false);
    const [duplicateMatch, setDuplicateMatch] = useState<Candidate | null>(null);
    const [formError, setFormError] = useState<string | null>(null);

    // Role dropdown rule (Section 6 Step 1 & Section 8):
    // Only vacancies with Status Active and JD Status Finalized
    const vacanciesById = useMemo(
        () => buildEntityByIdMap(vacancies),
        [vacancies]
    );

    const eligibleVacancies = useMemo(
        () => getEligibleVacanciesForCandidateRole(vacancies),
        [vacancies]
    );

    const eligibleVacancyIdSet = useMemo(
        () => new Set(eligibleVacancies.map(v => v.id)),
        [eligibleVacancies]
    );

    const autoFilledFieldSet = useMemo(
        () => new Set(autoFilledFields),
        [autoFilledFields]
    );

    const duplicateCandidateIndex = useMemo(
        () => buildDuplicateCandidateIndex(candidates, activeCandidate?.id),
        [candidates, activeCandidate?.id]
    );

    const roleSelectOptions = useMemo<SelectOption[]>(() => {
        const list = eligibleVacancies.map(v => ({
            id: v.id,
            name: `${v.vacancyCode} — ${v.position}`,
            description: v.functionName,
        }));
        // If editing an existing candidate whose vacancy was later placed On Hold/Filled, keep it selectable
        if (
            activeCandidate &&
            !eligibleVacancyIdSet.has(activeCandidate.vacancyId)
        ) {
            const currentVac = vacanciesById.get(activeCandidate.vacancyId);
            list.unshift({
                id: activeCandidate.vacancyId,
                name: currentVac
                    ? `${currentVac.vacancyCode} — ${currentVac.position}`
                    : activeCandidate.appliedRole,
                description: currentVac?.status || "Current Role",
            });
        }
        return list;
    }, [eligibleVacancies, eligibleVacancyIdSet, activeCandidate, vacanciesById]);

    const sourceSelectOptions = useMemo<SelectOption[]>(
        () => CANDIDATE_SOURCES.map(s => ({ id: s, name: s })),
        []
    );
    const referrerSelectOptions = useMemo<SelectOption[]>(
        () => employeeOptions.map(e => ({ id: e, name: e })),
        [employeeOptions]
    );
    const hrSelectOptions = useMemo<SelectOption[]>(
        () => hrOptions.map(h => ({ id: h, name: h })),
        [hrOptions]
    );
    const decisionSelectOptions = useMemo<SelectOption[]>(
        () => SCREENING_DECISIONS.map(d => ({ id: d, name: d })),
        []
    );
    const callOutcomeSelectOptions = useMemo<SelectOption[]>(
        () => CALL_OUTCOMES.map(o => ({ id: o, name: o })),
        []
    );

    const step1Form = useForm<Step1ProfileValues>({
        resolver: zodResolver(Step1ProfileSchema) as unknown as Resolver<Step1ProfileValues>,
        defaultValues: {
            vacancyId: "",
            source: "Naukri Resdex",
            referrer: "",
            startDate: todayIsoDate(),
            candidateName: "",
            contactNo: "",
            email: "",
            employer: "",
            designation: "",
            companyTurnover: "",
            annualSalary: null,
            experience: 0,
            education: "",
            currentLocation: "",
            preferredLocation: "",
            assignedHr: hrOptions[0] || "",
            initialNote: "",
        },
    });

    const step2Form = useForm<Step2ScreeningValues>({
        resolver: zodResolver(Step2ScreeningSchema) as unknown as Resolver<Step2ScreeningValues>,
        defaultValues: {
            primaryRelevance: 4,
            secondaryRelevance: 4,
            decision: "Pruning Cleared",
            remarks: "",
            rejectionReason: "",
        },
    });

    const step3Form = useForm<Step3CallValues>({
        resolver: zodResolver(Step3CallSchema) as unknown as Resolver<Step3CallValues>,
        defaultValues: {
            callDate: todayIsoDate(),
            callTime: "11:00",
            outcome: "Interested",
            remarks: "",
            callbackDate: todayIsoDate(),
            callbackTime: "15:00",
            currentSalary: null,
            expectedSalary: null,
            noticePeriod: "30 Days",
            reasonForChange: "",
        },
    });

    const watchedSource = step1Form.watch("source");
    const watchedPrimary = step2Form.watch("primaryRelevance");
    const watchedSecondary = step2Form.watch("secondaryRelevance");
    const watchedDecision = step2Form.watch("decision");
    const watchedCallOutcome = step3Form.watch("outcome");

    const overallScreeningScore = useMemo(
        () =>
            calculateOverallScreeningScore(
                watchedPrimary || 1,
                watchedSecondary || 1
            ),
        [watchedPrimary, watchedSecondary]
    );

    useEffect(() => {
        if (drawer.type !== "open") return;
        setFormError(null);
        setDuplicateMatch(null);
        setActiveStep(drawer.initialStep);
        const c = drawer.candidate ?? null;
        setActiveCandidate(c);

        if (c) {
            setEntryMode("manual");
            setCvFileName(c.cvFileName);
            setAutoFilledFields(c.autoFilledFields || []);
            setCvParsedBanner(false);
            step1Form.reset({
                vacancyId: c.vacancyId,
                source: c.source,
                referrer: c.referrer === "N.A." ? "" : c.referrer,
                startDate: c.startDate,
                candidateName: c.candidateName,
                contactNo: c.contactNo,
                email: c.email,
                employer: c.employer,
                designation: c.designation,
                companyTurnover: c.companyTurnover || "",
                annualSalary: c.annualSalary,
                experience: c.experience,
                education: c.education || "",
                currentLocation: c.currentLocation,
                preferredLocation: c.preferredLocation,
                assignedHr: c.assignedHr,
                initialNote: c.initialNote || "",
            });

            step2Form.reset({
                primaryRelevance: c.screening?.primaryRelevance ?? 4,
                secondaryRelevance: c.screening?.secondaryRelevance ?? 4,
                decision: c.screening?.decision ?? "Pruning Cleared",
                remarks: c.screening?.remarks ?? "",
                rejectionReason: c.screening?.rejectionReason ?? "",
            });

            const latestCall = c.callLogs[c.callLogs.length - 1];
            step3Form.reset({
                callDate: latestCall?.callDate || todayIsoDate(),
                callTime: latestCall?.callTime || "11:00",
                outcome: latestCall?.outcome || "Interested",
                remarks: latestCall?.remarks || "",
                callbackDate: latestCall?.callbackDate || todayIsoDate(),
                callbackTime: latestCall?.callbackTime || "15:00",
                currentSalary: latestCall?.currentSalary ?? null,
                expectedSalary: latestCall?.expectedSalary ?? null,
                noticePeriod: latestCall?.noticePeriod || "30 Days",
                reasonForChange: latestCall?.reasonForChange || "",
            });
        } else {
            const defaultVacId =
                drawer.presetVacancyId &&
                eligibleVacancyIdSet.has(drawer.presetVacancyId)
                    ? drawer.presetVacancyId
                    : eligibleVacancies[0]?.id || "";
            setEntryMode("upload");
            setCvFileName(null);
            setAutoFilledFields([]);
            setCvParsedBanner(false);
            step1Form.reset({
                vacancyId: defaultVacId,
                source: "Naukri Resdex",
                referrer: "",
                startDate: todayIsoDate(),
                candidateName: "",
                contactNo: "",
                email: "",
                employer: "",
                designation: "",
                companyTurnover: "",
                annualSalary: null,
                experience: 0,
                education: "",
                currentLocation: "Mumbai (HO)",
                preferredLocation: "Mumbai (HO)",
                assignedHr: hrOptions[0] || "",
                initialNote: "",
            });
            step2Form.reset({
                primaryRelevance: 4,
                secondaryRelevance: 4,
                decision: "Pruning Cleared",
                remarks: "",
                rejectionReason: "",
            });
            step3Form.reset({
                callDate: todayIsoDate(),
                callTime: "11:00",
                outcome: "Interested",
                remarks: "",
                callbackDate: todayIsoDate(),
                callbackTime: "15:00",
                currentSalary: null,
                expectedSalary: null,
                noticePeriod: "30 Days",
                reasonForChange: "",
            });
        }
    }, [drawer, eligibleVacancies, eligibleVacancyIdSet, hrOptions, step1Form, step2Form, step3Form]);

    const handleCvUpload = async (file: File) => {
        setCvFileName(file.name);
        setParsingCv(true);
        setFormError(null);
        setCvParseInfo(null);
        try {
            const parsed = await parseResume(file);
            if (parsed.candidateName) {
                step1Form.setValue("candidateName", parsed.candidateName, { shouldValidate: true });
            }
            if (parsed.email) {
                step1Form.setValue("email", parsed.email, { shouldValidate: true });
            }
            if (parsed.contactNo) {
                step1Form.setValue("contactNo", parsed.contactNo, { shouldValidate: true });
            }
            if (parsed.currentLocation) {
                step1Form.setValue("currentLocation", parsed.currentLocation, { shouldValidate: true });
            }
            if (parsed.employer) {
                step1Form.setValue("employer", parsed.employer, { shouldValidate: true });
            }
            if (parsed.designation) {
                step1Form.setValue("designation", parsed.designation, { shouldValidate: true });
            }
            if (parsed.experience > 0) {
                step1Form.setValue("experience", parsed.experience, { shouldValidate: true });
            }
            if (parsed.education) {
                step1Form.setValue("education", parsed.education, { shouldValidate: true });
            }

            setAutoFilledFields(parsed.autoFilledFields);
            setCvParseInfo({
                method: parsed.extractionMethod,
                ocrUsed: parsed.ocrUsed,
                llmUsed: parsed.llmUsed,
                warnings: parsed.warnings,
                missingFields: parsed.missingFields,
            });
            setParsedExtra({
                currentCtc: parsed.currentCtc || null,
                expectedCtc: parsed.expectedCtc || null,
                noticePeriod: parsed.noticePeriod || null,
                skills: parsed.skills,
                summary: parsed.summary || null,
                resumeRawText: parsed.rawText || null,
                resumeFilePath: parsed.fileUrl || null,
                resumeExtractionMeta: {
                    status: parsed.status,
                    extractionMethod: parsed.extractionMethod,
                    ocrUsed: parsed.ocrUsed,
                    llmUsed: parsed.llmUsed,
                    pageCount: parsed.pageCount,
                    fieldConfidence: parsed.fieldConfidence,
                    missingFields: parsed.missingFields,
                    warnings: parsed.warnings,
                },
            });
            setCvParsedBanner(true);

            // Immediate O(1) duplicate check after CV parse
            const dup = findDuplicateCandidate(
                duplicateCandidateIndex,
                parsed.email,
                parsed.contactNo
            );
            if (dup) {
                setDuplicateMatch(dup);
            }
        } finally {
            setParsingCv(false);
        }
    };

    const handleBulkCvUpload = async (fileList: FileList | null) => {
        if (!fileList || fileList.length === 0) return;
        const files = Array.from(fileList);
        const vacancyId = step1Form.getValues("vacancyId") || eligibleVacancies[0]?.id || "";
        const source = (step1Form.getValues("source") || "Direct Contact") as CandidateSource;
        const assignedHr = step1Form.getValues("assignedHr") || hrOptions[0] || "HR User";

        if (!vacancyId) {
            setFormError("Please select a target Role (Vacancy) before running Bulk Upload.");
            return;
        }

        setFormError(null);
        setBulkRunning(true);
        setBulkItems(
            files.map(f => ({
                fileName: f.name,
                status: "queued",
                detail: "Waiting…",
            }))
        );

        try {
            // Process sequentially to avoid overloading volksAi OCR/parsing
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                setBulkItems(prev =>
                    prev.map((item, idx) =>
                        idx === i ? { ...item, status: "extracting", detail: "Extracting…" } : item
                    )
                );

                try {
                    const parsed = await parseResume(file);
                    if (parsed.status === "failed" && !parsed.candidateName && !parsed.email && !parsed.contactNo) {
                        setBulkItems(prev =>
                            prev.map((item, idx) =>
                                idx === i
                                    ? {
                                          ...item,
                                          status: "failed",
                                          detail: parsed.warnings[0] || "No readable text found",
                                      }
                                    : item
                            )
                        );
                        continue;
                    }

                    const fallbackName = file.name
                        .replace(/\.(pdf|docx?|txt|png|jpe?g|webp)$/i, "")
                        .replace(/[_-]+/g, " ")
                        .trim();

                    const created = await mutations.createCandidate.mutateAsync({
                        vacancyId,
                        source,
                        referrer: "N.A.",
                        startDate: todayIsoDate(),
                        candidateName: parsed.candidateName || fallbackName || "Unnamed Candidate",
                        contactNo: parsed.contactNo || "0000000000",
                        email: parsed.email || `pending-${Date.now()}-${i}@placeholder.local`,
                        employer: parsed.employer || "",
                        designation: parsed.designation || "",
                        companyTurnover: null,
                        annualSalary: null,
                        experience: parsed.experience || 0,
                        education: parsed.education || null,
                        currentLocation: parsed.currentLocation || "",
                        preferredLocation: "",
                        cvFileName: parsed.filename,
                        currentCtc: parsed.currentCtc || null,
                        expectedCtc: parsed.expectedCtc || null,
                        noticePeriod: parsed.noticePeriod || null,
                        skills: parsed.skills,
                        summary: parsed.summary || null,
                        resumeRawText: parsed.rawText || null,
                        resumeFilePath: parsed.fileUrl || null,
                        resumeExtractionMeta: {
                            status: parsed.status,
                            extractionMethod: parsed.extractionMethod,
                            ocrUsed: parsed.ocrUsed,
                            llmUsed: parsed.llmUsed,
                            pageCount: parsed.pageCount,
                            fieldConfidence: parsed.fieldConfidence,
                            missingFields: parsed.missingFields,
                            warnings: parsed.warnings,
                        },
                        autoFilledFields: parsed.autoFilledFields,
                        initialNote: null,
                        assignedHr,
                    });

                    setBulkItems(prev =>
                        prev.map((item, idx) =>
                            idx === i
                                ? {
                                      ...item,
                                      status: "added",
                                      detail: `Added as ${created.candidateCode} (${parsed.extractionMethod})`,
                                  }
                                : item
                        )
                    );
                } catch (err) {
                    setBulkItems(prev =>
                        prev.map((item, idx) =>
                            idx === i
                                ? {
                                      ...item,
                                      status: "failed",
                                      detail: err instanceof Error ? err.message : "Failed to add candidate",
                                  }
                                : item
                        )
                    );
                }
            }
        } finally {
            setBulkRunning(false);
        }
    };

    const renderLabelWithAutoTag = (labelText: string, fieldKey: string) => (
        <span className="inline-flex items-center gap-1.5">
            <span>{labelText}</span>
            {autoFilledFieldSet.has(fieldKey) && (
                <Badge
                    variant="secondary"
                    className="h-4 px-1.5 text-[10px] font-medium"
                >
                    Auto-filled
                </Badge>
            )}
        </span>
    );

    const handleStep1Submit = async (values: Step1ProfileValues) => {
        setFormError(null);

        if (
            values.source === "Employee Referral" &&
            (!values.referrer || !values.referrer.trim())
        ) {
            setFormError("Referrer is required when Source is Employee Referral.");
            return;
        }

        // O(1) Duplicate check on Email or Contact No. (Section 6 Step 1)
        const duplicate = findDuplicateCandidate(
            duplicateCandidateIndex,
            values.email,
            values.contactNo
        );
        if (duplicate) {
            setDuplicateMatch(duplicate);
            return;
        }

        const payload = {
            vacancyId: values.vacancyId,
            source: values.source as CandidateSource,
            referrer:
                values.source === "Employee Referral"
                    ? values.referrer!.trim()
                    : "N.A.",
            startDate: values.startDate || todayIsoDate(),
            candidateName: values.candidateName.trim(),
            contactNo: values.contactNo.trim(),
            email: values.email.trim(),
            employer: values.employer.trim(),
            designation: values.designation.trim(),
            companyTurnover: values.companyTurnover?.trim() || null,
            annualSalary:
                values.annualSalary !== null && values.annualSalary !== undefined
                    ? Number(values.annualSalary)
                    : null,
            experience: Number(values.experience) || 0,
            education: values.education?.trim() || null,
            currentLocation: (values.currentLocation || "").trim(),
            preferredLocation: (values.preferredLocation || "").trim(),
            cvFileName,
            ...parsedExtra,
            autoFilledFields,
            initialNote: values.initialNote?.trim() || null,
            assignedHr: values.assignedHr || hrOptions[0] || "Mamta (MK - HR)",
        };

        try {
            if (activeCandidate) {
                const updated = await mutations.updateCandidateProfile.mutateAsync({
                    id: activeCandidate.id,
                    data: payload,
                });
                setActiveCandidate(updated);
            } else {
                const created = await mutations.createCandidate.mutateAsync(payload);
                setActiveCandidate(created);
            }
            setActiveStep(2);
        } catch (err) {
            setFormError(
                err instanceof Error ? err.message : "Failed to save candidate profile"
            );
        }
    };

    const handleStep2Submit = async (values: Step2ScreeningValues) => {
        if (!activeCandidate) {
            setFormError("Please save or select a candidate in Step 1 first.");
            return;
        }
        setFormError(null);

        if (
            values.decision === "Pruning Rejected" &&
            !values.rejectionReason?.trim() &&
            !values.remarks?.trim()
        ) {
            setFormError(
                "A mandatory Reason is required when decision is Pruning Rejected."
            );
            return;
        }

        try {
            const updated = await mutations.saveScreening.mutateAsync({
                candidateId: activeCandidate.id,
                primaryRelevance: values.primaryRelevance,
                secondaryRelevance: values.secondaryRelevance,
                decision: values.decision as ScreeningDecision,
                remarks: values.remarks?.trim() || "",
                rejectionReason:
                    values.decision === "Pruning Rejected"
                        ? (values.rejectionReason || values.remarks || "").trim()
                        : null,
            });
            setActiveCandidate(updated);

            if (values.decision === "Pruning Rejected") {
                // Candidate is closed upon Pruning Rejected
                onClose();
            } else {
                setActiveStep(3);
            }
        } catch (err) {
            setFormError(
                err instanceof Error ? err.message : "Failed to save screening score"
            );
        }
    };

    const handleStep3Submit = async (
        values: Step3CallValues,
        openStep4AfterSave = false
    ) => {
        if (!activeCandidate) {
            setFormError("Please save or select a candidate in Step 1 first.");
            return;
        }
        setFormError(null);

        if (values.outcome === "Call Back" && !values.callbackDate) {
            setFormError("Callback Date is required when outcome is Call Back.");
            return;
        }

        try {
            const updated = await mutations.saveCallLog.mutateAsync({
                candidateId: activeCandidate.id,
                callDate: values.callDate,
                callTime: values.callTime || "",
                outcome: values.outcome as CallOutcome,
                remarks: values.remarks?.trim() || "",
                callbackDate:
                    values.outcome === "Call Back" ? values.callbackDate : null,
                callbackTime:
                    values.outcome === "Call Back" ? values.callbackTime : null,
                currentSalary:
                    values.outcome === "Interested" ? values.currentSalary : null,
                expectedSalary:
                    values.outcome === "Interested" ? values.expectedSalary : null,
                noticePeriod:
                    values.outcome === "Interested" ? values.noticePeriod : null,
                reasonForChange:
                    values.outcome === "Interested" ? values.reasonForChange : null,
            });
            setActiveCandidate(updated);
            onClose();
            if (openStep4AfterSave && onScheduleHrInterview) {
                onScheduleHrInterview(updated);
            }
        } catch (err) {
            setFormError(
                err instanceof Error ? err.message : "Failed to save screening call"
            );
        }
    };

    const handleSkipAndProceed = () => {
        setFormError(null);
        if (activeStep === 1) {
            if (!activeCandidate) {
                setFormError(
                    "Save basic Candidate Profile first (or open an existing candidate) before skipping to Step 2."
                );
                return;
            }
            setActiveStep(2);
        } else if (activeStep === 2) {
            setActiveStep(3);
        } else {
            onClose();
        }
    };

    const stepsMeta: Array<{ step: 1 | 2 | 3; label: string }> = [
        { step: 1, label: "1. Profile" },
        { step: 2, label: "2. Screening" },
        { step: 3, label: "3. Screening Call" },
    ];

    const isSubmitting =
        mutations.createCandidate.isPending ||
        mutations.updateCandidateProfile.isPending ||
        mutations.saveScreening.isPending ||
        mutations.saveCallLog.isPending;

    return (
        <>
            <SideDrawerForm
                open={drawer.type === "open"}
                onOpenChange={open => !open && onClose()}
                title={
                    activeCandidate
                        ? `${activeCandidate.candidateCode} — ${activeCandidate.candidateName}`
                        : "Add New Candidate (Steps 1–3)"
                }
                description="Enrollment, profile relevance scoring, and initial HR screening call."
                size="xl"
                footer={
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onClose}
                            disabled={isSubmitting}
                        >
                            Cancel
                        </Button>
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={handleSkipAndProceed}
                                disabled={isSubmitting || (activeStep === 1 && !activeCandidate)}
                            >
                                Skip and Proceed
                            </Button>
                            <Button
                                type="submit"
                                form={`rec-stepper-step-${activeStep}-form`}
                                disabled={isSubmitting}
                            >
                                {activeStep === 3
                                    ? "Submit and Finish"
                                    : "Submit and Proceed"}
                            </Button>
                        </div>
                    </div>
                }
            >
                {/* Stepper Header Bar (1 Profile, 2 Screening, 3 Screening Call) */}
                <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/30 p-1.5">
                    {stepsMeta.map(item => {
                        const isCurrent = activeStep === item.step;
                        const isCompleted =
                            (item.step === 1 && Boolean(activeCandidate)) ||
                            (item.step === 2 && Boolean(activeCandidate?.screening)) ||
                            (item.step === 3 &&
                                Boolean(activeCandidate?.callLogs.length));
                        const canJump = item.step === 1 || Boolean(activeCandidate);

                        return (
                            <button
                                key={item.step}
                                type="button"
                                disabled={!canJump}
                                onClick={() => canJump && setActiveStep(item.step)}
                                className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                                    isCurrent
                                        ? "bg-primary text-primary-foreground shadow-xs"
                                        : isCompleted
                                          ? "bg-background text-foreground hover:bg-muted"
                                          : "text-muted-foreground hover:bg-background/60"
                                } disabled:cursor-not-allowed disabled:opacity-50`}
                            >
                                {isCompleted && !isCurrent && (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                )}
                                <span>{item.label}</span>
                            </button>
                        );
                    })}
                </div>

                {formError && (
                    <Alert variant="destructive">
                        <AlertDescription>{formError}</AlertDescription>
                    </Alert>
                )}

                {/* ========================================================= */}
                {/* STEP 1: CANDIDATE PROFILE                                 */}
                {/* ========================================================= */}
                {activeStep === 1 && (
                    <div className="space-y-4">
                        {/* Top choice: Upload CV or Enter manually */}
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 p-3">
                            <div>
                                <div className="text-xs font-semibold">
                                    Profile Entry Mode
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    Upload a CV to auto-fill candidate fields or enter details
                                    manually.
                                </div>
                            </div>
                            <QuickFilter
                                options={[
                                    { value: "upload", label: "Upload CV" },
                                    { value: "bulk", label: "Bulk Upload CVs" },
                                    { value: "manual", label: "Enter Manually" },
                                ]}
                                value={entryMode}
                                onChange={v => setEntryMode(v as "upload" | "bulk" | "manual")}
                            />
                        </div>

                        {entryMode === "bulk" && (
                            <div className="space-y-3 rounded-lg border border-dashed bg-muted/15 p-4">
                                <div className="flex items-center justify-between">
                                    <Label
                                        htmlFor="rec-cv-bulk-upload-input"
                                        className="flex cursor-pointer items-center gap-2 text-sm font-semibold"
                                    >
                                        <FileUp className="h-4 w-4 text-primary" />
                                        Bulk Upload CVs (PDF, DOCX, Images)
                                    </Label>
                                    {bulkRunning && (
                                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            Processing batch…
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    Select multiple resumes to parse locally one-by-one using the selected Role &amp; Source below. Failed files will not block the rest.
                                </p>
                                <Input
                                    id="rec-cv-bulk-upload-input"
                                    type="file"
                                    multiple
                                    disabled={bulkRunning}
                                    accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp"
                                    onChange={e => {
                                        void handleBulkCvUpload(e.target.files);
                                        e.target.value = "";
                                    }}
                                />
                                {bulkItems.length > 0 && (
                                    <div className="max-h-52 space-y-1.5 overflow-y-auto pt-1">
                                        {bulkItems.map((item, idx) => (
                                            <div
                                                key={`${item.fileName}-${idx}`}
                                                className="flex items-center justify-between gap-2 rounded border bg-background px-2.5 py-1.5 text-xs"
                                            >
                                                <span className="min-w-0 truncate font-medium">
                                                    {item.fileName}
                                                </span>
                                                <div className="flex shrink-0 items-center gap-2">
                                                    <span className="max-w-[200px] truncate text-[11px] text-muted-foreground">
                                                        {item.detail}
                                                    </span>
                                                    <Badge
                                                        variant={
                                                            item.status === "added"
                                                                ? "default"
                                                                : item.status === "failed"
                                                                  ? "destructive"
                                                                  : "secondary"
                                                        }
                                                        className="h-5 px-1.5 text-[10px] capitalize"
                                                    >
                                                        {item.status}
                                                    </Badge>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {entryMode === "upload" && (
                            <div className="rounded-lg border border-dashed bg-muted/15 p-4 space-y-2">
                                <div className="flex items-center justify-between">
                                    <Label
                                        htmlFor="rec-cv-upload-input"
                                        className="flex items-center gap-2 text-sm font-semibold cursor-pointer"
                                    >
                                        <FileUp className="h-4 w-4 text-primary" />
                                        Upload CV (PDF or Word)
                                    </Label>
                                    {parsingCv && (
                                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            Reading CV...
                                        </span>
                                    )}
                                </div>
                                <Input
                                    id="rec-cv-upload-input"
                                    type="file"
                                    accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp"
                                    onChange={e => {
                                        const file = e.target.files?.[0];
                                        if (file) void handleCvUpload(file);
                                    }}
                                />
                                {cvFileName && (
                                    <p className="text-xs text-muted-foreground">
                                        Attached CV:{" "}
                                        <strong className="font-mono">{cvFileName}</strong>
                                    </p>
                                )}
                            </div>
                        )}

                        {cvParsedBanner && (
                            <Alert className={cvParseInfo?.warnings?.length ? "border-amber-300 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30" : "border-primary/40 bg-primary/5"}>
                                <Sparkles className="h-4 w-4 text-primary" />
                                <AlertDescription className="space-y-1 text-xs font-medium">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span>Details read from CV. Verify before saving.</span>
                                        {cvParseInfo && (
                                            <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                                                {cvParseInfo.method}
                                                {cvParseInfo.ocrUsed ? " + OCR" : ""}
                                                {cvParseInfo.llmUsed ? " + Claude" : " · Local"}
                                            </Badge>
                                        )}
                                    </div>
                                    {cvParseInfo && cvParseInfo.missingFields.length > 0 && (
                                        <p className="text-[11px] font-normal text-amber-700 dark:text-amber-300">
                                            Missing / review needed: {cvParseInfo.missingFields.join(", ")}
                                        </p>
                                    )}
                                    {cvParseInfo && cvParseInfo.warnings.length > 0 && (
                                        <p className="text-[11px] font-normal text-amber-700 dark:text-amber-300">
                                            {cvParseInfo.warnings.join(" · ")}
                                        </p>
                                    )}
                                </AlertDescription>
                            </Alert>
                        )}

                        <Form {...step1Form}>
                            <form
                                id="rec-stepper-step-1-form"
                                onSubmit={step1Form.handleSubmit(handleStep1Submit)}
                                className="space-y-4"
                            >
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                    <SelectField<Step1ProfileValues, "vacancyId">
                                        control={step1Form.control}
                                        name="vacancyId"
                                        label="Role (Active + Finalized JD) *"
                                        options={roleSelectOptions}
                                        placeholder="Select Role"
                                        valueType="string"
                                    />

                                    <SelectField<Step1ProfileValues, "source">
                                        control={step1Form.control}
                                        name="source"
                                        label="Source *"
                                        options={sourceSelectOptions}
                                        placeholder="Select Source"
                                        valueType="string"
                                    />
                                </div>

                                {watchedSource === "Employee Referral" && (
                                    <SelectField<Step1ProfileValues, "referrer">
                                        control={step1Form.control}
                                        name="referrer"
                                        label="Referrer (Employee) *"
                                        options={referrerSelectOptions}
                                        placeholder="Select Referring Employee"
                                        valueType="string"
                                    />
                                )}

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                    <FieldWrapper<Step1ProfileValues, "startDate">
                                        control={step1Form.control}
                                        name="startDate"
                                        label="Start Date *"
                                    >
                                        {field => (
                                            <DateInput
                                                value={field.value}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <SelectField<Step1ProfileValues, "assignedHr">
                                        control={step1Form.control}
                                        name="assignedHr"
                                        label="Assigned HR"
                                        options={hrSelectOptions}
                                        placeholder="Select Assigned HR"
                                        valueType="string"
                                    />
                                </div>

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-start">
                                    <FieldWrapper<Step1ProfileValues, "candidateName">
                                        control={step1Form.control}
                                        name="candidateName"
                                        label={renderLabelWithAutoTag(
                                            "Candidate Name *",
                                            "candidateName"
                                        )}
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Full Name"
                                                {...field}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <FieldWrapper<Step1ProfileValues, "contactNo">
                                        control={step1Form.control}
                                        name="contactNo"
                                        label={renderLabelWithAutoTag(
                                            "Contact No. (WhatsApp) *",
                                            "contactNo"
                                        )}
                                    >
                                        {field => (
                                            <Input
                                                placeholder="10-digit WhatsApp No."
                                                {...field}
                                                onBlur={() => {
                                                    field.onBlur();
                                                    const dup = findDuplicateCandidate(
                                                        candidates,
                                                        step1Form.getValues("email"),
                                                        field.value,
                                                        activeCandidate?.id
                                                    );
                                                    if (dup) setDuplicateMatch(dup);
                                                }}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <FieldWrapper<Step1ProfileValues, "email">
                                        control={step1Form.control}
                                        name="email"
                                        label={renderLabelWithAutoTag(
                                            "Email *",
                                            "email"
                                        )}
                                    >
                                        {field => (
                                            <Input
                                                type="email"
                                                placeholder="name@example.com"
                                                {...field}
                                                onBlur={() => {
                                                    field.onBlur();
                                                    const dup = findDuplicateCandidate(
                                                        candidates,
                                                        field.value,
                                                        step1Form.getValues("contactNo"),
                                                        activeCandidate?.id
                                                    );
                                                    if (dup) setDuplicateMatch(dup);
                                                }}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-start">
                                    <FieldWrapper<Step1ProfileValues, "employer">
                                        control={step1Form.control}
                                        name="employer"
                                        label={renderLabelWithAutoTag(
                                            "Employer *",
                                            "employer"
                                        )}
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Current employer"
                                                {...field}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <FieldWrapper<Step1ProfileValues, "designation">
                                        control={step1Form.control}
                                        name="designation"
                                        label={renderLabelWithAutoTag(
                                            "Designation *",
                                            "designation"
                                        )}
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Current designation"
                                                {...field}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <FieldWrapper<Step1ProfileValues, "companyTurnover">
                                        control={step1Form.control}
                                        name="companyTurnover"
                                        label="Co. T.O. (Optional)"
                                    >
                                        {field => (
                                            <Input
                                                placeholder="e.g. 50 Cr"
                                                value={field.value ?? ""}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-start">
                                    <FieldWrapper<Step1ProfileValues, "annualSalary">
                                        control={step1Form.control}
                                        name="annualSalary"
                                        label="Annual Salary (Optional)"
                                    >
                                        {field => (
                                            <NumberInput
                                                step={10000}
                                                placeholder="[AMOUNT]"
                                                value={field.value}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <FieldWrapper<Step1ProfileValues, "experience">
                                        control={step1Form.control}
                                        name="experience"
                                        label={renderLabelWithAutoTag(
                                            "Experience (Years) *",
                                            "experience"
                                        )}
                                    >
                                        {field => (
                                            <NumberInput
                                                step={0.5}
                                                min={0}
                                                placeholder="0"
                                                value={field.value}
                                                onChange={v => field.onChange(v ?? 0)}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <FieldWrapper<Step1ProfileValues, "education">
                                        control={step1Form.control}
                                        name="education"
                                        label={renderLabelWithAutoTag(
                                            "Education (Optional)",
                                            "education"
                                        )}
                                    >
                                        {field => (
                                            <Input
                                                placeholder="e.g. B.E. Mechanical"
                                                value={field.value ?? ""}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>

                                {/* Manual Text Inputs for Current Location & Preferred Location (Requirement 3) */}
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                    <FieldWrapper<Step1ProfileValues, "currentLocation">
                                        control={step1Form.control}
                                        name="currentLocation"
                                        label="Current Location"
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Optional — enter current location"
                                                {...field}
                                                value={field.value ?? ""}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <FieldWrapper<Step1ProfileValues, "preferredLocation">
                                        control={step1Form.control}
                                        name="preferredLocation"
                                        label="Preferred Location"
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Optional — enter preferred location"
                                                {...field}
                                                value={field.value ?? ""}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>

                                {entryMode === "manual" && (
                                    <div className="space-y-1.5">
                                        <Label htmlFor="rec-manual-cv-input">
                                            Upload CV (PDF or Word)
                                        </Label>
                                        <Input
                                            id="rec-manual-cv-input"
                                            type="file"
                                            accept=".pdf,.doc,.docx"
                                            onChange={e => {
                                                const file = e.target.files?.[0];
                                                if (file) setCvFileName(file.name);
                                            }}
                                        />
                                        {cvFileName && (
                                            <p className="text-xs text-muted-foreground">
                                                Attached CV:{" "}
                                                <strong className="font-mono">
                                                    {cvFileName}
                                                </strong>
                                            </p>
                                        )}
                                    </div>
                                )}

                                {!activeCandidate && (
                                    <FieldWrapper<Step1ProfileValues, "initialNote">
                                        control={step1Form.control}
                                        name="initialNote"
                                        label="Initial Note"
                                    >
                                        {field => (
                                            <Textarea
                                                rows={2}
                                                placeholder="Becomes the first activity log line..."
                                                value={field.value ?? ""}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>
                                )}
                            </form>
                        </Form>
                    </div>
                )}

                {/* ========================================================= */}
                {/* STEP 2: CANDIDATE SCREENING                               */}
                {/* ========================================================= */}
                {activeStep === 2 && (
                    <Form {...step2Form}>
                        <form
                            id="rec-stepper-step-2-form"
                            onSubmit={step2Form.handleSubmit(handleStep2Submit)}
                            className="space-y-4"
                        >
                            {activeCandidate && (
                                <div className="flex items-center justify-between rounded-md border bg-muted/20 px-3.5 py-2.5 text-xs">
                                    <div>
                                        <span className="font-mono font-bold text-primary">
                                            {activeCandidate.candidateCode}
                                        </span>{" "}
                                        · <strong>{activeCandidate.candidateName}</strong> (
                                        {activeCandidate.appliedRole})
                                    </div>
                                    <div className="text-muted-foreground">
                                        Exp: <strong>{activeCandidate.experience} yrs</strong>
                                    </div>
                                </div>
                            )}

                            <RatingInput
                                label="Primary Relevance (1–5)"
                                required
                                value={watchedPrimary}
                                onChange={v =>
                                    step2Form.setValue("primaryRelevance", v, {
                                        shouldValidate: true,
                                    })
                                }
                                helperText="Core technical / functional fit against the finalized JD."
                            />

                            <RatingInput
                                label="Secondary Relevance (1–5)"
                                required
                                value={watchedSecondary}
                                onChange={v =>
                                    step2Form.setValue("secondaryRelevance", v, {
                                        shouldValidate: true,
                                    })
                                }
                                helperText="Industry background, experience bracket, and location stability."
                            />

                            <div className="flex items-center justify-between rounded-md border bg-muted/30 px-4 py-3">
                                <div>
                                    <div className="text-xs text-muted-foreground">
                                        Overall Score (Auto Average to 1 Decimal)
                                    </div>
                                    <div className="text-xs text-muted-foreground">
                                        (Primary + Secondary) / 2
                                    </div>
                                </div>
                                <div className="text-2xl font-bold tabular-nums text-primary">
                                    {overallScreeningScore.toFixed(1)} / 5.0
                                </div>
                            </div>

                            <SelectField<Step2ScreeningValues, "decision">
                                control={step2Form.control}
                                name="decision"
                                label="Decision *"
                                options={decisionSelectOptions}
                                placeholder="Select Decision"
                                valueType="string"
                            />

                            {watchedDecision === "Pruning Rejected" && (
                                <FieldWrapper<Step2ScreeningValues, "rejectionReason">
                                    control={step2Form.control}
                                    name="rejectionReason"
                                    label="Rejection Reason (Mandatory — Closes Candidate) *"
                                >
                                    {field => (
                                        <Textarea
                                            rows={2}
                                            placeholder="Specify why the profile is rejected in pruning..."
                                            value={field.value ?? ""}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>
                            )}

                            <FieldWrapper<Step2ScreeningValues, "remarks">
                                control={step2Form.control}
                                name="remarks"
                                label="Remarks"
                            >
                                {field => (
                                    <Textarea
                                        rows={3}
                                        placeholder="Screening observations..."
                                        value={field.value ?? ""}
                                        onChange={field.onChange}
                                    />
                                )}
                            </FieldWrapper>
                        </form>
                    </Form>
                )}

                {/* ========================================================= */}
                {/* STEP 3: SCREENING CALL                                    */}
                {/* ========================================================= */}
                {activeStep === 3 && (
                    <Form {...step3Form}>
                        <form
                            id="rec-stepper-step-3-form"
                            onSubmit={step3Form.handleSubmit(v =>
                                handleStep3Submit(v, false)
                            )}
                            className="space-y-4"
                        >
                            {activeCandidate && (
                                <div className="flex items-center justify-between rounded-md border bg-muted/20 px-3.5 py-2.5 text-xs">
                                    <div>
                                        <span className="font-mono font-bold text-primary">
                                            {activeCandidate.candidateCode}
                                        </span>{" "}
                                        · <strong>{activeCandidate.candidateName}</strong> ·{" "}
                                        <span className="font-mono">
                                            {activeCandidate.contactNo}
                                        </span>
                                    </div>
                                    <div>
                                        Relevance Score:{" "}
                                        <strong>
                                            {activeCandidate.screening
                                                ? `${activeCandidate.screening.overallScore.toFixed(1)}/5`
                                                : "Skipped"}
                                        </strong>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                <FieldWrapper<Step3CallValues, "callDate">
                                    control={step3Form.control}
                                    name="callDate"
                                    label="Call Date *"
                                >
                                    {field => (
                                        <DateInput
                                            value={field.value}
                                            onChange={field.onChange}
                                        />
                                    )}
                                </FieldWrapper>
                            </div>

                            <SelectField<Step3CallValues, "outcome">
                                control={step3Form.control}
                                name="outcome"
                                label="Call Outcome *"
                                options={callOutcomeSelectOptions}
                                placeholder="Select Call Outcome"
                                valueType="string"
                            />

                            {/* Call Back conditional fields (Section 6 Step 3) */}
                            {watchedCallOutcome === "Call Back" && (
                                <div className="rounded-md border bg-muted/20 p-3.5 space-y-3">
                                    <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                                        <CalendarClock className="h-4 w-4" />
                                        Schedule Call Back (Candidate will appear in Today&apos;s
                                        Calls on that date)
                                    </div>
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                                        <FieldWrapper<Step3CallValues, "callbackDate">
                                            control={step3Form.control}
                                            name="callbackDate"
                                            label="Callback Date *"
                                        >
                                            {field => (
                                                <DateInput
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        </FieldWrapper>

                                        <FieldWrapper<Step3CallValues, "callbackTime">
                                            control={step3Form.control}
                                            name="callbackTime"
                                            label="Callback Time *"
                                        >
                                            {field => (
                                                <Input
                                                    type="time"
                                                    value={field.value ?? "15:00"}
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </div>
                                </div>
                            )}

                            {/* Interested conditional fields (Section 6 Step 3) */}
                            {watchedCallOutcome === "Interested" && (
                                <div className="rounded-md border bg-muted/20 p-3.5 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                            <UserCheck className="h-4 w-4" />
                                            Candidate Interested — Compensation &amp; Notice Details
                                        </span>
                                        <Button
                                            type="button"
                                            size="sm"
                                            onClick={step3Form.handleSubmit(v =>
                                                handleStep3Submit(v, true)
                                            )}
                                            disabled={isSubmitting}
                                        >
                                            Schedule HR Interview (Step 4)
                                        </Button>
                                    </div>
                                    <Separator />
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-start">
                                        <FieldWrapper<Step3CallValues, "currentSalary">
                                            control={step3Form.control}
                                            name="currentSalary"
                                            label="Current Salary (₹)"
                                        >
                                            {field => (
                                                <NumberInput
                                                    step={10000}
                                                    placeholder="[AMOUNT]"
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        </FieldWrapper>

                                        <FieldWrapper<Step3CallValues, "expectedSalary">
                                            control={step3Form.control}
                                            name="expectedSalary"
                                            label="Expected Salary (₹)"
                                        >
                                            {field => (
                                                <NumberInput
                                                    step={10000}
                                                    placeholder="[AMOUNT]"
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        </FieldWrapper>

                                        <FieldWrapper<Step3CallValues, "noticePeriod">
                                            control={step3Form.control}
                                            name="noticePeriod"
                                            label="Notice Period"
                                        >
                                            {field => (
                                                <Input
                                                    placeholder="e.g. 30 Days"
                                                    value={field.value ?? ""}
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </div>

                                    <FieldWrapper<Step3CallValues, "reasonForChange">
                                        control={step3Form.control}
                                        name="reasonForChange"
                                        label="Reason for Change"
                                    >
                                        {field => (
                                            <Input
                                                placeholder="Why is the candidate looking for a change?"
                                                value={field.value ?? ""}
                                                onChange={field.onChange}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>
                            )}

                            {watchedCallOutcome === "Not Interested" && (
                                <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                                    Selecting <strong>Not Interested</strong> will automatically
                                    mark the candidate as closed.
                                </p>
                            )}

                            <FieldWrapper<Step3CallValues, "remarks">
                                control={step3Form.control}
                                name="remarks"
                                label="Call Remarks"
                            >
                                {field => (
                                    <Textarea
                                        rows={3}
                                        placeholder="Notes from the screening call..."
                                        value={field.value ?? ""}
                                        onChange={field.onChange}
                                    />
                                )}
                            </FieldWrapper>
                        </form>
                    </Form>
                )}
            </SideDrawerForm>

            {/* Duplicate Candidate Popup (Section 6 Step 1) */}
            <DuplicateCandidateDialog
                duplicate={duplicateMatch}
                onCancel={() => setDuplicateMatch(null)}
                onOpenExistingRecord={existing => {
                    setDuplicateMatch(null);
                    onClose();
                    onOpenExistingCandidate(existing.id);
                }}
            />
        </>
    );
}
