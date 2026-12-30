import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
    AlertTriangle,
    ArrowLeft,
    ArrowRight,
    Check,
    ExternalLink,
    FileText,
    Loader2,
    MessageCircle,
    Send,
} from "lucide-react";
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/hooks/api/useAuth";
import { cn } from "@/lib/utils";
import type { Candidate, Interview, WhatsAppTemplate } from "../types";
import {
    useRecruitmentCandidateDetail,
    useRecruitmentMutations,
} from "../useRecruitment";
import {
    buildWaMeUrl,
    calculateOverallScreeningScore,
    createActivityLogEntry,
    interpolateWhatsAppTemplate,
    todayIsoDate,
} from "../utils";
import { RatingInput } from "../components/RatingInput";
import { StatusPill } from "../components/StatusPill";
import { resolveActiveStageKey } from "../components/ProgressiveCandidateDrawer";

type StageKey = "pruning" | "status1" | "hr" | "tl" | "dir" | "offer" | "joining";

const STEPPER_ITEMS: Array<{ key: StageKey; label: string }> = [
    { key: "pruning", label: "Pruning" },
    { key: "status1", label: "Status 1" },
    { key: "hr", label: "HR" },
    { key: "tl", label: "TL" },
    { key: "dir", label: "Dir" },
    { key: "offer", label: "Offer" },
    { key: "joining", label: "Joined" },
];

export default function RecruitmentCandidateDetailPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const backTo =
        (location.state as { backTo?: string } | null)?.backTo ||
        "/hrms/recruitment?tab=candidates";

    const { data: currentUser } = useCurrentUser();
    const authorName =
        currentUser?.name && currentUser.name !== "-" ? currentUser.name : "HR User";

    const { data, isLoading, error } = useRecruitmentCandidateDetail(id);
    const mutations = useRecruitmentMutations();

    const candidate = data?.candidate ?? null;
    const vacancy = data?.vacancy ?? null;
    const referral = data?.referral ?? null;
    const templates = data?.whatsappTemplates ?? [];

    const templatesByStatus = useMemo(() => {
        const map = new Map<string, WhatsAppTemplate>();
        for (const t of templates) {
            if (!map.has(t.targetStatus)) map.set(t.targetStatus, t);
        }
        return map;
    }, [templates]);

    const [pageTab, setPageTab] = useState<"scorecard" | "profile" | "activity">("scorecard");
    const [expandedStage, setExpandedStage] = useState<string>("pruning");
    const [showRawText, setShowRawText] = useState(false);
    const [noteText, setNoteText] = useState("");

    const [primaryRel, setPrimaryRel] = useState(3);
    const [secondaryRel, setSecondaryRel] = useState(3);
    const [pruningDecision, setPruningDecision] = useState<"Pruning Cleared" | "Pruning Rejected">("Pruning Cleared");
    const [pruningRemarks, setPruningRemarks] = useState("");

    const [callOutcome, setCallOutcome] = useState("Interested");
    const [callRemarks, setCallRemarks] = useState("");
    const [noticePeriodDraft, setNoticePeriodDraft] = useState("30 Days");

    const [hrScore, setHrScore] = useState(3);
    const [hrDecision, setHrDecision] = useState<"Shortlist for Technical Interview" | "Hold" | "Reject">("Shortlist for Technical Interview");
    const [hrRemarks, setHrRemarks] = useState("");

    const [tlScore, setTlScore] = useState(3);
    const [tlDecision, setTlDecision] = useState<"Selected for Director Interview" | "Hold" | "Reject">("Selected for Director Interview");
    const [tlRemarks, setTlRemarks] = useState("");

    const [dirScore, setDirScore] = useState(3);
    const [dirDecision, setDirDecision] = useState<"Selected" | "Hold" | "Rejected">("Selected");
    const [dirRemarks, setDirRemarks] = useState("");

    const [offerSalary, setOfferSalary] = useState("");
    const [offerDate, setOfferDate] = useState(todayIsoDate());
    const [joiningDate, setJoiningDate] = useState(todayIsoDate());

    const activeStageKey = useMemo(
        () => (candidate ? resolveActiveStageKey(candidate) : "pruning"),
        [candidate]
    );

    useEffect(() => {
        if (!candidate) return;
        setExpandedStage(resolveActiveStageKey(candidate));

        setPrimaryRel(candidate.screening?.primaryRelevance ?? 3);
        setSecondaryRel(candidate.screening?.secondaryRelevance ?? 3);
        setPruningDecision(candidate.screening?.decision ?? "Pruning Cleared");
        setPruningRemarks(candidate.screening?.remarks ?? "");

        const lastCall = candidate.callLogs[candidate.callLogs.length - 1];
        setCallOutcome(lastCall?.outcome ?? "Interested");
        setCallRemarks(lastCall?.remarks ?? "");
        setNoticePeriodDraft(candidate.noticePeriod ?? lastCall?.noticePeriod ?? "30 Days");

        const findInt = (round: Interview["round"]) => candidate.interviews.find(i => i.round === round);
        const hrInt = findInt("HR");
        setHrScore(hrInt?.rating ?? 3);
        setHrDecision(hrInt?.hrRecommendation ?? "Shortlist for Technical Interview");
        setHrRemarks(hrInt?.feedback ?? "");

        const tlInt = findInt("Technical");
        setTlScore(tlInt?.rating ?? 3);
        setTlDecision(tlInt?.technicalRecommendation ?? "Selected for Director Interview");
        setTlRemarks(tlInt?.feedback ?? "");

        const dirInt = findInt("Director");
        setDirScore(dirInt?.rating ?? 3);
        setDirDecision(dirInt?.directorDecision ?? "Selected");
        setDirRemarks(dirInt?.feedback ?? "");

        setOfferSalary(
            candidate.offer?.offeredSalary !== undefined && candidate.offer?.offeredSalary !== null
                ? String(candidate.offer.offeredSalary)
                : candidate.expectedCtc ?? ""
        );
        setOfferDate(candidate.offer?.offerDate ?? todayIsoDate());
        setJoiningDate(candidate.joining?.joiningDate ?? candidate.offer?.expectedJoiningDate ?? todayIsoDate());
    }, [candidate]);

    if (isLoading && !candidate) {
        return (
            <Card>
                <CardContent className="flex items-center justify-center py-20 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading candidate…
                </CardContent>
            </Card>
        );
    }

    if (error || !candidate) {
        return (
            <Card>
                <CardContent className="space-y-4 py-12 text-center">
                    <p className="text-sm text-muted-foreground">Candidate record not found.</p>
                    <Button variant="outline" onClick={() => navigate(backTo)}>
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back to Recruitment
                    </Button>
                </CardContent>
            </Card>
        );
    }

    const hrInt = candidate.interviews.find(i => i.round === "HR");
    const tlInt = candidate.interviews.find(i => i.round === "Technical");
    const dirInt = candidate.interviews.find(i => i.round === "Director");
    const lastCall = candidate.callLogs[candidate.callLogs.length - 1];
    const activeIdx = STEPPER_ITEMS.findIndex(s => s.key === activeStageKey);

    const meta = candidate.resumeExtractionMeta;
    const confidence = meta?.fieldConfidence || {};
    const apiBase = (import.meta.env.VITE_API_URL || "http://localhost:3000/api/v1").replace(/\/+$/, "");
    const resumeUrl = candidate.resumeFilePath
        ? candidate.resumeFilePath.startsWith("http")
            ? candidate.resumeFilePath
            : `${apiBase}${candidate.resumeFilePath.startsWith("/") ? "" : "/"}${candidate.resumeFilePath}`
        : null;
    const isPdf = (candidate.cvFileName || candidate.resumeFilePath || "").toLowerCase().endsWith(".pdf");
    const isImage = /\.(png|jpe?g|webp|bmp)$/i.test(candidate.cvFileName || candidate.resumeFilePath || "");

    const fieldNeedsReview = (confKey: string, val: string | number | null | undefined) => {
        if (!meta) return false;
        const c = confidence[confKey];
        return val === null || val === undefined || val === "" || c === "missing" || c === "low";
    };

    const handleQuickWhatsApp = () => {
        const matched = templatesByStatus.get(candidate.currentStatus);
        const text = matched
            ? interpolateWhatsAppTemplate(matched.body, {
                  candidateName: candidate.candidateName,
                  role: candidate.appliedRole,
              })
            : `Hi ${candidate.candidateName}, reaching out regarding the ${candidate.appliedRole} opportunity.`;
        if (candidate.contactNo && candidate.contactNo !== "-") {
            mutations.logWhatsAppMessage.mutate({
                candidateId: candidate.id,
                templateTitle: matched?.title || "Quick Follow-up",
                recipient: candidate.contactNo,
                body: text,
            });
            window.open(buildWaMeUrl(candidate.contactNo, text), "_blank", "noopener,noreferrer");
        }
    };

    const handleSavePruning = () => {
        mutations.saveScreening.mutate(
            {
                candidateId: candidate.id,
                primaryRelevance: primaryRel,
                secondaryRelevance: secondaryRel,
                decision: pruningDecision,
                remarks: pruningRemarks.trim(),
                rejectionReason: pruningDecision === "Pruning Rejected" ? pruningRemarks.trim() || "Low relevance" : "",
            },
            { onSuccess: () => pruningDecision === "Pruning Cleared" && setExpandedStage("status1") }
        );
    };

    const handleSaveStatus1 = () => {
        mutations.saveCallLog.mutate(
            {
                candidateId: candidate.id,
                callDate: todayIsoDate(),
                outcome: callOutcome as Candidate["callLogs"][number]["outcome"],
                remarks: callRemarks.trim(),
                noticePeriod: noticePeriodDraft,
            },
            { onSuccess: () => (callOutcome === "Interested" || callOutcome === "Semi Interested") && setExpandedStage("hr") }
        );
    };

    const handleSaveInterviewScore = (round: "HR" | "Technical" | "Director") => {
        const existing = candidate.interviews.find(i => i.round === round);
        const rating = round === "HR" ? hrScore : round === "Technical" ? tlScore : dirScore;
        const feedback = round === "HR" ? hrRemarks : round === "Technical" ? tlRemarks : dirRemarks;
        mutations.saveInterview.mutate(
            {
                candidateId: candidate.id,
                round,
                interviewDate: existing?.interviewDate ?? todayIsoDate(),
                interviewTime: existing?.interviewTime ?? "11:00",
                mode: existing?.mode ?? "Online (Google Meet / Teams)",
                interviewer: existing?.interviewer ?? authorName,
                status: "Completed",
                rating,
                feedback: feedback.trim(),
                hrRecommendation: round === "HR" ? hrDecision : undefined,
                technicalRecommendation: round === "Technical" ? tlDecision : undefined,
                directorDecision: round === "Director" ? dirDecision : undefined,
            },
            {
                onSuccess: () => {
                    if (round === "HR" && hrDecision === "Shortlist for Technical Interview") setExpandedStage("tl");
                    if (round === "Technical" && tlDecision === "Selected for Director Interview") setExpandedStage("dir");
                    if (round === "Director" && dirDecision === "Selected") setExpandedStage("offer");
                },
            }
        );
    };

    const handleSaveOffer = () => {
        const num = Number(String(offerSalary).replace(/[^\d.]/g, ""));
        mutations.saveOffer.mutate(
            {
                candidateId: candidate.id,
                offerDate,
                offeredSalary: Number.isFinite(num) && num > 0 ? num : null,
                expectedJoiningDate: joiningDate,
                offerLetterMode: "PDF Upload",
                offerLetterFileName: null,
                candidateResponse: candidate.offer?.candidateResponse ?? "Accepted",
                remarks: "Issued from candidate detail page",
            },
            { onSuccess: () => setExpandedStage("joining") }
        );
    };

    const handleMarkJoined = () => {
        const nextLog = [
            createActivityLogEntry("candidate", candidate.id, authorName, `Marked as Joined (${joiningDate}).`),
            ...(candidate.activityLog || []),
        ];
        mutations.patchCandidate.mutate({
            id: candidate.id,
            patch: {
                stageBucket: "Joined",
                currentStatus: "Joined",
                isClosed: true,
                activityLog: nextLog,
            },
        });
    };

    const handleAddNote = () => {
        const trimmed = noteText.trim();
        if (!trimmed) return;
        mutations.addCandidateNote.mutate({ candidateId: candidate.id, note: trimmed });
        setNoteText("");
    };

    const pruningScore = calculateOverallScreeningScore(primaryRel, secondaryRel).toFixed(1);

    return (
        <Card>
            <CardHeader className="gap-4 border-b pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="-ml-2 h-7 gap-1.5 text-xs text-muted-foreground"
                            onClick={() => navigate(backTo)}
                        >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Back to Recruitment
                        </Button>
                        <div className="flex flex-wrap items-center gap-2.5">
                            <CardTitle className="text-xl">{candidate.candidateName}</CardTitle>
                            <StatusPill status={candidate.currentStatus} />
                        </div>
                        <CardDescription>
                            <span className="font-mono">{candidate.candidateCode}</span> ·{" "}
                            {candidate.appliedRole}
                            {vacancy && (
                                <>
                                    {" · "}
                                    <button
                                        type="button"
                                        className="font-medium text-primary hover:underline"
                                        onClick={() =>
                                            navigate(`/hrms/recruitment/vacancies/${encodeURIComponent(vacancy.id)}`, {
                                                state: { backTo },
                                            })
                                        }
                                    >
                                        {vacancy.vacancyCode}
                                    </button>
                                </>
                            )}
                        </CardDescription>
                    </div>

                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        onClick={handleQuickWhatsApp}
                    >
                        <MessageCircle className="h-4 w-4 text-emerald-600" />
                        WhatsApp
                    </Button>
                </div>

                {/* Horizontal Stage Stepper */}
                <div className="flex items-center justify-between gap-1 overflow-x-auto rounded-md border bg-muted/30 px-3 py-2.5">
                    {STEPPER_ITEMS.map((step, idx) => {
                        const isDone = idx < activeIdx || candidate.stageBucket === "Joined";
                        const isActive = idx === activeIdx && candidate.stageBucket !== "Joined";
                        return (
                            <button
                                key={step.key}
                                type="button"
                                onClick={() => {
                                    setPageTab("scorecard");
                                    setExpandedStage(step.key);
                                }}
                                className={cn(
                                    "flex shrink-0 items-center gap-1.5 rounded px-2 py-1 text-xs font-medium transition-colors hover:bg-background",
                                    isActive && "bg-background text-primary shadow-xs ring-1 ring-primary/30",
                                    isDone && "text-emerald-700 dark:text-emerald-400",
                                    !isActive && !isDone && "text-muted-foreground"
                                )}
                            >
                                <span
                                    className={cn(
                                        "flex h-4 w-4 items-center justify-center rounded-full text-[10px]",
                                        isDone && "bg-emerald-600 text-white",
                                        isActive && "bg-primary text-primary-foreground",
                                        !isActive && !isDone && "bg-muted-foreground/20"
                                    )}
                                >
                                    {isDone ? <Check className="h-2.5 w-2.5" /> : idx + 1}
                                </span>
                                <span>{step.label}</span>
                            </button>
                        );
                    })}
                </div>

                <Tabs value={pageTab} onValueChange={v => setPageTab(v as "scorecard" | "profile" | "activity")}>
                    <TabsList>
                        <TabsTrigger value="scorecard">Scorecard</TabsTrigger>
                        <TabsTrigger value="profile">Profile &amp; Resume</TabsTrigger>
                        <TabsTrigger value="activity">
                            Activity Log ({candidate.activityLog?.length || 0})
                        </TabsTrigger>
                    </TabsList>
                </Tabs>
            </CardHeader>

            <CardContent className="pt-5">
                <Tabs value={pageTab}>
                    {/* TAB 1: SCORECARD */}
                    <TabsContent value="scorecard" className="mt-0">
                        <Accordion
                            type="single"
                            collapsible
                            value={expandedStage}
                            onValueChange={setExpandedStage}
                            className="rounded-md border"
                        >
                            <AccordionItem value="pruning" className="px-4">
                                <AccordionTrigger className="py-3.5 text-sm hover:no-underline">
                                    <div className="flex w-full items-center justify-between pr-2">
                                        <span className="font-semibold">1. Pruning &amp; Relevance (1–5)</span>
                                        <Badge variant="secondary" className="tabular-nums">
                                            {candidate.screening
                                                ? `${candidate.screening.overallScore.toFixed(1)}/5 · ${candidate.screening.decision}`
                                                : "Pending"}
                                        </Badge>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="space-y-4 pb-4">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <RatingInput label="Primary Relevance" value={primaryRel} onChange={setPrimaryRel} />
                                        <RatingInput label="Secondary Relevance" value={secondaryRel} onChange={setSecondaryRel} />
                                    </div>
                                    <div className="flex items-center justify-between rounded bg-muted/40 px-3 py-2 text-sm">
                                        <span>Calculated Relevance Score</span>
                                        <strong className="tabular-nums">{pruningScore} / 5</strong>
                                    </div>
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>Decision</Label>
                                            <Select
                                                value={pruningDecision}
                                                onValueChange={v => setPruningDecision(v as "Pruning Cleared" | "Pruning Rejected")}
                                            >
                                                <SelectTrigger className="w-full">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="Pruning Cleared">Pruning Cleared</SelectItem>
                                                    <SelectItem value="Pruning Rejected">Pruning Rejected</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label>Remarks</Label>
                                            <Input
                                                value={pruningRemarks}
                                                onChange={e => setPruningRemarks(e.target.value)}
                                                placeholder="Key reason or note"
                                            />
                                        </div>
                                    </div>
                                    <Button onClick={handleSavePruning} disabled={mutations.saveScreening.isPending} className="gap-1.5">
                                        Save &amp; Advance <ArrowRight className="h-4 w-4" />
                                    </Button>
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="status1" className="px-4">
                                <AccordionTrigger className="py-3.5 text-sm hover:no-underline">
                                    <div className="flex w-full items-center justify-between pr-2">
                                        <span className="font-semibold">2. Status 1 — Candidate Interest</span>
                                        <Badge variant="secondary">{lastCall ? lastCall.outcome : "Pending"}</Badge>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="space-y-4 pb-4">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>Call Outcome</Label>
                                            <Select value={callOutcome} onValueChange={setCallOutcome}>
                                                <SelectTrigger className="w-full">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="Interested">Interested</SelectItem>
                                                    <SelectItem value="Semi Interested">Semi Interested</SelectItem>
                                                    <SelectItem value="Call Back">Call Back</SelectItem>
                                                    <SelectItem value="Not Reachable">Not Reachable</SelectItem>
                                                    <SelectItem value="Perpetually Not Reachable">Perpetually Not Reachable</SelectItem>
                                                    <SelectItem value="Not Interested">Not Interested</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label>Notice Period</Label>
                                            <Input value={noticePeriodDraft} onChange={e => setNoticePeriodDraft(e.target.value)} />
                                        </div>
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Call Remarks</Label>
                                        <Textarea rows={2} value={callRemarks} onChange={e => setCallRemarks(e.target.value)} />
                                    </div>
                                    <Button onClick={handleSaveStatus1} disabled={mutations.saveCallLog.isPending} className="gap-1.5">
                                        Save &amp; Advance <ArrowRight className="h-4 w-4" />
                                    </Button>
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="hr" className="px-4">
                                <AccordionTrigger className="py-3.5 text-sm hover:no-underline">
                                    <div className="flex w-full items-center justify-between pr-2">
                                        <span className="font-semibold">3. Status 2 — HR Scorecard</span>
                                        <Badge variant="secondary" className="tabular-nums">
                                            {hrInt ? `${hrInt.rating ?? "—"}/5 · ${hrInt.hrRecommendation ?? hrInt.status}` : "Pending"}
                                        </Badge>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="space-y-4 pb-4">
                                    <RatingInput label="HR Overall Rating (Relevance / Interest / Comm.)" value={hrScore} onChange={setHrScore} />
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>HR Decision</Label>
                                            <Select value={hrDecision} onValueChange={v => setHrDecision(v as "Shortlist for Technical Interview" | "Hold" | "Reject")}>
                                                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="Shortlist for Technical Interview">Shortlist for Technical</SelectItem>
                                                    <SelectItem value="Hold">On Hold</SelectItem>
                                                    <SelectItem value="Reject">Reject</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label>HR Remarks</Label>
                                            <Input value={hrRemarks} onChange={e => setHrRemarks(e.target.value)} />
                                        </div>
                                    </div>
                                    <Button onClick={() => handleSaveInterviewScore("HR")} disabled={mutations.saveInterview.isPending} className="gap-1.5">
                                        Save &amp; Advance <ArrowRight className="h-4 w-4" />
                                    </Button>
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="tl" className="px-4">
                                <AccordionTrigger className="py-3.5 text-sm hover:no-underline">
                                    <div className="flex w-full items-center justify-between pr-2">
                                        <span className="font-semibold">4. Status 3 — Technical / TL Scorecard</span>
                                        <Badge variant="secondary" className="tabular-nums">
                                            {tlInt ? `${tlInt.rating ?? "—"}/5 · ${tlInt.technicalRecommendation ?? tlInt.status}` : "Pending"}
                                        </Badge>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="space-y-4 pb-4">
                                    <RatingInput label="TL Overall Rating (Relevance / Interest / Perf.)" value={tlScore} onChange={setTlScore} />
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>TL Decision</Label>
                                            <Select value={tlDecision} onValueChange={v => setTlDecision(v as "Selected for Director Interview" | "Hold" | "Reject")}>
                                                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="Selected for Director Interview">Select for Director</SelectItem>
                                                    <SelectItem value="Hold">On Hold</SelectItem>
                                                    <SelectItem value="Reject">Reject</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label>TL Feedback</Label>
                                            <Input value={tlRemarks} onChange={e => setTlRemarks(e.target.value)} />
                                        </div>
                                    </div>
                                    <Button onClick={() => handleSaveInterviewScore("Technical")} disabled={mutations.saveInterview.isPending} className="gap-1.5">
                                        Save &amp; Advance <ArrowRight className="h-4 w-4" />
                                    </Button>
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="dir" className="px-4">
                                <AccordionTrigger className="py-3.5 text-sm hover:no-underline">
                                    <div className="flex w-full items-center justify-between pr-2">
                                        <span className="font-semibold">5. Status 4 — Director Scorecard</span>
                                        <Badge variant="secondary" className="tabular-nums">
                                            {dirInt ? `${dirInt.rating ?? "—"}/5 · ${dirInt.directorDecision ?? dirInt.status}` : "Pending"}
                                        </Badge>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="space-y-4 pb-4">
                                    <RatingInput label="Director Overall Rating (Fit / Potential / Perf.)" value={dirScore} onChange={setDirScore} />
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>Director Decision</Label>
                                            <Select value={dirDecision} onValueChange={v => setDirDecision(v as "Selected" | "Hold" | "Rejected")}>
                                                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="Selected">Selected</SelectItem>
                                                    <SelectItem value="Hold">On Hold</SelectItem>
                                                    <SelectItem value="Rejected">Rejected</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label>Director Remarks</Label>
                                            <Input value={dirRemarks} onChange={e => setDirRemarks(e.target.value)} />
                                        </div>
                                    </div>
                                    <Button onClick={() => handleSaveInterviewScore("Director")} disabled={mutations.saveInterview.isPending} className="gap-1.5">
                                        Save &amp; Advance <ArrowRight className="h-4 w-4" />
                                    </Button>
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="offer" className="px-4">
                                <AccordionTrigger className="py-3.5 text-sm hover:no-underline">
                                    <div className="flex w-full items-center justify-between pr-2">
                                        <span className="font-semibold">6. Offer Details</span>
                                        <Badge variant="secondary">
                                            {candidate.offer ? `Offered · ${candidate.offer.candidateResponse}` : "Pending"}
                                        </Badge>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="space-y-4 pb-4">
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <Label>Offered Salary</Label>
                                            <Input value={offerSalary} onChange={e => setOfferSalary(e.target.value)} placeholder="e.g. 1400000" />
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label>Offer Date</Label>
                                            <Input type="date" value={offerDate} onChange={e => setOfferDate(e.target.value)} />
                                        </div>
                                    </div>
                                    <Button onClick={handleSaveOffer} disabled={mutations.saveOffer.isPending} className="gap-1.5">
                                        Save Offer &amp; Advance <ArrowRight className="h-4 w-4" />
                                    </Button>
                                </AccordionContent>
                            </AccordionItem>

                            <AccordionItem value="joining" className="px-4">
                                <AccordionTrigger className="py-3.5 text-sm hover:no-underline">
                                    <div className="flex w-full items-center justify-between pr-2">
                                        <span className="font-semibold">7. Joining &amp; Referral Incentive</span>
                                        <Badge variant="secondary">
                                            {candidate.joining?.joiningStatus ?? (referral ? `Ref: ${referral.paymentStatus}` : "Pending")}
                                        </Badge>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="space-y-4 pb-4">
                                    <div className="space-y-1.5 sm:max-w-xs">
                                        <Label>Date of Joining</Label>
                                        <Input type="date" value={joiningDate} onChange={e => setJoiningDate(e.target.value)} />
                                    </div>
                                    {referral && (
                                        <div className="rounded-md border bg-muted/30 p-3 text-sm">
                                            Referrer: <strong>{referral.referrer}</strong> · Incentive due:{" "}
                                            <strong>{referral.paymentDueDate || "Joining Date + 90 days"}</strong>
                                        </div>
                                    )}
                                    <Button onClick={handleMarkJoined}>Mark Joined</Button>
                                </AccordionContent>
                            </AccordionItem>
                        </Accordion>
                    </TabsContent>

                    {/* TAB 2: PROFILE & RESUME */}
                    <TabsContent value="profile" className="mt-0 space-y-5">
                        {meta?.warnings && meta.warnings.length > 0 && (
                            <Alert className="border-amber-200 bg-amber-50/70 py-2.5 dark:border-amber-900 dark:bg-amber-950/30">
                                <AlertTriangle className="h-4 w-4 text-amber-600" />
                                <AlertDescription className="text-xs text-amber-800 dark:text-amber-300">
                                    {meta.warnings.join(" · ")}
                                </AlertDescription>
                            </Alert>
                        )}

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {[
                                { label: "Email", key: "email", confKey: "email", value: candidate.email },
                                { label: "Phone", key: "contactNo", confKey: "phone", value: candidate.contactNo },
                                { label: "Current Employer", key: "employer", confKey: "current_company", value: candidate.employer },
                                { label: "Designation", key: "designation", confKey: "current_role", value: candidate.designation },
                                { label: "Current CTC", key: "currentCtc", confKey: "current_ctc", value: candidate.currentCtc ?? "" },
                                { label: "Expected CTC", key: "expectedCtc", confKey: "expected_ctc", value: candidate.expectedCtc ?? "" },
                                { label: "Notice Period", key: "noticePeriod", confKey: "notice_period", value: candidate.noticePeriod ?? "" },
                                { label: "Experience (Yrs)", key: "experience", confKey: "total_experience_years", value: candidate.experience ? String(candidate.experience) : "" },
                                { label: "Current Location (Optional)", key: "currentLocation", confKey: "current_location", value: candidate.currentLocation },
                                { label: "Preferred Location (Optional)", key: "preferredLocation", confKey: "", value: candidate.preferredLocation },
                            ].map(f => {
                                const highlight = f.confKey ? fieldNeedsReview(f.confKey, f.value) : false;
                                return (
                                    <div key={f.key} className="space-y-1.5">
                                        <Label className="text-xs text-muted-foreground">
                                            {f.label} {highlight && <span className="text-amber-600">(verify)</span>}
                                        </Label>
                                        <Input
                                            defaultValue={f.value}
                                            key={`${candidate.id}-${f.key}-${f.value}`}
                                            onBlur={e => {
                                                const next = e.target.value.trim();
                                                if (next === f.value) return;
                                                mutations.patchCandidate.mutate({
                                                    id: candidate.id,
                                                    patch:
                                                        f.key === "experience"
                                                            ? { experience: next ? Number(next) : 0 }
                                                            : ({ [f.key]: next || null } as Partial<Candidate>),
                                                });
                                            }}
                                            className={cn(
                                                highlight && "border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20"
                                            )}
                                        />
                                    </div>
                                );
                            })}
                        </div>

                        <div className="space-y-1.5">
                            <Label className="text-xs text-muted-foreground">Education</Label>
                            <Input
                                defaultValue={candidate.education ?? ""}
                                key={`${candidate.id}-edu-${candidate.education ?? ""}`}
                                onBlur={e =>
                                    mutations.patchCandidate.mutate({
                                        id: candidate.id,
                                        patch: { education: e.target.value.trim() || null },
                                    })
                                }
                            />
                        </div>

                        {(candidate.skills || []).length > 0 && (
                            <div className="space-y-2">
                                <Label className="text-xs text-muted-foreground">Skills</Label>
                                <div className="flex flex-wrap gap-1.5">
                                    {(candidate.skills || []).map((skill, idx) => (
                                        <Badge key={`${skill}-${idx}`} variant="secondary">
                                            {skill}
                                        </Badge>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="space-y-2 border-t pt-4">
                            <div className="flex items-center justify-between">
                                <Label className="text-sm font-semibold">Resume</Label>
                                <div className="flex items-center gap-2">
                                    <Button type="button" size="sm" variant="ghost" onClick={() => setShowRawText(v => !v)}>
                                        {showRawText ? "Show Preview" : "Show Extracted Text"}
                                    </Button>
                                    {resumeUrl && (
                                        <a
                                            href={resumeUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                        >
                                            Open file <ExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                    )}
                                </div>
                            </div>

                            {showRawText ? (
                                <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-4 font-mono text-xs">
                                    {candidate.resumeRawText || "No raw resume text stored."}
                                </pre>
                            ) : resumeUrl && isPdf ? (
                                <iframe src={resumeUrl} title="Resume preview" className="h-[600px] w-full rounded-md border" />
                            ) : resumeUrl && isImage ? (
                                <img src={resumeUrl} alt="Resume preview" className="max-h-[600px] rounded-md border" />
                            ) : (
                                <div className="flex items-center gap-2 rounded-md border border-dashed p-6 text-sm text-muted-foreground">
                                    <FileText className="h-4 w-4" />
                                    <span>{candidate.cvFileName || "No resume uploaded yet."}</span>
                                </div>
                            )}
                        </div>
                    </TabsContent>

                    {/* TAB 3: ACTIVITY LOG */}
                    <TabsContent value="activity" className="mt-0 space-y-4">
                        <div className="flex gap-2">
                            <Input
                                value={noteText}
                                onChange={e => setNoteText(e.target.value)}
                                onKeyDown={e => e.key === "Enter" && handleAddNote()}
                                placeholder="Log a quick update or note…"
                            />
                            <Button onClick={handleAddNote} className="gap-1.5">
                                <Send className="h-3.5 w-3.5" /> Log
                            </Button>
                        </div>
                        <div className="space-y-2">
                            {(candidate.activityLog || []).map(log => (
                                <div key={log.id} className="rounded-md border bg-muted/20 p-3 text-sm">
                                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                                        <span className="font-medium text-foreground">{log.authorName}</span>
                                        <span>{log.formattedDate}</span>
                                    </div>
                                    <p className="mt-1 text-foreground/90">{log.note}</p>
                                </div>
                            ))}
                        </div>
                    </TabsContent>
                </Tabs>
            </CardContent>
        </Card>
    );
}
