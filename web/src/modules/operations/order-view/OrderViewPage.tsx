import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableFooter, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { useVendorDispatchStatus } from "@/hooks/api/useVendorDispatch";
import { PaymentRequestDetailDialog } from "@/modules/operations/payment-requests/components/PaymentRequestDetailDialog";
import { VendorCopyPanel } from "@/modules/operations/vendor-dispatch/components/VendorCopyPanel";
import { VendorSendPicker } from "@/modules/operations/vendor-dispatch/components/VendorSendPicker";
import type { VendorSendPayload } from "@/services/api/vendor-dispatch.api";
import { fileUploadService } from "@/services/api/file-upload.service";
import { round2 } from "@/utils/money";
import { AlertCircle, ArrowLeft, Calculator, CheckCircle2, ExternalLink, Eye, FileText, Loader2, ShieldCheck, XCircle } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { OrderType, OrderViewData } from "./orderView.types";

function getFileLabel(path: string): string {
    return path.split("/").pop() || path;
}

const STATUS_CONFIG: Record<string, { label: string; variant: "secondary" | "default" | "outline" | "success" | "destructive" }> = {
    pending: { label: "Pending", variant: "outline" },
    maker_done: { label: "Maker Done", variant: "secondary" },
    payment_done: { label: "Payment Done", variant: "success" },
    rejected: { label: "Rejected", variant: "destructive" },
};

function SectionHeader({ title }: Readonly<{ title: string }>) {
    return (
        <TableRow className="bg-muted/50">
            <TableCell colSpan={4} className="font-semibold text-sm">
                {title}
            </TableCell>
        </TableRow>
    );
}

function PdfVersionsInline({ versions, pdfUrl }: Readonly<{ versions: Record<string, { path: string; hash: string }> | null; pdfUrl: (label: string) => string }>) {
    if (!versions || Object.keys(versions).length === 0) return <span className="text-muted-foreground">—</span>;
    const labels = Object.keys(versions).sort((a, b) => b.localeCompare(a));
    return (
        <div className="flex flex-wrap gap-2">
            {labels.map(label => (
                <Button key={label} variant="outline" size="sm" className="h-7 text-xs gap-1" asChild>
                    <a href={pdfUrl(label)} target="_blank" rel="noopener noreferrer">
                        <FileText className="h-3 w-3" />
                        {label}
                    </a>
                </Button>
            ))}
        </div>
    );
}

function TlApprovalBadge({
    tlStatus,
    tlComment,
}: Readonly<{
    tlStatus?: number | null;
    tlComment?: string | null;
}>) {
    if (tlStatus === 1) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">Approved by TL</Badge>
                {tlComment && <span className="text-xs text-muted-foreground">{tlComment}</span>}
            </div>
        );
    }
    if (tlStatus === 2) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <Badge variant="destructive">Rejected by TL</Badge>
                {tlComment && <span className="text-xs text-muted-foreground">{tlComment}</span>}
            </div>
        );
    }
    if (tlStatus === 3) {
        return (
            <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                    Edit Requested by TL
                </Badge>
                {tlComment && <span className="text-xs text-muted-foreground">{tlComment}</span>}
            </div>
        );
    }
    return <Badge variant="outline">Pending TL Approval</Badge>;
}

function ApprovalBadge({
    approved,
    tdsPercentage,
    tdsAmount,
    amountAfterTds,
    approvalRemark,
}: Readonly<{
    approved?: boolean;
    tdsPercentage?: number | string;
    tdsAmount?: number | string;
    amountAfterTds?: number | string;
    approvalRemark?: string;
}>) {
    if (approved === true) {
        return (
            <div className="flex items-center gap-2">
                <Badge variant="default">Approved</Badge>
                {tdsPercentage != null && (
                    <span className="text-xs text-muted-foreground">
                        TDS {tdsPercentage}% (-{formatINR(Number(tdsAmount || 0))}) · After TDS: {formatINR(Number(amountAfterTds || 0))}
                    </span>
                )}
            </div>
        );
    }
    if (approved === false) {
        return (
            <div className="flex items-center gap-2">
                <Badge variant="destructive">Rejected</Badge>
                {approvalRemark && <span className="text-xs text-muted-foreground">{approvalRemark}</span>}
            </div>
        );
    }
    return <Badge variant="outline">Pending</Badge>;
}

function AttachmentGroup({ title, paths }: Readonly<{ title: string; paths: string[] }>) {
    if (paths.length === 0) return null;
    return (
        <div className="space-y-1.5">
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <div className="flex flex-wrap gap-2">
                {paths.map(path => (
                    <Button key={path} variant="outline" size="sm" className="h-7 text-xs gap-1" asChild>
                        <a href={fileUploadService.getFileUrl(path)} target="_blank" rel="noopener noreferrer">
                            <FileText className="h-3 w-3" />
                            {getFileLabel(path)}
                        </a>
                    </Button>
                ))}
            </div>
        </div>
    );
}

interface OrderViewPageProps {
    type: OrderType;
    data?: OrderViewData;
    isLoading: boolean;
    isError: boolean;
    error?: unknown;
    title: string;
    amountLabel: string;
    notFoundMessage: string;
    loadErrorMessage: string;
    pdfUrl: (id: number, label: string) => string;
    onSubmitTlApproval?: (payload: { tlStatus: 1 | 2; tlComment?: string; vendorSend?: VendorSendPayload }) => Promise<void>;
    isSubmittingTlApproval?: boolean;
}

export const OrderViewPage: React.FC<OrderViewPageProps> = ({
    type,
    data,
    isLoading,
    isError,
    error,
    title,
    amountLabel,
    notFoundMessage,
    loadErrorMessage,
    pdfUrl,
    onSubmitTlApproval,
    isSubmittingTlApproval = false,
}) => {
    const navigate = useNavigate();
    const { roleId, teamId, isSuperUser, isAdmin, isTeamLeader } = useAuth();
    const [viewingPrId, setViewingPrId] = useState<number | null>(null);
    const [tlCommentInput, setTlCommentInput] = useState<string>("");
    const [tlActionError, setTlActionError] = useState<string | null>(null);
    const [vendorSend, setVendorSend] = useState<VendorSendPayload>({ sendCopy: false, emails: [], numbers: [] });

    useEffect(() => {
        setTlCommentInput(data?.tlComment ?? "");
        setTlActionError(null);
    }, [data?.id, data?.tlComment, data?.tlStatus]);

    const canTlApprove = useMemo(() => {
        if (!onSubmitTlApproval || !data) return false;
        const isSuperOrAdmin = isSuperUser || isAdmin || roleId === 1 || roleId === 2;
        if (isSuperOrAdmin) return true;
        const isSameTeamTl =
            (isTeamLeader || roleId === 3) &&
            teamId != null &&
            data.creatorTeamId != null &&
            Number(teamId) === Number(data.creatorTeamId);
        return isSameTeamTl;
    }, [onSubmitTlApproval, data, isSuperUser, isAdmin, isTeamLeader, roleId, teamId]);

    // Saved recipients are pre-filled when the TL re-opens an already approved order.
    const vendorStatusQuery = useVendorDispatchStatus(type, canTlApprove ? (data?.id ?? 0) : 0);
    const prefilledVendorFor = useRef<number | null>(null);

    useEffect(() => {
        setVendorSend({ sendCopy: false, emails: [], numbers: [] });
        prefilledVendorFor.current = null;
    }, [data?.id]);

    useEffect(() => {
        if (!data || data.tlStatus !== 1) {
            prefilledVendorFor.current = null;
            return;
        }
        if (prefilledVendorFor.current === data.id) return;
        const saved = vendorStatusQuery.data;
        if (!saved) return;
        prefilledVendorFor.current = data.id;
        if (saved.recipients.tl.emails.length === 0 && saved.recipients.tl.numbers.length === 0) return;
        setVendorSend({ sendCopy: true, emails: saved.recipients.tl.emails, numbers: saved.recipients.tl.numbers });
    }, [data, vendorStatusQuery.data]);

    const handleTlDecision = async (tlStatus: 1 | 2) => {
        if (!onSubmitTlApproval) return;
        const trimmedComment = tlCommentInput.trim();
        if (tlStatus === 2 && !trimmedComment) {
            setTlActionError(
                `Please enter a rejection reason before rejecting this ${type === "vwo" ? "Work Order" : "Purchase Order"}.`
            );
            return;
        }
        if (tlStatus === 1 && vendorSend.sendCopy && vendorSend.emails.length === 0 && vendorSend.numbers.length === 0) {
            setTlActionError("Select or add at least one email or WhatsApp number, or choose No.");
            return;
        }
        setTlActionError(null);
        try {
            await onSubmitTlApproval({
                tlStatus,
                tlComment: trimmedComment || undefined,
                ...(tlStatus === 1 ? { vendorSend } : {}),
            });
        } catch (err: any) {
            const msg = err?.response?.data?.message || err?.message || "Failed to save TL approval decision.";
            setTlActionError(Array.isArray(msg) ? msg.join(", ") : String(msg));
        }
    };

    const totalPaymentRequested = useMemo(
        () => round2(data?.paymentRequests?.filter(pr => pr.status !== "rejected").reduce((s, pr) => s + Number(pr.amount), 0) ?? 0),
        [data?.paymentRequests]
    );
    const totalMakerDone = useMemo(
        () => round2(data?.paymentRequests?.filter(pr => pr.status === "maker_done").reduce((s, pr) => s + Number(pr.amount), 0) ?? 0),
        [data?.paymentRequests]
    );
    const totalPaymentDone = useMemo(
        () => round2(data?.paymentRequests?.filter(pr => pr.status === "payment_done").reduce((s, pr) => s + Number(pr.amount), 0) ?? 0),
        [data?.paymentRequests]
    );
    const tdsColumnVisible = useMemo(() => (data?.paymentRequests ?? []).some(pr => pr.actualTdsDeducted != null), [data?.paymentRequests]);
    const showInventoryColumns = useMemo(() => (data?.products ?? []).some(p => p.itemCode || p.hsnSac), [data?.products]);
    const totalPaidAfterTds = useMemo(
        () => round2((data?.paymentRequests ?? []).filter(pr => pr.status === "payment_done").reduce((s, pr) => s + Number(pr.amount ?? 0) - Number(pr.actualTdsDeducted ?? 0), 0)),
        [data?.paymentRequests]
    );
    const totalTdsDeducted = useMemo(
        () => round2((data?.paymentRequests ?? []).filter(pr => pr.status === "payment_done").reduce((s, pr) => s + Number(pr.actualTdsDeducted ?? 0), 0)),
        [data?.paymentRequests]
    );
    const totalPiAmount = useMemo(
        () => round2(data?.purchaseInvoices?.reduce((s, pi) => s + Number(pi.valuePreGst || 0) + Number(pi.gstAmount || 0), 0) ?? 0),
        [data?.purchaseInvoices]
    );
    const extraChargesTotals = useMemo(
        () => ({
            taxable: round2((data?.extraCharges ?? []).reduce((s, c) => s + Number(c.taxableAmount || 0), 0)),
            gst: round2((data?.extraCharges ?? []).reduce((s, c) => s + Number(c.gstAmount || 0), 0)),
            total: round2((data?.extraCharges ?? []).reduce((s, c) => s + Number(c.totalAmount || 0), 0)),
        }),
        [data?.extraCharges]
    );
    const hasExtraCharges = (data?.extraCharges?.length ?? 0) > 0;
    const amountAfterTds = round2(Number(data?.amountAfterTds || data?.total?.totalWithGst || 0));

    if (isLoading) {
        return (
            <div className="space-y-6 p-6">
                <Skeleton className="h-8 w-64" />
                <Card>
                    <CardContent className="p-6 space-y-4">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <Skeleton key={i} className="h-6 w-full" />
                        ))}
                    </CardContent>
                </Card>
            </div>
        );
    }

    if (isError) {
        return (
            <div className="p-6">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{(error as Error | undefined)?.message || loadErrorMessage}</AlertDescription>
                </Alert>
            </div>
        );
    }

    if (!data) {
        return (
            <div className="p-6">
                <Alert>
                    <AlertDescription>{notFoundMessage}</AlertDescription>
                </Alert>
            </div>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
                            <ArrowLeft className="h-5 w-5" />
                        </Button>
                        <div>
                            <h1 className="text-xl font-semibold">{data.number}</h1>
                            {data.category && <p className="text-sm text-muted-foreground">{data.category}</p>}
                        </div>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => navigate(`/operations/${type === "vwo" ? "wo" : "po"}/${data.id}/approval`)}
                    >
                        <ShieldCheck className="h-4 w-4 text-primary" />
                        PDF Approval View
                    </Button>
                </div>
            </CardHeader>

            <CardContent className="space-y-2">
                {canTlApprove && data.approved !== true && (
                    <Card className="border-primary/30 bg-muted/20">
                        <CardHeader className="pb-2">
                            <CardTitle className="flex items-center justify-between text-base">
                                <span className="flex items-center gap-2">
                                    <ShieldCheck className="h-5 w-5 text-primary" />
                                    Team Leader Approval (Stage 1)
                                </span>
                                <TlApprovalBadge tlStatus={data.tlStatus} tlComment={data.tlComment} />
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="space-y-1.5">
                                <Label htmlFor="tl-comment" className="text-xs font-medium text-muted-foreground">
                                    Remarks / Rejection Reason (required when rejecting)
                                </Label>
                                <Textarea
                                    id="tl-comment"
                                    value={tlCommentInput}
                                    onChange={(e) => {
                                        setTlCommentInput(e.target.value);
                                        if (tlActionError) setTlActionError(null);
                                    }}
                                    placeholder="Add optional approval remarks or mandatory rejection reason..."
                                    rows={2}
                                    disabled={isSubmittingTlApproval}
                                />
                            </div>
                            <VendorSendPicker
                                value={vendorSend}
                                onChange={setVendorSend}
                                emailOptions={[data.vendorContactPersonEmail, data.sellerEmail]}
                                numberOptions={[data.vendorContactPersonPhone]}
                                docLabel={type === "vwo" ? "Work Order" : "Purchase Order"}
                                disabled={isSubmittingTlApproval}
                            />
                            {tlActionError && (
                                <Alert variant="destructive" className="py-2">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertDescription className="text-xs">{tlActionError}</AlertDescription>
                                </Alert>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="default"
                                    disabled={isSubmittingTlApproval}
                                    onClick={() => handleTlDecision(1)}
                                    className="gap-1.5"
                                >
                                    {isSubmittingTlApproval ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                    {data.tlStatus === 1 ? "Update Approval" : `Approve ${type === "vwo" ? "WO" : "PO"}`}
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="destructive"
                                    disabled={isSubmittingTlApproval}
                                    onClick={() => handleTlDecision(2)}
                                    className="gap-1.5"
                                >
                                    {isSubmittingTlApproval ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                                    {data.tlStatus === 2 ? "Update Rejection" : `Reject ${type === "vwo" ? "WO" : "PO"}`}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {data.approved === true && (
                    <VendorCopyPanel
                        docType={type === "vwo" ? "vwo" : "po"}
                        id={data.id}
                        emailOptions={[data.vendorContactPersonEmail, data.sellerEmail]}
                        numberOptions={[data.vendorContactPersonPhone]}
                    />
                )}

                {/* Details */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <FileText className="h-5 w-5" />
                            {title}
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Table>
                            <TableBody>
                                <SectionHeader title="Basic Information" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Date</TableCell>
                                    <TableCell className="text-sm w-1/4">{data.date ? formatDate(data.date) : "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Raised By</TableCell>
                                    <TableCell className="text-sm w-1/4">{data.raisedByName || "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">TL Approval (Stage 1)</TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        <TlApprovalBadge tlStatus={data.tlStatus} tlComment={data.tlComment} />
                                    </TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Accounts Approval (Stage 2)
                                    </TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        <ApprovalBadge
                                            approved={data.approved}
                                            tdsPercentage={data.tdsPercentage}
                                            tdsAmount={data.tdsAmount}
                                            amountAfterTds={data.amountAfterTds}
                                            approvalRemark={data.approvalRemark}
                                        />
                                    </TableCell>
                                </TableRow>

                                <SectionHeader title="Vendor Information" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Name</TableCell>
                                    <TableCell className="text-sm">{data.sellerName || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Email</TableCell>
                                    <TableCell className="text-sm">{data.sellerEmail || "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Address</TableCell>
                                    <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">{data.sellerAddress || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">GST</TableCell>
                                    <TableCell className="text-sm">{data.sellerGstNo || "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">PAN</TableCell>
                                    <TableCell className="text-sm">{data.sellerPanNo || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">MSME</TableCell>
                                    <TableCell className="text-sm">{data.sellerMsmeNo || "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">CIN</TableCell>
                                    <TableCell className="text-sm">{data.sellerCinNo || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Contact Person</TableCell>
                                    <TableCell className="text-sm">{data.vendorContactPersonName || "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Contact Phone</TableCell>
                                    <TableCell className="text-sm">{data.vendorContactPersonPhone || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Contact Email</TableCell>
                                    <TableCell className="text-sm">{data.vendorContactPersonEmail || "—"}</TableCell>
                                </TableRow>

                                <SectionHeader title="Our Contact Person" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Name</TableCell>
                                    <TableCell className="text-sm">{data.contactPersonName || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Phone</TableCell>
                                    <TableCell className="text-sm">{data.contactPersonPhone || "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Email</TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        {data.contactPersonEmail || "—"}
                                    </TableCell>
                                </TableRow>

                                <SectionHeader title="Ship-to Information" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Name</TableCell>
                                    <TableCell className="text-sm">{data.shipToName || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Address</TableCell>
                                    <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">{data.shippingAddress || "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">GST</TableCell>
                                    <TableCell className="text-sm">{data.shipToGst || "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">PAN</TableCell>
                                    <TableCell className="text-sm">{data.shipToPan || "—"}</TableCell>
                                </TableRow>

                                <SectionHeader title="Financial Information" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Items Pre-GST</TableCell>
                                    <TableCell className="text-sm">{formatINR((data.total?.total ?? 0) - extraChargesTotals.taxable)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Items GST</TableCell>
                                    <TableCell className="text-sm">{formatINR((data.total?.totalGst ?? 0) - extraChargesTotals.gst)}</TableCell>
                                </TableRow>
                                {hasExtraCharges && (
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Other Charges Pre-GST</TableCell>
                                        <TableCell className="text-sm">{formatINR(extraChargesTotals.taxable)}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">Other Charges GST</TableCell>
                                        <TableCell className="text-sm">{formatINR(extraChargesTotals.gst)}</TableCell>
                                    </TableRow>
                                )}
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Pre-GST</TableCell>
                                    <TableCell className="text-sm">{formatINR(data.total?.total ?? 0)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">GST</TableCell>
                                    <TableCell className="text-sm">{formatINR(data.total?.totalGst ?? 0)}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Total</TableCell>
                                    <TableCell className="text-sm font-semibold">{formatINR(data.total?.totalWithGst ?? 0)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">TDS %</TableCell>
                                    <TableCell className="text-sm">{data.tdsPercentage != null ? `${data.tdsPercentage}%` : "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">TDS Amount</TableCell>
                                    <TableCell className="text-sm">{data.tdsAmount != null ? formatINR(Number(data.tdsAmount)) : "—"}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Amount After TDS</TableCell>
                                    <TableCell className="text-sm font-semibold">{data.amountAfterTds != null ? formatINR(Number(data.amountAfterTds)) : "—"}</TableCell>
                                </TableRow>

                                {data.attachments.length > 0 && (
                                    <>
                                        <SectionHeader title="Attachments" />
                                        <TableRow className="hover:bg-muted/30 transition-colors">
                                            <TableCell className="text-sm" colSpan={4}>
                                                <div className="space-y-3">
                                                    {data.attachments.map(group => (
                                                        <AttachmentGroup key={group.title} title={group.title} paths={group.paths} />
                                                    ))}
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    </>
                                )}

                                <SectionHeader title="Documents" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">PDFs</TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        <PdfVersionsInline versions={data.generatedPdfVersions} pdfUrl={label => pdfUrl(data.id, label)} />
                                    </TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>

                {/* Products */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Products / Items</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {data.products.length === 0 ? (
                            <p className="text-sm text-muted-foreground italic">No items.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <Table>
                                    <thead>
                                        <TableRow className="bg-muted/50">
                                            <TableCell className="font-semibold text-xs uppercase">#</TableCell>
                                            {showInventoryColumns && (
                                                <TableCell className="font-semibold text-xs uppercase">Item Code</TableCell>
                                            )}
                                            <TableCell className="font-semibold text-xs uppercase">Description</TableCell>
                                            {showInventoryColumns && (
                                                <TableCell className="font-semibold text-xs uppercase">HSN/SAC</TableCell>
                                            )}
                                            <TableCell className="font-semibold text-xs uppercase text-right">Qty</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Rate</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Pre-GST</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">GST%</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">GST Amt</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Total</TableCell>
                                        </TableRow>
                                    </thead>
                                    <TableBody>
                                        {data.products.map((product, idx) => (
                                            <TableRow key={product.id} className="hover:bg-muted/30">
                                                <TableCell className="text-sm">{idx + 1}</TableCell>
                                                {showInventoryColumns && (
                                                    <TableCell className="text-xs font-mono text-muted-foreground">{product.itemCode || "—"}</TableCell>
                                                )}
                                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">{product.description}</TableCell>
                                                {showInventoryColumns && (
                                                    <TableCell className="text-xs text-muted-foreground">{product.hsnSac || "—"}</TableCell>
                                                )}
                                                <TableCell className="text-sm text-right">
                                                    {product.qty} {product.unit}
                                                </TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(product.rate)}</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(product.taxableAmount)}</TableCell>
                                                <TableCell className="text-sm text-right">{product.gstRate}%</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(product.gstAmount)}</TableCell>
                                                <TableCell className="text-sm text-right font-medium">{formatINR(product.totalAmount)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Other Charges */}
                {hasExtraCharges && (
                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Other Charges</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="overflow-x-auto">
                                <Table>
                                    <thead>
                                        <TableRow className="bg-muted/50">
                                            <TableCell className="font-semibold text-xs uppercase">Label</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Pre-GST</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">GST%</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">GST Amt</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Total</TableCell>
                                        </TableRow>
                                    </thead>
                                    <TableBody>
                                        {data.extraCharges.map(charge => (
                                            <TableRow key={charge.id} className="hover:bg-muted/30">
                                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">{charge.label}</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(charge.taxableAmount)}</TableCell>
                                                <TableCell className="text-sm text-right">{charge.gstRate}%</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(charge.gstAmount)}</TableCell>
                                                <TableCell className="text-sm text-right font-medium">{formatINR(charge.totalAmount)}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                    <TableFooter>
                                        <TableRow>
                                            <TableCell className="font-semibold">Total</TableCell>
                                            <TableCell className="text-right">{formatINR(extraChargesTotals.taxable)}</TableCell>
                                            <TableCell className="text-right"></TableCell>
                                            <TableCell className="text-right">{formatINR(extraChargesTotals.gst)}</TableCell>
                                            <TableCell className="text-right font-semibold">{formatINR(extraChargesTotals.total)}</TableCell>
                                        </TableRow>
                                    </TableFooter>
                                </Table>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Payment Requests */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Payment Requests</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {!data.paymentRequests || data.paymentRequests.length === 0 ? (
                            <p className="text-sm text-muted-foreground italic">No payment requests yet.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <Table>
                                    <thead>
                                        <TableRow className="bg-muted/50">
                                            <TableCell className="font-semibold text-xs uppercase">PR No</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase">Date</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase">Beneficiary</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Amount</TableCell>
                                            {tdsColumnVisible && <TableCell className="font-semibold text-xs uppercase text-right">TDS Deducted</TableCell>}
                                            <TableCell className="font-semibold text-xs uppercase">Status</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase">Raised By</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase">View</TableCell>
                                        </TableRow>
                                    </thead>
                                    <TableBody>
                                        {data.paymentRequests.map(pr => {
                                            const cfg = STATUS_CONFIG[pr.status] || { label: pr.status, variant: "outline" as const };
                                            return (
                                                <TableRow key={pr.id} className="hover:bg-muted/30">
                                                    <TableCell className="text-sm font-mono">{pr.requestNo}</TableCell>
                                                    <TableCell className="text-sm">{formatDate(pr.createdAt)}</TableCell>
                                                    <TableCell className="text-sm">{pr.partyName}</TableCell>
                                                    <TableCell className="text-sm text-right font-medium">{formatINR(Number(pr.amount))}</TableCell>
                                                    {tdsColumnVisible && <TableCell className="text-sm text-right">{formatINR(Number(pr.actualTdsDeducted ?? 0))}</TableCell>}
                                                    <TableCell>
                                                        <Badge variant={cfg.variant}>{cfg.label}</Badge>
                                                    </TableCell>
                                                    <TableCell className="text-sm">{pr.requestedByName}</TableCell>
                                                    <TableCell>
                                                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={() => setViewingPrId(pr.id)}>
                                                            <Eye className="h-4 w-4" />
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                    {tdsColumnVisible && (
                                        <TableFooter>
                                            <TableRow>
                                                <TableCell colSpan={3} className="font-semibold">
                                                    Total (After TDS Deduction)
                                                </TableCell>
                                                <TableCell className="text-right font-semibold">{formatINR(totalPaidAfterTds)}</TableCell>
                                                <TableCell className="text-right font-semibold">{formatINR(totalTdsDeducted)}</TableCell>
                                                <TableCell colSpan={3}></TableCell>
                                            </TableRow>
                                        </TableFooter>
                                    )}
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Purchase Invoices */}
                <Card>
                    <CardHeader>
                        <CardTitle className="text-base">Purchase Invoices</CardTitle>
                    </CardHeader>
                    <CardContent>
                        {!data.purchaseInvoices || data.purchaseInvoices.length === 0 ? (
                            <p className="text-sm text-muted-foreground italic">No purchase invoices yet.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <Table>
                                    <thead>
                                        <TableRow className="bg-muted/50">
                                            <TableCell className="font-semibold text-xs uppercase">PI No</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase">Date</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Pre-GST</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">GST</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase text-right">Total</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase">Uploaded By</TableCell>
                                            <TableCell className="font-semibold text-xs uppercase">File</TableCell>
                                        </TableRow>
                                    </thead>
                                    <TableBody>
                                        {data.purchaseInvoices.map(pi => {
                                            const piTotal = Number(pi.valuePreGst || 0) + Number(pi.gstAmount || 0);
                                            return (
                                                <TableRow key={pi.id} className="hover:bg-muted/30">
                                                    <TableCell className="text-sm font-mono">{pi.invoiceNo}</TableCell>
                                                    <TableCell className="text-sm">{formatDate(pi.invoiceDate)}</TableCell>
                                                    <TableCell className="text-sm text-right">{formatINR(Number(pi.valuePreGst || 0))}</TableCell>
                                                    <TableCell className="text-sm text-right">{formatINR(Number(pi.gstAmount || 0))}</TableCell>
                                                    <TableCell className="text-sm text-right font-medium">{formatINR(piTotal)}</TableCell>
                                                    <TableCell className="text-sm">{pi.uploadedByName}</TableCell>
                                                    <TableCell>
                                                        {pi.invoiceFile ? (
                                                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" asChild>
                                                                <a href={fileUploadService.getFileUrl(pi.invoiceFile)} target="_blank" rel="noopener noreferrer">
                                                                    <ExternalLink className="h-4 w-4" />
                                                                </a>
                                                            </Button>
                                                        ) : (
                                                            "—"
                                                        )}
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Summary */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Calculator className="h-5 w-5" />
                            Summary
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Table>
                            <TableBody>
                                <SectionHeader title="Summary" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">{amountLabel}</TableCell>
                                    <TableCell className="text-sm font-semibold w-1/4">{formatINR(data.total?.totalWithGst ?? 0)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">TDS Amount</TableCell>
                                    <TableCell className="text-sm w-1/4">{data.tdsAmount != null ? formatINR(Number(data.tdsAmount)) : "—"}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Amount After TDS</TableCell>
                                    <TableCell className="text-sm font-semibold">{formatINR(amountAfterTds)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Payment Requested</TableCell>
                                    <TableCell className="text-sm">{formatINR(totalPaymentRequested)}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Maker Done</TableCell>
                                    <TableCell className="text-sm">{formatINR(totalMakerDone)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Payment Done</TableCell>
                                    <TableCell className="text-sm font-semibold text-green-600">{formatINR(totalPaymentDone)}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Remaining (To be Requested)</TableCell>
                                    <TableCell className="text-sm font-semibold" colSpan={3}>
                                        {formatINR(Math.max(0, amountAfterTds - totalPaymentRequested))}
                                    </TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">PI Amount Received</TableCell>
                                    <TableCell className="text-sm">{formatINR(totalPiAmount)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Remaining PI of Payment Done</TableCell>
                                    <TableCell className="text-sm font-semibold">{formatINR(Math.max(0, totalPiAmount - totalPaymentDone))}</TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
            </CardContent>

            <PaymentRequestDetailDialog viewingId={viewingPrId} onClose={() => setViewingPrId(null)} />
        </Card>
    );
};
