import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCircle, ReceiptText, ShieldCheck } from "lucide-react";
import type { SandboxStatus, SandboxStatusState } from "@/services/api/sandbox.service";

interface SandboxStatusCardProps {
    status?: SandboxStatus;
    isLoading?: boolean;
    isFetching?: boolean;
    error?: Error | null;
}

const STATUS_META: Record<
    SandboxStatusState,
    { label: string; dot: string; text: string; badge: "default" | "secondary" | "destructive" | "outline" }
> = {
    ok: { label: "Connected", dot: "bg-emerald-500", text: "text-emerald-600", badge: "default" },
    degraded: { label: "Degraded", dot: "bg-amber-500", text: "text-amber-600", badge: "secondary" },
    down: { label: "Down", dot: "bg-red-500", text: "text-red-600", badge: "destructive" },
    disabled: { label: "Disabled", dot: "bg-muted-foreground", text: "text-muted-foreground", badge: "outline" },
};

const formatTime = (value: string | null): string => (value ? new Date(value).toLocaleString() : "—");

export function SandboxStatusCard({ status, isLoading, isFetching, error }: SandboxStatusCardProps) {
    if (isLoading) {
        return <Skeleton className="h-48 w-full rounded-xl" />;
    }

    if (error) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Sandbox</CardTitle>
                </CardHeader>
                <CardContent>
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>Could not load Sandbox status</AlertTitle>
                        <AlertDescription className="mt-1">{error.message}</AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    if (!status) return null;

    const meta = STATUS_META[status.status];
    const connection = status.connection;

    return (
        <Card>
            <CardHeader className="gap-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg border bg-background">
                            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                        </div>
                        <div>
                            <CardTitle className="flex items-center gap-2 text-base">
                                Sandbox (e-Invoice)
                                <span className={`inline-flex h-2.5 w-2.5 rounded-full ${meta.dot}`} />
                                <span className={`text-sm font-medium ${meta.text}`}>{meta.label}</span>
                            </CardTitle>
                            <p className="mt-1 text-sm text-muted-foreground">{status.message}</p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{connection.environment}</Badge>
                        {status.stale && <Badge variant="secondary">last known</Badge>}
                        {isFetching && <Badge variant="outline">refreshing</Badge>}
                        <Badge variant={meta.badge}>{meta.label}</Badge>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm md:grid-cols-2">
                <div className="rounded-lg border p-3">
                    <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <ReceiptText className="h-3.5 w-3.5" /> Connection
                    </div>
                    <dl className="space-y-1.5">
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Enabled</dt>
                            <dd className="font-medium">{connection.enabled ? "Yes" : "No"}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Sandbox auth</dt>
                            <dd className={connection.sandboxAuthOk ? "font-medium text-emerald-600" : "font-medium text-red-600"}>
                                {connection.sandboxAuthOk ? "Accepted" : "Rejected"}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">IRP session</dt>
                            <dd className={connection.irpAuthOk === null ? "text-muted-foreground" : connection.irpAuthOk ? "font-medium text-emerald-600" : "font-medium text-red-600"}>
                                {connection.irpAuthOk === null ? "Not configured" : connection.irpAuthOk ? "Active" : "Rejected"}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">E-Way Bill session</dt>
                            <dd className={connection.ewaybillAuthOk == null ? "text-muted-foreground" : connection.ewaybillAuthOk ? "font-medium text-emerald-600" : "font-medium text-red-600"}>
                                {connection.ewaybillAuthOk == null ? "Not configured" : connection.ewaybillAuthOk ? "Active" : "Rejected"}
                            </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Latency</dt>
                            <dd>{connection.latencyMs != null ? `${connection.latencyMs} ms` : "—"}</dd>
                        </div>
                    </dl>
                </div>
                <div className="rounded-lg border p-3">
                    <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <ReceiptText className="h-3.5 w-3.5" /> Tokens
                    </div>
                    <dl className="space-y-1.5">
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Sandbox expiry</dt>
                            <dd>{formatTime(connection.tokenExpiresAt)}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">IRP expiry</dt>
                            <dd>{formatTime(connection.irpTokenExpiresAt)}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">E-Way Bill expiry</dt>
                            <dd>{formatTime(connection.ewaybillTokenExpiresAt ?? null)}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Last OK</dt>
                            <dd>{formatTime(status.lastSuccessAt)}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Last failure</dt>
                            <dd>{status.lastFailure ? `${status.lastFailure.code} · ${formatTime(status.lastFailure.at)}` : "None"}</dd>
                        </div>
                    </dl>
                </div>
            </CardContent>
        </Card>
    );
}

export default SandboxStatusCard;
