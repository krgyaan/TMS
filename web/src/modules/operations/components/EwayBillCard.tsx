import { FieldWrapper } from "@/components/form/FieldWrapper";
import { SelectField } from "@/components/form/SelectField";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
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
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

interface EwayBillCardProps {
    sourceType: EwayBillSourceType;
    sourceId: number;
    sourceStatus: string;
    canManage: boolean;
}

interface EwayBillFormValues {
    transportMode: "1" | "2" | "3" | "4";
    vehicleType: "R" | "O";
    vehicleNumber: string;
    distanceKm: string;
    transporterGstin: string;
    transporterName: string;
    lrNumber: string;
    lrDate: string;
    overrideThreshold: boolean;
}

interface CancelEwayBillFormValues {
    reasonCode: "1" | "2" | "3" | "4";
    remark: string;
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

const TRANSPORT_MODE_OPTIONS = [
    { value: "1", label: "Road" },
    { value: "2", label: "Rail" },
    { value: "3", label: "Air" },
    { value: "4", label: "Ship" },
];

const VEHICLE_TYPE_OPTIONS = [
    { value: "R", label: "Regular" },
    { value: "O", label: "Over-dimensional" },
];

const CANCEL_REASON_OPTIONS = [
    { value: "1", label: "Duplicate" },
    { value: "2", label: "Order cancelled" },
    { value: "3", label: "Data entry mistake" },
    { value: "4", label: "Others" },
];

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

    const generateForm = useForm<EwayBillFormValues>({
        defaultValues: {
            transportMode: "1",
            vehicleType: "R",
            vehicleNumber: "",
            distanceKm: "",
            transporterGstin: "",
            transporterName: "",
            lrNumber: "",
            lrDate: "",
            overrideThreshold: false,
        },
    });

    const cancelForm = useForm<CancelEwayBillFormValues>({
        defaultValues: { reasonCode: "4", remark: "" },
    });

    const transportMode = generateForm.watch("transportMode");
    const overrideThreshold = generateForm.watch("overrideThreshold");

    const status = data?.status ?? "not_generated";
    const meta = STATUS_META[status];
    const eligible = isEligibleForEwayBill(sourceType, sourceStatus);
    const consignmentValue = Number(data?.consignmentValue ?? 0);
    const threshold = Number(data?.threshold ?? 50000);
    const belowThreshold = consignmentValue <= threshold;

    const sourceTransportDetails = data?.sourceTransport
        ? [
              { label: "Transporter name", value: data.sourceTransport.transporterName },
              { label: "Transporter GSTIN", value: data.sourceTransport.transporterGstin },
              { label: "Transporter phone", value: data.sourceTransport.transporterPhone },
              { label: "Transporter address", value: data.sourceTransport.transporterAddress },
              { label: "Transport via", value: data.sourceTransport.transportVia },
              { label: "Vehicle number", value: data.sourceTransport.vehicleNumber },
              { label: "LR / transport doc no.", value: data.sourceTransport.lrNumber },
              { label: "Dispatch from name", value: data.sourceTransport.dispatchFromName },
              { label: "Dispatch from GSTIN", value: data.sourceTransport.dispatchFromGst },
              { label: "Dispatch from address", value: data.sourceTransport.dispatchFromAddress },
          ].filter((item): item is { label: string; value: string } => Boolean(item.value))
        : [];

    const openGenerate = () => {
        generateForm.reset({
            transportMode: (data?.transportMode as EwayBillFormValues["transportMode"]) || "1",
            vehicleType: "R",
            vehicleNumber: data?.vehicleNumber || "",
            distanceKm: data?.distanceKm != null ? String(data.distanceKm) : "",
            transporterGstin: "",
            transporterName: data?.transporterName || "",
            lrNumber: "",
            lrDate: "",
            overrideThreshold: false,
        });
        setGenerateOpen(true);
    };

    const openCancel = () => {
        cancelForm.reset({ reasonCode: "4", remark: "" });
        setCancelOpen(true);
    };

    const handleGenerate = async (values: EwayBillFormValues) => {
        const payload: EwayBillGenerateInput = { transportMode: values.transportMode, vehicleType: values.vehicleType };

        if (values.vehicleNumber.trim()) payload.vehicleNumber = values.vehicleNumber.trim();
        if (values.distanceKm.trim()) {
            const parsed = Number(values.distanceKm);
            if (!Number.isFinite(parsed) || parsed <= 0) {
                toast.error("Transport distance must be greater than 0");
                return;
            }
            payload.distanceKm = Math.round(parsed);
        }
        if (values.transporterGstin.trim()) payload.transporterGstin = values.transporterGstin.trim();
        if (values.transporterName.trim()) payload.transporterName = values.transporterName.trim();
        if (values.lrNumber.trim()) payload.lrNumber = values.lrNumber.trim();
        if (values.lrDate.trim()) payload.lrDate = values.lrDate.trim();
        if (values.overrideThreshold) payload.overrideThreshold = true;

        if (values.transportMode === "1" && !payload.vehicleNumber) {
            toast.error("Vehicle number is required for road transport");
            return;
        }
        if (values.transportMode === "1" && !payload.distanceKm) {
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

    const handleCancel = async (values: CancelEwayBillFormValues) => {
        try {
            const result = await cancelMutation.mutateAsync({
                reasonCode: values.reasonCode,
                remark: values.remark.trim(),
            });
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
                            onClick={openCancel}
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
                    <Form {...generateForm}>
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

                            {sourceTransportDetails.length > 0 ? (
                                <div className="rounded-md border bg-muted/30 p-3">
                                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                        Transporter &amp; dispatch details (from{" "}
                                        {data?.docType === "CHL" ? "delivery challan" : "sale invoice"})
                                    </p>
                                    <dl className="grid gap-2 text-sm sm:grid-cols-2">
                                        {sourceTransportDetails.map((item) => (
                                            <div key={item.label} className="space-y-0.5">
                                                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                                                <dd className="whitespace-normal [overflow-wrap:anywhere]">{item.value}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                </div>
                            ) : null}

                            <div className="grid gap-3 sm:grid-cols-2">
                                <SelectField<EwayBillFormValues, "transportMode">
                                    control={generateForm.control}
                                    name="transportMode"
                                    label="Transport mode"
                                    placeholder="Select transport mode"
                                    valueType="string"
                                    options={TRANSPORT_MODE_OPTIONS}
                                />
                                {transportMode === "1" ? (
                                    <SelectField<EwayBillFormValues, "vehicleType">
                                        control={generateForm.control}
                                        name="vehicleType"
                                        label="Vehicle type"
                                        placeholder="Select vehicle type"
                                        valueType="string"
                                        options={VEHICLE_TYPE_OPTIONS}
                                    />
                                ) : null}
                                {transportMode === "1" ? (
                                    <>
                                        <FieldWrapper<EwayBillFormValues, "vehicleNumber">
                                            control={generateForm.control}
                                            name="vehicleNumber"
                                            label="Vehicle number *"
                                        >
                                            {(field) => (
                                                <Input
                                                    {...field}
                                                    value={field.value ?? ""}
                                                    onChange={(event) => field.onChange(event.target.value.toUpperCase())}
                                                    placeholder="KA01AB1234"
                                                    className="font-mono"
                                                />
                                            )}
                                        </FieldWrapper>
                                        <FieldWrapper<EwayBillFormValues, "distanceKm">
                                            control={generateForm.control}
                                            name="distanceKm"
                                            label="Distance (km) *"
                                        >
                                            {(field) => (
                                                <Input
                                                    {...field}
                                                    type="number"
                                                    min={1}
                                                    value={field.value ?? ""}
                                                    placeholder="e.g. 120"
                                                />
                                            )}
                                        </FieldWrapper>
                                    </>
                                ) : null}
                                <FieldWrapper<EwayBillFormValues, "transporterGstin">
                                    control={generateForm.control}
                                    name="transporterGstin"
                                    label="Transporter GSTIN"
                                >
                                    {(field) => (
                                        <Input
                                            {...field}
                                            value={field.value ?? ""}
                                            onChange={(event) => field.onChange(event.target.value.toUpperCase())}
                                            placeholder="15-character GSTIN"
                                            className="font-mono"
                                        />
                                    )}
                                </FieldWrapper>
                                <FieldWrapper<EwayBillFormValues, "transporterName">
                                    control={generateForm.control}
                                    name="transporterName"
                                    label="Transporter name"
                                >
                                    {(field) => (
                                        <Input {...field} value={field.value ?? ""} placeholder="Transporter name" />
                                    )}
                                </FieldWrapper>
                                <FieldWrapper<EwayBillFormValues, "lrNumber">
                                    control={generateForm.control}
                                    name="lrNumber"
                                    label="LR / transport doc no."
                                >
                                    {(field) => <Input {...field} value={field.value ?? ""} placeholder="LR number" />}
                                </FieldWrapper>
                                <FieldWrapper<EwayBillFormValues, "lrDate">
                                    control={generateForm.control}
                                    name="lrDate"
                                    label="LR date"
                                >
                                    {(field) => (
                                        <Input {...field} type="date" value={field.value ?? ""} />
                                    )}
                                </FieldWrapper>
                            </div>

                            {belowThreshold ? (
                                <FieldWrapper<EwayBillFormValues, "overrideThreshold">
                                    control={generateForm.control}
                                    name="overrideThreshold"
                                    label=""
                                >
                                    {(field) => (
                                        <label className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                                            <Checkbox
                                                checked={Boolean(field.value)}
                                                onCheckedChange={(checked) => field.onChange(checked === true)}
                                            />
                                            <span>
                                                I understand the consignment value is at or below {formatINR(threshold)} and
                                                confirm generating the e-Way Bill anyway.
                                            </span>
                                        </label>
                                    )}
                                </FieldWrapper>
                            ) : null}
                        </div>

                        <DialogFooter className="pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setGenerateOpen(false)}
                                disabled={generateMutation.isPending}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                onClick={generateForm.handleSubmit(handleGenerate)}
                                disabled={generateMutation.isPending || (belowThreshold && !overrideThreshold)}
                            >
                                {generateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                Confirm &amp; Generate e-Way Bill
                            </Button>
                        </DialogFooter>
                    </Form>
                </DialogContent>
            </Dialog>

            <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
                <DialogContent className="sm:max-w-md">
                    <Form {...cancelForm}>
                        <DialogHeader>
                            <DialogTitle>Cancel e-Way Bill?</DialogTitle>
                            <DialogDescription>
                                This cancels e-Way Bill {data?.ewayBillNo ?? ""} on the GST E-Way Bill portal, clears it from the
                                document and re-prints the PDF. Cancellation is only allowed within 24 hours of generation.
                            </DialogDescription>
                        </DialogHeader>
                        <div className="space-y-3 text-sm">
                            <SelectField<CancelEwayBillFormValues, "reasonCode">
                                control={cancelForm.control}
                                name="reasonCode"
                                label="Reason"
                                placeholder="Select cancellation reason"
                                valueType="string"
                                options={CANCEL_REASON_OPTIONS}
                            />
                            <FieldWrapper<CancelEwayBillFormValues, "remark">
                                control={cancelForm.control}
                                name="remark"
                                label="Remark"
                            >
                                {(field) => (
                                    <Input
                                        {...field}
                                        value={field.value ?? ""}
                                        maxLength={100}
                                        placeholder="Optional remark"
                                    />
                                )}
                            </FieldWrapper>
                        </div>
                        <DialogFooter className="pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setCancelOpen(false)}
                                disabled={cancelMutation.isPending}
                            >
                                Keep e-Way Bill
                            </Button>
                            <Button
                                type="button"
                                variant="destructive"
                                onClick={cancelForm.handleSubmit(handleCancel)}
                                disabled={cancelMutation.isPending}
                            >
                                {cancelMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                Cancel e-Way Bill
                            </Button>
                        </DialogFooter>
                    </Form>
                </DialogContent>
            </Dialog>
        </Card>
    );
}
