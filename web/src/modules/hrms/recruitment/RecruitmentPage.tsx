import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, MoreHorizontal, Plus } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardAction,
    CardContent,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QuickFilter } from "@/components/ui/quick-filter";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentUser } from "@/hooks/api/useAuth";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { toast } from "sonner";
import { DEFAULT_VACANCY_FUNCTIONS, RECRUITMENT_TABS } from "./constants";
import {
    filterCandidatesForRole,
    getRecruitmentRolePermissions,
    resolveRecruitmentRole,
} from "./permissions";
import { SAMPLE_LOCATIONS } from "./repository";
import type {
    Candidate,
    InterviewRound,
    RecruitmentTab,
    Referral,
    SearchLogReference,
    TargetCompanyReference,
    Vacancy,
    WhatsAppTemplate,
} from "./types";
import {
    useRecruitmentMasterOptions,
    useRecruitmentMutations,
    useRecruitmentSnapshot,
} from "./useRecruitment";
import {
    buildEntityByIdMap,
    buildVacancySeatSummaryMap,
    buildWaMeUrl,
    calculateDaysOpen,
    downloadRecruitmentCsv,
    formatAmountOrPlaceholder,
    formatDdMmYyyy,
    formatSalaryRangeDisplay,
    interpolateWhatsAppTemplate,
} from "./utils";
import { CandidateDetailPage } from "./components/CandidateDetailPage";
import { CandidatesTab } from "./components/CandidatesTab";
import {
    CandidateStageDrawers,
    type CandidateStageDrawerState,
} from "./components/CandidateStageDrawers";
import {
    CandidateStepperDrawer,
    type CandidateStepperDrawerState,
} from "./components/CandidateStepperDrawer";
import {
    FilledArchiveTab,
    type ArchiveSubView,
} from "./components/FilledArchiveTab";
import {
    InterviewsTab,
    type FlattenedInterviewRow,
} from "./components/InterviewsTab";
import {
    ReferenceTab,
    type ReferenceLocationRow,
    type ReferenceSubView,
} from "./components/ReferenceTab";
import {
    ReferralsTab,
    type EnrichedReferralRow,
} from "./components/ReferralsTab";
import {
    TodaysCallsTab,
    type TodaysCallRow,
} from "./components/TodaysCallsTab";
import { VacanciesTab } from "./components/VacanciesTab";
import {
    ProgressiveCandidateDrawer,
} from "./components/ProgressiveCandidateDrawer";
import {
    VacancyDrawerForms,
    type VacancyDrawerState,
} from "./components/VacancyDrawerForms";
import { VacancyViewPage } from "./components/VacancyViewPage";
import { WhatsAppTemplatesTab } from "./components/WhatsAppTemplatesTab";

const VALID_TAB_KEYS = new Set<RecruitmentTab>(
    RECRUITMENT_TABS.map(t => t.key)
);

const CLOSED_VACANCY_DRAWER: VacancyDrawerState = { type: "closed" };
const CLOSED_STEPPER_DRAWER: CandidateStepperDrawerState = { type: "closed" };
const CLOSED_STAGE_DRAWER: CandidateStageDrawerState = { type: "closed" };
const EMPTY_ARRAY: never[] = [];

export default function RecruitmentPage() {
    const { data: currentUser } = useCurrentUser();
    const activeRole = resolveRecruitmentRole(currentUser);
    const perms = getRecruitmentRolePermissions(activeRole);
    const currentUserName =
        currentUser?.name && currentUser.name !== "-"
            ? currentUser.name
            : "Mamta (MK - HR)";

    const {
        activeTab: persistedTab,
        setActiveTab: setPersistedTab,
        search,
        setSearch,
    } = usePersistentTableState<RecruitmentTab>({
        storageKey: "recruitment:table-state",
        defaultTab: "vacancies",
    });

    const [searchParams, setSearchParams] = useSearchParams();
    const activeTab: RecruitmentTab = VALID_TAB_KEYS.has(persistedTab)
        ? persistedTab
        : "vacancies";

    const selectedVacancyId = searchParams.get("vacancy");
    const selectedCandidateId = searchParams.get("candidate");
    const filterVacancyId = searchParams.get("filterVacancyId");
    const filterStage = searchParams.get("filterStage");
    const presetVacancyId = searchParams.get("presetVacancyId");

    const setSelectedVacancyId = useCallback(
        (vacancyId: string | null) => {
            setSearchParams(
                prev => {
                    const copy = new URLSearchParams(prev);
                    if (vacancyId) {
                        copy.set("vacancy", vacancyId);
                    } else {
                        copy.delete("vacancy");
                    }
                    return copy;
                },
                { replace: true }
            );
        },
        [setSearchParams]
    );

    const setSelectedCandidateId = useCallback(
        (candidateId: string | null) => {
            setSearchParams(
                prev => {
                    const copy = new URLSearchParams(prev);
                    if (candidateId) {
                        copy.set("candidate", candidateId);
                    } else {
                        copy.delete("candidate");
                    }
                    return copy;
                },
                { replace: true }
            );
        },
        [setSearchParams]
    );

    const { data: snapshot, isLoading, error } = useRecruitmentSnapshot();
    const { employeeOptions, hrOptions, directorOptions } =
        useRecruitmentMasterOptions();
    const mutations = useRecruitmentMutations();

    const [vacancyDrawer, setVacancyDrawer] = useState<VacancyDrawerState>(
        CLOSED_VACANCY_DRAWER
    );
    const [deleteTarget, setDeleteTarget] = useState<
        { type: "vacancy"; id: string; label: string } | { type: "candidate"; id: string; label: string } | null
    >(null);
    const [todayActionMode, setTodayActionMode] = useState<"calls" | "interviews">("calls");
    const [secondarySheet, setSecondarySheet] = useState<
        "referrals" | "whatsapp-templates" | "reference" | null
    >(null);
    const [candidateStepperDrawer, setCandidateStepperDrawer] =
        useState<CandidateStepperDrawerState>(CLOSED_STEPPER_DRAWER);
    const [candidateStageDrawer, setCandidateStageDrawer] =
        useState<CandidateStageDrawerState>(CLOSED_STAGE_DRAWER);

    const filteredVacanciesRef = useRef<Vacancy[]>([]);
    const filteredCandidatesRef = useRef<Candidate[]>([]);
    const filteredCallsRef = useRef<TodaysCallRow[]>([]);
    const filteredInterviewsRef = useRef<FlattenedInterviewRow[]>([]);
    const filteredReferralsRef = useRef<EnrichedReferralRow[]>([]);
    const filteredTemplatesRef = useRef<WhatsAppTemplate[]>([]);
    const referenceExportRef = useRef<{
        subView: ReferenceSubView;
        locations: ReferenceLocationRow[];
        companies: TargetCompanyReference[];
        logs: SearchLogReference[];
    }>({
        subView: "locations",
        locations: [],
        companies: [],
        logs: [],
    });
    const archiveExportRef = useRef<{
        subView: ArchiveSubView;
        vacancies: Vacancy[];
        candidates: Candidate[];
    }>({
        subView: "filled-vacancies",
        vacancies: [],
        candidates: [],
    });

    const vacancies = snapshot?.vacancies ?? EMPTY_ARRAY;
    const candidates = snapshot?.candidates ?? EMPTY_ARRAY;
    const referrals = snapshot?.referrals ?? EMPTY_ARRAY;
    const whatsappTemplates = snapshot?.whatsappTemplates ?? EMPTY_ARRAY;
    const targetCompanies = snapshot?.targetCompanies ?? EMPTY_ARRAY;
    const searchLogs = snapshot?.searchLogs ?? EMPTY_ARRAY;
    const customFunctions = snapshot?.customFunctions ?? DEFAULT_VACANCY_FUNCTIONS;

    // O(1) Lookup Maps built in single O(n) passes
    const { vacanciesById, reportingToByVacancyId } = useMemo(() => {
        const byId = new Map<string, Vacancy>();
        const reportingMap = new Map<string, string>();
        for (const v of vacancies) {
            byId.set(v.id, v);
            reportingMap.set(v.id, v.reportingTo);
        }
        return { vacanciesById: byId, reportingToByVacancyId: reportingMap };
    }, [vacancies]);

    const candidatesById = useMemo(
        () => buildEntityByIdMap(candidates),
        [candidates]
    );

    const referralByCandidateId = useMemo(() => {
        const map = new Map<string, Referral>();
        for (const r of referrals) {
            map.set(r.candidateId, r);
        }
        return map;
    }, [referrals]);

    const templatesByTargetStatus = useMemo(() => {
        const map = new Map<string, WhatsAppTemplate>();
        for (const t of whatsappTemplates) {
            if (!map.has(t.targetStatus)) {
                map.set(t.targetStatus, t);
            }
        }
        return map;
    }, [whatsappTemplates]);

    const seatSummaryByVacancyId = useMemo(
        () => buildVacancySeatSummaryMap(vacancies, candidates),
        [vacancies, candidates]
    );

    const candidateCountByVacancy = useMemo(() => {
        const map = new Map<string, number>();
        for (const c of candidates) {
            map.set(c.vacancyId, (map.get(c.vacancyId) || 0) + 1);
        }
        return map;
    }, [candidates]);

    const roleFilteredCandidates = useMemo(
        () =>
            filterCandidatesForRole(
                candidates,
                activeRole,
                currentUserName,
                reportingToByVacancyId
            ),
        [candidates, activeRole, currentUserName, reportingToByVacancyId]
    );

    // Automatically open Add New Candidate drawer when navigated with ?presetVacancyId=...
    useEffect(() => {
        if (activeTab === "candidates" && presetVacancyId && perms.isHr) {
            setCandidateStepperDrawer({
                type: "open",
                initialStep: 1,
                presetVacancyId,
            });
            setSearchParams(
                prev => {
                    const copy = new URLSearchParams(prev);
                    copy.delete("presetVacancyId");
                    return copy;
                },
                { replace: true }
            );
        }
    }, [activeTab, presetVacancyId, perms.isHr, setSearchParams]);

    // O(1) Detail entity lookups
    const selectedVacancy = selectedVacancyId
        ? vacanciesById.get(selectedVacancyId) ?? null
        : null;

    const selectedCandidate = selectedCandidateId
        ? candidatesById.get(selectedCandidateId) ?? null
        : null;

    const selectedCandidateVacancy = selectedCandidate
        ? vacanciesById.get(selectedCandidate.vacancyId) ?? null
        : null;

    const selectedCandidateReferral = selectedCandidate
        ? referralByCandidateId.get(selectedCandidate.id) ?? null
        : null;

    const handleAddCandidateForVacancy = useCallback(
        (vacancyId: string) => {
            setSelectedVacancyId(null);
            setSelectedCandidateId(null);
            setPersistedTab("candidates");
            setCandidateStepperDrawer({
                type: "open",
                initialStep: 1,
                presetVacancyId: vacancyId,
            });
        },
        [setSelectedVacancyId, setSelectedCandidateId, setPersistedTab]
    );

    const handleNavigateToCandidatesWithFilter = useCallback(
        (vacancyId: string, stageBucket: string) => {
            setSelectedVacancyId(null);
            setSelectedCandidateId(null);
            setPersistedTab("candidates");
            setSearchParams(
                prev => {
                    const copy = new URLSearchParams(prev);
                    copy.set("tab", "candidates");
                    copy.set("filterVacancyId", vacancyId);
                    copy.set("filterStage", stageBucket);
                    copy.delete("vacancy");
                    copy.delete("candidate");
                    return copy;
                },
                { replace: true }
            );
        },
        [
            setSelectedVacancyId,
            setSelectedCandidateId,
            setPersistedTab,
            setSearchParams,
        ]
    );

    const handleClearExternalCandidateFilters = useCallback(() => {
        setSearchParams(
            prev => {
                const copy = new URLSearchParams(prev);
                copy.delete("filterVacancyId");
                copy.delete("filterStage");
                return copy;
            },
            { replace: true }
        );
    }, [setSearchParams]);

    const handleSendHoldWhatsApp = useCallback(
        (candidate: Candidate, vacancy: Vacancy) => {
            const holdTemplate =
                templatesByTargetStatus.get("Vacancy On Hold")?.body ||
                "Dear {{candidateName}}, hiring for {{role}} at {{company}} has been temporarily placed on hold. We have retained your shortlisted profile on priority.";
            const text = interpolateWhatsAppTemplate(holdTemplate, {
                candidateName: candidate.candidateName,
                role: vacancy.position,
            });
            mutations.logWhatsAppMessage.mutate({
                candidateId: candidate.id,
                templateTitle: "Vacancy Placed On Hold Update",
                recipient: candidate.contactNo,
                body: text,
            });
            window.open(
                buildWaMeUrl(candidate.contactNo, text),
                "_blank",
                "noopener,noreferrer"
            );
        },
        [templatesByTargetStatus, mutations.logWhatsAppMessage]
    );

    const handleSendCandidateWhatsApp = useCallback((candidate: Candidate) => {
        setCandidateStageDrawer({
            type: "send-whatsapp",
            candidate,
        });
    }, []);

    const handleOpenInterviewRoundDrawer = useCallback(
        (candidate: Candidate, round: InterviewRound) => {
            if (round === "HR") {
                setCandidateStageDrawer({ type: "step-4-hr", candidate });
            } else if (round === "Technical") {
                setCandidateStageDrawer({ type: "step-5-technical", candidate });
            } else {
                setCandidateStageDrawer({ type: "step-6-director", candidate });
            }
        },
        []
    );

    const handleStageActionFromRowMenu = useCallback(
        (
            action:
                | "schedule-interview"
                | "upload-documents"
                | "release-offer"
                | "mark-joined"
                | "close-candidate",
            candidate: Candidate
        ) => {
            if (action === "schedule-interview") {
                let targetRound: InterviewRound = "HR";
                if (activeRole === "Team Leader") targetRound = "Technical";
                else if (activeRole === "Director") targetRound = "Director";
                else if (
                    candidate.currentStatus ===
                        "Selected for Director Interview" ||
                    candidate.stageBucket === "With Director"
                ) {
                    targetRound = "Director";
                } else if (
                    candidate.currentStatus === "Shortlisted" ||
                    candidate.stageBucket === "HR Shortlisted" ||
                    candidate.stageBucket === "With Team Leader"
                ) {
                    targetRound = "Technical";
                }
                handleOpenInterviewRoundDrawer(candidate, targetRound);
            } else if (action === "upload-documents") {
                setCandidateStageDrawer({
                    type: "step-8-joining",
                    candidate,
                    focusDocumentsOnly: true,
                });
            } else if (action === "release-offer") {
                setCandidateStageDrawer({
                    type: "step-7-offer",
                    candidate,
                });
            } else if (action === "mark-joined") {
                setCandidateStageDrawer({
                    type: "step-8-joining",
                    candidate,
                });
            } else if (action === "close-candidate") {
                setCandidateStageDrawer({
                    type: "step-10-closure",
                    candidate,
                });
            }
        },
        [activeRole, handleOpenInterviewRoundDrawer]
    );

    const handleNavigateToVacancyDetail = useCallback(
        (vacancyId: string) => {
            setSelectedCandidateId(null);
            setPersistedTab("vacancies");
            setSelectedVacancyId(vacancyId);
        },
        [setSelectedCandidateId, setPersistedTab, setSelectedVacancyId]
    );

    const handleNavigateToCandidateDetail = useCallback(
        (candidateId: string) => {
            setSelectedVacancyId(null);
            setPersistedTab("candidates");
            setSelectedCandidateId(candidateId);
        },
        [setSelectedVacancyId, setPersistedTab, setSelectedCandidateId]
    );

    const handleClearSelectedVacancy = useCallback(
        () => setSelectedVacancyId(null),
        [setSelectedVacancyId]
    );

    const handleClearSelectedCandidate = useCallback(
        () => setSelectedCandidateId(null),
        [setSelectedCandidateId]
    );

    const handleFilteredVacanciesChange = useCallback((rows: Vacancy[]) => {
        filteredVacanciesRef.current = rows;
    }, []);

    const handleFilteredCandidatesChange = useCallback((rows: Candidate[]) => {
        filteredCandidatesRef.current = rows;
    }, []);

    const handleFilteredCallsChange = useCallback((rows: TodaysCallRow[]) => {
        filteredCallsRef.current = rows;
    }, []);

    const handleFilteredInterviewsChange = useCallback(
        (rows: FlattenedInterviewRow[]) => {
            filteredInterviewsRef.current = rows;
        },
        []
    );

    const handleFilteredReferralsChange = useCallback(
        (rows: EnrichedReferralRow[]) => {
            filteredReferralsRef.current = rows;
        },
        []
    );

    const handleFilteredTemplatesChange = useCallback(
        (rows: WhatsAppTemplate[]) => {
            filteredTemplatesRef.current = rows;
        },
        []
    );

    const handleReferenceExportSnapshotChange = useCallback(
        (payload: {
            subView: ReferenceSubView;
            locations: ReferenceLocationRow[];
            companies: TargetCompanyReference[];
            logs: SearchLogReference[];
        }) => {
            referenceExportRef.current = payload;
        },
        []
    );

    const handleArchiveExportSnapshotChange = useCallback(
        (payload: {
            subView: ArchiveSubView;
            vacancies: Vacancy[];
            candidates: Candidate[];
        }) => {
            archiveExportRef.current = payload;
        },
        []
    );

    const handleLogCallFromQueue = useCallback((candidate: Candidate) => {
        setCandidateStepperDrawer({
            type: "open",
            initialStep: 3,
            candidate,
        });
    }, []);

    const handleRescheduleCallFromQueue = useCallback(
        (candidate: Candidate) => {
            setCandidateStageDrawer({
                type: "reschedule-call",
                candidate,
            });
        },
        []
    );

    const handleUpdateReferralPayout = useCallback(
        (referral: Referral, candidate: Candidate | null) => {
            setCandidateStageDrawer({
                type: "step-9-referral",
                referral,
                candidate,
            });
        },
        []
    );

    const handleReopenCandidate = useCallback(
        (candidateId: string, reason: string) => {
            mutations.reopenCandidate.mutate({ candidateId, reason });
        },
        [mutations.reopenCandidate]
    );

    const handleAddVacancyNote = useCallback(
        (note: string) => {
            if (!selectedVacancyId) return;
            mutations.addVacancyNote.mutate({
                vacancyId: selectedVacancyId,
                note,
            });
        },
        [selectedVacancyId, mutations.addVacancyNote]
    );

    const handleAddCandidateNote = useCallback(
        (note: string) => {
            if (!selectedCandidateId) return;
            mutations.addCandidateNote.mutate({
                candidateId: selectedCandidateId,
                note,
            });
        },
        [selectedCandidateId, mutations.addCandidateNote]
    );

    const handleCloseVacancyDrawer = useCallback(
        () => setVacancyDrawer(CLOSED_VACANCY_DRAWER),
        []
    );

    const handleCloseCandidateStepper = useCallback(
        () => setCandidateStepperDrawer(CLOSED_STEPPER_DRAWER),
        []
    );

    const handleCloseCandidateStage = useCallback(
        () => setCandidateStageDrawer(CLOSED_STAGE_DRAWER),
        []
    );

    const handleScheduleHrAfterStep3 = useCallback((cand: Candidate) => {
        setCandidateStageDrawer({
            type: "step-4-hr",
            candidate: cand,
        });
    }, []);

    const handleTabChange = useCallback(
        (v: string) => {
            setSelectedVacancyId(null);
            setSelectedCandidateId(null);
            setPersistedTab(v as RecruitmentTab);
        },
        [setSelectedVacancyId, setSelectedCandidateId, setPersistedTab]
    );

    const handleExportCsv = useCallback(() => {
        if (activeTab === "vacancies") {
            const rowsToExport =
                filteredVacanciesRef.current.length > 0 || search
                    ? filteredVacanciesRef.current
                    : vacancies;
            downloadRecruitmentCsv(
                "recruitment-vacancies.csv",
                [
                    "Vacancy Code",
                    "Position",
                    "Function",
                    "Location",
                    "Start Date",
                    "Days Open",
                    "Filled Seats",
                    "Total Seats",
                    "Reporting To",
                    "Salary Range",
                    "Candidates in Pipeline",
                    "Status",
                    "JD Status",
                    "Assigned HR",
                ],
                rowsToExport.map(v => {
                    const seatInfo = seatSummaryByVacancyId.get(v.id) ?? {
                        filledSeats: 0,
                        totalSeats: v.totalVacancies,
                    };
                    return [
                        v.vacancyCode,
                        v.position,
                        v.functionName,
                        v.location || "",
                        formatDdMmYyyy(v.startDate),
                        calculateDaysOpen(v.startDate, v.status),
                        seatInfo.filledSeats,
                        seatInfo.totalSeats,
                        v.reportingTo,
                        formatSalaryRangeDisplay(
                            v.salaryMin,
                            v.salaryMax,
                            v.salaryPeriod,
                            v.isSample
                        ),
                        candidateCountByVacancy.get(v.id) || 0,
                        v.status,
                        v.jdStatus,
                        v.assignedHr || "Unassigned",
                    ];
                })
            );
            toast.success(
                `Exported ${rowsToExport.length} vacancy rows to CSV`
            );
        } else if (activeTab === "candidates") {
            const rowsToExport =
                filteredCandidatesRef.current.length > 0 || search
                    ? filteredCandidatesRef.current
                    : roleFilteredCandidates;
            downloadRecruitmentCsv(
                "recruitment-candidates.csv",
                [
                    "Candidate Code",
                    "Candidate Name",
                    "Applied Role",
                    "Source",
                    "Referrer",
                    "Experience (Yrs)",
                    "Current Location",
                    "Preferred Location",
                    "Relevance Score",
                    "Current Status",
                    "Next Action",
                    "Assigned HR",
                    "Contact No.",
                    "Email",
                ],
                rowsToExport.map(c => [
                    c.candidateCode,
                    c.candidateName,
                    c.appliedRole,
                    c.source,
                    c.referrer,
                    c.experience,
                    c.currentLocation,
                    c.preferredLocation,
                    c.screening ? c.screening.overallScore.toFixed(1) : "Pending",
                    c.currentStatus,
                    c.nextAction,
                    c.assignedHr,
                    c.contactNo,
                    c.email,
                ])
            );
            toast.success(
                `Exported ${rowsToExport.length} candidate rows to CSV`
            );
        } else if (activeTab === "todays-calls") {
            const rows = filteredCallsRef.current;
            downloadRecruitmentCsv(
                "recruitment-todays-calls.csv",
                [
                    "Candidate Code",
                    "Candidate Name",
                    "Contact No.",
                    "Applied Role",
                    "Queue Type",
                    "Scheduled Date",
                    "Scheduled Time",
                    "Current Status",
                    "Remarks",
                ],
                rows.map(r => [
                    r.candidateCode,
                    r.candidateName,
                    r.contactNo,
                    r.appliedRole,
                    r.callCategory,
                    formatDdMmYyyy(r.scheduledDate),
                    r.scheduledTime || "",
                    r.currentStatus,
                    r.lastRemarks,
                ])
            );
            toast.success(`Exported ${rows.length} call queue rows to CSV`);
        } else if (activeTab === "interviews") {
            const rows = filteredInterviewsRef.current;
            downloadRecruitmentCsv(
                "recruitment-interviews.csv",
                [
                    "Candidate Code",
                    "Candidate Name",
                    "Applied Role",
                    "Round",
                    "Interview Date",
                    "Interview Time",
                    "Mode",
                    "Interviewer",
                    "Queue Status",
                    "Rating",
                    "Recommendation / Decision",
                ],
                rows.map(r => [
                    r.candidateCode,
                    r.candidateName,
                    r.appliedRole,
                    r.round,
                    formatDdMmYyyy(r.interview.interviewDate),
                    r.interview.interviewTime,
                    r.modeLabel,
                    r.interviewer,
                    r.bucket,
                    r.ratingDisplay,
                    r.decisionSummary || "Pending",
                ])
            );
            toast.success(`Exported ${rows.length} interview rows to CSV`);
        } else if (activeTab === "referrals") {
            const rows = filteredReferralsRef.current;
            downloadRecruitmentCsv(
                "recruitment-referrals.csv",
                [
                    "Candidate Code",
                    "Candidate Name",
                    "Applied Role",
                    "Referrer",
                    "Joining Date",
                    "Payment Due Date (+90d)",
                    "Referral Amount",
                    "Payment Status",
                    "Payment Date",
                    "Remarks",
                ],
                rows.map(r => [
                    r.candidateCode,
                    r.candidateName,
                    r.appliedRole,
                    r.referrer,
                    r.joiningDateLabel,
                    r.paymentDueDateLabel,
                    formatAmountOrPlaceholder(
                        r.referral.referralAmount,
                        r.isSample
                    ),
                    r.paymentStatus,
                    r.paymentDateLabel,
                    r.remarks,
                ])
            );
            toast.success(`Exported ${rows.length} referral rows to CSV`);
        } else if (activeTab === "whatsapp-templates") {
            const rows =
                filteredTemplatesRef.current.length > 0 || search
                    ? filteredTemplatesRef.current
                    : whatsappTemplates;
            downloadRecruitmentCsv(
                "recruitment-whatsapp-templates.csv",
                ["Title", "Candidate Status", "Template Body"],
                rows.map(t => [t.title, t.targetStatus, t.body])
            );
            toast.success(`Exported ${rows.length} WhatsApp templates to CSV`);
        } else if (activeTab === "reference") {
            const refSnap = referenceExportRef.current;
            if (refSnap.subView === "locations") {
                downloadRecruitmentCsv(
                    "recruitment-reference-locations.csv",
                    ["Location", "Linked Vacancies", "Source"],
                    refSnap.locations.map(l => [
                        l.location,
                        l.vacanciesCount,
                        l.source,
                    ])
                );
                toast.success(
                    `Exported ${refSnap.locations.length} locations to CSV`
                );
            } else if (refSnap.subView === "target-companies") {
                downloadRecruitmentCsv(
                    "recruitment-reference-target-companies.csv",
                    [
                        "Company Name",
                        "Industry",
                        "Typical Roles",
                        "Headquarters",
                        "Notes",
                    ],
                    refSnap.companies.map(c => [
                        c.companyName,
                        c.industry,
                        c.typicalRoles,
                        c.headquarters,
                        c.notes,
                    ])
                );
                toast.success(
                    `Exported ${refSnap.companies.length} target companies to CSV`
                );
            } else {
                downloadRecruitmentCsv(
                    "recruitment-reference-search-log.csv",
                    [
                        "Date",
                        "Vacancy Code",
                        "Position",
                        "Portal",
                        "Boolean String",
                        "Profiles Found",
                        "Logged By",
                    ],
                    refSnap.logs.map(l => [
                        formatDdMmYyyy(l.loggedDate),
                        l.vacancyCode,
                        l.position,
                        l.portal,
                        l.booleanString,
                        l.profilesFound,
                        l.loggedBy,
                    ])
                );
                toast.success(
                    `Exported ${refSnap.logs.length} search log entries to CSV`
                );
            }
        } else if (activeTab === "filled-archive") {
            const archSnap = archiveExportRef.current;
            if (archSnap.subView === "filled-vacancies") {
                downloadRecruitmentCsv(
                    "recruitment-filled-roles-archive.csv",
                    [
                        "Vacancy Code",
                        "Position",
                        "Function",
                        "Start Date",
                        "Filled Date",
                        "Days Open",
                        "Seats Filled",
                        "Total Seats",
                        "Reporting To",
                        "Closure Reason",
                    ],
                    archSnap.vacancies.map(v => {
                        const seat = seatSummaryByVacancyId.get(v.id) ?? {
                            filledSeats: v.totalVacancies,
                            totalSeats: v.totalVacancies,
                        };
                        return [
                            v.vacancyCode,
                            v.position,
                            v.functionName,
                            formatDdMmYyyy(v.startDate),
                            formatDdMmYyyy(v.statusEffectiveDate),
                            calculateDaysOpen(v.startDate, v.status),
                            seat.filledSeats,
                            seat.totalSeats,
                            v.reportingTo,
                            v.statusReason || "",
                        ];
                    })
                );
                toast.success(
                    `Exported ${archSnap.vacancies.length} archived roles to CSV`
                );
            } else {
                downloadRecruitmentCsv(
                    "recruitment-closed-candidates-archive.csv",
                    [
                        "Candidate Code",
                        "Candidate Name",
                        "Applied Role",
                        "Source",
                        "Final Status",
                        "Closure Date",
                        "Closed By",
                        "Closing Remarks",
                    ],
                    archSnap.candidates.map(c => [
                        c.candidateCode,
                        c.candidateName,
                        c.appliedRole,
                        c.source,
                        c.currentStatus,
                        formatDdMmYyyy(
                            c.closure?.closureDate ||
                                c.joining?.joiningDate ||
                                c.updatedAt
                        ),
                        c.closure?.closedBy || c.assignedHr,
                        c.closure?.closingRemarks || "",
                    ])
                );
                toast.success(
                    `Exported ${archSnap.candidates.length} archived candidates to CSV`
                );
            }
        }
    }, [
        activeTab,
        search,
        vacancies,
        roleFilteredCandidates,
        whatsappTemplates,
        seatSummaryByVacancyId,
        candidateCountByVacancy,
    ]);

    const primaryAction = useMemo(() => {
        if (!perms.isHr) return null;
        if (activeTab === "vacancies") {
            return {
                label: "Add New Vacancy",
                onClick: () => setVacancyDrawer({ type: "add-vacancy" }),
            };
        }
        if (activeTab === "candidates") {
            return {
                label: "Add New Candidate",
                onClick: () =>
                    setCandidateStepperDrawer({
                        type: "open",
                        initialStep: 1,
                    }),
            };
        }
        return null;
    }, [activeTab, perms.isHr]);

    // Single-pass O(V + C) summary totals strip for Leadership / Quick KPI visibility
    const summaryTotals = useMemo(() => {
        let activeVacancies = 0;
        let onHoldVacancies = 0;
        let filledVacancies = 0;
        let totalSeats = 0;

        for (const v of vacancies) {
            if (v.status === "Active") {
                activeVacancies += 1;
                totalSeats += v.totalVacancies;
            } else if (v.status === "On Hold") {
                onHoldVacancies += 1;
            } else if (v.status === "Filled") {
                filledVacancies += 1;
            }
        }

        let activeCandidates = 0;
        let joinedCandidates = 0;
        let pendingJoinings = 0;
        let upcomingInterviews = 0;
        let todaysCalls = 0;
        const today = new Date().toISOString().slice(0, 10);

        for (const c of candidates) {
            if (!c.isClosed) activeCandidates += 1;
            if (c.currentStatus === "Joined") joinedCandidates += 1;
            if (
                !c.isClosed &&
                (c.offer?.offerResponse === "Accepted" ||
                    c.currentStatus === "Offer Released" ||
                    c.currentStatus === "Selected")
            ) {
                pendingJoinings += 1;
            }
            for (const iv of c.interviews) {
                if (iv.status === "Scheduled" || iv.status === "Rescheduled") {
                    upcomingInterviews += 1;
                }
            }
            const latestCall = c.callLogs[c.callLogs.length - 1];
            if (
                !c.isClosed &&
                latestCall?.outcome === "Call Back" &&
                latestCall.callbackDate === today
            ) {
                todaysCalls += 1;
            }
        }

        return {
            activeVacancies,
            onHoldVacancies,
            filledVacancies,
            totalSeats,
            activeCandidates,
            joinedCandidates,
            pendingJoinings,
            upcomingInterviews,
            todaysCalls,
            referralsCount: referrals.length,
        };
    }, [vacancies, candidates, referrals.length]);

    const isDetailViewOpen =
        (activeTab === "vacancies" && Boolean(selectedVacancy)) ||
        (activeTab === "candidates" && Boolean(selectedCandidate));

    return (
        <Card className="rec-module-card">
            <CardHeader>
                <CardTitle>Recruitment Management</CardTitle>
                <CardAction>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="outline" onClick={handleExportCsv}>
                            <Download className="mr-2 h-4 w-4" />
                            Export CSV
                        </Button>

                        {primaryAction && !isDetailViewOpen && (
                            <Button onClick={primaryAction.onClick}>
                                <Plus className="mr-2 h-4 w-4" />
                                {primaryAction.label}
                            </Button>
                        )}
                    </div>
                </CardAction>
            </CardHeader>

            <CardContent className="space-y-4">
                {error && (
                    <Alert variant="destructive">
                        <AlertDescription>
                            Unable to load recruitment data:{" "}
                            {error instanceof Error
                                ? error.message
                                : "Request failed"}
                        </AlertDescription>
                    </Alert>
                )}

                {!isDetailViewOpen && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                        <button
                            type="button"
                            onClick={() => handleTabChange("vacancies")}
                            className="rounded-md border bg-muted/20 p-3 text-left transition hover:border-primary/50 hover:bg-muted/40"
                        >
                            <div className="text-xs text-muted-foreground">
                                Active Vacancies
                            </div>
                            <div className="mt-0.5 text-xl font-bold tabular-nums">
                                {summaryTotals.activeVacancies}
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTabChange("candidates")}
                            className="rounded-md border bg-muted/20 p-3 text-left transition hover:border-primary/50 hover:bg-muted/40"
                        >
                            <div className="text-xs text-muted-foreground">
                                Active Candidates
                            </div>
                            <div className="mt-0.5 text-xl font-bold tabular-nums">
                                {summaryTotals.activeCandidates}
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTabChange("todays-calls")}
                            className="rounded-md border bg-muted/20 p-3 text-left transition hover:border-primary/50 hover:bg-muted/40"
                        >
                            <div className="text-xs text-muted-foreground">
                                Today&apos;s Calls
                            </div>
                            <div className="mt-0.5 text-xl font-bold tabular-nums">
                                {summaryTotals.todaysCalls}
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTabChange("interviews")}
                            className="rounded-md border bg-muted/20 p-3 text-left transition hover:border-primary/50 hover:bg-muted/40"
                        >
                            <div className="text-xs text-muted-foreground">
                                Upcoming Interviews
                            </div>
                            <div className="mt-0.5 text-xl font-bold tabular-nums">
                                {summaryTotals.upcomingInterviews}
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleTabChange("candidates")}
                            className="rounded-md border bg-muted/20 p-3 text-left transition hover:border-primary/50 hover:bg-muted/40"
                        >
                            <div className="text-xs text-muted-foreground">
                                Pending Joinings
                            </div>
                            <div className="mt-0.5 text-xl font-bold tabular-nums">
                                {summaryTotals.pendingJoinings}
                            </div>
                        </button>
                    </div>
                )}

                <Tabs
                    value={
                        activeTab === "interviews" ? "todays-calls" : activeTab
                    }
                    onValueChange={val => {
                        if (val === "todays-calls") {
                            handleTabChange("todays-calls");
                        } else {
                            handleTabChange(val);
                        }
                    }}
                    className="w-full"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <TabsList className="justify-start overflow-x-auto">
                            <TabsTrigger value="vacancies" className="data-[state=active]:shadow-sm">
                                Vacancies
                            </TabsTrigger>
                            <TabsTrigger value="candidates" className="data-[state=active]:shadow-sm">
                                Candidates
                            </TabsTrigger>
                            <TabsTrigger value="todays-calls" className="data-[state=active]:shadow-sm">
                                Today&apos;s Actions
                            </TabsTrigger>
                            <TabsTrigger value="filled-archive" className="data-[state=active]:shadow-sm">
                                Filled / Archive
                            </TabsTrigger>
                        </TabsList>

                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5">
                                    <MoreHorizontal className="h-4 w-4" />
                                    More
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => setSecondarySheet("reference")}>
                                    Target Companies &amp; Searches
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setSecondarySheet("whatsapp-templates")}>
                                    WA Templates
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setSecondarySheet("referrals")}>
                                    Referrals &amp; Incentives
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>

                    {/* TAB 1: VACANCIES */}
                    <TabsContent
                        value="vacancies"
                        className="mt-3 data-[state=inactive]:hidden"
                    >
                        {activeTab === "vacancies" &&
                            (selectedVacancy ? (
                                <VacancyViewPage
                                    vacancy={selectedVacancy}
                                    candidates={candidates}
                                    canManage={perms.canManageVacancies}
                                    onBack={handleClearSelectedVacancy}
                                    onOpenDrawer={setVacancyDrawer}
                                    onAddCandidateForVacancy={
                                        handleAddCandidateForVacancy
                                    }
                                    onNavigateToCandidatesWithFilter={
                                        handleNavigateToCandidatesWithFilter
                                    }
                                    onAddNote={handleAddVacancyNote}
                                />
                            ) : (
                                <VacanciesTab
                                    vacancies={vacancies}
                                    candidates={candidates}
                                    loading={isLoading}
                                    canManage={perms.canManageVacancies}
                                    search={search}
                                    onSearchChange={setSearch}
                                    onSelectVacancy={setSelectedVacancyId}
                                    onOpenDrawer={setVacancyDrawer}
                                    onAddCandidateForVacancy={
                                        handleAddCandidateForVacancy
                                    }
                                    onDeleteVacancy={v =>
                                        setDeleteTarget({
                                            type: "vacancy",
                                            id: v.id,
                                            label: `${v.vacancyCode} (${v.position})`,
                                        })
                                    }
                                    onFilteredRowsChange={
                                        handleFilteredVacanciesChange
                                    }
                                />
                            ))}
                    </TabsContent>

                    {/* TAB 2: CANDIDATES (6 clean columns + Progressive Slide-Over Drawer) */}
                    <TabsContent
                        value="candidates"
                        className="mt-3 data-[state=inactive]:hidden"
                    >
                        {activeTab === "candidates" && (
                            <CandidatesTab
                                candidates={roleFilteredCandidates}
                                vacancies={vacancies}
                                loading={isLoading}
                                canManage={perms.canManageCandidates}
                                search={search}
                                onSearchChange={setSearch}
                                initialVacancyFilterId={filterVacancyId}
                                initialStageFilter={filterStage}
                                onClearExternalFilters={
                                    handleClearExternalCandidateFilters
                                }
                                onSelectCandidate={setSelectedCandidateId}
                                onOpenStepper={setCandidateStepperDrawer}
                                onSendWhatsApp={handleSendCandidateWhatsApp}
                                onDeleteCandidate={c =>
                                    setDeleteTarget({
                                        type: "candidate",
                                        id: c.id,
                                        label: `${c.candidateCode} (${c.candidateName})`,
                                    })
                                }
                                onStageAction={handleStageActionFromRowMenu}
                                onFilteredRowsChange={
                                    handleFilteredCandidatesChange
                                }
                            />
                        )}
                    </TabsContent>

                    {/* TAB 3: TODAY'S ACTIONS (Calls + Scheduled Interviews toggle) */}
                    <TabsContent
                        value="todays-calls"
                        className="mt-3 space-y-3 data-[state=inactive]:hidden"
                    >
                        {(activeTab === "todays-calls" || activeTab === "interviews") && (
                            <>
                                <QuickFilter
                                    options={[
                                        { value: "calls", label: `Today's Calls (${summaryTotals.todaysCalls})` },
                                        { value: "interviews", label: `Scheduled Interviews (${summaryTotals.upcomingInterviews})` },
                                    ]}
                                    value={todayActionMode}
                                    onChange={v => setTodayActionMode(v as "calls" | "interviews")}
                                />
                                {todayActionMode === "calls" ? (
                                    <TodaysCallsTab
                                        candidates={roleFilteredCandidates}
                                        loading={isLoading}
                                        canManage={perms.canManageCandidates}
                                        search={search}
                                        onSearchChange={setSearch}
                                        onSelectCandidate={setSelectedCandidateId}
                                        onLogCall={handleLogCallFromQueue}
                                        onSendWhatsApp={handleSendCandidateWhatsApp}
                                        onRescheduleCall={handleRescheduleCallFromQueue}
                                        onFilteredRowsChange={handleFilteredCallsChange}
                                    />
                                ) : (
                                    <InterviewsTab
                                        candidates={roleFilteredCandidates}
                                        loading={isLoading}
                                        activeRole={activeRole}
                                        search={search}
                                        onSearchChange={setSearch}
                                        onSelectCandidate={setSelectedCandidateId}
                                        onOpenInterviewDrawer={
                                            handleOpenInterviewRoundDrawer
                                        }
                                        onFilteredRowsChange={
                                            handleFilteredInterviewsChange
                                        }
                                    />
                                )}
                            </>
                        )}
                    </TabsContent>

                    {/* TAB 5: REFERRALS */}
                    <TabsContent
                        value="referrals"
                        className="mt-3 data-[state=inactive]:hidden"
                    >
                        {activeTab === "referrals" && (
                            <ReferralsTab
                                referrals={referrals}
                                candidates={candidates}
                                loading={isLoading}
                                canManage={perms.canManageReferrals}
                                search={search}
                                onSearchChange={setSearch}
                                onSelectCandidate={
                                    handleNavigateToCandidateDetail
                                }
                                onUpdatePayout={handleUpdateReferralPayout}
                                onFilteredRowsChange={
                                    handleFilteredReferralsChange
                                }
                            />
                        )}
                    </TabsContent>

                    {/* TAB 6: WHATSAPP TEMPLATES */}
                    <TabsContent
                        value="whatsapp-templates"
                        className="mt-3 data-[state=inactive]:hidden"
                    >
                        {activeTab === "whatsapp-templates" && (
                            <WhatsAppTemplatesTab
                                templates={whatsappTemplates}
                                loading={isLoading}
                                search={search}
                                onSearchChange={setSearch}
                                onFilteredRowsChange={
                                    handleFilteredTemplatesChange
                                }
                            />
                        )}
                    </TabsContent>

                    {/* TAB 7: REFERENCE */}
                    <TabsContent
                        value="reference"
                        className="mt-3 data-[state=inactive]:hidden"
                    >
                        {activeTab === "reference" && (
                            <ReferenceTab
                                locations={SAMPLE_LOCATIONS}
                                vacancies={vacancies}
                                targetCompanies={targetCompanies}
                                searchLogs={searchLogs}
                                loading={isLoading}
                                search={search}
                                onSearchChange={setSearch}
                                onExportSnapshotChange={
                                    handleReferenceExportSnapshotChange
                                }
                            />
                        )}
                    </TabsContent>

                    {/* TAB 8: FILLED ARCHIVE */}
                    <TabsContent
                        value="filled-archive"
                        className="mt-3 data-[state=inactive]:hidden"
                    >
                        {activeTab === "filled-archive" && (
                            <FilledArchiveTab
                                vacancies={vacancies}
                                candidates={candidates}
                                loading={isLoading}
                                canReopen={perms.canReopenClosed}
                                search={search}
                                onSearchChange={setSearch}
                                onSelectVacancy={handleNavigateToVacancyDetail}
                                onSelectCandidate={
                                    handleNavigateToCandidateDetail
                                }
                                onReopenCandidate={handleReopenCandidate}
                                onExportSnapshotChange={
                                    handleArchiveExportSnapshotChange
                                }
                            />
                        )}
                    </TabsContent>
                </Tabs>

                <ProgressiveCandidateDrawer
                    candidate={selectedCandidate}
                    vacancy={selectedCandidateVacancy}
                    referral={selectedCandidateReferral}
                    templatesByStatus={templatesByTargetStatus}
                    authorName={currentUserName}
                    mutations={mutations}
                    onClose={handleClearSelectedCandidate}
                    onOpenFullWhatsApp={handleSendCandidateWhatsApp}
                />

                {/* Secondary Slide-Over Drawer for Target Companies, WA Templates & Referrals */}
                <Sheet
                    open={Boolean(secondarySheet)}
                    onOpenChange={open => !open && setSecondarySheet(null)}
                >
                    <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-4xl">
                        <SheetHeader className="border-b px-6 py-4">
                            <SheetTitle>
                                {secondarySheet === "reference" && "Target Companies, Searches & Locations"}
                                {secondarySheet === "whatsapp-templates" && "WhatsApp Message Templates"}
                                {secondarySheet === "referrals" && "Referrals & 90-Day Incentives"}
                            </SheetTitle>
                            <SheetDescription>
                                Supporting reference tools kept out of the main pipeline view.
                            </SheetDescription>
                        </SheetHeader>
                        <div className="flex-1 overflow-y-auto p-6">
                            {secondarySheet === "reference" && (
                                <ReferenceTab
                                    locations={SAMPLE_LOCATIONS}
                                    vacancies={vacancies}
                                    targetCompanies={targetCompanies}
                                    searchLogs={searchLogs}
                                    loading={isLoading}
                                    search={search}
                                    onSearchChange={setSearch}
                                    onExportSnapshotChange={handleReferenceExportSnapshotChange}
                                />
                            )}
                            {secondarySheet === "whatsapp-templates" && (
                                <WhatsAppTemplatesTab
                                    templates={whatsappTemplates}
                                    loading={isLoading}
                                    search={search}
                                    onSearchChange={setSearch}
                                    onFilteredRowsChange={handleFilteredTemplatesChange}
                                />
                            )}
                            {secondarySheet === "referrals" && (
                                <ReferralsTab
                                    referrals={referrals}
                                    candidates={candidates}
                                    loading={isLoading}
                                    canManage={perms.canManageReferrals}
                                    search={search}
                                    onSearchChange={setSearch}
                                    onSelectCandidate={id => {
                                        setSecondarySheet(null);
                                        setSelectedCandidateId(id);
                                    }}
                                    onUpdatePayout={handleUpdateReferralPayout}
                                    onFilteredRowsChange={handleFilteredReferralsChange}
                                />
                            )}
                        </div>
                    </SheetContent>
                </Sheet>

                <VacancyDrawerForms
                    drawer={vacancyDrawer}
                    onClose={handleCloseVacancyDrawer}
                    vacancies={vacancies}
                    candidates={candidates}
                    functionOptions={customFunctions}
                    employeeOptions={employeeOptions}
                    hrOptions={hrOptions}
                    mutations={mutations}
                    onSendHoldWhatsApp={handleSendHoldWhatsApp}
                />

                <CandidateStepperDrawer
                    drawer={candidateStepperDrawer}
                    onClose={handleCloseCandidateStepper}
                    vacancies={vacancies}
                    candidates={candidates}
                    employeeOptions={employeeOptions}
                    hrOptions={hrOptions}
                    mutations={mutations}
                    onOpenExistingCandidate={setSelectedCandidateId}
                    onScheduleHrInterview={handleScheduleHrAfterStep3}
                />

                <CandidateStageDrawers
                    drawer={candidateStageDrawer}
                    onClose={handleCloseCandidateStage}
                    activeRole={activeRole}
                    vacancies={vacancies}
                    employeeOptions={employeeOptions}
                    hrOptions={hrOptions}
                    directorOptions={directorOptions}
                    whatsappTemplates={whatsappTemplates}
                    mutations={mutations}
                    onOpenNextStage={setCandidateStageDrawer}
                />

                <AlertDialog
                    open={Boolean(deleteTarget)}
                    onOpenChange={open => !open && setDeleteTarget(null)}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>
                                Delete {deleteTarget?.type === "vacancy" ? "vacancy" : "candidate"}?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                Are you sure you want to permanently delete{" "}
                                <strong>{deleteTarget?.label}</strong>? This action cannot be
                                undone.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => {
                                    if (!deleteTarget) return;
                                    if (deleteTarget.type === "vacancy") {
                                        mutations.deleteVacancy.mutate(deleteTarget.id);
                                        if (selectedVacancyId === deleteTarget.id) {
                                            setSelectedVacancyId(null);
                                        }
                                    } else {
                                        mutations.deleteCandidate.mutate(deleteTarget.id);
                                        if (selectedCandidateId === deleteTarget.id) {
                                            setSelectedCandidateId(null);
                                        }
                                    }
                                    setDeleteTarget(null);
                                }}
                            >
                                Delete
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </CardContent>
        </Card>
    );
}
