import { paths } from "@/app/routes/paths";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/contexts/AuthContext";
import { usePostVoucherToTally, useVoucherJournalPreview } from "@/hooks/api/imprest.hooks";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { AlertCircle, ArrowLeft, CheckCircle, Loader2, Send } from "lucide-react";
import React from "react";
import { useNavigate, useParams } from "react-router-dom";

const rupees = (paise: number) => formatINR(paise / 100);

const tallyDate = (value: string | null) => {
    if (!value) return "—";
    if (/^\d{8}$/.test(value)) {
        return `${value.slice(6, 8)}-${value.slice(4, 6)}-${value.slice(0, 4)}`;
    }

    return value;
};

const JournalPreviewPage: React.FC = () => {
    const { voucherId: voucherIdParam } = useParams<{ voucherId: string }>();
    const voucherId = Number(voucherIdParam);
    const navigate = useNavigate();
    const { canRead, canUpdate } = useAuth();
    const canPost = canUpdate("accounts.imprests") && canRead("accounts.imprests");

    const { data, isLoading, error } = useVoucherJournalPreview(voucherId);
    const postMutation = usePostVoucherToTally(voucherId);

    if (!canRead("accounts.imprests")) {
        return (
            <Card>
                <CardContent className="p-8 text-center text-sm text-muted-foreground">You do not have permission to preview this voucher.</CardContent>
            </Card>
        );
    }

    if (isLoading) {
        return (
            <Card>
                <CardContent className="flex items-center gap-2 p-8 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Building the Tally journal…
                </CardContent>
            </Card>
        );
    }

    if (error || !data) {
        return (
            <Card>
                <CardContent className="flex items-center gap-2 p-8 text-sm text-destructive">
                    <AlertCircle className="h-4 w-4" /> Failed to load the journal preview.
                </CardContent>
            </Card>
        );
    }

    const voucher = data.voucher;
    const result = postMutation.data;
    // A terminal post result blocks a second post immediately, even before the
    // refetched preview reports the new sync status. Unknown outcomes stay
    // blocked until reconciliation clears them.
    const postTerminal = result?.status === "posted" || result?.status === "posted_optional" || result?.status === "unknown_outcome" || result?.status === "skipped";
    const alreadyCreated = data.syncStatus === "posted" || data.syncStatus === "posted_optional";
    const optionalCreated = data.syncStatus === "posted_optional";
    const outcomeUnknown = data.syncStatus === "unknown_outcome";
    const syncFailed = data.syncStatus === "failed";
    const ledgerIssues = data.preflight.ledgers.filter(ledger => ledger.status !== "ok");
    const ledgerCheckNotRun = !data.tallyEnabled && !data.preflight.ready;
    const postQueued = result?.status === "queued" && !alreadyCreated && !syncFailed && !outcomeUnknown;
    const queued = data.syncStatus === "queued" || data.syncStatus === "processing" || postQueued;
    const postingBlocked =
        !data.postable || !data.balanced || !data.tallyEnabled || alreadyCreated || outcomeUnknown || queued || postTerminal || !canPost;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                    <ArrowLeft className="mr-1 h-4 w-4" /> Back
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate(paths.accounts.imprestsVoucherLedgerReview(voucherId))}>
                    Ledger Review
                </Button>
            </div>

            <Card>
                <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <CardTitle className="flex items-center gap-2">
                                Journal Preview
                                <Badge variant="outline">{voucher.voucherCode}</Badge>
                            </CardTitle>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {voucher.employeeName ?? "Employee"} · {formatDate(voucher.validFrom)} → {formatDate(voucher.validTo)} · Voucher date{" "}
                                {tallyDate(voucher.voucherDate)}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                                Reference: <b>{data.reference}</b> · Tally voucher no: <b>Auto</b>
                            </p>
                            <p className="text-xs text-muted-foreground">Narration: {data.narration}</p>
                            <div className="mt-2 flex flex-wrap gap-2 text-xs">
                                <Badge variant="secondary">Journal</Badge>
                                <Badge variant={data.balanced ? "secondary" : "destructive"}>{data.balanced ? "Balanced" : "Unbalanced"}</Badge>
                                <Badge variant={data.postable ? "secondary" : "destructive"}>{data.postable ? "Postable" : "Not postable"}</Badge>
                                <Badge variant={ledgerIssues.length > 0 ? "destructive" : ledgerCheckNotRun ? "outline" : "secondary"}>
                                    {ledgerIssues.length > 0
                                        ? `Ledger check: ${ledgerIssues.length} issue(s)`
                                        : ledgerCheckNotRun
                                          ? "Ledger check not run"
                                          : "Ledger check passed"}
                                </Badge>
                                <Badge variant={data.tallyEnabled ? "secondary" : "destructive"}>{data.tallyEnabled ? "Tally enabled" : "Tally disabled"}</Badge>
                                {data.syncStatus && (
                                    <Badge variant={optionalCreated ? "outline" : alreadyCreated ? "success" : outcomeUnknown ? "destructive" : "outline"}>
                                        {optionalCreated
                                            ? "Optional — pending Tally approval"
                                            : data.syncStatus === "queued"
                                              ? "Queued for Tally"
                                              : data.syncStatus === "processing"
                                                ? "Posting to Tally…"
                                                : data.syncStatus}
                                    </Badge>
                                )}
                            </div>
                        </div>
                    </div>
                </CardHeader>

                <CardContent className="space-y-4">
                    {optionalCreated && (
                        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
                            <CheckCircle className="h-4 w-4" />
                            Created as an optional voucher in Tally{data.tallyVoucherNumber ? ` (${data.tallyVoucherNumber})` : ""}. It will not affect the
                            books until it is regularized/approved in the Tally Day Book.
                        </div>
                    )}

                    {alreadyCreated && !optionalCreated && (
                        <div className="flex items-center gap-2 rounded-md border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-800 dark:text-green-200">
                            <CheckCircle className="h-4 w-4" />
                            Already posted to Tally{voucher.voucherCode ? ` as ${data.tallyVoucherNumber ?? voucher.voucherCode}` : ""}.
                        </div>
                    )}

                    {data.optional && !alreadyCreated && (
                        <div className="flex items-center gap-2 rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-blue-800 dark:text-blue-200">
                            <AlertCircle className="h-4 w-4" /> This will be created as an optional voucher in Tally. It will not affect the books until it
                            is regularized/approved in the Tally Day Book.
                        </div>
                    )}

                    {queued && !alreadyCreated && (
                        <div className="flex items-center gap-2 rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-blue-800 dark:text-blue-200">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {data.syncStatus === "processing"
                                ? "The worker is posting this voucher to Tally. This page refreshes automatically."
                                : "Queued for Tally posting. The worker will pick it up shortly; this page refreshes automatically."}
                        </div>
                    )}

                    {outcomeUnknown && !alreadyCreated && (
                        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
                            <AlertCircle className="h-4 w-4" /> The previous post has an unknown outcome. Run Tally reconciliation before retrying.
                        </div>
                    )}

                    {syncFailed && !queued && (
                        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
                            <AlertCircle className="h-4 w-4" /> The last Tally attempt failed. Review the error and confirm again to retry.
                        </div>
                    )}

                    {!data.tallyEnabled && (
                        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
                            <AlertCircle className="h-4 w-4" /> Tally integration is disabled; the journal can be previewed but not posted.
                        </div>
                    )}

                    {data.problems.length > 0 && (
                        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
                            <div className="flex items-center gap-2 font-medium text-destructive">
                                <AlertCircle className="h-4 w-4" /> Resolve these problems before posting
                            </div>
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                                {data.problems.map((problem, index) => (
                                    <li key={`${problem.code}-${problem.imprestId ?? index}`}>
                                        <span className="font-medium text-foreground">{problem.code}</span>: {problem.message}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {result && (result.status !== "queued" || queued) && (
                        <div
                            className={`rounded-md border p-3 text-sm ${
                                result.status === "posted" || result.status === "skipped"
                                    ? "border-green-500/30 bg-green-500/10 text-green-800 dark:text-green-200"
                                    : result.status === "posted_optional"
                                      ? "border-amber-300 bg-amber-50 text-amber-800"
                                      : result.status === "queued"
                                        ? "border-blue-500/30 bg-blue-500/10 text-blue-800 dark:text-blue-200"
                                        : "border-destructive/30 bg-destructive/5 text-destructive"
                            }`}
                        >
                            {result.message}
                            {result.tallyVoucherNumber ? ` (Tally no: ${result.tallyVoucherNumber})` : ""}
                        </div>
                    )}

                    <div className="overflow-x-auto rounded-lg border">
                        <table className="w-full min-w-[820px] text-sm">
                            <thead>
                                <tr className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                                    <th className="p-3">Ledger</th>
                                    <th className="p-3">Cost centre</th>
                                    <th className="p-3 text-right">Dr.</th>
                                    <th className="p-3 text-right">Cr.</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.entries.map((entry, index) => (
                                    <tr key={`${entry.side}-${entry.ledger}-${index}`} className="border-b align-top">
                                        <td className="p-3">
                                            <div className="font-medium">{entry.ledger}</div>
                                            <div className="text-xs text-muted-foreground">{entry.side === "debit" ? "Expense (Dr.)" : "Employee payable (Cr.)"}</div>
                                        </td>
                                        <td className="p-3">
                                            {entry.costCentres.length === 0 ? (
                                                <span className="text-muted-foreground">—</span>
                                            ) : (
                                                <div className="space-y-1">
                                                    {entry.costCentres.map(centre => (
                                                        <div key={centre.name} className="flex flex-wrap items-baseline gap-1">
                                                            <span>{centre.name}</span>
                                                            <span className="text-xs text-muted-foreground">({rupees(centre.amountPaise)})</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-3 text-right whitespace-nowrap">{entry.side === "debit" ? rupees(entry.amountPaise) : "—"}</td>
                                        <td className="p-3 text-right whitespace-nowrap">{entry.side === "credit" ? rupees(entry.amountPaise) : "—"}</td>
                                    </tr>
                                ))}
                                <tr className="border-t-2 font-semibold">
                                    <td colSpan={2} className="p-3 text-right">
                                        Total
                                    </td>
                                    <td className="p-3 text-right whitespace-nowrap">{rupees(data.totalDebitPaise)}</td>
                                    <td className="p-3 text-right whitespace-nowrap">{rupees(data.totalCreditPaise)}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-background/95 p-3 backdrop-blur">
                        <div className="text-sm text-muted-foreground">
                            {queued
                                ? "Queued for Tally posting — this page will update automatically."
                                : optionalCreated
                                  ? "Created as optional — regularize it in the Tally Day Book. Ledger mapping is locked."
                                  : alreadyCreated
                                    ? "This voucher is already posted; ledger mapping is locked."
                                    : outcomeUnknown
                                      ? "Unknown outcome — reconcile before retrying."
                                      : data.postable && data.balanced && data.tallyEnabled
                                        ? data.queueEnabled
                                            ? "The voucher will be queued and posted by the worker."
                                            : data.optional
                                              ? "Dr. and Cr. will be created as an optional voucher (not posted to books)."
                                              : "Dr. and Cr. will be sent to Tally as shown above."
                                        : "Posting is disabled until the checks above pass."}
                        </div>
                        <Button onClick={() => postMutation.mutate()} disabled={postingBlocked || postMutation.isPending}>
                            {postMutation.isPending || queued ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <Send className="mr-2 h-4 w-4" />
                            )}
                            {queued
                                ? "Queued for posting"
                                : data.queueEnabled
                                  ? data.optional
                                      ? "Confirm & Queue as Optional"
                                      : "Confirm & Queue for Tally"
                                  : data.optional
                                    ? "Confirm & Post as Optional"
                                    : "Confirm & Post to Tally"}
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
};

export default JournalPreviewPage;
