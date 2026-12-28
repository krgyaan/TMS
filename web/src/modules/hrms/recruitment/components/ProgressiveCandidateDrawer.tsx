import { useEffect, useMemo, useState } from "react";
import {
    AlertTriangle,
    ArrowRight,
    Check,
    ExternalLink,
    FileText,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type {
    Candidate,
    Interview,
    Referral,
    Vacancy,
    WhatsAppTemplate,
} from "../types";
import type { useRecruitmentMutations } from "../useRecruitment";
import {
    buildWaMeUrl,
    calculateOverallScreeningScore,
    createActivityLogEntry,
    interpolateWhatsAppTemplate,
    todayIsoDate,
} from "../utils";
import { RatingInput } from "./RatingInput";
import { StatusPill } from "./StatusPill";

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

export function resolveActiveStageKey(candidate: Candidate): StageKey {
    if (candidate.joining?.joiningStatus === "Joined" || candidate.stageBucket === "Joined") {
        return "joining";
    }
    if (candidate.offer || candidate.stageBucket === "Offered" || candidate.stageBucket === "Selected") {
        return "offer";
    }
    if (candidate.stageBucket === "With Director") return "dir";
    if (candidate.stageBucket === "With Team Leader") return "tl";
    if (candidate.stageBucket === "HR Shortlisted") return "hr";
    if (candidate.stageBucket === "Called") return "hr";
    if (candidate.screening && candidate.callLogs.length === 0) return "status1";
    if (!candidate.screening) return "pruning";
    return "status1";
}

export function getPrimaryActionLabel(candidate: Candidate): string {
    if (candidate.isClosed) return "Open";
    const active = resolveActiveStageKey(candidate);
    switch (active) {
        case "pruning":
            return "Score Profile";
        case "status1":
            return "Log Call";
        case "hr":
            return "Score HR";
        case "tl":
            return "Score TL";
        case "dir":
            return "Score Dir";
        case "offer":
            return "Offer / Join";
        case "joining":
            return "Open";
    }
}

interface ProgressiveCandidateDrawerProps {
    candidate: Candidate | null;
    vacancy: Vacancy | null;
    referral: Referral | null;
    templatesByStatus: Map<string, WhatsAppTemplate>;
    authorName: string;
    mutations: ReturnType<typeof useRecruitmentMutations>;
    onClose: () => void;
    onOpenFullWhatsApp: (candidate: Candidate) => void;
}

export function ProgressiveCandidateDrawer({
    candidate,
    vacancy,
    referral,
    templatesByStatus,
    authorName,
    mutations,
    onClose,
    onOpenFullWhatsApp,
}: ProgressiveCandidateDrawerProps) {
    const [drawerTab, setDrawerTab] = useState<"scorecard" | "profile" | "activity">("scorecard");
    const [expandedStage, setExpandedStage] = useState<string>("pruning");
    const [showRawText, setShowRawText] = useState(false);
    const [noteText, setNoteText] = useState("");

    // Local stage draft states (initialized from candidate when opened)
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
        setDrawerTab("scorecard");
        setExpandedStage(resolveActiveStageKey(candidate));
        setShowRawText(false);
        setNoteText("");

        setPrimaryRel(candidate.screening?.primaryRelevance ?? 3);
        setSecondaryRel(candidate.screening?.secondaryRelevance ?? 3);
        setPruningDecision(candidate.screening?.decision ?? "Pruning Cleared");
        setPruningRemarks(candidate.screening?.remarks ?? "");

        const lastCall = candidate.callLogs[candidate.callLogs.length - 1];
        setCallOutcome(lastCall?.outcome ?? "Interested");
        setCallRemarks(lastCall?.remarks ?? "");
        setNoticePeriodDraft(candidate.noticePeriod ?? lastCall?.noticePeriod ?? "30 Days");

        const findInt = (round: Interview["round"]) =>
            candidate.interviews.find(i => i.round === round);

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

    if (!candidate) return null;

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
        if (matched && candidate.contactNo && candidate.contactNo !== "-") {
            const text = interpolateWhatsAppTemplate(matched.body, {
                candidateName: candidate.candidateName,
                role: candidate.appliedRole,
            });
            mutations.logWhatsAppMessage.mutate({
                candidateId: candidate.id,
                templateTitle: matched.title,
                recipient: candidate.contactNo,
                body: text,
            });
            window.open(buildWaMeUrl(candidate.contactNo, text), "_blank", "noopener,noreferrer");
            return;
        }
        onOpenFullWhatsApp(candidate);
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
            {
                onSuccess: () => {
                    if (pruningDecision === "Pruning Cleared") setExpandedStage("status1");
                },
            }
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
            {
                onSuccess: () => {
                    if (callOutcome === "Interested" || callOutcome === "Semi Interested") {
                        setExpandedStage("hr");
                    }
                },
            }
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
                remarks: "Issued from candidate drawer",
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
        <Sheet open={Boolean(candidate)} onOpenChange={open => !open && onClose()}>
            <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
                {/* Header */}
                <SheetHeader className="border-b px-5 py-4">
                    <div className="flex items-start justify-between gap-3 pr-6">
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <SheetTitle className="truncate text-base font-semibold">
                                    {candidate.candidateName}
                                </SheetTitle>
                                <StatusPill status={candidate.currentStatus} />
                            </div>
                            <SheetDescription className="mt-0.5 text-xs">
                                {candidate.candidateCode} · {candidate.appliedRole}
                                {vacancy ? ` (${vacancy.vacancyCode})` : ""}
                            </SheetDescription>
                        </div>

                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 shrink-0 gap-1.5 text-xs"
                            onClick={handleQuickWhatsApp}
                        >
                            <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                            WhatsApp
                        </Button>
                    </div>

                    {/* Horizontal Stage Stepper */}
                    <div className="mt-3 flex items-center justify-between gap-1 overflow-x-auto rounded-md border bg-muted/30 px-2.5 py-2">
                        {STEPPER_ITEMS.map((step, idx) => {
                            const isDone = idx < activeIdx || candidate.stageBucket === "Joined";
                            const isActive = idx === activeIdx && candidate.stageBucket !== "Joined";
                            return (
                                <button
                                    key={step.key}
                                    type="button"
                                    onClick={() => {
                                        setDrawerTab("scorecard");
                                        setExpandedStage(step.key);
                                    }}
                                    className={cn(
                                        "flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-background",
                                        isActive && "bg-background text-primary shadow-xs ring-1 ring-primary/30",
                                        isDone && "text-emerald-700 dark:text-emerald-400",
                                        !isActive && !isDone && "text-muted-foreground"
                                    )}
                                >
                                    <span
                                        className={cn(
                                            "flex h-4 w-4 items-center justify-center rounded-full text-[9px]",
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

                    {/* Clean Drawer Tabs */}
                    <Tabs
                        value={drawerTab}
                        onValueChange={v => setDrawerTab(v as "scorecard" | "profile" | "activity")}
                        className="mt-3"
                    >
                        <TabsList className="h-8">
                            <TabsTrigger value="scorecard" className="text-xs">
                                Scorecard
                            </TabsTrigger>
                            <TabsTrigger value="profile" className="text-xs">
                                Profile & Resume
                            </TabsTrigger>
                            <TabsTrigger value="activity" className="text-xs">
                                Activity Log ({candidate.activityLog?.length || 0})
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                </SheetHeader>

                {/* Scrollable Body */}
                <div className="flex-1 overflow-y-auto px-5 py-4">
                    <Tabs value={drawerTab}>
                        {/* TAB 1: PROGRESSIVE SCORECARD ACCORDION */}
                        <TabsContent value="scorecard" className="mt-0 space-y-2">
                            <Accordion
                                type="single"
                                collapsible
                                value={expandedStage}
                                onValueChange={setExpandedStage}
                                className="rounded-md border"
                            >
                                {/* 1. Pruning / Relevance */}
                                <AccordionItem value="pruning" className="px-3">
                                    <AccordionTrigger className="py-3 text-xs hover:no-underline">
                                        <div className="flex w-full items-center justify-between pr-2">
                                            <span className="font-semibold">1. Pruning & Relevance (1–5)</span>
                                            <Badge variant="secondary" className="text-[10px] tabular-nums">
                                                {candidate.screening
                                                    ? `${candidate.screening.overallScore.toFixed(1)}/5 · ${candidate.screening.decision}`
                                                    : "Pending"}
                                            </Badge>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="space-y-3 pb-3">
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <RatingInput label="Primary Relevance" value={primaryRel} onChange={setPrimaryRel} />
                                            <RatingInput label="Secondary Relevance" value={secondaryRel} onChange={setSecondaryRel} />
                                        </div>
                                        <div className="flex items-center justify-between rounded bg-muted/40 px-3 py-1.5 text-xs">
                                            <span>Calculated Relevance Score</span>
                                            <strong className="tabular-nums">{pruningScore} / 5</strong>
                                        </div>
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div className="space-y-1">
                                                <Label className="text-xs">Decision</Label>
                                                <Select
                                                    value={pruningDecision}
                                                    onValueChange={v => setPruningDecision(v as "Pruning Cleared" | "Pruning Rejected")}
                                                >
                                                    <SelectTrigger size="sm" className="w-full text-xs">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="Pruning Cleared">Pruning Cleared</SelectItem>
                                                        <SelectItem value="Pruning Rejected">Pruning Rejected</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">Remarks</Label>
                                                <Input
                                                    value={pruningRemarks}
                                                    onChange={e => setPruningRemarks(e.target.value)}
                                                    placeholder="Key reason or note"
                                                    className="h-8 text-xs"
                                                />
                                            </div>
                                        </div>
                                        <Button size="sm" className="gap-1.5" onClick={handleSavePruning} disabled={mutations.saveScreening.isPending}>
                                            Save & Advance <ArrowRight className="h-3.5 w-3.5" />
                                        </Button>
                                    </AccordionContent>
                                </AccordionItem>

                                {/* 2. Status 1 — Call Outcome */}
                                <AccordionItem value="status1" className="px-3">
                                    <AccordionTrigger className="py-3 text-xs hover:no-underline">
                                        <div className="flex w-full items-center justify-between pr-2">
                                            <span className="font-semibold">2. Status 1 — Candidate Interest</span>
                                            <Badge variant="secondary" className="text-[10px]">
                                                {lastCall ? lastCall.outcome : "Pending"}
                                            </Badge>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="space-y-3 pb-3">
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div className="space-y-1">
                                                <Label className="text-xs">Call Outcome</Label>
                                                <Select value={callOutcome} onValueChange={setCallOutcome}>
                                                    <SelectTrigger size="sm" className="w-full text-xs">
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
                                            <div className="space-y-1">
                                                <Label className="text-xs">Notice Period</Label>
                                                <Input
                                                    value={noticePeriodDraft}
                                                    onChange={e => setNoticePeriodDraft(e.target.value)}
                                                    className="h-8 text-xs"
                                                />
                                            </div>
                                        </div>
                                        <div className="space-y-1">
                                            <Label className="text-xs">Call Remarks</Label>
                                            <Textarea
                                                rows={2}
                                                value={callRemarks}
                                                onChange={e => setCallRemarks(e.target.value)}
                                                placeholder="Interest, availability, salary expectation…"
                                                className="text-xs"
                                            />
                                        </div>
                                        <Button size="sm" className="gap-1.5" onClick={handleSaveStatus1} disabled={mutations.saveCallLog.isPending}>
                                            Save & Advance <ArrowRight className="h-3.5 w-3.5" />
                                        </Button>
                                    </AccordionContent>
                                </AccordionItem>

                                {/* 3. Status 2 — HR Scorecard */}
                                <AccordionItem value="hr" className="px-3">
                                    <AccordionTrigger className="py-3 text-xs hover:no-underline">
                                        <div className="flex w-full items-center justify-between pr-2">
                                            <span className="font-semibold">3. Status 2 — HR Scorecard</span>
                                            <Badge variant="secondary" className="text-[10px] tabular-nums">
                                                {hrInt ? `${hrInt.rating ?? "—"}/5 · ${hrInt.hrRecommendation ?? hrInt.status}` : "Pending"}
                                            </Badge>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="space-y-3 pb-3">
                                        <RatingInput label="HR Overall Rating (Relevance / Interest / Comm.)" value={hrScore} onChange={setHrScore} />
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div className="space-y-1">
                                                <Label className="text-xs">HR Decision</Label>
                                                <Select
                                                    value={hrDecision}
                                                    onValueChange={v => setHrDecision(v as "Shortlist for Technical Interview" | "Hold" | "Reject")}
                                                >
                                                    <SelectTrigger size="sm" className="w-full text-xs">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="Shortlist for Technical Interview">Shortlist for Technical</SelectItem>
                                                        <SelectItem value="Hold">On Hold</SelectItem>
                                                        <SelectItem value="Reject">Reject</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">HR Remarks</Label>
                                                <Input value={hrRemarks} onChange={e => setHrRemarks(e.target.value)} className="h-8 text-xs" />
                                            </div>
                                        </div>
                                        <Button size="sm" className="gap-1.5" onClick={() => handleSaveInterviewScore("HR")} disabled={mutations.saveInterview.isPending}>
                                            Save & Advance <ArrowRight className="h-3.5 w-3.5" />
                                        </Button>
                                    </AccordionContent>
                                </AccordionItem>

                                {/* 4. Status 3 — Technical / TL Scorecard */}
                                <AccordionItem value="tl" className="px-3">
                                    <AccordionTrigger className="py-3 text-xs hover:no-underline">
                                        <div className="flex w-full items-center justify-between pr-2">
                                            <span className="font-semibold">4. Status 3 — Technical / TL Scorecard</span>
                                            <Badge variant="secondary" className="text-[10px] tabular-nums">
                                                {tlInt ? `${tlInt.rating ?? "—"}/5 · ${tlInt.technicalRecommendation ?? tlInt.status}` : "Pending"}
                                            </Badge>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="space-y-3 pb-3">
                                        <RatingInput label="TL Overall Rating (Relevance / Interest / Perf.)" value={tlScore} onChange={setTlScore} />
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div className="space-y-1">
                                                <Label className="text-xs">TL Decision</Label>
                                                <Select
                                                    value={tlDecision}
                                                    onValueChange={v => setTlDecision(v as "Selected for Director Interview" | "Hold" | "Reject")}
                                                >
                                                    <SelectTrigger size="sm" className="w-full text-xs">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="Selected for Director Interview">Select for Director</SelectItem>
                                                        <SelectItem value="Hold">On Hold</SelectItem>
                                                        <SelectItem value="Reject">Reject</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">TL Feedback</Label>
                                                <Input value={tlRemarks} onChange={e => setTlRemarks(e.target.value)} className="h-8 text-xs" />
                                            </div>
                                        </div>
                                        <Button size="sm" className="gap-1.5" onClick={() => handleSaveInterviewScore("Technical")} disabled={mutations.saveInterview.isPending}>
                                            Save & Advance <ArrowRight className="h-3.5 w-3.5" />
                                        </Button>
                                    </AccordionContent>
                                </AccordionItem>

                                {/* 5. Status 4 — Director Scorecard */}
                                <AccordionItem value="dir" className="px-3">
                                    <AccordionTrigger className="py-3 text-xs hover:no-underline">
                                        <div className="flex w-full items-center justify-between pr-2">
                                            <span className="font-semibold">5. Status 4 — Director Scorecard</span>
                                            <Badge variant="secondary" className="text-[10px] tabular-nums">
                                                {dirInt ? `${dirInt.rating ?? "—"}/5 · ${dirInt.directorDecision ?? dirInt.status}` : "Pending"}
                                            </Badge>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="space-y-3 pb-3">
                                        <RatingInput label="Director Overall Rating (Fit / Potential / Perf.)" value={dirScore} onChange={setDirScore} />
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div className="space-y-1">
                                                <Label className="text-xs">Director Decision</Label>
                                                <Select
                                                    value={dirDecision}
                                                    onValueChange={v => setDirDecision(v as "Selected" | "Hold" | "Rejected")}
                                                >
                                                    <SelectTrigger size="sm" className="w-full text-xs">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="Selected">Selected</SelectItem>
                                                        <SelectItem value="Hold">On Hold</SelectItem>
                                                        <SelectItem value="Rejected">Rejected</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">Director Remarks</Label>
                                                <Input value={dirRemarks} onChange={e => setDirRemarks(e.target.value)} className="h-8 text-xs" />
                                            </div>
                                        </div>
                                        <Button size="sm" className="gap-1.5" onClick={() => handleSaveInterviewScore("Director")} disabled={mutations.saveInterview.isPending}>
                                            Save & Advance <ArrowRight className="h-3.5 w-3.5" />
                                        </Button>
                                    </AccordionContent>
                                </AccordionItem>

                                {/* 6. Offer */}
                                <AccordionItem value="offer" className="px-3">
                                    <AccordionTrigger className="py-3 text-xs hover:no-underline">
                                        <div className="flex w-full items-center justify-between pr-2">
                                            <span className="font-semibold">6. Offer Details</span>
                                            <Badge variant="secondary" className="text-[10px]">
                                                {candidate.offer ? `Offered · ${candidate.offer.candidateResponse}` : "Pending"}
                                            </Badge>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="space-y-3 pb-3">
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <div className="space-y-1">
                                                <Label className="text-xs">Offered Salary</Label>
                                                <Input value={offerSalary} onChange={e => setOfferSalary(e.target.value)} placeholder="e.g. 1400000" className="h-8 text-xs" />
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">Offer Date</Label>
                                                <Input type="date" value={offerDate} onChange={e => setOfferDate(e.target.value)} className="h-8 text-xs" />
                                            </div>
                                        </div>
                                        <Button size="sm" className="gap-1.5" onClick={handleSaveOffer} disabled={mutations.saveOffer.isPending}>
                                            Save Offer & Advance <ArrowRight className="h-3.5 w-3.5" />
                                        </Button>
                                    </AccordionContent>
                                </AccordionItem>

                                {/* 7. Joining & Referral Incentive */}
                                <AccordionItem value="joining" className="px-3">
                                    <AccordionTrigger className="py-3 text-xs hover:no-underline">
                                        <div className="flex w-full items-center justify-between pr-2">
                                            <span className="font-semibold">7. Joining & Referral Incentive</span>
                                            <Badge variant="secondary" className="text-[10px]">
                                                {candidate.joining?.joiningStatus ?? (referral ? `Ref: ${referral.paymentStatus}` : "Pending")}
                                            </Badge>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="space-y-3 pb-3">
                                        <div className="space-y-1">
                                            <Label className="text-xs">Date of Joining</Label>
                                            <Input type="date" value={joiningDate} onChange={e => setJoiningDate(e.target.value)} className="h-8 text-xs" />
                                        </div>
                                        {referral && (
                                            <div className="rounded border bg-muted/30 p-2.5 text-xs">
                                                Referrer: <strong>{referral.referrer}</strong> · Incentive due:{" "}
                                                <strong>{referral.paymentDueDate || "Joining Date + 90 days"}</strong>
                                            </div>
                                        )}
                                        <Button size="sm" onClick={handleMarkJoined}>
                                            Mark Joined
                                        </Button>
                                    </AccordionContent>
                                </AccordionItem>
                            </Accordion>
                        </TabsContent>

                        {/* TAB 2: PROFILE & RESUME */}
                        <TabsContent value="profile" className="mt-0 space-y-4">
                            {meta?.warnings && meta.warnings.length > 0 && (
                                <Alert className="border-amber-200 bg-amber-50/70 py-2 dark:border-amber-900 dark:bg-amber-950/30">
                                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                                    <AlertDescription className="text-xs text-amber-800 dark:text-amber-300">
                                        {meta.warnings.join(" · ")}
                                    </AlertDescription>
                                </Alert>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                {[
                                    { label: "Email", key: "email", confKey: "email", value: candidate.email },
                                    { label: "Phone", key: "contactNo", confKey: "phone", value: candidate.contactNo },
                                    { label: "Current Employer", key: "employer", confKey: "current_company", value: candidate.employer },
                                    { label: "Designation", key: "designation", confKey: "current_role", value: candidate.designation },
                                    { label: "Current CTC", key: "currentCtc", confKey: "current_ctc", value: candidate.currentCtc ?? "" },
                                    { label: "Expected CTC", key: "expectedCtc", confKey: "expected_ctc", value: candidate.expectedCtc ?? "" },
                                    { label: "Notice Period", key: "noticePeriod", confKey: "notice_period", value: candidate.noticePeriod ?? "" },
                                    { label: "Experience (Yrs)", key: "experience", confKey: "total_experience_years", value: candidate.experience ? String(candidate.experience) : "" },
                                    { label: "Current Location", key: "currentLocation", confKey: "current_location", value: candidate.currentLocation },
                                    { label: "Preferred Location", key: "preferredLocation", confKey: "", value: candidate.preferredLocation },
                                ].map(f => {
                                    const highlight = f.confKey ? fieldNeedsReview(f.confKey, f.value) : false;
                                    return (
                                        <div key={f.key} className="space-y-1">
                                            <Label className="text-[11px] text-muted-foreground">
                                                {f.label}{" "}
                                                {highlight && <span className="text-amber-600">(verify)</span>}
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
                                                    "h-8 text-xs",
                                                    highlight && "border-amber-300 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20"
                                                )}
                                            />
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="space-y-1">
                                <Label className="text-[11px] text-muted-foreground">Education</Label>
                                <Input
                                    defaultValue={candidate.education ?? ""}
                                    key={`${candidate.id}-edu-${candidate.education ?? ""}`}
                                    onBlur={e =>
                                        mutations.patchCandidate.mutate({
                                            id: candidate.id,
                                            patch: { education: e.target.value.trim() || null },
                                        })
                                    }
                                    className="h-8 text-xs"
                                />
                            </div>

                            {(candidate.skills || []).length > 0 && (
                                <div className="space-y-1.5">
                                    <Label className="text-[11px] text-muted-foreground">Skills</Label>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(candidate.skills || []).map((skill, idx) => (
                                            <Badge key={`${skill}-${idx}`} variant="secondary" className="text-[11px]">
                                                {skill}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="space-y-2 border-t pt-3">
                                <div className="flex items-center justify-between">
                                    <Label className="text-xs font-semibold">Resume</Label>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 text-xs"
                                            onClick={() => setShowRawText(v => !v)}
                                        >
                                            {showRawText ? "Show Preview" : "Show Extracted Text"}
                                        </Button>
                                        {resumeUrl && (
                                            <a
                                                href={resumeUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                            >
                                                Open <ExternalLink className="h-3 w-3" />
                                            </a>
                                        )}
                                    </div>
                                </div>

                                {showRawText ? (
                                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded border bg-muted/30 p-3 font-mono text-[11px]">
                                        {candidate.resumeRawText || "No raw resume text stored."}
                                    </pre>
                                ) : resumeUrl && isPdf ? (
                                    <iframe src={resumeUrl} title="Resume preview" className="h-80 w-full rounded border" />
                                ) : resumeUrl && isImage ? (
                                    <img src={resumeUrl} alt="Resume preview" className="max-h-80 rounded border" />
                                ) : (
                                    <div className="flex items-center gap-2 rounded border border-dashed p-4 text-xs text-muted-foreground">
                                        <FileText className="h-4 w-4" />
                                        <span>{candidate.cvFileName || "No resume uploaded yet."}</span>
                                    </div>
                                )}
                            </div>
                        </TabsContent>

                        {/* TAB 3: ACTIVITY LOG */}
                        <TabsContent value="activity" className="mt-0 space-y-3">
                            <div className="flex gap-2">
                                <Input
                                    value={noteText}
                                    onChange={e => setNoteText(e.target.value)}
                                    onKeyDown={e => e.key === "Enter" && handleAddNote()}
                                    placeholder="Log a quick update or note…"
                                    className="h-8 text-xs"
                                />
                                <Button size="sm" className="h-8 gap-1" onClick={handleAddNote}>
                                    <Send className="h-3 w-3" /> Log
                                </Button>
                            </div>
                            <div className="space-y-2">
                                {(candidate.activityLog || []).map(log => (
                                    <div key={log.id} className="rounded border bg-muted/20 p-2.5 text-xs">
                                        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                            <span className="font-medium text-foreground">{log.authorName}</span>
                                            <span>{log.formattedDate}</span>
                                        </div>
                                        <p className="mt-0.5 text-foreground/90">{log.note}</p>
                                    </div>
                                ))}
                            </div>
                        </TabsContent>
                    </Tabs>
                </div>
            </SheetContent>
        </Sheet>
    );
}
