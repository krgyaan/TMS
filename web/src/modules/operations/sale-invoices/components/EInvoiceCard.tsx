import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCancelEInvoice, useEInvoiceStatus, useGenerateEInvoice } from "@/hooks/api/useSandbox";
import type { EInvoiceState } from "@/services/api/sandbox.service";
import { sandboxService } from "@/services/api/sandbox.service";
import { Download, Loader2, ReceiptText, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

interface EInvoiceCardProps {
    saleInvoiceId: number;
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

export default function EInvoiceCard({ saleInvoiceId, invoiceStatus, canManage }: EInvoiceCardProps) {
    const { data, isLoading, error } = useEInvoiceStatus(saleInvoiceId);
    const generateMutation = useGenerateEInvoice(saleInvoiceId);
    const cancelMutation = useCancelEInvoice(saleInvoiceId);
    const [downloading, setDownloading] = useState(false);

    const status = data?.status ?? "not_generated";
    const meta = STATUS_META[status];
    const isFinalized = invoiceStatus === "draft" || invoiceStatus === "e_invoiced";

    const handleGenerate = async () => {
        try {
            const result = await generateMutation.mutateAsync();
            toast.success(result.dryRun ? "Dry run built; no Sandbox call was made" : "e-Invoice generated");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to generate e-invoice");
        }
    };

    const handleCancel = async () => {
        if (!window.confirm("Cancel this e-invoice? This is only allowed within 24 hours of generation.")) return;

        try {
            await cancelMutation.mutateAsync({ reasonCode: "4", remark: "Cancelled from TMS" });
            toast.success("e-Invoice cancelled");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to cancel e-invoice");
        }
    };

    const handleDownload = async () => {
        setDownloading(true);
        try {
            const result = await sandboxService.getEInvoicePdf(saleInvoiceId);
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
                                <dd className="truncate font-mono text-xs" title={data?.irn ?? undefined}>
                                    {data?.irn ?? "—"}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Ack no.</dt>
                                <dd>{data?.ackNo ?? "—"}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Ack date</dt>
                                <dd>{data?.ackDate ?? "—"}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Generated</dt>
                                <dd>{data?.generatedAt ? new Date(data.generatedAt).toLocaleString() : "—"}</dd>
                            </div>
                        </dl>

                        {data?.errorMessage ? (
                            <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700">
                                {data.errorCode ? `${data.errorCode}: ` : ""}
                                {data.errorMessage}
                            </p>
                        ) : null}
                    </>
                )}

                {!isFinalized ? (
                    <p className="text-sm text-muted-foreground">The sale invoice must be approved by Accounts before generating its e-invoice.</p>
                ) : null}

                {canManage ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                            size="sm"
                            onClick={handleGenerate}
                            disabled={!isFinalized || generateMutation.isPending || status === "generated" || status === "cancelled"}
                        >
                            {generateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            {status === "failed" ? "Retry e-invoice" : "Generate e-invoice"}
                        </Button>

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
                            onClick={handleCancel}
                            disabled={cancelMutation.isPending || status !== "generated"}
                        >
                            {cancelMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}
                            Cancel e-invoice
                        </Button>
                    </div>
                ) : (
                    <p className="text-xs text-muted-foreground">You do not have permission to manage the e-invoice.</p>
                )}
            </CardContent>
        </Card>
    );
}
