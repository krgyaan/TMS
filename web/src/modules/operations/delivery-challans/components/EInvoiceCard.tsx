import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useCancelEInvoice, useEInvoiceStatus, useGenerateEInvoice } from "@/hooks/api/useSandbox";
import { useDeliveryChallan } from "@/hooks/api/useDeliveryChallans";
import { formatINR } from "@/hooks/useINRFormatter";
import type { EInvoiceState } from "@/services/api/sandbox.service";
import { sandboxService } from "@/services/api/sandbox.service";
import { deliveryChallanApi } from "@/services/api/delivery-challan.api";
import { Input } from "@/components/ui/input";
import { Download, Loader2, ReceiptText, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

interface EInvoiceCardProps {
    deliveryChallanId: number;
    invoiceStatus: string;
    canManage: boolean;
}

const STATUS_META: Record<EInvoiceState, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
    not_generated: { label: "Not generated", variant: "outline" },
    pending: { label: "Pending", variant: "secondary" },
    generated: { label: "Generated", variant: "default" },
    cancelled: { label: "Cancelled", variant: "destructive" },
    failed: { label: "Failed", variant: "destructive" },
};

export default function EInvoiceCard({ deliveryChallanId, invoiceStatus, canManage }: EInvoiceCardProps) {
    const { data, isLoading, error } = useEInvoiceStatus(deliveryChallanId);
    const { data: invoice } = useDeliveryChallan(deliveryChallanId);
    const generateMutation = useGenerateEInvoice(deliveryChallanId);
    const cancelMutation = useCancelEInvoice(deliveryChallanId);
    const [downloading, setDownloading] = useState(false);
    const [reviewOpen, setReviewOpen] = useState(false);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [cancelProcessing, setCancelProcessing] = useState(false);
    const [cancelError, setCancelError] = useState<string | null>(null);
    const [cancelResult, setCancelResult] = useState<{ pdfUrl: string | null; pdfError: string | null } | null>(null);
    const [invoiceNumberInput, setInvoiceNumberInput] = useState("");
    const [invoiceDateInput, setInvoiceDateInput] = useState("");

    const status = data?.status ?? "not_generated";
    const meta = STATUS_META[status];
    const canGenerateInvoice = invoiceStatus === "draft" || invoiceStatus === "e_invoiced" || invoiceStatus === "cancelled";
    const isCancelled = status === "cancelled";
    const invoiceNumber = (invoice as { invoiceNumber?: string | null } | undefined)?.invoiceNumber || "";

    const getCurrentFinancialYear = () => {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const startYear = month >= 4 ? year : year - 1;
        return `${String(startYear % 100).padStart(2, "0")}-${String((startYear + 1) % 100).padStart(2, "0")}`;
    };

    const getTodayInput = () => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    };

    const openReviewDialog = () => {
        setInvoiceDateInput(getTodayInput());
        const isPending =
            !invoiceNumber ||
            /^SI\/PENDING\/\d{2}-\d{2}\/\d{4,}$/.test(invoiceNumber) ||
            /^VE\/T\/\d{2}-\d{2}\/xxxx$/.test(invoiceNumber);
        setInvoiceNumberInput(
            isPending ? `VE/T/${getCurrentFinancialYear()}/` : invoiceNumber,
        );
        setReviewOpen(true);
    };

    const handleGenerate = async () => {
        const wasGenerated = status === "generated";
        if (wasGenerated) {
            try {
                const result = await generateMutation.mutateAsync({});
                if (result.dryRun) {
                    toast.info("Dry run built; no Sandbox call was made");
                } else {
                    toast.success("Sale invoice PDF refreshed with IRN, Ack and QR");
                }
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to refresh delivery-challan PDF");
            }
            return;
        }

        const normalizedInvoiceNumber = invoiceNumberInput.trim();
        const normalizedInvoiceDate = invoiceDateInput.trim();

        if (!/^VE\/T\/\d{2}-\d{2}\/\d{4,}$/.test(normalizedInvoiceNumber)) {
            toast.error("Invoice number must match VE/T/YY-YY/xxxx (e.g. VE/T/26-27/0001)");
            return;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedInvoiceDate)) {
            toast.error("Invoice date is required");
            return;
        }

        try {
            const result = await generateMutation.mutateAsync({
                invoiceNumber: normalizedInvoiceNumber,
                invoiceDate: normalizedInvoiceDate,
            });
            if (result.dryRun) {
                toast.info("Dry run built; no Sandbox call was made");
            } else {
                setReviewOpen(false);
                toast.success(
                    isCancelled
                        ? "New e-Invoice generated and sale invoice PDF updated"
                        : "e-Invoice generated and sale invoice updated",
                );
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to generate e-invoice");
        }
    };

    const openCancelDialog = () => {
        setCancelError(null);
        setCancelResult(null);
        setCancelOpen(true);
    };

    const closeCancelDialog = (open: boolean) => {
        if (!open && cancelProcessing) return;
        if (!open) {
            setCancelError(null);
            setCancelResult(null);
        }
        setCancelOpen(open);
    };

    const handleConfirmCancel = async () => {
        setCancelError(null);
        setCancelResult(null);
        setCancelProcessing(true);

        try {
            const result = await cancelMutation.mutateAsync({ reasonCode: "4", remark: "Cancelled from TMS" });
            let pdfUrl: string | null = null;
            let pdfError: string | null = result.pdfGeneration?.error ?? null;

            if (!pdfError) {
                if (result.pdfGeneration?.version) {
                    pdfUrl = deliveryChallanApi.getDeliveryChallanPdfUrl(deliveryChallanId, result.pdfGeneration.version);
                } else {
                    try {
                        const versions = await deliveryChallanApi.getPdfVersions(deliveryChallanId);
                        const latest = Object.keys(versions).sort().at(-1);
                        if (latest) {
                            pdfUrl = deliveryChallanApi.getDeliveryChallanPdfUrl(deliveryChallanId, latest);
                        } else {
                            pdfError = "No delivery-challan PDF version is available.";
                        }
                    } catch (err) {
                        pdfError = err instanceof Error ? err.message : "Failed to load delivery-challan PDF versions";
                    }
                }
            }

            setCancelResult({ pdfUrl, pdfError });
            toast.success("e-Invoice cancelled and sale invoice PDF re-printed");
        } catch (err) {
            setCancelError(err instanceof Error ? err.message : "Failed to cancel e-invoice");
        } finally {
            setCancelProcessing(false);
        }
    };

    const handleOpenCancelledPdf = () => {
        if (!cancelResult?.pdfUrl) {
            toast.error(cancelResult?.pdfError ?? "Cancelled PDF is not available");
            return;
        }

        window.open(cancelResult.pdfUrl, "_blank", "noopener,noreferrer");
    };

    const handleDownload = async () => {
        setDownloading(true);
        try {
            const result = await sandboxService.getEInvoicePdf(deliveryChallanId);
            window.open(result.url, "_blank", "noopener,noreferrer");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to get the e-invoice PDF");
        } finally {
            setDownloading(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center justify-between gap-3 text-base">
                    <span className="flex items-center gap-2">
                        <ReceiptText className="h-5 w-5" />
                        GST e-Invoice
                    </span>
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
                {isLoading ? (
                    <Skeleton className="h-16 w-full rounded-lg" />
                ) : error ? (
                    <p className="text-sm text-red-600">{(error as Error).message}</p>
                ) : (
                    <>
                        <dl className="grid gap-2 text-sm sm:grid-cols-2">
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">IRN</dt>
                                <dd className="truncate font-mono text-xs whitespace-normal [overflow-wrap:anywhere]" title={data?.irn ?? undefined}>
                                    {data?.irn ?? "—"}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Ack no.</dt>
                                <dd className="whitespace-normal [overflow-wrap:anywhere]">{data?.ackNo ?? "—"}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Ack date</dt>
                                <dd className="whitespace-normal [overflow-wrap:anywhere]">{data?.ackDate ?? "—"}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Generated</dt>
                                <dd className="whitespace-normal [overflow-wrap:anywhere]">{data?.generatedAt ? new Date(data.generatedAt).toLocaleString() : "—"}</dd>
                            </div>
                            {data?.cancelledAt ? (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Cancelled</dt>
                                    <dd className="whitespace-normal [overflow-wrap:anywhere]">{new Date(data.cancelledAt).toLocaleString()}</dd>
                                </div>
                            ) : null}
                        </dl>

                        {data?.errorMessage ? (
                            <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700">
                                {data.errorCode ? `${data.errorCode}: ` : ""}
                                {data.errorMessage}
                            </p>
                        ) : null}

                        {data?.cancelledHistory?.length ? (
                            <div className="rounded-md border bg-muted/30 p-2 text-xs">
                                <p className="mb-1 font-medium text-muted-foreground">Cancelled IRN history</p>
                                <ul className="space-y-2">
                                    {data.cancelledHistory.map((item) => (
                                        <li key={item.id} className="space-y-0.5">
                                            <p className="font-mono [overflow-wrap:anywhere]">{item.irn ?? "—"}</p>
                                            <p className="text-muted-foreground">
                                                Ack {item.ackNo ?? "—"}
                                                {item.cancelledAt ? ` · Cancelled ${new Date(item.cancelledAt).toLocaleString()}` : ""}
                                            </p>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                    </>
                )}

                {!canGenerateInvoice ? (
                    <p className="text-sm text-muted-foreground">The sale invoice must be approved by Accounts before generating its e-invoice.</p>
                ) : null}

                {canManage ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                            size="sm"
                            onClick={openReviewDialog}
                            disabled={!canGenerateInvoice || generateMutation.isPending || status === "generated" || status === "pending"}
                        >
                            {generateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            {status === "failed" ? "Retry E-Invoice" : isCancelled ? "Generate New E-Invoice" : "Generate E-Invoice"}
                        </Button>

                        {status === "generated" && (
                            <Button size="sm" variant="outline" onClick={handleGenerate} disabled={generateMutation.isPending}>
                                {generateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                Reprint SI PDF with QR
                            </Button>
                        )}

                        <Button
                            size="sm"
                            variant="outline"
                            onClick={handleDownload}
                            disabled={downloading || status !== "generated"}
                        >
                            {downloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                            Download PDF
                        </Button>

                        <Button
                            size="sm"
                            variant="outline"
                            className="text-destructive hover:text-destructive"
                            onClick={openCancelDialog}
                            disabled={cancelProcessing || status !== "generated"}
                        >
                            {cancelProcessing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}
                            Cancel e-invoice
                        </Button>
                    </div>
                ) : (
                    <p className="text-xs text-muted-foreground">You do not have permission to manage the e-invoice.</p>
                )}
            </CardContent>

            <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Review Sale Invoice before generating e-Invoice</DialogTitle>
                        <DialogDescription>
                            {isCancelled
                                ? "Enter the invoice number and date for the new e-Invoice. The cancelled IRN stays stored in history."
                                : "Enter or confirm the final invoice number and invoice date. The Sandbox e-Invoice API is called only after you confirm."}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-3 text-sm">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-sm">
                                <span className="text-xs text-muted-foreground">Invoice Number</span>
                                <Input
                                    value={invoiceNumberInput}
                                    onChange={(event) => setInvoiceNumberInput(event.target.value.toUpperCase())}
                                    placeholder={`VE/T/${getCurrentFinancialYear()}/0001`}
                                    className="font-mono"
                                />
                            </label>
                            <label className="space-y-1 text-sm">
                                <span className="text-xs text-muted-foreground">Invoice Date</span>
                                <Input
                                    type="date"
                                    value={invoiceDateInput}
                                    onChange={(event) => setInvoiceDateInput(event.target.value)}
                                />
                            </label>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            Format: VE/T/YY-YY/xxxx (e.g. VE/T/26-27/0001). The number and date are used for the GST e-invoice.
                        </p>

                        <dl className="grid gap-2 sm:grid-cols-2">
                            <div>
                                <dt className="text-xs text-muted-foreground">Buyer</dt>
                                <dd className="font-medium">{(invoice as any)?.billingCustomerName || "—"}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Buyer GSTIN</dt>
                                <dd className="font-mono">{(invoice as any)?.billingGst || "—"}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Grand Total</dt>
                                <dd className="font-semibold">{formatINR(Number((invoice as any)?.grandTotal || 0))}</dd>
                            </div>
                        </dl>

                        {(invoice as any)?.items?.length > 0 && (
                            <div className="max-h-48 overflow-y-auto rounded-md border">
                                <table className="w-full text-xs">
                                    <thead className="bg-muted/50">
                                        <tr>
                                            <th className="px-2 py-1 text-left">Item</th>
                                            <th className="px-2 py-1 text-right">Qty</th>
                                            <th className="px-2 py-1 text-right">Rate</th>
                                            <th className="px-2 py-1 text-right">GST %</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {(invoice as any).items.map((item: any, index: number) => (
                                            <tr key={item.id ?? index} className="border-t">
                                                <td className="px-2 py-1">{item.itemDescription || "—"}</td>
                                                <td className="px-2 py-1 text-right">{item.quantity}</td>
                                                <td className="px-2 py-1 text-right">{formatINR(Number(item.rate || 0))}</td>
                                                <td className="px-2 py-1 text-right">{item.gstRate}%</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setReviewOpen(false)} disabled={generateMutation.isPending}>
                            Cancel
                        </Button>
                        <Button type="button" onClick={handleGenerate} disabled={generateMutation.isPending}>
                            {generateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            {isCancelled ? "Confirm & Generate New E-Invoice" : "Confirm & Generate E-Invoice"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={cancelOpen} onOpenChange={closeCancelDialog}>
                <DialogContent
                    className="sm:max-w-md text-center"
                    onInteractOutside={(event) => {
                        if (cancelProcessing) event.preventDefault();
                    }}
                    onEscapeKeyDown={(event) => {
                        if (cancelProcessing) event.preventDefault();
                    }}
                >
                    {cancelProcessing ? (
                        <>
                            <DialogHeader className="items-center text-center">
                                <DialogTitle>Cancelling e-Invoice</DialogTitle>
                            </DialogHeader>
                            <div className="flex flex-col items-center gap-3 py-4 text-sm text-muted-foreground">
                                <Loader2 className="h-8 w-8 animate-spin text-destructive" />
                                <p>Cancelling on GST Portal, updating status and re-printing the PDF with the CANCELLED watermark…</p>
                            </div>
                        </>
                    ) : cancelResult ? (
                        <>
                            <DialogHeader className="items-center text-center">
                                <DialogTitle>e-Invoice Cancelled</DialogTitle>
                                <DialogDescription>
                                    The sale invoice status is now Cancelled and the PDF has been re-printed with the CANCELLED watermark.
                                </DialogDescription>
                            </DialogHeader>
                            {cancelResult.pdfError ? (
                                <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700">
                                    PDF re-print issue: {cancelResult.pdfError}
                                </p>
                            ) : null}
                            <DialogFooter className="sm:justify-center">
                                <Button type="button" variant="outline" onClick={() => closeCancelDialog(false)}>
                                    Close
                                </Button>
                                <Button type="button" onClick={handleOpenCancelledPdf} disabled={!cancelResult.pdfUrl}>
                                    Open Cancelled PDF
                                </Button>
                            </DialogFooter>
                        </>
                    ) : cancelError ? (
                        <>
                            <DialogHeader className="items-center text-center">
                                <DialogTitle>Unable to Cancel e-Invoice</DialogTitle>
                            </DialogHeader>
                            <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700">{cancelError}</p>
                            <DialogFooter className="sm:justify-center">
                                <Button type="button" variant="outline" onClick={() => closeCancelDialog(false)}>
                                    Close
                                </Button>
                                <Button type="button" onClick={handleConfirmCancel}>
                                    Retry
                                </Button>
                            </DialogFooter>
                        </>
                    ) : (
                        <>
                            <DialogHeader className="items-center text-center">
                                <DialogTitle>Cancel GST e-Invoice?</DialogTitle>
                                <DialogDescription>
                                    This will cancel the e-invoice on the GST Portal, update the sale invoice status to Cancelled, and re-print the
                                    PDF with a CANCELLED watermark.
                                </DialogDescription>
                            </DialogHeader>
                            <p className="text-xs text-muted-foreground">GST cancellation is only allowed within 24 hours of generation.</p>
                            <DialogFooter className="sm:justify-center">
                                <Button type="button" variant="outline" onClick={() => closeCancelDialog(false)}>
                                    Keep Invoice
                                </Button>
                                <Button type="button" variant="destructive" onClick={handleConfirmCancel}>
                                    Cancel E-Invoice
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </DialogContent>
            </Dialog>
        </Card>
    );
}
