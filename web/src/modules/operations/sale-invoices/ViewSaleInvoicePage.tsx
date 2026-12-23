import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useProjectInventory } from "@/hooks/api/usePurchaseOrders";
import {
    useDeleteSaleInvoicePdfVersion,
    useRetrySaleInvoicePdf,
    useSaleInvoice,
    useSaleInvoicePdfVersions,
    useUpdateSaleInvoiceBillingDetails,
} from "@/hooks/api/useSaleInvoices";
import { saleInvoiceApi } from "@/services/api/sale-invoice.api";
import { purchaseOrderApi } from "@/services/api/purchase-order.api";
import { useAuth } from "@/contexts/AuthContext";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import { parseFileArray } from "@/lib/utils";
import { resolveFileUrl } from "@/modules/operations/helpers/resolveFileUrl";
import { AlertCircle, ArrowLeft, Banknote, Building2, Calculator, Download, ExternalLink, FileText, History, IndianRupee, Lock, Package, Pencil, RefreshCw, ShieldCheck, Trash2, Truck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { fileUploadService } from "@/services/api/file-upload.service";
import { toast } from "sonner";
import EInvoiceCard from "./components/EInvoiceCard";
import { VendorCopyPanel } from "@/modules/operations/vendor-dispatch/components/VendorCopyPanel";

const STATUS_CONFIG: Record<string, { label: string; variant: "secondary" | "default" | "outline" | "success" | "destructive" }> = {
    tl_pending: { label: "Pending TL", variant: "outline" },
    changes_requested: { label: "Changes Requested", variant: "default" },
    accounts_pending: { label: "Account Pending", variant: "secondary" },
    draft: { label: "Draft", variant: "secondary" },
    e_invoiced: { label: "E-Invoiced", variant: "success" },
    cancelled: { label: "Cancelled", variant: "destructive" },
    credit_note: { label: "Credit Note", variant: "default" },
    payment_received: { label: "Payment Received", variant: "success" },
    completed: { label: "Completed", variant: "success" },
    rejected: { label: "Rejected", variant: "destructive" },
};

const ORDER_NATURE_LABELS: Record<string, string> = {
    supply: "Supply",
    service: "Service",
    sitc: "SITC",
};

const PO_RECEIVED_LABELS: Record<string, string> = {
    received: "Received",
    not_received: "Not Received",
    not_applicable: "Not Applicable",
};

const WO_STAGE_LABELS: Record<string, string> = {
    basic_details: "Basic Details",
    wo_details: "WO Details",
    wo_acceptance: "WO Acceptance",
    wo_upload: "WO Upload",
    completed: "Completed",
};

const formatTextLabel = (value: string | null | undefined, labels: Record<string, string>) => {
    if (!value) return "—";
    return labels[value] ?? value.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
};

function DocLinks({ paths }: Readonly<{ paths: string[] }>) {
    if (!paths || paths.length === 0) return <span className="text-muted-foreground">—</span>;
    return (
        <div className="flex flex-wrap gap-2">
            {paths.map((path, idx) => (
                <Button key={idx} variant="outline" size="sm" className="h-7 text-xs gap-1" asChild>
                    <a href={fileUploadService.getFileUrl(path)} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3 w-3" />
                        Doc {idx + 1}
                    </a>
                </Button>
            ))}
        </div>
    );
}

function SectionHeader({ title }: Readonly<{ title: string }>) {
    return (
        <TableRow className="bg-muted/50">
            <TableCell colSpan={4} className="font-semibold text-sm">{title}</TableCell>
        </TableRow>
    );
}

const ViewSaleInvoicePage = () => {
    const { siId: siIdParam } = useParams<{ siId: string }>();
    const navigate = useNavigate();
    const siId = Number(siIdParam);
    const { user, hasPermission } = useAuth();
    const canManagePdf =
        hasPermission("ops.sale-invoices", "update") || hasPermission("accounts.sale-invoices", "update");
    const canRetryPdf = user?.id === 13;

    const { data: si, isLoading, isError, error } = useSaleInvoice(siId);
    const { data: pdfVersions, isLoading: isPdfVersionsLoading } = useSaleInvoicePdfVersions(siId);
    const { data: inventoryData, isLoading: isInventoryLoading, isError: isInventoryError } = useProjectInventory(si?.projectId ?? null);
    const deletePdfVersionMutation = useDeleteSaleInvoicePdfVersion();
    const retryPdfMutation = useRetrySaleInvoicePdf();
    const updateBillingDetailsMutation = useUpdateSaleInvoiceBillingDetails();
    const [billingCorrection, setBillingCorrection] = useState({
        billingCustomerName: "",
        billingAddress: "",
        billingGst: "",
        billingPin: "",
    });

    useEffect(() => {
        if (!si) return;
        setBillingCorrection({
            billingCustomerName: si.billingCustomerName || "",
            billingAddress: si.billingAddress || "",
            billingGst: si.billingGst || "",
            billingPin: si.billingPin || "",
        });
    }, [si]);

    const latestPdfVersion = Object.keys(pdfVersions ?? {}).sort().at(-1);
    const orderedPdfVersions = Object.entries(pdfVersions ?? {}).sort(([a], [b]) => b.localeCompare(a));

    const openPoPdf = (poId: number) => {
        window.open(purchaseOrderApi.getPurchaseOrderPdfUrl(poId), "_blank", "noopener,noreferrer");
    };

    const handleDeletePdfVersion = async (version: string) => {
        if (version === latestPdfVersion) {
            toast.error("The latest PDF version cannot be deleted.");
            return;
        }
        if (!window.confirm(`Delete PDF version ${version}?`)) return;
        try {
            await deletePdfVersionMutation.mutateAsync({ id: siId, version });
            toast.success("PDF version deleted");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to delete PDF version");
        }
    };

    const handleRetryPdf = async () => {
        try {
            const result = await retryPdfMutation.mutateAsync(siId);
            toast.success(result.status === "generated" ? "Invoice PDF generated." : "The latest invoice PDF is already current.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to generate invoice PDF");
        }
    };

    const handleSaveBillingCorrection = async () => {
        const resubmitting = si?.status === "changes_requested";
        try {
            const result = await updateBillingDetailsMutation.mutateAsync({ id: siId, ...billingCorrection });
            if (result.pdfGeneration?.status === "failed") {
                toast.error(result.pdfGeneration.message || "Billing details saved, but PDF generation failed.");
            } else if (resubmitting) {
                toast.success("Billing details saved and invoice sent back to TL review.");
            } else if (result.pdfGeneration?.status === "unchanged") {
                toast.success("Billing details saved. The latest PDF already matches.");
            } else {
                toast.success("Billing details saved and PDF version generated.");
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save billing details");
        }
    };

    const values = useMemo(() => {
        if (!si) return { netReceived: 0, holdRemaining: 0, holdReleased: 0, cnTotal: 0, grandTotal: 0 };
        const grandTotal = Number(si.grandTotal || 0);
        const totalHoldAmount = Number(si.totalHoldAmount || 0);
        const holdReleasedAmount = Number(si.holdReleasedAmount || 0);
        const cnTotal = Number(si.cnTotal || 0);
        const netReceived = grandTotal
            - Number(si.gstTds || 0)
            - Number(si.itTds || 0)
            - Number(si.ldDeduction || 0)
            - Number(si.otherDeduction || 0)
            - totalHoldAmount;
        const holdRemaining = Math.max(0, totalHoldAmount - holdReleasedAmount);
        return { netReceived, holdRemaining, holdReleased: holdReleasedAmount, cnTotal, grandTotal };
    }, [si]);

    if (isLoading) {
        return (
            <div className="space-y-6 p-6">
                <Skeleton className="h-8 w-64" />
                <Card><CardContent className="p-6 space-y-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-6 w-full" />)}</CardContent></Card>
            </div>
        );
    }

    if (isError) {
        return (
            <div className="p-6">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{(error as any)?.message || 'Failed to load Sale Invoice'}</AlertDescription>
                </Alert>
            </div>
        );
    }

    if (!si) {
        return (
            <div className="p-6">
                <Alert><AlertDescription>Sale Invoice not found.</AlertDescription></Alert>
            </div>
        );
    }

    const statusCfg = STATUS_CONFIG[si.status] || { label: si.status, variant: "outline" as const };
    const items: Array<any> = si.items ?? [];
    const invoiceDocs: string[] = Array.isArray(si.invoiceDocPaths) ? si.invoiceDocPaths : [];
    const creditNoteDocs: string[] = Array.isArray(si.creditNoteDocPaths) ? si.creditNoteDocPaths : [];
    const paymentAdviceDocs: string[] = Array.isArray(si.paymentAdviceDocPaths) ? si.paymentAdviceDocPaths : [];
    const buybackDocs: string[] = Array.isArray(si.buybackInvoiceDocPaths) ? si.buybackInvoiceDocPaths : [];
    const actionLogs: Array<any> = Array.isArray(si.actionLogs) ? si.actionLogs : [];
    const projectDetails = si.projectDetails ?? null;
    const workOrderDetails = si.workOrderDetails ?? null;
    const woDraftFiles = parseFileArray(workOrderDetails?.woDraftFiles ?? []);

    return (
        <Card>
            <CardHeader className="flex items-center gap-4">
                <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
                    <ArrowLeft className="h-5 w-5" />
                </Button>
                <div className="flex gap-4 items-center">
                    <h1 className="text-xl font-semibold">{si.invoiceNumber || `SI #${si.id}`}</h1>
                    <Badge variant={statusCfg.variant}>{statusCfg.label}</Badge>
                </div>
                <div className="ml-auto flex items-center gap-2">
                    {["tl_pending", "accounts_pending", "rejected", "changes_requested"].includes(si.status) && (
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => navigate(`/operations/sale-invoices/${siId}/edit`)}
                        >
                            <Pencil className="mr-2 h-4 w-4" />
                            Edit Invoice
                        </Button>
                    )}
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/operations/si/${siId}/approval`)}
                    >
                        <ShieldCheck className="mr-2 h-4 w-4" />
                        Go to Approval
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="space-y-2">
                {["e_invoiced", "payment_received", "completed", "credit_note"].includes(si.status) && (
                    <VendorCopyPanel
                        docType="si"
                        id={si.id}
                        emailOptions={[si.billingEmail]}
                        numberOptions={[si.billingPhone]}
                    />
                )}
                {/* Project & Work Order Details */}
                {(projectDetails || workOrderDetails) && (
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <Building2 className="h-5 w-5" />
                                Project &amp; Work Order Details
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">Project Name</p>
                                    <p className="text-sm font-medium">
                                        {projectDetails?.projectName || workOrderDetails?.projectName || "—"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">Project Code</p>
                                    <p className="text-sm font-mono">
                                        {projectDetails?.projectCode || workOrderDetails?.projectCode || "—"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">WO Number</p>
                                    <p className="text-sm font-mono">{workOrderDetails?.woNumber || "—"}</p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">WO Date</p>
                                    <p className="text-sm">
                                        {workOrderDetails?.woDate ? formatDate(workOrderDetails.woDate) : "—"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">WO Value (Pre-GST)</p>
                                    <p className="text-sm">
                                        {workOrderDetails?.woValuePreGst != null
                                            ? formatINR(Number(workOrderDetails.woValuePreGst))
                                            : "—"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">WO GST Amount</p>
                                    <p className="text-sm">
                                        {workOrderDetails?.woValueGstAmt != null
                                            ? formatINR(Number(workOrderDetails.woValueGstAmt))
                                            : "—"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">Order Nature</p>
                                    <p className="text-sm">
                                        {formatTextLabel(workOrderDetails?.orderNature, ORDER_NATURE_LABELS)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">PO Received Status</p>
                                    <p className="text-sm">
                                        {formatTextLabel(workOrderDetails?.poReceivedStatus, PO_RECEIVED_LABELS)}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs uppercase text-muted-foreground">WO Current Stage</p>
                                    <p className="text-sm">
                                        {formatTextLabel(workOrderDetails?.currentStage, WO_STAGE_LABELS)}
                                    </p>
                                </div>
                            </div>

                            <div className="border-t pt-4">
                                <p className="mb-2 text-sm font-medium">WO Draft Documents</p>
                                {woDraftFiles.length > 0 ? (
                                    <div className="flex flex-wrap gap-2">
                                        {woDraftFiles.map((filePath: string, idx: number) => (
                                            <Button
                                                key={`${filePath}-${idx}`}
                                                variant="outline"
                                                size="sm"
                                                asChild
                                                className="gap-1.5 text-xs"
                                            >
                                                <a
                                                    href={resolveFileUrl(filePath, "wo-draft")}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                >
                                                    <FileText className="h-3.5 w-3.5" />
                                                    {filePath.split("/").pop() || filePath}
                                                    <ExternalLink className="h-3 w-3" />
                                                </a>
                                            </Button>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-sm text-muted-foreground italic">No WO draft uploaded.</p>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                )}
                {/* Invoice Details */}
                <Card>
                    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileText className="h-5 w-5" />Invoice Details</CardTitle></CardHeader>
                    <CardContent>
                        <Table>
                            <TableBody>
                                <SectionHeader title="Basic Information" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Date</TableCell>
                                    <TableCell className="text-sm w-1/4">{si.invoiceDate ? formatDate(si.invoiceDate) : '—'}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Status</TableCell>
                                    <TableCell className="w-1/4"><Badge variant={statusCfg.variant}>{statusCfg.label}</Badge></TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">TL Approval</TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        {Number(si.tlStatus ?? 0) === 1
                                            ? "Approved"
                                            : Number(si.tlStatus ?? 0) === 2
                                              ? "Rejected"
                                              : Number(si.tlStatus ?? 0) === 3
                                                ? "Edit Requested"
                                                : "Pending"}
                                        {si.tlComment ? ` — ${si.tlComment}` : ""}
                                    </TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Accounts Approval</TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        {si.approvedAt
                                            ? `${si.approvedByName || "Approved"}${si.approvedAt ? ` on ${formatDate(si.approvedAt)}` : ""}`
                                            : "Pending"}
                                        {si.accountsApprovalRemark ? ` — ${si.accountsApprovalRemark}` : ""}
                                    </TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Billing Customer</TableCell>
                                    <TableCell className="text-sm">{si.billingCustomerName || '—'}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Billing GST</TableCell>
                                    <TableCell className="text-sm">{si.billingGst || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Billing PIN</TableCell>
                                    <TableCell className="text-sm font-mono">{si.billingPin || '—'}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Billing Email</TableCell>
                                    <TableCell className="text-sm">{si.billingEmail || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Billing PAN</TableCell>
                                    <TableCell className="text-sm font-mono" colSpan={3}>{si.billingPanNo || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Billing Address</TableCell>
                                    <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>{si.billingAddress || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Shipping Customer</TableCell>
                                    <TableCell className="text-sm">{si.shippingCustomerName || '—'}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Shipping GST</TableCell>
                                    <TableCell className="text-sm">{si.shippingGst || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Shipping PAN</TableCell>
                                    <TableCell className="text-sm font-mono">{si.shippingPanNo || '—'}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Shipping PIN</TableCell>
                                    <TableCell className="text-sm font-mono">{si.shippingPin || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Shipping Address</TableCell>
                                    <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>{si.shippingAddress || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Raised By</TableCell>
                                    <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>{si.raisedByName || si.raisedBy || '—'}</TableCell>
                                </TableRow>
                                {si.remarks && (
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Remarks</TableCell>
                                        <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>{si.remarks}</TableCell>
                                    </TableRow>
                                )}
                                {si.changesRemark && (
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">{si.status === "rejected" ? "Rejection Reason" : "Changes Remark"}</TableCell>
                                        <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>{si.changesRemark}</TableCell>
                                    </TableRow>
                                )}
                                {si.approvedBy && (
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Approved By</TableCell>
                                        <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>
                                            {si.approvedByName || si.approvedBy}{si.approvedAt ? ` on ${formatDate(si.approvedAt)}` : ""}
                                        </TableCell>
                                    </TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
                {/* Dispatch Details */}
                {(si.dispatchFromName || si.dispatchFromAddress || si.dispatchFromGst || si.dispatchVehicleNo || si.dispatchLrNo) && (
                    <Card>
                        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Truck className="h-5 w-5" />Dispatch Details</CardTitle></CardHeader>
                        <CardContent>
                            <Table>
                                <TableBody>
                                    <SectionHeader title="Dispatch From" />
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Name</TableCell>
                                        <TableCell className="text-sm w-1/4">{si.dispatchFromName || '—'}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">GST</TableCell>
                                        <TableCell className="text-sm w-1/4">{si.dispatchFromGst || '—'}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Address</TableCell>
                                        <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>{si.dispatchFromAddress || '—'}</TableCell>
                                    </TableRow>
                                    <SectionHeader title="Transport" />
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Vehicle No.</TableCell>
                                        <TableCell className="text-sm">{si.dispatchVehicleNo || '—'}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">LR No.</TableCell>
                                        <TableCell className="text-sm">{si.dispatchLrNo || '—'}</TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                )}
                {/* PDF Versions */}
                <Card>
                        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileText className="h-5 w-5" />Invoice PDF</CardTitle></CardHeader>
                        <CardContent>
                            <div className="flex items-center gap-3 mb-3 flex-wrap">
                                {pdfVersions && Object.keys(pdfVersions).length > 0 && (
                                    <Button size="sm" variant="outline" asChild>
                                        <a href={saleInvoiceApi.getSaleInvoicePdfUrl(siId)} target="_blank" rel="noopener noreferrer">
                                            <Download className="mr-2 h-4 w-4" />
                                            Download Latest PDF
                                        </a>
                                    </Button>
                                )}
                                {canRetryPdf && (
                                    <Button size="sm" variant="outline" onClick={handleRetryPdf} disabled={retryPdfMutation.isPending}>
                                        <RefreshCw className={`mr-2 h-4 w-4 ${retryPdfMutation.isPending ? "animate-spin" : ""}`} />
                                        {retryPdfMutation.isPending ? "Generating..." : "Generate / Retry PDF"}
                                    </Button>
                                )}
                            </div>
                            {isPdfVersionsLoading ? (
                                <Skeleton className="h-16 w-full rounded-lg" />
                            ) : pdfVersions && Object.keys(pdfVersions).length > 0 ? (
                                <div className="space-y-2">
                                    {orderedPdfVersions.map(([version]) => (
                                        <div key={version} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                                            <span className="font-mono text-xs">{version}{version === latestPdfVersion ? " (latest)" : ""}</span>
                                            <div className="flex items-center gap-2">
                                                <Button size="sm" variant="ghost" className="h-7" asChild>
                                                    <a href={saleInvoiceApi.getSaleInvoicePdfUrl(siId, version)} target="_blank" rel="noopener noreferrer">
                                                        <ExternalLink className="h-3 w-3 mr-1" />
                                                        Open
                                                    </a>
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    className="h-7 text-muted-foreground hover:text-destructive"
                                                    onClick={() => handleDeletePdfVersion(version)}
                                                    disabled={deletePdfVersionMutation.isPending || version === latestPdfVersion}
                                                    title={version === latestPdfVersion ? "The latest PDF version is retained" : "Delete PDF version"}
                                                >
                                                    <Trash2 className="h-3 w-3" />
                                                </Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-sm text-muted-foreground">No PDF version is available. Verify the billing GSTIN, then retry generation.</p>
                            )}
                            {canManagePdf && ["tl_pending", "accounts_pending", "changes_requested"].includes(si.status) && (
                                <div className="mt-5 border-t pt-4">
                                    <p className="mb-3 text-sm font-medium">Correct bill-to details</p>
                                    <div className="grid gap-3 md:grid-cols-2">
                                        <label className="space-y-1 text-sm">
                                            <span>Buyer name</span>
                                            <Input value={billingCorrection.billingCustomerName} onChange={(event) => setBillingCorrection((current) => ({ ...current, billingCustomerName: event.target.value }))} />
                                        </label>
                                        <label className="space-y-1 text-sm">
                                            <span>Billing GSTIN</span>
                                            <Input value={billingCorrection.billingGst} onChange={(event) => setBillingCorrection((current) => ({ ...current, billingGst: event.target.value.toUpperCase() }))} />
                                        </label>
                                        <label className="space-y-1 text-sm">
                                            <span>Billing PIN code</span>
                                            <Input
                                                value={billingCorrection.billingPin}
                                                inputMode="numeric"
                                                maxLength={6}
                                                onChange={(event) =>
                                                    setBillingCorrection((current) => ({ ...current, billingPin: event.target.value.replace(/\D/g, "").slice(0, 6) }))
                                                }
                                            />
                                        </label>
                                        <label className="space-y-1 text-sm md:col-span-2">
                                            <span>Billing address</span>
                                            <Textarea value={billingCorrection.billingAddress} onChange={(event) => setBillingCorrection((current) => ({ ...current, billingAddress: event.target.value }))} />
                                        </label>
                                    </div>
                                    <Button size="sm" className="mt-3" onClick={handleSaveBillingCorrection} disabled={updateBillingDetailsMutation.isPending}>
                                        {updateBillingDetailsMutation.isPending ? "Saving..." : "Save and generate new version"}
                                    </Button>
                                </div>
                            )}
                        </CardContent>
                </Card>
                <EInvoiceCard saleInvoiceId={siId} invoiceStatus={si.status} canManage={canManagePdf} />
                {/* Invoice-level GSTs (shown when invoiced+) */}
                {Number(si.invoiceTaxableAmount) > 0 && (
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <IndianRupee className="h-5 w-5" />Invoice Financials
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <Table>
                                <TableBody>
                                    <SectionHeader title="Financials" />
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Taxable Amount</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.invoiceTaxableAmount || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">IGST</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.invoiceIgst || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">CGST</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.invoiceCgst || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">SGST</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.invoiceSgst || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Invoice Total</TableCell>
                                        <TableCell className="text-sm font-semibold" colSpan={3}>{formatINR(Number(si.invoiceTotal || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Documents</TableCell>
                                        <TableCell className="text-sm" colSpan={3}><DocLinks paths={invoiceDocs} /></TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                )}
                {/* Credit Note */}
                {Number(si.cnTaxable) > 0 && (
                    <Card>
                        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileText className="h-5 w-5" />Credit Note</CardTitle></CardHeader>
                        <CardContent>
                            <Table>
                                <TableBody>
                                    <SectionHeader title="Credit Note" />
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">CN Taxable</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.cnTaxable || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">CN IGST</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.cnIgst || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">CN CGST</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.cnCgst || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">CN SGST</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.cnSgst || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">CN Total</TableCell>
                                        <TableCell className="text-sm font-semibold" colSpan={3}>{formatINR(Number(si.cnTotal || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Documents</TableCell>
                                        <TableCell className="text-sm" colSpan={3}><DocLinks paths={creditNoteDocs} /></TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                )}
                {/* Payment Received */}
                {si.status === "payment_received" || si.status === "completed" || Number(si.gstTds) > 0 ? (
                    <Card>
                        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Banknote className="h-5 w-5" />Payment Details</CardTitle></CardHeader>
                        <CardContent>
                            <Table>
                                <TableBody>
                                    <SectionHeader title="Payment Details" />
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">GST TDS</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.gstTds || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">IT TDS</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.itTds || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">LD Deduction</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.ldDeduction || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">Other Deduction</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.otherDeduction || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Payment Advice Requested</TableCell>
                                        <TableCell className="text-sm">{si.paymentAdviceRequestedAt ? formatDate(si.paymentAdviceRequestedAt) : '—'}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">Payment Advice Received</TableCell>
                                        <TableCell className="text-sm">{si.paymentAdviceReceivedAt ? formatDate(si.paymentAdviceReceivedAt) : '—'}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Payment Advice Docs</TableCell>
                                        <TableCell className="text-sm" colSpan={3}><DocLinks paths={paymentAdviceDocs} /></TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Buyback Docs</TableCell>
                                        <TableCell className="text-sm" colSpan={3}><DocLinks paths={buybackDocs} /></TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Net Received</TableCell>
                                        <TableCell className="text-sm font-semibold text-green-600" colSpan={3}>{formatINR(values.netReceived)}</TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                ) : null}
                {/* Hold Amounts */}
                {(Number(si.totalHoldAmount) > 0 || Number(si.holdGstIgst) > 0) && (
                    <Card>
                        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Lock className="h-5 w-5" />Hold Amounts</CardTitle></CardHeader>
                        <CardContent>
                            <Table>
                                <TableBody>
                                    <SectionHeader title="Hold Amounts" />
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">GST IGST</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.holdGstIgst || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">GST CGST</TableCell>
                                        <TableCell className="text-sm w-1/4">{formatINR(Number(si.holdGstCgst || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">GST SGST</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.holdGstSgst || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">ITC</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.holdItc || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Retention</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.holdRetention || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">Buyback</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.holdBuyback || 0))}</TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Other Hold</TableCell>
                                        <TableCell className="text-sm">{formatINR(Number(si.holdOther || 0))}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">Total Hold</TableCell>
                                        <TableCell className="text-sm font-semibold">{formatINR(Number(si.totalHoldAmount || 0))}</TableCell>
                                    </TableRow>
                                    {Number(si.holdReleasedAmount) > 0 && (
                                        <TableRow className="hover:bg-muted/30 transition-colors">
                                            <TableCell className="text-sm font-medium text-muted-foreground">Released Amount</TableCell>
                                            <TableCell className="text-sm">{formatINR(Number(si.holdReleasedAmount || 0))}</TableCell>
                                            <TableCell className="text-sm font-medium text-muted-foreground">Released At</TableCell>
                                            <TableCell className="text-sm">{si.holdReleasedAt ? formatDate(si.holdReleasedAt) : '—'}</TableCell>
                                        </TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                )}
                {/* Items Table */}
                <Card>
                    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Package className="h-5 w-5" />Invoice Items</CardTitle></CardHeader>
                    <CardContent>
                        {items.length === 0 ? (
                            <p className="text-sm text-muted-foreground italic">No items.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="bg-muted/50">
                                            <TableHead className="text-xs uppercase font-semibold">Sr No</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">Description</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">HSN/SAC</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">PO Ref</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">Referenced Invoice</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Qty</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Rate</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Amount</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">GST%</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">GST Amt</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Disc %</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Disc Amt</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Total</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {items.map((item: any, idx: number) => (
                                            <TableRow key={idx} className="hover:bg-muted/30">
                                                <TableCell className="text-sm">{item.srNo ?? idx + 1}</TableCell>
                                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                                    {item.itemDescription}
                                                    {item.unit && <span className="ml-1 text-xs text-muted-foreground">({item.unit})</span>}
                                                </TableCell>
                                                <TableCell className="text-sm font-mono text-muted-foreground">{item.hsnSac || "—"}</TableCell>
                                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                                    {item.poNumber ? (
                                                        item.purchaseOrderId != null ? (
                                                            <button
                                                                type="button"
                                                                onClick={() => openPoPdf(item.purchaseOrderId)}
                                                                title={`Open latest PO PDF — ${item.poNumber}`}
                                                                className="inline-flex cursor-pointer"
                                                            >
                                                                <Badge
                                                                    variant="outline"
                                                                    className="font-mono text-xs hover:bg-primary/10"
                                                                >
                                                                    {getShortId(item.poNumber)}
                                                                </Badge>
                                                            </button>
                                                        ) : (
                                                            <Badge
                                                                variant="outline"
                                                                className="font-mono text-xs"
                                                                title={item.poNumber}
                                                            >
                                                                {getShortId(item.poNumber)}
                                                            </Badge>
                                                        )
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                                    {Array.isArray(item.purchaseInvoices) && item.purchaseInvoices.length > 0 ? (
                                                        <div className="flex flex-col items-start gap-1">
                                                            {item.purchaseInvoices.map((purchaseInvoice: any) => {
                                                                const label = purchaseInvoice.invoiceNo || `PI #${purchaseInvoice.id}`;
                                                                return purchaseInvoice.invoiceFile ? (
                                                                    <a
                                                                        key={purchaseInvoice.id}
                                                                        href={fileUploadService.getFileUrl(purchaseInvoice.invoiceFile)}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="font-mono text-xs text-primary hover:underline whitespace-normal [overflow-wrap:anywhere]"
                                                                        title={label}
                                                                    >
                                                                        {label}
                                                                    </a>
                                                                ) : (
                                                                    <span
                                                                        key={purchaseInvoice.id}
                                                                        className="font-mono text-xs whitespace-normal [overflow-wrap:anywhere]"
                                                                    >
                                                                        {label}
                                                                    </span>
                                                                );
                                                            })}
                                                        </div>
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </TableCell>
                                                <TableCell className="text-sm text-right">{item.quantity}</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(Number(item.rate || 0))}</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(Number(item.amount || 0))}</TableCell>
                                                <TableCell className="text-sm text-right">{item.gstRate}%</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(Number(item.gstAmount || 0))}</TableCell>
                                                <TableCell className="text-sm text-right">{Number(item.discountPercent || 0)}%</TableCell>
                                                <TableCell className="text-sm text-right">{formatINR(Number(item.discountAmount || 0))}</TableCell>
                                                <TableCell className="text-sm text-right font-medium">{formatINR(Number(item.totalAmount || 0))}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>
                {/* Project Inventory */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base">
                            <Package className="h-5 w-5" />
                            Project Inventory
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {isInventoryLoading ? (
                            <div className="space-y-2">
                                {[1, 2, 3].map((i) => (
                                    <Skeleton key={i} className="h-8 w-full" />
                                ))}
                            </div>
                        ) : isInventoryError ? (
                            <p className="text-sm text-destructive">Failed to load project inventory.</p>
                        ) : (inventoryData?.items ?? []).length === 0 ? (
                            <p className="text-sm text-muted-foreground italic">No project inventory found.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow className="bg-muted/50">
                                            <TableHead className="text-xs uppercase font-semibold">PO Number</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">Item Code</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">Description</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">HSN/SAC</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold">Unit</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Qty</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Rate</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Invoiced Qty</TableHead>
                                            <TableHead className="text-xs uppercase font-semibold text-right">Remaining Qty</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {(inventoryData?.items ?? []).map((inv: any) => (
                                            <TableRow key={inv.id} className="hover:bg-muted/30">
                                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                                    <button
                                                        type="button"
                                                        onClick={() => openPoPdf(inv.poId)}
                                                        title={`Open latest PO PDF — ${inv.poNumber}`}
                                                        className="inline-flex cursor-pointer"
                                                    >
                                                        <Badge
                                                            variant="outline"
                                                            className="font-mono text-xs hover:bg-primary/10"
                                                        >
                                                            {getShortId(inv.poNumber)}
                                                        </Badge>
                                                    </button>
                                                </TableCell>
                                                <TableCell className="text-sm font-mono text-muted-foreground">
                                                    {inv.itemCode || "—"}
                                                </TableCell>
                                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                                    {inv.description || "—"}
                                                </TableCell>
                                                <TableCell className="text-sm font-mono text-muted-foreground">
                                                    {inv.hsnSac || "—"}
                                                </TableCell>
                                                <TableCell className="text-sm">{inv.unit || "—"}</TableCell>
                                                <TableCell className="text-sm text-right tabular-nums">{inv.qty}</TableCell>
                                                <TableCell className="text-sm text-right tabular-nums">
                                                    {formatINR(Number(inv.rate || 0))}
                                                </TableCell>
                                                <TableCell className="text-sm text-right tabular-nums">
                                                    {Number(inv.invoicedQty || 0)}
                                                </TableCell>
                                                <TableCell className="text-sm text-right tabular-nums font-medium">
                                                    {Number(inv.remainingQty || 0)}
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        )}
                    </CardContent>
                </Card>
                {/* Summary — Totals */}
                <Card>
                    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Calculator className="h-5 w-5" />Summary</CardTitle></CardHeader>
                    <CardContent>
                        <Table>
                            <TableBody>
                                <SectionHeader title="Reconciliation" />
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Total Pre-GST</TableCell>
                                    <TableCell className="text-sm w-1/4">{formatINR(Number(si.totalPreGst || 0))}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Total GST</TableCell>
                                    <TableCell className="text-sm w-1/4">{formatINR(Number(si.totalGst || 0))}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Payment Received (Net)</TableCell>
                                    <TableCell className="text-sm font-semibold text-green-600">{formatINR(values.netReceived)}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Amount Hold (Remaining)</TableCell>
                                    <TableCell className="text-sm">{formatINR(values.holdRemaining)}</TableCell>
                                </TableRow>
                                {values.cnTotal > 0 ? (
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Amount Released</TableCell>
                                        <TableCell className="text-sm">{formatINR(values.holdReleased)}</TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">Less: Credit Note</TableCell>
                                        <TableCell className="text-sm text-destructive">- {formatINR(values.cnTotal)}</TableCell>
                                    </TableRow>
                                ) : (
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">Amount Released</TableCell>
                                        <TableCell className="text-sm" colSpan={3}>{formatINR(values.holdReleased)}</TableCell>
                                    </TableRow>
                                )}
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Grand Total</TableCell>
                                    <TableCell className="text-sm font-semibold" colSpan={3}>{formatINR(values.grandTotal)}</TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
                {/* Action Log */}
                {actionLogs.length > 0 && (
                    <Card>
                        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><History className="h-5 w-5" />Activity Log</CardTitle></CardHeader>
                        <CardContent>
                            <div className="space-y-2">
                                {actionLogs.map((entry: any, idx: number) => (
                                    <div key={idx} className="flex items-start gap-3 text-sm py-1 border-b border-border/40 last:border-0">
                                        <Badge variant="outline" className="shrink-0 text-xs">{entry.action?.replace(/_/g, " ")}</Badge>
                                        <span className="text-muted-foreground text-xs">
                                            {entry.updatedAt ? formatDate(entry.updatedAt) : ""}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </CardContent>
                    </Card>
                )}
            </CardContent>
        </Card>
    );
};

export default ViewSaleInvoicePage;
