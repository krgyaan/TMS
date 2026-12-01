import { memo, useCallback, useState } from "react";
import {
    ArrowLeft,
    Calendar,
    CheckCircle2,
    Edit,
    FileText,
    Lock,
    MessageSquare,
    PhoneCall,
    RotateCcw,
    Star,
    XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { canViewStageFeedback } from "../permissions";
import type {
    Candidate,
    RecruitmentRole,
    Referral,
    Vacancy,
} from "../types";
import {
    formatAmountOrPlaceholder,
    formatDdMmYyyy,
} from "../utils";
import { ActivityLogList } from "./ActivityLogList";
import type { CandidateStageDrawerState } from "./CandidateStageDrawers";
import type { CandidateStepperDrawerState } from "./CandidateStepperDrawer";
import { StatusPill } from "./StatusPill";

interface CandidateDetailPageProps {
    candidate: Candidate;
    vacancy: Vacancy | null;
    referral: Referral | null;
    activeRole: RecruitmentRole;
    canManage: boolean;
    onBack: () => void;
    onOpenStepper: (state: CandidateStepperDrawerState) => void;
    onOpenStageDrawer?: (state: CandidateStageDrawerState) => void;
    onSendWhatsApp: (candidate: Candidate) => void;
    onReopenCandidate: (candidateId: string, reason: string) => void;
    onAddNote: (note: string) => void;
}

/**
 * Candidate Detail Page (Section 6):
 * Sections: Profile and CV, scores, call history, each interview round,
 * offer and joining, referral status, messages sent, activity log.
 * Rule: "Ratings and remarks are visible only to HR and the people in that stage."
 * Rule: "Closed candidates: Read-only unless reopened by HR."
 */
export const CandidateDetailPage = memo(function CandidateDetailPage({
    candidate,
    vacancy,
    referral,
    activeRole,
    canManage,
    onBack,
    onOpenStepper,
    onOpenStageDrawer,
    onSendWhatsApp,
    onReopenCandidate,
    onAddNote,
}: CandidateDetailPageProps) {
    const [showReopenInput, setShowReopenInput] = useState(false);
    const [reopenReason, setReopenReason] = useState("");

    const canSeeScreeningFeedback = canViewStageFeedback(
        activeRole,
        "Screening"
    );

    const handleConfirmReopen = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            if (!reopenReason.trim()) return;
            onReopenCandidate(candidate.id, reopenReason.trim());
            setReopenReason("");
            setShowReopenInput(false);
        },
        [candidate.id, reopenReason, onReopenCandidate]
    );

    return (
        <div className="rec-candidate-detail space-y-4">
            {/* Top Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/20 p-3">
                <div className="flex items-center gap-3">
                    <Button variant="outline" size="sm" onClick={onBack}>
                        <ArrowLeft className="mr-1.5 h-4 w-4" />
                        Back to Candidates
                    </Button>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-primary">
                                {candidate.candidateCode}
                            </span>
                            <h2 className="text-lg font-semibold">
                                {candidate.candidateName}
                            </h2>
                            <StatusPill status={candidate.currentStatus} />
                            {candidate.isClosed && (
                                <Badge variant="destructive" className="text-[10px]">
                                    CLOSED (READ-ONLY)
                                </Badge>
                            )}
                            {candidate.isSample && (
                                <Badge variant="outline" className="text-[10px]">
                                    SAMPLE
                                </Badge>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            Applied Role:{" "}
                            <strong>
                                {vacancy
                                    ? `${vacancy.vacancyCode} — ${candidate.appliedRole}`
                                    : candidate.appliedRole}
                            </strong>{" "}
                            · Source: <strong>{candidate.source}</strong> · Next Action:{" "}
                            <strong>{candidate.nextAction}</strong>
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {canManage && !candidate.isClosed && (
                        <>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    onOpenStepper({
                                        type: "open",
                                        initialStep: 1,
                                        candidate,
                                    })
                                }
                            >
                                <Edit className="mr-1.5 h-4 w-4" />
                                Edit Profile
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    onOpenStepper({
                                        type: "open",
                                        initialStep: 2,
                                        candidate,
                                    })
                                }
                            >
                                <Star className="mr-1.5 h-4 w-4" />
                                Score Profile (Step 2)
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    onOpenStepper({
                                        type: "open",
                                        initialStep: 3,
                                        candidate,
                                    })
                                }
                            >
                                <PhoneCall className="mr-1.5 h-4 w-4" />
                                Log Call (Step 3)
                            </Button>
                            <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => onSendWhatsApp(candidate)}
                            >
                                <MessageSquare className="mr-1.5 h-4 w-4" />
                                Send WhatsApp
                            </Button>
                        </>
                    )}

                    {canManage && candidate.isClosed && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setShowReopenInput(v => !v)}
                        >
                            <RotateCcw className="mr-1.5 h-4 w-4" />
                            Reopen Candidate
                        </Button>
                    )}
                </div>
            </div>

            {showReopenInput && (
                <form
                    onSubmit={handleConfirmReopen}
                    className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-3"
                >
                    <Input
                        className="flex-1"
                        value={reopenReason}
                        onChange={e => setReopenReason(e.target.value)}
                        placeholder="Mandatory reason for reopening this closed candidate..."
                        required
                    />
                    <Button type="submit" size="sm" disabled={!reopenReason.trim()}>
                        Confirm Reopen
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowReopenInput(false)}
                    >
                        Cancel
                    </Button>
                </form>
            )}

            {/* Quick Stage Flow Actions (Steps 4 to 10) */}
            {!candidate.isClosed && onOpenStageDrawer && activeRole !== "Leadership" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/15 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-muted-foreground">
                        Recruitment Pipeline Steps (4–10):
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {activeRole === "HR" && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() =>
                                    onOpenStageDrawer({
                                        type: "step-4-hr",
                                        candidate,
                                    })
                                }
                            >
                                Step 4: HR Interview
                            </Button>
                        )}
                        {(activeRole === "HR" || activeRole === "Team Leader") && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() =>
                                    onOpenStageDrawer({
                                        type: "step-5-technical",
                                        candidate,
                                    })
                                }
                            >
                                Step 5: Technical Interview
                            </Button>
                        )}
                        {(activeRole === "HR" || activeRole === "Director") && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    onOpenStageDrawer({
                                        type: "step-6-director",
                                        candidate,
                                    })
                                }
                                className="h-7 text-xs"
                            >
                                Step 6: Director Interview
                            </Button>
                        )}
                        {activeRole === "HR" && (
                            <>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs"
                                    onClick={() =>
                                        onOpenStageDrawer({
                                            type: "step-7-offer",
                                            candidate,
                                        })
                                    }
                                >
                                    Step 7: Offer Letter
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs"
                                    onClick={() =>
                                        onOpenStageDrawer({
                                            type: "step-8-joining",
                                            candidate,
                                        })
                                    }
                                >
                                    Step 8: Joining &amp; Docs
                                </Button>
                                {candidate.source === "Employee Referral" &&
                                    referral && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-7 text-xs"
                                            onClick={() =>
                                                onOpenStageDrawer({
                                                    type: "step-9-referral",
                                                    referral,
                                                    candidate,
                                                })
                                            }
                                        >
                                            Step 9: Referral
                                        </Button>
                                    )}
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs text-destructive"
                                    onClick={() =>
                                        onOpenStageDrawer({
                                            type: "step-10-closure",
                                            candidate,
                                        })
                                    }
                                >
                                    Step 10: Close
                                </Button>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* 1. Profile and CV & 2. Screening Scores */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">
                            1. Candidate Profile &amp; CV
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Contact No. (WhatsApp)
                                </div>
                                <div className="mt-0.5 font-mono font-semibold">
                                    {candidate.contactNo}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">Email</div>
                                <div className="mt-0.5 truncate font-medium">
                                    {candidate.email}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Date Added
                                </div>
                                <div className="mt-0.5 font-semibold">
                                    {formatDdMmYyyy(candidate.startDate)}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Employer &amp; Designation
                                </div>
                                <div className="mt-0.5 font-semibold">
                                    {candidate.designation}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    {candidate.employer}{" "}
                                    {candidate.companyTurnover
                                        ? `(T.O.: ${candidate.companyTurnover})`
                                        : ""}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Experience &amp; Education
                                </div>
                                <div className="mt-0.5 font-semibold">
                                    {candidate.experience} Years
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    {candidate.education || "—"}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Annual Salary
                                </div>
                                <div className="mt-0.5 font-semibold">
                                    {formatAmountOrPlaceholder(
                                        candidate.annualSalary,
                                        candidate.isSample
                                    )}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Current / Preferred Location
                                </div>
                                <div className="mt-0.5 font-medium">
                                    {candidate.currentLocation} →{" "}
                                    {candidate.preferredLocation}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Source &amp; Referrer
                                </div>
                                <div className="mt-0.5 font-medium">
                                    {candidate.source}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                    Referrer: {candidate.referrer}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/20 p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    CV Document
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 truncate">
                                    {candidate.cvFileName ? (
                                        <>
                                            <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
                                            <span className="truncate font-mono text-xs font-medium">
                                                {candidate.cvFileName}
                                            </span>
                                        </>
                                    ) : (
                                        <span className="text-muted-foreground">
                                            No CV attached
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* 2. Screening Scores (Role-gated per Section 6) */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">
                            2. Screening &amp; Relevance Scores
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {!canSeeScreeningFeedback ? (
                            <div className="flex items-center gap-2 rounded-md border border-dashed p-4 text-xs text-muted-foreground">
                                <Lock className="h-4 w-4 shrink-0" />
                                <span>
                                    Screening ratings and remarks are visible only to HR.
                                </span>
                            </div>
                        ) : !candidate.screening ? (
                            <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                                Profile not yet scored in Step 2.
                            </div>
                        ) : (
                            <div className="space-y-3 text-sm">
                                <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2.5">
                                    <span className="text-xs text-muted-foreground">
                                        Overall Relevance Score
                                    </span>
                                    <span className="text-lg font-bold tabular-nums text-primary">
                                        {candidate.screening.overallScore.toFixed(1)} / 5.0
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 gap-2.5 text-xs">
                                    <div className="rounded border p-2">
                                        <div className="text-muted-foreground">
                                            Primary Relevance
                                        </div>
                                        <div className="mt-0.5 font-semibold">
                                            {candidate.screening.primaryRelevance} / 5
                                        </div>
                                    </div>
                                    <div className="rounded border p-2">
                                        <div className="text-muted-foreground">
                                            Secondary Relevance
                                        </div>
                                        <div className="mt-0.5 font-semibold">
                                            {candidate.screening.secondaryRelevance} / 5
                                        </div>
                                    </div>
                                </div>
                                <div className="flex items-center justify-between text-xs">
                                    <span className="text-muted-foreground">Decision:</span>
                                    <StatusPill status={candidate.screening.decision} />
                                </div>
                                {candidate.screening.remarks && (
                                    <div className="rounded border bg-muted/15 p-2.5 text-xs">
                                        <span className="font-semibold">Remarks: </span>
                                        {candidate.screening.remarks}
                                    </div>
                                )}
                                {candidate.screening.rejectionReason && (
                                    <div className="rounded border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive">
                                        <span className="font-semibold">
                                            Rejection Reason:{" "}
                                        </span>
                                        {candidate.screening.rejectionReason}
                                    </div>
                                )}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* 3. Call History & 4. Interview Rounds */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">
                            3. Screening Call History ({candidate.callLogs.length})
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {candidate.callLogs.length === 0 ? (
                            <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                                No screening calls logged yet.
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {candidate.callLogs.map(call => (
                                    <div
                                        key={call.id}
                                        className="rounded-md border bg-muted/15 p-3 text-xs space-y-1.5"
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="font-semibold">
                                                {formatDdMmYyyy(call.callDate)} at{" "}
                                                {call.callTime}
                                            </span>
                                            <StatusPill status={call.outcome} />
                                        </div>
                                        {canSeeScreeningFeedback && call.remarks && (
                                            <p className="text-muted-foreground">
                                                {call.remarks}
                                            </p>
                                        )}
                                        {call.outcome === "Call Back" &&
                                            call.callbackDate && (
                                                <div className="flex items-center gap-1.5 text-primary font-medium">
                                                    <Calendar className="h-3.5 w-3.5" />
                                                    Callback:{" "}
                                                    {formatDdMmYyyy(call.callbackDate)} at{" "}
                                                    {call.callbackTime || "11:00"}
                                                </div>
                                            )}
                                        {call.outcome === "Interested" && (
                                            <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] text-muted-foreground">
                                                <div>
                                                    Current Salary:{" "}
                                                    <strong>
                                                        {formatAmountOrPlaceholder(
                                                            call.currentSalary,
                                                            candidate.isSample
                                                        )}
                                                    </strong>
                                                </div>
                                                <div>
                                                    Expected Salary:{" "}
                                                    <strong>
                                                        {formatAmountOrPlaceholder(
                                                            call.expectedSalary,
                                                            candidate.isSample
                                                        )}
                                                    </strong>
                                                </div>
                                                <div>
                                                    Notice:{" "}
                                                    <strong>
                                                        {call.noticePeriod || "—"}
                                                    </strong>
                                                </div>
                                                <div>
                                                    Reason:{" "}
                                                    <strong>
                                                        {call.reasonForChange || "—"}
                                                    </strong>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* 4. Each Interview Round (Ratings & remarks visible only to HR and people in that stage) */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">
                            4. Interview Rounds ({candidate.interviews.length})
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {candidate.interviews.length === 0 ? (
                            <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                                No interview rounds scheduled yet.
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {candidate.interviews.map(int => {
                                    const canSeeRoundFeedback = canViewStageFeedback(
                                        activeRole,
                                        int.round
                                    );
                                    const decision =
                                        int.hrRecommendation ||
                                        int.technicalRecommendation ||
                                        int.directorDecision;

                                    return (
                                        <div
                                            key={int.id}
                                            className="rounded-md border bg-muted/15 p-3 text-xs space-y-1.5"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div>
                                                    <Badge variant="outline" className="mr-1.5">
                                                        {int.round} Round
                                                    </Badge>
                                                    <span className="font-semibold">
                                                        {formatDdMmYyyy(int.interviewDate)}{" "}
                                                        at {int.interviewTime}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <StatusPill status={int.status} />
                                                    {decision && (
                                                        <StatusPill status={decision} />
                                                    )}
                                                </div>
                                            </div>
                                            <div className="text-muted-foreground">
                                                Interviewer:{" "}
                                                <strong className="text-foreground">
                                                    {int.interviewer}
                                                </strong>{" "}
                                                · Mode: {int.mode || "Offline"}
                                            </div>

                                            {!canSeeRoundFeedback ? (
                                                <div className="flex items-center gap-1.5 rounded border border-dashed px-2.5 py-1.5 text-[11px] text-muted-foreground">
                                                    <Lock className="h-3.5 w-3.5" />
                                                    Ratings and remarks restricted to HR and{" "}
                                                    {int.round} stage interviewer.
                                                </div>
                                            ) : (
                                                <>
                                                    {int.round === "Technical" ? (
                                                        <div className="grid grid-cols-3 gap-2 pt-1">
                                                            <div className="rounded border bg-background p-1.5">
                                                                <span className="text-muted-foreground">
                                                                    Technical:
                                                                </span>{" "}
                                                                <strong>
                                                                    {int.technicalRating ?? "—"}
                                                                    /5
                                                                </strong>
                                                            </div>
                                                            <div className="rounded border bg-background p-1.5">
                                                                <span className="text-muted-foreground">
                                                                    Comm:
                                                                </span>{" "}
                                                                <strong>
                                                                    {int.communicationRating ??
                                                                        "—"}
                                                                    /5
                                                                </strong>
                                                            </div>
                                                            <div className="rounded border bg-background p-1.5">
                                                                <span className="text-muted-foreground">
                                                                    Domain:
                                                                </span>{" "}
                                                                <strong>
                                                                    {int.domainKnowledgeRating ??
                                                                        "—"}
                                                                    /5
                                                                </strong>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="pt-0.5">
                                                            Overall Rating:{" "}
                                                            <strong>
                                                                {int.overallRating
                                                                    ? `${int.overallRating} / 5`
                                                                    : "Pending"}
                                                            </strong>
                                                        </div>
                                                    )}
                                                    {int.remarks && (
                                                        <p className="rounded border bg-background p-2 text-muted-foreground">
                                                            {int.remarks}
                                                        </p>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* 5. Offer & Joining + 6. Referral Status + 7. Messages Sent */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">
                            5. Offer &amp; Joining
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-xs">
                        {!candidate.offer ? (
                            <div className="rounded-md border border-dashed p-3 text-center text-muted-foreground">
                                No offer letter released yet.
                            </div>
                        ) : (
                            <div className="rounded-md border bg-muted/20 p-3 space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <span className="font-semibold">
                                        {candidate.offer.offeredPosition}
                                    </span>
                                    <StatusPill
                                        status={candidate.offer.candidateResponse}
                                    />
                                </div>
                                <div>
                                    Offered Salary:{" "}
                                    <strong>
                                        {formatAmountOrPlaceholder(
                                            candidate.offer.offeredSalary,
                                            candidate.isSample
                                        )}
                                    </strong>
                                </div>
                                <div>
                                    Joining Date:{" "}
                                    <strong>
                                        {formatDdMmYyyy(candidate.offer.joiningDate)}
                                    </strong>{" "}
                                    · Expiry:{" "}
                                    {formatDdMmYyyy(candidate.offer.offerExpiryDate)}
                                </div>
                                {candidate.offer.offerLetterFileName && (
                                    <div className="font-mono text-[11px] text-primary">
                                        {candidate.offer.offerLetterFileName}
                                    </div>
                                )}
                            </div>
                        )}

                        {candidate.joining && (
                            <div className="rounded-md border bg-muted/20 p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="font-mono font-bold text-primary">
                                        {candidate.joining.employeeId}
                                    </span>
                                    <StatusPill status={candidate.joining.joiningStatus} />
                                </div>
                                <div>
                                    Dept: <strong>{candidate.joining.department}</strong> ·
                                    Manager:{" "}
                                    <strong>{candidate.joining.reportingManager}</strong>
                                </div>
                                <div className="space-y-1 pt-1">
                                    <div className="font-semibold text-muted-foreground">
                                        Documents Checklist:
                                    </div>
                                    {candidate.joining.documentsSubmitted.map(doc => (
                                        <div
                                            key={doc.key}
                                            className="flex items-center gap-1.5"
                                        >
                                            {doc.submitted ? (
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                            ) : (
                                                <XCircle className="h-3.5 w-3.5 text-muted-foreground" />
                                            )}
                                            <span>{doc.label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">
                            6. Referral Status
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="text-xs">
                        {candidate.source !== "Employee Referral" || !referral ? (
                            <div className="rounded-md border border-dashed p-4 text-center text-muted-foreground">
                                Not an Employee Referral candidate (Source:{" "}
                                {candidate.source}).
                            </div>
                        ) : (
                            <div className="rounded-md border bg-muted/20 p-3 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="font-semibold">
                                        Referrer: {referral.referrer}
                                    </span>
                                    <StatusPill status={referral.paymentStatus} />
                                </div>
                                <div>
                                    Referral Amount:{" "}
                                    <strong>
                                        {formatAmountOrPlaceholder(
                                            referral.referralAmount,
                                            referral.isSample
                                        )}
                                    </strong>
                                </div>
                                <div>
                                    Payment Due Date (Joining + 90d):{" "}
                                    <strong>
                                        {formatDdMmYyyy(referral.paymentDueDate)}
                                    </strong>
                                </div>
                                {referral.paymentDate && (
                                    <div>
                                        Paid On:{" "}
                                        <strong>
                                            {formatDdMmYyyy(referral.paymentDate)}
                                        </strong>
                                    </div>
                                )}
                                {referral.remarks && (
                                    <p className="text-muted-foreground">
                                        {referral.remarks}
                                    </p>
                                )}
                            </div>
                        )}
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">
                            7. Messages Sent ({candidate.messagesSent.length})
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="text-xs">
                        {candidate.messagesSent.length === 0 ? (
                            <div className="rounded-md border border-dashed p-4 text-center text-muted-foreground">
                                No WhatsApp or Email messages sent yet.
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {candidate.messagesSent.map(msg => (
                                    <div
                                        key={msg.id}
                                        className="rounded border bg-muted/15 p-2.5 space-y-1"
                                    >
                                        <div className="flex items-center justify-between">
                                            <Badge variant="outline">{msg.channel}</Badge>
                                            <span className="text-[11px] text-muted-foreground">
                                                {formatDdMmYyyy(msg.sentAt)}
                                            </span>
                                        </div>
                                        <div className="font-semibold">
                                            {msg.templateTitle}
                                        </div>
                                        <p className="text-muted-foreground line-clamp-3">
                                            {msg.body}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* 8. Activity Log */}
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-semibold">
                        8. Activity Log (Newest First · DD.MM.YY: Initials: Note)
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <ActivityLogList
                        logs={candidate.activityLog}
                        canAddNote={canManage && !candidate.isClosed}
                        onAddNote={onAddNote}
                    />
                </CardContent>
            </Card>
        </div>
    );
});
