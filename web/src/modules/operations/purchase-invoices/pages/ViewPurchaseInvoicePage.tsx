import { paths } from "@/app/routes/paths";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { usePurchaseInvoiceApproval, usePurchaseInvoiceDetails } from "@/hooks/api/usePurchaseInvoices";
import { formatDate, formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { PurchaseInvoiceStatusBadge } from "@/modules/operations/purchase-invoices/helpers/purchaseInvoiceStatus";
import { fileUploadService } from "@/services/api/file-upload.service";
import type { PurchaseInvoiceRow } from "@/modules/operations/purchase-invoices/helpers/purchaseInvoice.types";
import { AlertCircle, ArrowLeft, CheckCircle2, ExternalLink, FileText, XCircle } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
    return (
        <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
            <div className="text-sm">{value ?? "—"}</div>
        </div>
    );
}

export default function ViewPurchaseInvoicePage() {
    const { piId } = useParams<{ piId: string }>();
    const id = Number(piId);
    const navigate = useNavigate();
    const location = useLocation();
    const isAccountsSection = location.pathname.includes("/accounts/");
    const listPath = isAccountsSection ? "/accounts/purchase-invoices" : "/operations/purchase-invoices";
    const { canApprove } = useAuth();
    const canApproveInvoices = canApprove("accounts.purchase-invoices") && isAccountsSection;

    const { data: invoice, isLoading, isError, error } = usePurchaseInvoiceDetails(id);
    const approvalMutation = usePurchaseInvoiceApproval();
    const [remark, setRemark] = useState("");

    if (isLoading) {
        return (
            <div className="container mx-auto space-y-4 py-6">
                <Skeleton className="h-12 w-72" />
                <Skeleton className="h-64 w-full" />
                <Skeleton className="h-44 w-full" />
            </div>
        );
    }

    if (isError || !invoice) {
        return (
            <div className="container mx-auto py-6">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                        {(error as Error)?.message || "Purchase invoice not found."}
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    const data = invoice as PurchaseInvoiceRow;
    const status = data.approvalStatus ?? "pending";
    const items = data.items ?? [];
    const valuePreGst = Number(data.valuePreGst ?? 0);
    const gstAmount = Number(data.gstAmount ?? 0);
    const total = valuePreGst + gstAmount;
    const canAct = canApproveInvoices && status === "pending";

    const submitApproval = async (approve: boolean) => {
        if (!approve && !remark.trim()) {
            toast.error("A rejection remark is required.");
            return;
        }
        try {
            await approvalMutation.mutateAsync({
                id,
                data: { approve, remark: remark.trim() || undefined },
            });
            toast.success(approve ? "Purchase invoice approved." : "Purchase invoice rejected.");
            setRemark("");
        } catch (err) {
            const apiMessage = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            toast.error(typeof apiMessage === "string" ? apiMessage : "Failed to update approval.");
        }
    };

    return (
        <div className="container mx-auto space-y-6 py-6">
            <Card>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Go back"
                            onClick={() => navigate(listPath)}
                        >
                            <ArrowLeft className="h-5 w-5" />
                        </Button>
                        <div>
                            <CardTitle>Purchase Invoice {data.invoiceNo || `#${id}`}</CardTitle>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {data.projectName || `Project #${data.projectId}`} · {data.partyName || "—"}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <PurchaseInvoiceStatusBadge status={status} />
                        {data.invoiceFile && (
                            <Button type="button" variant="outline" size="sm" asChild>
                                <a
                                    href={fileUploadService.getFileUrl(data.invoiceFile)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <FileText className="mr-2 h-4 w-4" />
                                    View Invoice File
                                </a>
                            </Button>
                        )}
                    </div>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <DetailRow label="Invoice Date" value={data.invoiceDate ? formatDate(data.invoiceDate) : "—"} />
                        <DetailRow label="Category" value={data.category || "—"} />
                        <DetailRow label="Party" value={data.partyName || "—"} />
                        <DetailRow label="Project" value={data.projectName || `#${data.projectId}`} />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <DetailRow label="Value (Pre GST)" value={formatINR(valuePreGst)} />
                        <DetailRow label="GST Amount" value={formatINR(gstAmount)} />
                        <DetailRow label="Total" value={<strong>{formatINR(total)}</strong>} />
                        <DetailRow label="Uploaded By" value={data.uploadedByName || "—"} />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <DetailRow
                            label="Purchase Order"
                            value={
                                data.purchaseOrderId ? (
                                    <button
                                        type="button"
                                        className="inline-flex items-center gap-1 text-primary hover:underline"
                                        onClick={() => navigate(paths.operations.viewPoPage(Number(data.purchaseOrderId), Number(data.projectId)))}
                                    >
                                        {data.poNumber || `PO #${data.purchaseOrderId}`}
                                        <ExternalLink className="h-3.5 w-3.5" />
                                    </button>
                                ) : (
                                    "—"
                                )
                            }
                        />
                        <DetailRow
                            label="Vendor Work Order"
                            value={
                                data.vendorWorkOrderId ? (
                                    <button
                                        type="button"
                                        className="inline-flex items-center gap-1 text-primary hover:underline"
                                        onClick={() => navigate(paths.operations.viewVendorWoPage(Number(data.vendorWorkOrderId), Number(data.projectId)))}
                                    >
                                        {data.woNumber || `VWO #${data.vendorWorkOrderId}`}
                                        <ExternalLink className="h-3.5 w-3.5" />
                                    </button>
                                ) : (
                                    "—"
                                )
                            }
                        />
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Invoice Items</CardTitle>
                </CardHeader>
                <CardContent>
                    {items.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No line items were recorded against this invoice.</p>
                    ) : (
                        <div className="overflow-x-auto rounded-md border">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/50 text-left">
                                    <tr>
                                        <th className="px-3 py-2 font-medium">Description</th>
                                        <th className="px-3 py-2 font-medium">HSN/SAC</th>
                                        <th className="px-3 py-2 text-right font-medium">Qty</th>
                                        <th className="px-3 py-2 text-right font-medium">Rate</th>
                                        <th className="px-3 py-2 text-right font-medium">GST %</th>
                                        <th className="px-3 py-2 text-right font-medium">Line Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.map((item) => {
                                        const qty = Number(item.qtyReceived ?? 0);
                                        const rate = Number(item.rate ?? 0);
                                        const gstRate = Number(item.gstRate ?? 0);
                                        const lineTotal = qty * rate * (1 + gstRate / 100);
                                        return (
                                            <tr key={item.id} className="border-t">
                                                <td className="px-3 py-2">{item.description || "—"}</td>
                                                <td className="px-3 py-2">{item.hsnSac || "—"}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{qty}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{formatINR(rate)}</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{gstRate}%</td>
                                                <td className="px-3 py-2 text-right tabular-nums">{formatINR(lineTotal)}</td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle className="text-base">Accounts Approval</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    {status !== "pending" && (
                        <div className="grid gap-4 sm:grid-cols-2">
                            <DetailRow
                                label={status === "approved" ? "Approved By" : "Rejected By"}
                                value={data.approvedByName || (data.approvedBy ? `User #${data.approvedBy}` : "—")}
                            />
                            <DetailRow
                                label={status === "approved" ? "Approved At" : "Rejected At"}
                                value={data.approvedAt ? formatDateTime(data.approvedAt) : "—"}
                            />
                            {data.approvalRemark && (
                                <div className="sm:col-span-2">
                                    <DetailRow label="Remark" value={data.approvalRemark} />
                                </div>
                            )}
                        </div>
                    )}

                    {status === "pending" && (
                        <div className="flex items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                            <Badge variant="secondary">Pending</Badge>
                            <span>
                                This invoice is read-only until Accounts approves it. GST reconciliation and inventory posting
                                happen on approval.
                            </span>
                        </div>
                    )}

                    {canAct && (
                        <div className="space-y-3 rounded-lg border p-4">
                            <LabeledRemark value={remark} onChange={setRemark} />
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    disabled={approvalMutation.isPending}
                                    onClick={() => void submitApproval(true)}
                                >
                                    <CheckCircle2 className="mr-2 h-4 w-4" />
                                    Approve
                                </Button>
                                <Button
                                    type="button"
                                    variant="destructive"
                                    disabled={approvalMutation.isPending}
                                    onClick={() => void submitApproval(false)}
                                >
                                    <XCircle className="mr-2 h-4 w-4" />
                                    Reject
                                </Button>
                            </div>
                        </div>
                    )}

                    {status === "pending" && isAccountsSection && !canApproveInvoices && (
                        <p className="text-sm text-muted-foreground">
                            You do not have permission to approve purchase invoices.
                        </p>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}

function LabeledRemark({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return (
        <div className="space-y-2">
            <p className="text-sm font-medium">Approval Remark</p>
            <Textarea
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder="Optional on approval, required on rejection"
                rows={3}
            />
        </div>
    );
}
