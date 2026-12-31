import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
    useCancelEwayBill,
    useEwayBillStatus,
    useGenerateEwayBill,
} from "@/hooks/api/useSandbox";
import { formatINR } from "@/hooks/useINRFormatter";
import type {
    EwayBillGenerateInput,
    EwayBillSourceType,
    EwayBillState,
} from "@/services/api/sandbox.service";
import { Loader2, Truck, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

interface EwayBillCardProps {
    sourceType: EwayBillSourceType;
    sourceId: number;
    sourceStatus: string;
    canManage: boolean;
}

const STATUS_META: Record<EwayBillState, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
    not_generated: { label: "Not generated", variant: "outline" },
    pending: { label: "Pending", variant: "secondary" },
    generated: { label: "Generated", variant: "default" },
    cancelled: { label: "Cancelled", variant: "destructive" },
    failed: { label: "Failed", variant: "destructive" },
};

const TRANSPORT_MODE_LABELS: Record<string, string> = {
    "1": "Road",
    "2": "Rail",
    "3": "Air",
    "4": "Ship",
};

const CANCEL_REASONS = [
    { value: "1", label: "Duplicate" },
    { value: "2", label: "Order cancelled" },
    { value: "3", label: "Data entry mistake" },
    { value: "4", label: "Others" },
] as const;

const isEligibleForEwayBill = (sourceType: EwayBillSourceType, status: string) => {
    if (sourceType === "sale_invoice") {
        return status === "approved" || status === "e_invoiced";
    }

    return status === "draft" || status === "created";
};

export default function EwayBillCard({ sourceType, sourceId, sourceStatus, canManage }: EwayBillCardProps) {
    const { data, isLoading, error } = useEwayBillStatus(sourceType, sourceId);
    const generateMutation = useGenerateEwayBill(sourceType, sourceId);
    const cancelMutation = useCancelEwayBill(sourceType, sourceId);

    const [generateOpen, setGenerateOpen] = useState(false);
    const [cancelOpen, setCancelOpen] = useState(false);
    const [transportMode, setTransportMode] = useState<"1" | "2" | "3" | "4">("1");
    const [vehicleNumber, setVehicleNumber] = useState("");
    const [vehicleType, setVehicleType] = useState<"R" | "O">("R");
    const [distanceKm, setDistanceKm] = useState("");
    const [transporterGstin, setTransporterGstin] = useState("");
    const [transporterName, setTransporterName] = useState("");
    const [lrNumber, setLrNumber] = useState("");
    const [lrDate, setLrDate] = useState("");
    const [overrideThreshold, setOverrideThreshold] = useState(false);
    const [cancelReason, setCancelReason] = useState<"1" | "2" | "3" | "4">("4");
    const [cancelRemark, setCancelRemark] = useState("");

    const status = data?.status ?? "not_generated";
    const meta = STATUS_META[status];
    const eligible = isEligibleForEwayBill(sourceType, sourceStatus);
    const consignmentValue = Number(data?.consignmentValue ?? 0);
    const threshold = Number(data?.threshold ?? 50000);
    const belowThreshold = consignmentValue <= threshold;

    useEffect(() => {
        if (!generateOpen || !data) return;
        setTransportMode((data.transportMode as "1" | "2" | "3" | "4") || "1");
        setVehicleNumber(data.vehicleNumber || "");
        setDistanceKm(data.distanceKm != null ? String(data.distanceKm) : "");
        setTransporterName(data.transporterName || "");
    }, [generateOpen, data]);

    const openGenerate = () => {
        setOverrideThreshold(false);
        setGenerateOpen(true);
    };

    const handleGenerate = async () => {
        const payload: EwayBillGenerateInput = { transportMode };

        payload.vehicleType = vehicleType;
        if (vehicleNumber.trim()) payload.vehicleNumber = vehicleNumber.trim();
        if (distanceKm.trim()) {
            const parsed = Number(distanceKm);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                toast.error("Transport distance must be greater than 0");
                return;
            }
            payload.distanceKm = Math.round(parsed);
        }
        if (transporterGstin.trim()) payload.transporterGstin = transporterGstin.trim();
        if (transporterName.trim()) payload.transporterName = transporterName.trim();
        if (lrNumber.trim()) payload.lrNumber = lrNumber.trim();
        if (lrDate.trim()) payload.lrDate = lrDate.trim();
        if (overrideThreshold) payload.overrideThreshold = true;

        if (transportMode === "1" && !payload.vehicleNumber) {
            toast.error("Vehicle number is required for road transport");
            return;
        }
        if (transportMode === "1" && !payload.distanceKm) {
            toast.error("Transport distance is required for road transport");
            return;
        }

        try {
            const result = await generateMutation.mutateAsync(payload);
            if (result.dryRun) {
                toast.info("Dry run built; no Sandbox call was made");
            } else {
                setGenerateOpen(false);
                toast.success("e-Way Bill generated");
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to generate e-Way Bill");
        }
    };

    const handleCancel = async () => {
        try {
            const result = await cancelMutation.mutateAsync({ reasonCode: cancelReason, remark: cancelRemark.trim() });
            setCancelOpen(false);
            if (result.pdfGeneration?.error) {
                toast.warning(`e-Way Bill cancelled, but PDF re-print failed: ${result.pdfGeneration.error}`);
            } else {
                toast.success("e-Way Bill cancelled");
            }
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to cancel e-Way Bill");
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center justify-between gap-3 text-base">
                    <span className="flex items-center gap-2">
                        <Truck className="h-5 w-5" />
                        GST e-Way Bill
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
                                <dt className="text-muted-foreground">EWB No.</dt>
                                <dd className="font-mono text-xs [overflow-wrap:anywhere]">{data?.ewayBillNo ?? "—"}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">EWB date</dt>
                                <dd>{data?.ewayBillDate ? new Date(data.ewayBillDate).toLocaleString() : "—"}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Valid until</dt>
                                <dd>{data?.validUntil ? new Date(data.validUntil).toLocaleString() : "—"}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Consignment value</dt>
                                <dd>{formatINR(consignmentValue)}</dd>
                            </div>
                            {data?.vehicleNumber ? (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Vehicle</dt>
                                    <dd className="font-mono text-xs">{data.vehicleNumber}</dd>
                                </div>
                            ) : null}
                            {data?.transportMode ? (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Transport</dt>
                                    <dd>
                                        {TRANSPORT_MODE_LABELS[data.transportMode] ?? data.transportMode}
                                        {data.distanceKm ? ` · ${data.distanceKm} km` : ""}
                                    </dd>
                                </div>
                            ) : null}
                            {data?.transporterName ? (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Transporter</dt>
                                    <dd>{data.transporterName}</dd>
                                </div>
                            ) : null}
                            {data?.generatedAt ? (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Generated</dt>
                                    <dd>{new Date(data.generatedAt).toLocaleString()}</dd>
                                </div>
                            ) : null}
                            {data?.cancelledAt ? (
                                <div className="flex justify-between gap-3">
                                    <dt className="text-muted-foreground">Cancelled</dt>
                                    <dd>{new Date(data.cancelledAt).toLocaleString()}</dd>
                                </div>
                            ) : null}
                        </dl>

                        {belowThreshold && status !== "generated" ? (
                            <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
                                Consignment value {formatINR(consignmentValue)} is at or below the configured threshold of{" "}
                                {formatINR(threshold)}. You can still generate the e-Way Bill after confirming.
                            </p>
                        ) : null}

                        {data?.errorMessage ? (
                            <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-700">
                                {data.errorCode ? `${data.errorCode}: ` : ""}
                                {data.errorMessage}
                            </p>
                        ) : null}

                        {data?.cancelledHistory?.length ? (
                            <div className="rounded-md border bg-muted/30 p-2 text-xs">
                                <p className="mb-1 font-medium text-muted-foreground">Cancelled e-Way Bill history</p>
                                <ul className="space-y-2">
                                    {data.cancelledHistory.map((item) => (
                                        <li key={item.id} className="space-y-0.5">
                                            <p className="font-mono [overflow-wrap:anywhere]">{item.ewayBillNo ?? "—"}</p>
                                            <p className="text-muted-foreground">
                                                {item.cancelledAt ? `Cancelled ${new Date(item.cancelledAt).toLocaleString()}` : ""}
                                            </p>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : null}
                    </>
                )}

                {!eligible ? (
                    <p className="text-sm text-muted-foreground">
                        {sourceType === "sale_invoice"
                            ? "The sale invoice must be approved by Accounts before generating its e-Way Bill."
                            : "The delivery challan must be approved by Accounts before generating its e-Way Bill."}
                    </p>
                ) : null}

                {canManage ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                            size="sm"
                            onClick={openGenerate}
                            disabled={!eligible || generateMutation.isPending || status === "generated" || status === "pending"}
                        >
                            {generateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            {status === "failed" ? "Retry e-Way Bill" : status === "cancelled" ? "Generate New e-Way Bill" : "Generate e-Way Bill"}
                        </Button>

                        <Button
                            size="sm"
                            variant="outline"
                            className="text-destructive hover:text-destructive"
                            onClick={() => {
                                setCancelReason("4");
                                setCancelRemark("");
                                setCancelOpen(true);
                            }}
                            disabled={cancelMutation.isPending || status !== "generated"}
                        >
                            {cancelMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}
                            Cancel e-Way Bill
                        </Button>
                    </div>
                ) : (
                    <p className="text-xs text-muted-foreground">You do not have permission to manage the e-Way Bill.</p>
                )}
            </CardContent>

            <Dialog open={generateOpen} onOpenChange={setGenerateOpen}>
                <DialogContent className="sm:max-w-2xl space-y-4">
                    <DialogHeader>
                        <DialogTitle>{status === "cancelled" ? "Generate New e-Way Bill" : "Generate e-Way Bill"}</DialogTitle>
                        <DialogDescription>
                            Confirm transport (Part-B) details. The Sandbox e-Way Bill API is called only after you confirm.
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 text-sm">
                        <dl className="grid gap-2 sm:grid-cols-2">
                            <div>
                                <dt className="text-xs text-muted-foreground">Document</dt>
                                <dd className="font-medium">
                                    {data?.docType === "CHL" ? "Delivery Challan" : "Tax Invoice"} {data?.docNumber || "—"}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Document date</dt>
                                <dd>{data?.docDate || "—"}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Consignment value</dt>
                                <dd className="font-medium">{formatINR(consignmentValue)}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-muted-foreground">Threshold</dt>
                                <dd>{formatINR(threshold)}</dd>
                            </div>
                        </dl>

                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-sm">
                                <span className="text-xs text-muted-foreground">Transport mode</span>
                                <select
                                    className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                                    value={transportMode}
                                    onChange={(event) => setTransportMode(event.target.value as "1" | "2" | "3" | "4")}
                                >
                                    <option value="1">Road</option>
                                    <option value="2">Rail</option>
                                    <option value="3">Air</option>
                                    <option value="4">Ship</option>
                                </select>
                            </label>
                            {transportMode === "1" ? (
                                <label className="space-y-1 text-sm">
                                    <span className="text-xs text-muted-foreground">Vehicle type</span>
                                    <select
                                        className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                                        value={vehicleType}
                                        onChange={(event) => setVehicleType(event.target.value as "R" | "O")}
                                    >
                                        <option value="R">Regular</option>
                                        <option value="O">Over-dimensional</option>
                                    </select>
                                </label>
                            ) : null}
                            {transportMode === "1" ? (
                                <>
                                    <label className="space-y-1 text-sm">
                                        <span className="text-xs text-muted-foreground">Vehicle number *</span>
                                        <Input
                                            value={vehicleNumber}
                                            onChange={(event) => setVehicleNumber(event.target.value.toUpperCase())}
                                            placeholder="KA01AB1234"
                                            className="font-mono"
                                        />
                                    </label>
                                    <label className="space-y-1 text-sm">
                                        <span className="text-xs text-muted-foreground">Distance (km) *</span>
                                        <Input
                                            type="number"
                                            min={1}
                                            value={distanceKm}
                                            onChange={(event) => setDistanceKm(event.target.value)}
                                            placeholder="e.g. 120"
                                        />
                                    </label>
                                </>
                            ) : null}
                            <label className="space-y-1 text-sm">
                                <span className="text-xs text-muted-foreground">Transporter GSTIN</span>
                                <Input
                                    value={transporterGstin}
                                    onChange={(event) => setTransporterGstin(event.target.value.toUpperCase())}
                                    placeholder="15-character GSTIN"
                                    className="font-mono"
                                />
                            </label>
                            <label className="space-y-1 text-sm">
                                <span className="text-xs text-muted-foreground">Transporter name</span>
                                <Input
                                    value={transporterName}
                                    onChange={(event) => setTransporterName(event.target.value)}
                                    placeholder="Transporter name"
                                />
                            </label>
                            <label className="space-y-1 text-sm">
                                <span className="text-xs text-muted-foreground">LR / transport doc no.</span>
                                <Input
                                    value={lrNumber}
                                    onChange={(event) => setLrNumber(event.target.value)}
                                    placeholder="LR number"
                                />
                            </label>
                            <label className="space-y-1 text-sm">
                                <span className="text-xs text-muted-foreground">LR date</span>
                                <Input type="date" value={lrDate} onChange={(event) => setLrDate(event.target.value)} />
                            </label>
                        </div>

                        {belowThreshold ? (
                            <label className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                                <Checkbox
                                    checked={overrideThreshold}
                                    onCheckedChange={(checked) => setOverrideThreshold(checked === true)}
                                />
                                <span>
                                    I understand the consignment value is at or below {formatINR(threshold)} and confirm generating
                                    the e-Way Bill anyway.
                                </span>
                            </label>
                        ) : null}
                    </div>

                    <DialogFooter className="pt-2">
                        <Button type="button" variant="outline" onClick={() => setGenerateOpen(false)} disabled={generateMutation.isPending}>
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            onClick={handleGenerate}
                            disabled={generateMutation.isPending || (belowThreshold && !overrideThreshold)}
                        >
                            {generateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            Confirm &amp; Generate e-Way Bill
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Cancel e-Way Bill?</DialogTitle>
                        <DialogDescription>
                            This cancels e-Way Bill {data?.ewayBillNo ?? ""} on the GST E-Way Bill portal, clears it from the
                            document and re-prints the PDF. Cancellation is only allowed within 24 hours of generation.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3 text-sm">
                        <label className="space-y-1 text-sm block">
                            <span className="text-xs text-muted-foreground">Reason</span>
                            <select
                                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                                value={cancelReason}
                                onChange={(event) => setCancelReason(event.target.value as "1" | "2" | "3" | "4")}
                            >
                                {CANCEL_REASONS.map((reason) => (
                                    <option key={reason.value} value={reason.value}>
                                        {reason.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="space-y-1 text-sm block">
                            <span className="text-xs text-muted-foreground">Remark</span>
                            <Input
                                value={cancelRemark}
                                onChange={(event) => setCancelRemark(event.target.value)}
                                maxLength={100}
                                placeholder="Optional remark"
                            />
                        </label>
                    </div>
                    <DialogFooter className="pt-2">
                        <Button type="button" variant="outline" onClick={() => setCancelOpen(false)} disabled={cancelMutation.isPending}>
                            Keep e-Way Bill
                        </Button>
                        <Button type="button" variant="destructive" onClick={handleCancel} disabled={cancelMutation.isPending}>
                            {cancelMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            Cancel e-Way Bill
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
}
