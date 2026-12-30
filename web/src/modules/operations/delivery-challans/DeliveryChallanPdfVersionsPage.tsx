import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Download, FileText, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deliveryChallanApi } from "@/services/api/delivery-challan.api";
import {
    useDeleteDeliveryChallanPdfVersion,
    useRetryDeliveryChallanPdf,
    useDeliveryChallan,
    useDeliveryChallanPdfVersions,
} from "@/hooks/api/useDeliveryChallans";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { paths } from "@/app/routes/paths";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface VersionEntry {
    label: string;
    path: string;
    hash: string;
}

const parseDateFromLabel = (label: string): Date => {
    if (label === "v-original") return new Date(0);
    const match = label.match(/^v-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:-(\d{3}))?(?:-[0-9a-f-]+)?$/i);
    if (match) {
        const [, y, m, d, h, min, s, ms] = match;
        return new Date(Number(y), Number(m) - 1, Number(d), Number(h), Number(min), Number(s), Number(ms ?? 0));
    }
    return new Date(0);
};

const formatVersionDate = (label: string): string => {
    const d = parseDateFromLabel(label);
    if (d.getTime() === 0) return "Original";
    return d.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
};

const DeliveryChallanPdfVersionsPage: React.FC = () => {
    const { dcId } = useParams<{ dcId: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [previewLabel, setPreviewLabel] = useState<string | null>(null);

    const invoiceId = Number(dcId);
    const canRetryPdf = user?.id === 13;

    const { data: si } = useDeliveryChallan(invoiceId || null);
    const { data: versionsData } = useDeliveryChallanPdfVersions(invoiceId || null);
    const deletePdfVersionMutation = useDeleteDeliveryChallanPdfVersion();
    const retryPdfMutation = useRetryDeliveryChallanPdf();

    const sortedEntries = useMemo<VersionEntry[]>(() => {
        if (!versionsData) return [];
        return Object.entries(versionsData)
            .map(([label, v]) => ({ label, ...v }))
            .sort((a, b) => b.label.localeCompare(a.label));
    }, [versionsData]);

    const versionPdfUrl = useCallback(
        (label: string) => deliveryChallanApi.getDeliveryChallanPdfUrl(invoiceId, label),
        [invoiceId],
    );

    const handleSelectVersion = useCallback(
        (label: string) => {
            setPreviewUrl(versionPdfUrl(label));
            setPreviewLabel(label);
        },
        [versionPdfUrl],
    );

    useEffect(() => {
        if (!previewLabel && sortedEntries.length > 0) {
            handleSelectVersion(sortedEntries[0].label);
        }
    }, [sortedEntries, previewLabel, handleSelectVersion]);

    const handleDelete = useCallback(
        async (label: string) => {
            const isLatest = sortedEntries[0]?.label === label;
            if (isLatest) {
                toast.error("The latest PDF version cannot be deleted.");
                return;
            }
            if (!window.confirm(`Delete PDF version ${label}?`)) return;
            try {
                await deletePdfVersionMutation.mutateAsync({ id: invoiceId, version: label });
                toast.success("PDF version deleted");
                if (previewLabel === label) {
                    setPreviewUrl(null);
                    setPreviewLabel(null);
                }
            } catch (err) {
                toast.error(err instanceof Error ? err.message : "Failed to delete PDF version");
            }
        },
        [deletePdfVersionMutation, invoiceId, previewLabel, sortedEntries],
    );

    const handleRetryPdf = async () => {
        try {
            const result = await retryPdfMutation.mutateAsync(invoiceId);
            toast.success(
                result.status === "generated"
                    ? "Delivery challan PDF generated."
                    : "The latest delivery challan PDF is already current.",
            );
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to generate delivery challan PDF");
        }
    };

    const invoiceNumber = si?.invoiceNumber ?? `DC #${dcId}`;

    const handleBack = () => {
        if (location.key === "default") {
            navigate(paths.operations.deliveryChallans);
            return;
        }
        navigate(-1);
    };

    return (
        <Card>
            <CardHeader className="flex items-center justify-between">
                <div>
                    <CardTitle>PDF Versions — {invoiceNumber}</CardTitle>
                    <CardDescription className="text-sm text-muted-foreground">
                        Select a version to preview, or download directly.
                    </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                    {canRetryPdf && (
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleRetryPdf}
                            disabled={retryPdfMutation.isPending}
                        >
                            <RefreshCw className={`mr-1 h-4 w-4 ${retryPdfMutation.isPending ? "animate-spin" : ""}`} />
                            {retryPdfMutation.isPending ? "Generating..." : "Generate / Retry PDF"}
                        </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={handleBack}>
                        <ArrowLeft className="mr-1 h-4 w-4" />
                        Back
                    </Button>
                </div>
            </CardHeader>

            <CardContent className="grid h-[calc(100vh-220px)] grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
                <div className="overflow-hidden rounded-2xl border border-border bg-background shadow-sm">
                    <div className="border-b border-border px-5 py-4">
                        <h3 className="text-sm font-semibold text-foreground">Versions</h3>
                        <p className="text-xs text-muted-foreground">
                            {sortedEntries.length} version{sortedEntries.length !== 1 ? "s" : ""}
                        </p>
                    </div>
                    <div className="space-y-2 overflow-y-auto p-4">
                        {sortedEntries.map((entry, i) => {
                            const active = previewLabel === entry.label;
                            const isLatest = i === 0;

                            return (
                                <button
                                    key={entry.label}
                                    type="button"
                                    onClick={() => handleSelectVersion(entry.label)}
                                    className={`w-full rounded-xl border p-3 text-left transition-all ${
                                        active
                                            ? "border-primary bg-primary/5 shadow-sm"
                                            : "border-border bg-background hover:border-primary/40 hover:bg-accent/40"
                                    }`}
                                >
                                    <div className="mb-2 flex items-center justify-between gap-2">
                                        <span className="text-sm font-medium text-foreground">
                                            {entry.label}
                                        </span>
                                        <div className="flex items-center gap-1">
                                            {isLatest && (
                                                <span className="inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-900 dark:text-blue-300">
                                                    Latest
                                                </span>
                                            )}
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    window.open(versionPdfUrl(entry.label), "_blank");
                                                }}
                                                className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                                                aria-label={`Download PDF version ${entry.label}`}
                                            >
                                                <Download className="h-3.5 w-3.5" />
                                            </button>
                                            {!isLatest && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        handleDelete(entry.label);
                                                    }}
                                                    className="rounded-md p-1 text-destructive/60 hover:bg-accent hover:text-destructive"
                                                    aria-label={`Delete PDF version ${entry.label}`}
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {formatVersionDate(entry.label)}
                                    </p>
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-sm">
                    {previewUrl ? (
                        <>
                            <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                                <div className="min-w-0">
                                    <span className="text-sm font-medium text-foreground">
                                        {previewLabel}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Button asChild variant="outline" size="sm">
                                        <a href={previewUrl} target="_blank" rel="noreferrer">
                                            Open
                                        </a>
                                    </Button>
                                    <Button asChild size="sm">
                                        <a href={previewUrl} download>
                                            <Download className="mr-1 h-3.5 w-3.5" />
                                            Download
                                        </a>
                                    </Button>
                                </div>
                            </div>
                            <div className="flex-1 p-4">
                                <iframe
                                    src={`${previewUrl}#toolbar=0&navpanes=0&scrollbar=1`}
                                    title="PDF Preview"
                                    className="h-full w-full rounded-xl border border-border bg-white"
                                />
                            </div>
                        </>
                    ) : (
                        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                            <FileText className="mb-3 h-10 w-10 text-muted-foreground/40" />
                            <h4 className="text-sm font-medium text-foreground">
                                {sortedEntries.length === 0 ? "No PDF versions available" : "Select a version to preview"}
                            </h4>
                            <p className="mt-1 max-w-md text-sm text-muted-foreground">
                                Click a version from the sidebar to preview the PDF here.
                            </p>
                        </div>
                    )}
                </div>
            </CardContent>
        </Card>
    );
};

export default DeliveryChallanPdfVersionsPage;
