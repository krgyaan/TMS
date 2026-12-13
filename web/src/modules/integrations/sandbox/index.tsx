import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSandboxStatus, useEInvoiceStatus } from "@/hooks/api/useSandbox";
import { sandboxService, type EInvoiceStatus } from "@/services/api/sandbox.service";
import { SandboxStatusCard } from "@/modules/system-health/components/SandboxStatusCard";

const statusVariant = (status: EInvoiceStatus["status"]) => {
    switch (status) {
        case "generated":
            return "default" as const;
        case "cancelled":
        case "failed":
            return "destructive" as const;
        case "pending":
            return "secondary" as const;
        default:
            return "outline" as const;
    }
};

const SandboxIntegration = () => {
    const sandboxStatus = useSandboxStatus();
    const [saleInvoiceId, setSaleInvoiceId] = useState<number>(Number.NaN);
    const [loadedId, setLoadedId] = useState<number | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [pdfUrl, setPdfUrl] = useState<string | null>(null);

    const einvoice = useEInvoiceStatus(loadedId);

    const requireLoadedId = (): number => {
        if (loadedId == null) {
            throw new Error("Load a sale invoice first");
        }

        return loadedId;
    };

    const run = async (label: string, action: () => Promise<void>) => {
        setBusy(label);
        setActionError(null);

        try {
            await action();
            await einvoice.refetch();
        } catch (error) {
            setActionError(error instanceof Error ? error.message : "Unexpected error");
        } finally {
            setBusy(null);
        }
    };

    const load = () => {
        if (!Number.isInteger(saleInvoiceId) || saleInvoiceId <= 0) {
            setActionError("Enter a valid sale invoice id");
            return;
        }

        setPdfUrl(null);
        setLoadedId(saleInvoiceId);
    };

    return (
        <div className="space-y-6 p-6">
            <SandboxStatusCard
                status={sandboxStatus.data}
                isLoading={sandboxStatus.isLoading}
                isFetching={sandboxStatus.isFetching}
                error={sandboxStatus.error}
            />

            <Card>
                <CardHeader>
                    <CardTitle>GST e-Invoice</CardTitle>
                    <CardDescription>
                        Generate, inspect, cancel or download the e-invoice for a finalized sale invoice. Generation is
                        manual and requires Sandbox e-Invoice credentials.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="space-y-2">
                            <Label htmlFor="sale-invoice-id">Sale invoice ID</Label>
                            <Input
                                id="sale-invoice-id"
                                type="number"
                                min={1}
                                value={Number.isNaN(saleInvoiceId) ? "" : String(saleInvoiceId)}
                                onChange={event => setSaleInvoiceId(Number(event.target.value))}
                                className="w-48"
                            />
                        </div>
                        <Button onClick={load} variant="secondary">
                            Load e-invoice status
                        </Button>
                    </div>

                    {actionError ? <p className="text-sm text-red-600">{actionError}</p> : null}

                    {loadedId != null && einvoice.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}

                    {loadedId != null && einvoice.error ? (
                        <p className="text-sm text-red-600">{(einvoice.error as Error).message}</p>
                    ) : null}

                    {einvoice.data ? (
                        <div className="space-y-3 rounded-lg border p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <p className="text-sm font-medium">Sale invoice #{einvoice.data.saleInvoiceId}</p>
                                    <p className="text-xs text-muted-foreground">
                                        {einvoice.data.irn ? `IRN: ${einvoice.data.irn}` : "No IRN yet"}
                                    </p>
                                </div>
                                <Badge variant={statusVariant(einvoice.data.status)}>{einvoice.data.status.replace("_", " ")}</Badge>
                            </div>

                            <dl className="grid gap-2 text-sm sm:grid-cols-2">
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Ack no.</dt>
                                    <dd>{einvoice.data.ackNo ?? "—"}</dd>
                                </div>
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Ack date</dt>
                                    <dd>{einvoice.data.ackDate ?? "—"}</dd>
                                </div>
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Generated</dt>
                                    <dd>{einvoice.data.generatedAt ? new Date(einvoice.data.generatedAt).toLocaleString() : "—"}</dd>
                                </div>
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Cancelled</dt>
                                    <dd>{einvoice.data.cancelledAt ? new Date(einvoice.data.cancelledAt).toLocaleString() : "—"}</dd>
                                </div>
                            </dl>

                            {einvoice.data.errorMessage ? (
                                <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700">
                                    {einvoice.data.errorCode ? `${einvoice.data.errorCode}: ` : ""}
                                    {einvoice.data.errorMessage}
                                </p>
                            ) : null}

                            <div className="flex flex-wrap gap-2">
                                <Button
                                    onClick={() =>
                                        run("generate", async () => {
                                            await sandboxService.generateEInvoice(requireLoadedId());
                                        })
                                    }
                                    disabled={busy != null || einvoice.data.status === "generated" || einvoice.data.status === "cancelled"}
                                >
                                    {busy === "generate" ? "Generating…" : "Generate e-invoice"}
                                </Button>

                                <Button
                                    variant="outline"
                                    onClick={() =>
                                        run("pdf", async () => {
                                            const result = await sandboxService.getEInvoicePdf(requireLoadedId());
                                            setPdfUrl(result.url);
                                        })
                                    }
                                    disabled={busy != null || einvoice.data.status !== "generated"}
                                >
                                    {busy === "pdf" ? "Preparing…" : "Download PDF"}
                                </Button>

                                <Button
                                    variant="destructive"
                                    onClick={() =>
                                        run("cancel", async () => {
                                            await sandboxService.cancelEInvoice(requireLoadedId(), "4", "Cancelled from TMS");
                                        })
                                    }
                                    disabled={busy != null || einvoice.data.status !== "generated"}
                                >
                                    {busy === "cancel" ? "Cancelling…" : "Cancel e-invoice"}
                                </Button>
                            </div>

                            {pdfUrl ? (
                                <a href={pdfUrl} target="_blank" rel="noreferrer" className="text-sm font-medium text-primary underline">
                                    Open generated e-invoice PDF
                                </a>
                            ) : null}
                        </div>
                    ) : null}
                </CardContent>
            </Card>
        </div>
    );
};

export default SandboxIntegration;
