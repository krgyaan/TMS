import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, Download, Edit3, ExternalLink, Eye, FileText, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { paths } from "@/app/routes/paths";
import { useSaleInvoice, useSaleInvoicePdfVersions, useSubmitTlApproval, useAccountsApproval } from "@/hooks/api/useSaleInvoices";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { saleInvoiceApi } from "@/services/api/sale-invoice.api";
import type { SubmitTlApprovalPayload, TlEditFieldFeedback, TlFeedbackPayload, TlRejectFieldFeedback } from "../order-view/orderView.types";

type ApprovalActionMode = "approve" | "reject" | "edit";

interface SaleInvoiceItemView {
    itemDescription?: string | null;
    quantity?: string | number | null;
    rate?: string | number | null;
    gstRate?: string | number | null;
}

interface SaleInvoiceApprovalView {
    id: number;
    invoiceNumber?: string | null;
    status?: string | null;
    tlStatus?: number | null;
    tlComment?: string | null;
    tlFeedback?: unknown;
    accountsApprovalRemark?: string | null;
    canTlApprove?: boolean;
    raisedByName?: string | null;
    invoiceDate?: string | null;
    billingCustomerName?: string | null;
    grandTotal?: string | number | null;
    totalPreGst?: string | number | null;
    totalGst?: string | number | null;
    invoiceCgst?: string | number | null;
    invoiceSgst?: string | number | null;
    invoiceIgst?: string | number | null;
    billingAddress?: string | null;
    billingGst?: string | null;
    billingPin?: string | null;
    shippingCustomerName?: string | null;
    shippingAddress?: string | null;
    shippingGst?: string | null;
    shippingPin?: string | null;
    dispatchFromName?: string | null;
    dispatchFromAddress?: string | null;
    dispatchFromGst?: string | null;
    dispatchVehicleNo?: string | null;
    dispatchLrNo?: string | null;
    remarks?: string | null;
    items?: SaleInvoiceItemView[];
}

function getErrorMessage(error: unknown, fallback: string): string {
    const err = error as { response?: { data?: { message?: string | string[] } }; message?: string } | undefined;
    const msg = err?.response?.data?.message || err?.message || fallback;

    return Array.isArray(msg) ? msg.join(", ") : String(msg);
}

const REJECT_FIELD_OPTIONS = [
    { key: "billing", label: "Billing Details" },
    { key: "shipping", label: "Shipping Details" },
    { key: "line_items", label: "Line Items / Quantities" },
    { key: "pricing", label: "Pricing / Totals" },
    { key: "gst_taxes", label: "GST / Taxes" },
    { key: "dispatch", label: "Dispatch / Transport" },
    { key: "remarks", label: "Remarks / Other" },
];

const EDIT_FIELD_OPTIONS = [
    { key: "billing", label: "Billing Details" },
    { key: "shipping", label: "Shipping Details" },
    { key: "line_items", label: "Line Items / Quantities" },
    { key: "pricing", label: "Pricing / Totals" },
    { key: "gst_taxes", label: "GST / Taxes" },
    { key: "dispatch", label: "Dispatch / Transport" },
    { key: "remarks", label: "Remarks / Other" },
];

function renderTlStatusBadge(tlStatus?: number | null) {
    if (tlStatus === 1) return <Badge variant="default">Approved by TL</Badge>;
    if (tlStatus === 2) return <Badge variant="destructive">Rejected by TL</Badge>;
    if (tlStatus === 3) return <Badge variant="secondary" className="bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">Edit Requested by TL</Badge>;
    return <Badge variant="outline">Pending TL Approval</Badge>;
}

const SaleInvoiceApprovalPage: React.FC = () => {
    const { id: idParam } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { canApprove } = useAuth();
    const saleInvoiceId = Number(idParam);

    const query = useSaleInvoice(saleInvoiceId || null);
    const pdfVersionsQuery = useSaleInvoicePdfVersions(saleInvoiceId || null);
    const { mutateAsync: submitTl, isPending: isSubmittingTl } = useSubmitTlApproval();
    const { mutateAsync: submitAccounts, isPending: isSubmittingAccounts } = useAccountsApproval();

    const si = query.data as SaleInvoiceApprovalView | undefined;

    const canAccountsApprove =
        canApprove("accounts.sale-invoices") || canApprove("ops.sale-invoices");
    const canTlApprove = si?.canTlApprove === true;
    const tlStageAvailable = canTlApprove && si?.status === "tl_pending" && Number(si?.tlStatus ?? 0) === 0;
    const accountsStageAvailable =
        canAccountsApprove && si?.status === "accounts_pending" && Number(si?.tlStatus ?? 0) === 1;

    const [stage, setStage] = useState<"tl" | "accounts">("tl");
    const [activeMode, setActiveMode] = useState<ApprovalActionMode>("approve");
    const [generalComment, setGeneralComment] = useState("");
    const [selectedRejectKeys, setSelectedRejectKeys] = useState<string[]>([]);
    const [rejectRemarksByKey, setRejectRemarksByKey] = useState<Record<string, string>>({});
    const [selectedEditKeys, setSelectedEditKeys] = useState<string[]>([]);
    const [editNewValueByKey, setEditNewValueByKey] = useState<Record<string, string>>({});
    const [editRemarkByKey, setEditRemarkByKey] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [accountsMode, setAccountsMode] = useState<"approve" | "reject">("approve");
    const [accountsRemark, setAccountsRemark] = useState("");
    const tlSubmittedAt = useRef<number | null>(null);

    const tlFeedback = (si?.tlFeedback ?? null) as TlFeedbackPayload | null;

    useEffect(() => {
        if (!si) return;
        setFormError(null);
        setAccountsRemark(si.accountsApprovalRemark ?? "");
        if (tlFeedback?.action === "reject") {
            setActiveMode("reject");
            setGeneralComment(tlFeedback.generalRemark ?? "");
            setSelectedRejectKeys((tlFeedback.rejectionFields ?? []).map(f => f.field));
            const map: Record<string, string> = {};
            (tlFeedback.rejectionFields ?? []).forEach(f => {
                map[f.field] = f.remark;
            });
            setRejectRemarksByKey(map);
        } else if (tlFeedback?.action === "edit") {
            setActiveMode("edit");
            setGeneralComment(tlFeedback.generalRemark ?? "");
            setSelectedEditKeys((tlFeedback.editFields ?? []).map(f => f.field));
            const newVals: Record<string, string> = {};
            const notes: Record<string, string> = {};
            (tlFeedback.editFields ?? []).forEach(f => {
                newVals[f.field] = f.newValue;
                if (f.remark) notes[f.field] = f.remark;
            });
            setEditNewValueByKey(newVals);
            setEditRemarkByKey(notes);
        } else {
            setActiveMode("approve");
            setGeneralComment(si.tlComment ?? "");
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [si?.id, si?.tlStatus]);

    useEffect(() => {
        setStage(accountsStageAvailable && !tlStageAvailable ? "accounts" : "tl");
    }, [si?.id, si?.tlStatus, accountsStageAvailable, tlStageAvailable]);

    const currentFieldValues = useMemo((): Record<string, string> => {
        if (!si) return {};
        const itemsSummary =
            (si.items ?? [])
                .map(
                    (it: SaleInvoiceItemView, idx: number) =>
                        `${idx + 1}. ${it.itemDescription || "—"} (Qty: ${it.quantity}, Rate: ₹${it.rate}, GST: ${it.gstRate}%)`,
                )
                .join("; ") || "No line items";
        return {
            billing: `${si.billingCustomerName || "—"} — ${si.billingAddress || "—"}, GSTIN: ${si.billingGst || "—"}, PIN: ${si.billingPin || "—"}`,
            shipping: `${si.shippingCustomerName || "—"} — ${si.shippingAddress || "—"}, GSTIN: ${si.shippingGst || "—"}, PIN: ${si.shippingPin || "—"}`,
            line_items: itemsSummary,
            pricing: `Pre-GST: ${formatINR(Number(si.totalPreGst ?? 0))} | GST: ${formatINR(Number(si.totalGst ?? 0))} | Grand Total: ${formatINR(Number(si.grandTotal ?? 0))}`,
            gst_taxes: `CGST: ${formatINR(Number(si.invoiceCgst ?? 0))} | SGST: ${formatINR(Number(si.invoiceSgst ?? 0))} | IGST: ${formatINR(Number(si.invoiceIgst ?? 0))}`,
            dispatch: [si.dispatchFromName, si.dispatchFromAddress, si.dispatchFromGst, si.dispatchVehicleNo, si.dispatchLrNo].filter(Boolean).join(" — ") || "—",
            remarks: si.remarks || "—",
        };
    }, [si]);

    const pdfVersions = useMemo(() => {
        const map = (pdfVersionsQuery.data ?? {}) as Record<string, unknown>;
        return Object.keys(map).sort((a, b) => b.localeCompare(a));
    }, [pdfVersionsQuery.data]);

    const [selectedPdfVersion, setSelectedPdfVersion] = useState<string | undefined>(undefined);
    useEffect(() => {
        setSelectedPdfVersion(pdfVersions[0]);
    }, [pdfVersions]);

    const activePdfUrl = saleInvoiceId ? saleInvoiceApi.getSaleInvoicePdfUrl(saleInvoiceId, selectedPdfVersion) : "";

    const toggleRejectField = (key: string) => {
        setFormError(null);
        setSelectedRejectKeys(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
    };
    const toggleEditField = (key: string) => {
        setFormError(null);
        setSelectedEditKeys(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
    };

    const handleSubmitDecision = async () => {
        if (!si) return;
        setFormError(null);

        let payload: SubmitTlApprovalPayload;

        if (activeMode === "approve") {
            payload = { tlStatus: 1, tlComment: generalComment.trim() || undefined };
        } else if (activeMode === "reject") {
            if (selectedRejectKeys.length === 0) {
                setFormError("Please select at least one field with an issue to reject.");
                return;
            }
            const rejectionFields: TlRejectFieldFeedback[] = [];
            for (const key of selectedRejectKeys) {
                const opt = REJECT_FIELD_OPTIONS.find(o => o.key === key);
                const remark = (rejectRemarksByKey[key] ?? "").trim();
                if (!remark) {
                    setFormError(`Please enter a rejection remark for "${opt?.label || key}".`);
                    return;
                }
                rejectionFields.push({ field: key, label: opt?.label || key, remark });
            }
            payload = { tlStatus: 2, tlComment: generalComment.trim() || undefined, rejectionFields };
        } else {
            if (selectedEditKeys.length === 0) {
                setFormError("Please select at least one field to request an edit.");
                return;
            }
            const editFields: TlEditFieldFeedback[] = [];
            for (const key of selectedEditKeys) {
                const opt = EDIT_FIELD_OPTIONS.find(o => o.key === key);
                const newValue = (editNewValueByKey[key] ?? "").trim();
                if (!newValue) {
                    setFormError(`Please enter the requested new value for "${opt?.label || key}".`);
                    return;
                }
                editFields.push({
                    field: key,
                    label: opt?.label || key,
                    oldValue: currentFieldValues[key] ?? "—",
                    newValue,
                    remark: (editRemarkByKey[key] ?? "").trim() || undefined,
                });
            }
            payload = { tlStatus: 3, tlComment: generalComment.trim() || undefined, editFields };
        }

        tlSubmittedAt.current = Date.now();
        try {
            await submitTl({ id: si.id, tlStatus: payload.tlStatus, tlComment: payload.tlComment, editFields: payload.editFields, rejectionFields: payload.rejectionFields });
            const actionLabel =
                payload.tlStatus === 1
                    ? "approved and forwarded to Accounts"
                    : payload.tlStatus === 3
                      ? "marked as Edit Requested"
                      : "rejected";
            toast.success(`Sale Invoice ${si.invoiceNumber || `#${si.id}`} ${actionLabel}.`);
            await query.refetch();
        } catch (err) {
            tlSubmittedAt.current = null;
            setFormError(getErrorMessage(err, "Failed to submit TL decision."));
        }
    };

    const handleSubmitAccounts = async () => {
        if (!si) return;
        setFormError(null);
        const approve = accountsMode === "approve";
        if (!approve && !accountsRemark.trim()) {
            setFormError("A rejection remark is required.");
            return;
        }
        try {
            await submitAccounts({ id: si.id, approve, remark: accountsRemark.trim() || undefined });
            toast.success(
                approve ? `Sale Invoice ${si.invoiceNumber || `#${si.id}`} approved and moved to Invoiced.` : `Sale Invoice ${si.invoiceNumber || `#${si.id}`} rejected.`,
            );
            await query.refetch();
        } catch (err) {
            setFormError(getErrorMessage(err, "Failed to submit Accounts decision."));
        }
    };

    if (query.isLoading) {
        return (
            <div className="space-y-4 p-4 sm:p-6">
                <Skeleton className="h-12 w-80" />
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
                    <Skeleton className="h-[72vh] w-full rounded-xl" />
                    <Skeleton className="h-[72vh] w-full rounded-xl" />
                </div>
            </div>
        );
    }

    if (query.isError || !si) {
        return (
            <div className="p-6">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{(query.error as Error | undefined)?.message || "Sale invoice not found."}</AlertDescription>
                </Alert>
            </div>
        );
    }

    return (
        <div className="space-y-4 p-3 sm:p-6">
            <Card>
                <CardHeader className="pb-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex items-start gap-3">
                            <Button variant="ghost" size="icon" onClick={() => navigate(-1)} className="shrink-0">
                                <ArrowLeft className="h-5 w-5" />
                            </Button>
                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h1 className="text-lg font-semibold sm:text-xl">{si.invoiceNumber || `SI #${si.id}`}</h1>
                                    {renderTlStatusBadge(si.tlStatus)}
                                    {si.status === "draft" && <Badge variant="default">Accounts Approved</Badge>}
                                    {si.status === "e_invoiced" && <Badge variant="success">E-Invoiced</Badge>}
                                    {si.status === "rejected" && <Badge variant="destructive">Rejected</Badge>}
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                                    Customer: <strong className="text-foreground">{si.billingCustomerName || "—"}</strong>
                                    {" · "}
                                    Grand Total: <strong className="text-foreground">{formatINR(Number(si.grandTotal ?? 0))}</strong>
                                    {" · "}
                                    Raised By: <strong className="text-foreground">{si.raisedByName || "—"}</strong>
                                    {si.invoiceDate ? ` on ${formatDate(si.invoiceDate)}` : ""}
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" size="sm" onClick={() => navigate(paths.operations.viewSaleInvoice(si.id))} className="gap-1.5">
                                <Eye className="h-4 w-4" />
                                Full Sale Invoice Details
                            </Button>
                            {activePdfUrl && (
                                <>
                                    <Button asChild variant="outline" size="sm" className="gap-1.5">
                                        <a href={activePdfUrl} target="_blank" rel="noopener noreferrer">
                                            <ExternalLink className="h-4 w-4" />
                                            Open PDF
                                        </a>
                                    </Button>
                                    <Button asChild variant="secondary" size="sm" className="gap-1.5">
                                        <a href={activePdfUrl} download>
                                            <Download className="h-4 w-4" />
                                            Download
                                        </a>
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>
                </CardHeader>
            </Card>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_440px]">
                <Card className="flex min-h-[68vh] flex-col overflow-hidden">
                    <CardHeader className="flex flex-row items-center justify-between border-b py-3">
                        <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 text-primary" />
                            <CardTitle className="text-sm font-semibold">Sale Invoice Document Preview</CardTitle>
                        </div>
                        {pdfVersions.length > 1 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                {pdfVersions.map((ver, idx) => (
                                    <Button
                                        key={ver}
                                        type="button"
                                        size="sm"
                                        variant={selectedPdfVersion === ver ? "default" : "outline"}
                                        className="h-7 px-2.5 text-xs"
                                        onClick={() => setSelectedPdfVersion(ver)}
                                    >
                                        {ver} {idx === 0 ? "(Latest)" : ""}
                                    </Button>
                                ))}
                            </div>
                        )}
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col p-2 sm:p-3">
                        {activePdfUrl ? (
                            <iframe
                                key={activePdfUrl}
                                src={`${activePdfUrl}#toolbar=0&navpanes=0&scrollbar=1`}
                                title={`${si.invoiceNumber || "Sale Invoice"} PDF Preview`}
                                className="min-h-[64vh] w-full flex-1 rounded-lg border border-border bg-white"
                            />
                        ) : (
                            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                                <FileText className="mb-2 h-10 w-10 text-muted-foreground/40" />
                                <p className="text-sm font-medium">PDF preview unavailable</p>
                                <p className="mt-1 text-xs text-muted-foreground">Use Full Sale Invoice Details to inspect all items and charges.</p>
                            </div>
                        )}
                    </CardContent>
                </Card>

                <div className="space-y-4">
                    {Number(si.tlStatus ?? 0) !== 0 && (
                        <Card className="border-border">
                            <CardHeader className="pb-2">
                                <CardTitle className="flex items-center justify-between text-sm">
                                    <span>Current TL Decision</span>
                                    {renderTlStatusBadge(si.tlStatus)}
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2.5 text-xs">
                                {tlFeedback?.rejectionFields && tlFeedback.rejectionFields.length > 0 && (
                                    <div className="space-y-1.5">
                                        <p className="font-semibold text-destructive">Rejected Fields:</p>
                                        {tlFeedback.rejectionFields.map((rf, i) => (
                                            <div key={`${rf.field}-${i}`} className="rounded-md border border-destructive/30 bg-destructive/5 p-2">
                                                <p className="font-medium text-foreground">{rf.label || rf.field}</p>
                                                <p className="mt-0.5 text-muted-foreground">{rf.remark}</p>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {tlFeedback?.editFields && tlFeedback.editFields.length > 0 && (
                                    <div className="space-y-1.5">
                                        <p className="font-semibold text-amber-700 dark:text-amber-300">Requested Field Edits:</p>
                                        {tlFeedback.editFields.map((ef, i) => (
                                            <div key={`${ef.field}-${i}`} className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/5 p-2">
                                                <p className="font-medium text-foreground">{ef.label || ef.field}</p>
                                                <div className="grid grid-cols-1 gap-1 text-[11px]">
                                                    <div className="rounded bg-muted/60 px-2 py-1">
                                                        <span className="font-medium text-muted-foreground">Old: </span>
                                                        <span className="line-through">{ef.oldValue || "—"}</span>
                                                    </div>
                                                    <div className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-800 dark:text-emerald-200">
                                                        <span className="font-medium">New: </span>
                                                        <span>{ef.newValue}</span>
                                                    </div>
                                                </div>
                                                {ef.remark && <p className="text-muted-foreground">Note: {ef.remark}</p>}
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {si.tlComment && (
                                    <div className="rounded-md bg-muted/50 p-2">
                                        <span className="font-medium">Summary / Remark: </span>
                                        <span className="text-muted-foreground">{si.tlComment}</span>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    )}

                    {si.accountsApprovalRemark && (
                        <Card className="border-border">
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm">Accounts Decision</CardTitle>
                            </CardHeader>
                            <CardContent className="text-xs">
                                <div className="rounded-md bg-muted/50 p-2">
                                    <span className="font-medium">Remark: </span>
                                    <span className="text-muted-foreground">{si.accountsApprovalRemark}</span>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {formError && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{formError}</AlertDescription>
                        </Alert>
                    )}

                    {tlStageAvailable || accountsStageAvailable ? (
                        <>
                            {tlStageAvailable && accountsStageAvailable && (
                                <div className="mb-3 grid grid-cols-2 gap-2">
                                    <Button type="button" size="sm" variant={stage === "tl" ? "default" : "outline"} onClick={() => setStage("tl")}>
                                        TL Approval
                                    </Button>
                                    <Button type="button" size="sm" variant={stage === "accounts" ? "default" : "outline"} onClick={() => setStage("accounts")}>
                                        Accounts Approval
                                    </Button>
                                </div>
                            )}

                            {accountsStageAvailable && stage === "accounts" ? (
                                <Card className="border-primary/30 shadow-sm">
                                    <CardHeader className="pb-3">
                                        <CardTitle className="flex items-center gap-2 text-base">
                                            <ShieldCheck className="h-5 w-5 text-primary" />
                                            Accounts Approval (Stage 2)
                                        </CardTitle>
                                        <CardDescription className="text-xs">
                                            Approving finalizes this invoice to Invoiced status and consumes the mapped PO quantities.
                                        </CardDescription>
                                        <div className="grid grid-cols-2 gap-2 pt-2">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={accountsMode === "approve" ? "default" : "outline"}
                                                onClick={() => setAccountsMode("approve")}
                                            >
                                                Approve
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant={accountsMode === "reject" ? "destructive" : "outline"}
                                                onClick={() => setAccountsMode("reject")}
                                            >
                                                Reject
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent className="space-y-3">
                                        <div className="space-y-1.5">
                                            <Label htmlFor="accounts-remark" className="text-xs font-medium">
                                                Remark {accountsMode === "reject" ? <span className="text-destructive">*</span> : <span className="text-muted-foreground">(optional)</span>}
                                            </Label>
                                            <Textarea
                                                id="accounts-remark"
                                                rows={3}
                                                value={accountsRemark}
                                                onChange={e => setAccountsRemark(e.target.value)}
                                                placeholder={accountsMode === "reject" ? "Rejection reason is required" : "Optional approval remarks"}
                                                disabled={isSubmittingAccounts}
                                            />
                                        </div>
                                        <Button className="w-full" onClick={() => void handleSubmitAccounts()} disabled={isSubmittingAccounts}>
                                            {isSubmittingAccounts ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : accountsMode === "approve" ? <CheckCircle2 className="mr-2 h-4 w-4" /> : <XCircle className="mr-2 h-4 w-4" />}
                                            {accountsMode === "approve" ? "Approve & Finalize" : "Reject"}
                                        </Button>
                                    </CardContent>
                                </Card>
                            ) : (
                                <Card className="border-primary/30 shadow-sm">
                                    <CardHeader className="pb-3">
                                        <CardTitle className="flex items-center gap-2 text-base">
                                            <ShieldCheck className="h-5 w-5 text-primary" />
                                            Team Leader Approval (Stage 1)
                                        </CardTitle>
                                        <CardDescription className="text-xs">Choose an action below after reviewing the Sale Invoice PDF.</CardDescription>
                                        <div className="grid grid-cols-3 gap-2 pt-2">
                                            <Button type="button" size="sm" variant={activeMode === "approve" ? "default" : "outline"} onClick={() => setActiveMode("approve")} className="gap-1.5">
                                                <CheckCircle2 className="h-4 w-4" /> Approve
                                            </Button>
                                            <Button type="button" size="sm" variant={activeMode === "reject" ? "destructive" : "outline"} onClick={() => setActiveMode("reject")} className="gap-1.5">
                                                <XCircle className="h-4 w-4" /> Reject
                                            </Button>
                                            <Button type="button" size="sm" variant={activeMode === "edit" ? "secondary" : "outline"} onClick={() => setActiveMode("edit")} className="gap-1.5">
                                                <Edit3 className="h-4 w-4" /> Edit
                                            </Button>
                                        </div>
                                    </CardHeader>
                                    <CardContent className="space-y-4">
                                        {activeMode === "approve" && (
                                            <div className="space-y-3">
                                                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-900 dark:text-emerald-200">
                                                    Approving this Sale Invoice will advance it to <strong>Accounts Approval (Stage 2)</strong>.
                                                </div>
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="approve-remark" className="text-xs font-medium">Approval Remarks (Optional)</Label>
                                                    <Textarea id="approve-remark" rows={3} value={generalComment} onChange={e => setGeneralComment(e.target.value)} disabled={isSubmittingTl} />
                                                </div>
                                            </div>
                                        )}

                                        {activeMode === "reject" && (
                                            <div className="space-y-3">
                                                <Label className="text-xs font-medium">Select Fields with Issues (Multi-Select) *</Label>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {REJECT_FIELD_OPTIONS.map(opt => {
                                                        const selected = selectedRejectKeys.includes(opt.key);
                                                        return (
                                                            <button
                                                                key={opt.key}
                                                                type="button"
                                                                onClick={() => toggleRejectField(opt.key)}
                                                                disabled={isSubmittingTl}
                                                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                                                                    selected ? "border-destructive bg-destructive text-destructive-foreground" : "border-border bg-background hover:bg-muted"
                                                                }`}
                                                            >
                                                                {selected && <Check className="h-3 w-3" />}
                                                                {opt.label}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                                {selectedRejectKeys.length > 0 && (
                                                    <div className="max-h-[38vh] space-y-2.5 overflow-y-auto pr-1">
                                                        {selectedRejectKeys.map(key => {
                                                            const opt = REJECT_FIELD_OPTIONS.find(o => o.key === key);
                                                            return (
                                                                <div key={key} className="space-y-1.5 rounded-lg border border-destructive/30 bg-destructive/5 p-2.5">
                                                                    <Label className="text-xs font-semibold text-foreground">{opt?.label || key} — Issue / Remark *</Label>
                                                                    <Textarea
                                                                        rows={2}
                                                                        value={rejectRemarksByKey[key] ?? ""}
                                                                        onChange={e => setRejectRemarksByKey(prev => ({ ...prev, [key]: e.target.value }))}
                                                                        disabled={isSubmittingTl}
                                                                        className="bg-background text-xs"
                                                                    />
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="reject-general" className="text-xs font-medium">Overall Rejection Note (Optional)</Label>
                                                    <Textarea id="reject-general" rows={2} value={generalComment} onChange={e => setGeneralComment(e.target.value)} disabled={isSubmittingTl} />
                                                </div>
                                            </div>
                                        )}

                                        {activeMode === "edit" && (
                                            <div className="space-y-3">
                                                <Label className="text-xs font-medium">Select Fields to Edit (Multi-Select) *</Label>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {EDIT_FIELD_OPTIONS.map(opt => {
                                                        const selected = selectedEditKeys.includes(opt.key);
                                                        return (
                                                            <button
                                                                key={opt.key}
                                                                type="button"
                                                                onClick={() => toggleEditField(opt.key)}
                                                                disabled={isSubmittingTl}
                                                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                                                                    selected ? "border-amber-500 bg-amber-500 text-white" : "border-border bg-background hover:bg-muted"
                                                                }`}
                                                            >
                                                                {selected && <Check className="h-3 w-3" />}
                                                                {opt.label}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                                {selectedEditKeys.length > 0 && (
                                                    <div className="max-h-[38vh] space-y-2.5 overflow-y-auto pr-1">
                                                        {selectedEditKeys.map(key => {
                                                            const opt = EDIT_FIELD_OPTIONS.find(o => o.key === key);
                                                            return (
                                                                <div key={key} className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
                                                                    <Label className="text-xs font-semibold text-foreground">{opt?.label || key}</Label>
                                                                    <div className="rounded bg-muted/60 px-2 py-1 text-[11px] text-muted-foreground">
                                                                        Current: {currentFieldValues[key] || "—"}
                                                                    </div>
                                                                    <Textarea
                                                                        rows={2}
                                                                        placeholder="Requested new value *"
                                                                        value={editNewValueByKey[key] ?? ""}
                                                                        onChange={e => setEditNewValueByKey(prev => ({ ...prev, [key]: e.target.value }))}
                                                                        disabled={isSubmittingTl}
                                                                        className="bg-background text-xs"
                                                                    />
                                                                    <Textarea
                                                                        rows={2}
                                                                        placeholder="Optional note"
                                                                        value={editRemarkByKey[key] ?? ""}
                                                                        onChange={e => setEditRemarkByKey(prev => ({ ...prev, [key]: e.target.value }))}
                                                                        disabled={isSubmittingTl}
                                                                        className="bg-background text-xs"
                                                                    />
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="edit-general" className="text-xs font-medium">Overall Edit Note (Optional)</Label>
                                                    <Textarea id="edit-general" rows={2} value={generalComment} onChange={e => setGeneralComment(e.target.value)} disabled={isSubmittingTl} />
                                                </div>
                                            </div>
                                        )}

                                        <Button className="w-full" onClick={() => void handleSubmitDecision()} disabled={isSubmittingTl}>
                                            {isSubmittingTl ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowRight className="mr-2 h-4 w-4" />}
                                            {activeMode === "approve" ? "Approve & Send to Accounts" : activeMode === "reject" ? "Reject Sale Invoice" : "Request Edits"}
                                        </Button>
                                    </CardContent>
                                </Card>
                            )}
                        </>
                    ) : (
                        <Card>
                            <CardHeader>
                                <CardTitle className="text-sm">Approval</CardTitle>
                            </CardHeader>
                            <CardContent className="text-sm text-muted-foreground">
                                {si.status === "tl_pending" && Number(si.tlStatus ?? 0) === 0
                                    ? "This Sale Invoice is pending TL approval. You do not have permission to act on this stage."
                                    : si.status === "accounts_pending"
                                      ? "This Sale Invoice is pending Accounts approval."
                                      : si.status === "draft"
                                        ? "This Sale Invoice was approved by Accounts and is pending e-invoicing."
                                        : si.status === "e_invoiced" || si.status === "payment_received" || si.status === "completed" || si.status === "credit_note"
                                          ? "This Sale Invoice has completed the approval flow."
                                          : si.status === "rejected"
                                            ? "This Sale Invoice was rejected."
                                            : "No approval action is available for the current status."}
                            </CardContent>
                        </Card>
                    )}
                </div>
            </div>
        </div>
    );
};

export default SaleInvoiceApprovalPage;
