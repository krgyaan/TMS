import { useEffect, useMemo } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowDownLeft, ArrowLeft, Calculator, Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { Combobox, type SelectOption } from "@/components/form/SelectField";
import { NumberInput } from "@/components/form/NumberInput";
import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { CompactFileUploader } from "@/components/file-upload/CompactFileUploader";
import { paths } from "@/app/routes/paths";
import { handleQueryError } from "@/lib/react-query";
import { formatINR } from "@/hooks/useINRFormatter";
import { useRecordHoIn } from "@/hooks/api/useHoItems";
import { useVendorOrganizations } from "@/hooks/api/useVendorOrganizations";
import { useAllProjectMasters } from "@/hooks/api/useProjectMaster";
import { HO_WAREHOUSE_LABELS, HO_WAREHOUSE_OPTIONS, hoInFormSchema, type HoInFormValues, type HoInRowFormValues } from "./helpers/itemEntry.schema";
import type { CreateHoInBatchPayload, HoPartyType, HoWarehouse } from "./helpers/itemEntry.types";

const EMPTY_ROW: HoInRowFormValues = {
    inventoryItemId: null,
    itemLabel: "",
    description: "",
    hsnSac: "",
    uom: "",
    qty: null,
    rate: null,
    gstPercent: 18,
    amount: null,
    make: "",
    model: "",
    proof: "",
    remark: "",
};

const GST_OPTIONS = ["0", "5", "12", "18", "28"] as const;

const HoInPage = () => {
    const navigate = useNavigate();
    const recordInMutation = useRecordHoIn();

    const form = useForm<HoInFormValues>({
        resolver: zodResolver(hoInFormSchema),
        defaultValues: {
            destinationWarehouse: null,
            partyType: null,
            vendorId: null,
            projectId: null,
            partyAddress: "",
            proof: "",
            items: [{ ...EMPTY_ROW }],
        },
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const destinationWarehouse = useWatch({ control: form.control, name: "destinationWarehouse" });
    const partyType = useWatch({ control: form.control, name: "partyType" });
    const selectedVendorId = useWatch({ control: form.control, name: "vendorId" });
    const selectedProjectId = useWatch({ control: form.control, name: "projectId" });
    const watchedItemsRaw = useWatch({ control: form.control, name: "items" });
    const watchedItems = useMemo(() => watchedItemsRaw ?? [], [watchedItemsRaw]);

    const { data: vendors = [], isLoading: isVendorsLoading } = useVendorOrganizations(true);
    const {
        data: projects = [],
        isLoading: isProjectsLoading,
        isError: isProjectsError,
        refetch: refetchProjects,
    } = useAllProjectMasters(true);

    const vendorOptions = useMemo<SelectOption[]>(
        () =>
            vendors.map(v => ({
                id: String(v.id),
                name: v.name,
                description: v.address?.trim() || undefined,
            })),
        [vendors],
    );

    const projectOptions = useMemo<SelectOption[]>(
        () =>
            projects.map(p => ({
                id: String(p.id),
                name: [p.projectCode, p.projectName].map(s => s?.trim()).filter(Boolean).join(" — ") || `Project #${p.id}`,
                description: [p.organizationName, p.locationName].map(s => s?.trim()).filter(Boolean).join(", ") || undefined,
            })),
        [projects],
    );

    // Autofill read-only address whenever Vendor or Project changes
    useEffect(() => {
        let addr = "";
        if (partyType === "VENDOR") {
            const vendor = vendors.find(v => Number(v.id) === Number(selectedVendorId));
            addr = vendor?.address?.trim() || "";
        } else if (partyType === "PROJECT") {
            const project = projects.find(p => Number(p.id) === Number(selectedProjectId));
            addr = project
                ? [project.projectName, project.organizationName, project.locationName]
                      .map(s => s?.trim())
                      .filter(Boolean)
                      .join(", ")
                : "";
        }
        if (form.getValues("partyAddress") !== addr) {
            form.setValue("partyAddress", addr, { shouldValidate: false });
        }
    }, [partyType, selectedVendorId, selectedProjectId, vendors, projects, form]);

    const totals = useMemo(() => {
        let subtotalCents = 0;
        let gstCents = 0;
        for (const row of watchedItems) {
            const qty = row?.qty ?? 0;
            const rate = row?.rate ?? 0;
            const gst = row?.gstPercent ?? 0;
            const lineTaxable = Math.round(qty * rate * 100);
            const lineGst = Math.round((lineTaxable * gst) / 100);
            subtotalCents += lineTaxable;
            gstCents += lineGst;
        }
        return {
            subtotal: subtotalCents / 100,
            totalGst: gstCents / 100,
            grandTotal: (subtotalCents + gstCents) / 100,
        };
    }, [watchedItems]);

    const saving = recordInMutation.isPending;

    const handleSubmit = async (values: HoInFormValues) => {
        if (!values.destinationWarehouse || !values.partyType) return;
        const batchProof = values.proof?.trim() || null;
        const payload: CreateHoInBatchPayload = {
            destinationWarehouse: values.destinationWarehouse,
            partyType: values.partyType,
            vendorId: values.partyType === "VENDOR" ? (values.vendorId ?? null) : null,
            projectId: values.partyType === "PROJECT" || values.destinationWarehouse === "Project" ? (values.projectId ?? null) : null,
            partyAddress: values.partyAddress?.trim() || null,
            ...(batchProof ? { proof: batchProof } : {}),
            items: values.items.map(row => {
                const qty = row.qty!;
                const rate = row.rate ?? 0;
                const gstPercent = row.gstPercent ?? 0;
                const taxable = Math.round(qty * rate * 100) / 100;
                const gst = Math.round(taxable * gstPercent) / 100;
                return {
                    inventoryItemId: row.inventoryItemId!,
                    description: row.description?.trim() || null,
                    hsnSac: row.hsnSac?.trim() || null,
                    unit: row.uom?.trim() || null,
                    qty,
                    rate,
                    gstPercent,
                    amount: Math.round((taxable + gst) * 100) / 100,
                    make: row.make?.trim() || null,
                    model: row.model?.trim() || null,
                    proof: batchProof,
                    remark: row.remark?.trim() || null,
                };
            }),
        };

        try {
            await recordInMutation.mutateAsync(payload);
            navigate(paths.shared.itemEntry);
        } catch {
            // Error is surfaced via toast and inline Alert
        }
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6 min-w-0">
                <Card className="min-w-0 overflow-hidden">
                    <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                        <div className="space-y-1.5 min-w-0">
                            <CardTitle className="flex flex-wrap items-center gap-2">
                                <ArrowDownLeft className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                                Stock IN Entry (PLI Batch)
                                <Badge variant="secondary">
                                    {fields.length} {fields.length === 1 ? "item" : "items"}
                                </Badge>
                            </CardTitle>
                            <CardDescription>
                                Record incoming stock into {HO_WAREHOUSE_LABELS.HO} or {HO_WAREHOUSE_LABELS.Project} as a single Packaging List IN batch.
                            </CardDescription>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <Button variant="outline" size="sm" className="h-10 sm:h-9 sm:px-4" asChild disabled={saving}>
                                <Link to={paths.shared.itemEntry}>
                                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                                    Back to HO Warehouse
                                </Link>
                            </Button>
                        </div>
                    </CardHeader>

                    <CardContent className="space-y-5 px-4 sm:px-6 min-w-0">
                        {recordInMutation.error && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>{handleQueryError(recordInMutation.error)}</AlertDescription>
                            </Alert>
                        )}

                        {isProjectsError && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription className="flex items-center justify-between gap-3">
                                    <span>Unable to load projects list.</span>
                                    <Button type="button" variant="outline" size="sm" onClick={() => void refetchProjects()}>
                                        Retry
                                    </Button>
                                </AlertDescription>
                            </Alert>
                        )}

                        {/* 1. Destination Warehouse Dropdown (No Pre-selection) */}
                        <div className="rounded-xl border bg-muted/15 p-4 md:p-5 space-y-4">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <FieldWrapper control={form.control} name="destinationWarehouse" label="Destination Warehouse *">
                                    {field => (
                                        <Select
                                            value={field.value ?? ""}
                                            onValueChange={val => field.onChange(val as HoWarehouse)}
                                            disabled={saving}
                                        >
                                            <SelectTrigger className="min-h-[44px] md:min-h-[40px] md:h-10 w-full">
                                                <SelectValue placeholder="Select destination warehouse" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {HO_WAREHOUSE_OPTIONS.map(opt => (
                                                    <SelectItem key={opt.id} value={opt.id}>
                                                        {opt.name}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    )}
                                </FieldWrapper>

                                {destinationWarehouse === "Project" && partyType !== "PROJECT" && (
                                    <FieldWrapper control={form.control} name="projectId" label="Destination Project Code *">
                                        {field => (
                                            <Combobox
                                                value={field.value ? String(field.value) : ""}
                                                onChange={val => {
                                                    const parsed = Number(val);
                                                    field.onChange(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
                                                }}
                                                options={projectOptions}
                                                placeholder={isProjectsLoading ? "Loading projects..." : "Select destination project code"}
                                                disabled={saving || isProjectsLoading}
                                            />
                                        )}
                                    </FieldWrapper>
                                )}
                            </div>
                        </div>

                        {/* 2. Upload Proof / Document (Invoice — Optional, directly below Destination Warehouse & above FROM) */}
                        <div className="rounded-xl border bg-muted/15 p-4 md:p-5">
                            <FieldWrapper
                                control={form.control}
                                name="proof"
                                label="Upload Proof / Document (Invoice — Optional, applies to entire batch)"
                                description="PDF, JPG, PNG, DOC, or XLS — max 10 MB"
                            >
                                {field => (
                                    <CompactFileUploader
                                        context="ho-in-out-proof"
                                        value={field.value || undefined}
                                        onChange={path => field.onChange(path ?? "")}
                                        disabled={saving}
                                    />
                                )}
                            </FieldWrapper>
                        </div>

                        {/* 3. FROM Section (Dropdown Source Type + Dynamic Vendor/Project Dropdown + Read-Only Address) */}
                        <div className="rounded-xl border bg-muted/15 p-4 md:p-5 space-y-4">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <FieldWrapper control={form.control} name="partyType" label="FROM *">
                                    {field => (
                                        <Select
                                            value={field.value ?? ""}
                                            onValueChange={val => {
                                                const next = val as HoPartyType;
                                                field.onChange(next);
                                                if (next === "VENDOR") {
                                                    form.setValue("projectId", null, { shouldValidate: false });
                                                } else if (next === "PROJECT") {
                                                    form.setValue("vendorId", null, { shouldValidate: false });
                                                }
                                                form.clearErrors(["vendorId", "projectId"]);
                                            }}
                                            disabled={saving}
                                        >
                                            <SelectTrigger className="min-h-[44px] md:min-h-[40px] md:h-10 w-full">
                                                <SelectValue placeholder="Select source type" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="VENDOR">Vendor</SelectItem>
                                                <SelectItem value="PROJECT">Project</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    )}
                                </FieldWrapper>

                                {partyType === "VENDOR" && (
                                    <FieldWrapper control={form.control} name="vendorId" label="Vendor Organization *">
                                        {field => (
                                            <Combobox
                                                value={field.value ? String(field.value) : ""}
                                                onChange={val => {
                                                    const parsed = Number(val);
                                                    field.onChange(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
                                                }}
                                                options={vendorOptions}
                                                placeholder={isVendorsLoading ? "Loading vendors..." : "Select vendor organization"}
                                                disabled={saving || isVendorsLoading}
                                            />
                                        )}
                                    </FieldWrapper>
                                )}

                                {partyType === "PROJECT" && (
                                    <FieldWrapper control={form.control} name="projectId" label="Project Code *">
                                        {field => (
                                            <Combobox
                                                value={field.value ? String(field.value) : ""}
                                                onChange={val => {
                                                    const parsed = Number(val);
                                                    field.onChange(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
                                                }}
                                                options={projectOptions}
                                                placeholder={isProjectsLoading ? "Loading projects..." : "Select project code"}
                                                disabled={saving || isProjectsLoading}
                                            />
                                        )}
                                    </FieldWrapper>
                                )}
                            </div>

                            <FieldWrapper control={form.control} name="partyAddress" label="Address (Auto-filled)">
                                {field => (
                                    <Textarea
                                        value={field.value ?? ""}
                                        readOnly
                                        rows={2}
                                        placeholder="Select a Vendor or Project above to autofill address"
                                        className="bg-muted/40 text-muted-foreground resize-none"
                                    />
                                )}
                            </FieldWrapper>
                        </div>

                        {/* 4. Mobile/PWA-Friendly Stacked Item Cards */}
                        <div className="space-y-4">
                            <div className="flex items-center justify-between flex-wrap gap-3">
                                <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                                    <Calculator className="h-4 w-4" />
                                    Line Items
                                    <Badge variant="secondary">
                                        {fields.length} {fields.length === 1 ? "item" : "items"}
                                    </Badge>
                                </h4>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-10 sm:h-9"
                                    onClick={() => append({ ...EMPTY_ROW })}
                                    disabled={saving}
                                >
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    Add Item
                                </Button>
                            </div>

                            {fields.map((fieldItem, index) => {
                                const row = watchedItems[index];
                                const qty = row?.qty ?? 0;
                                const rate = row?.rate ?? 0;
                                const gstRate = row?.gstPercent ?? 0;
                                const rowUom = row?.uom?.trim();
                                const lineTaxable = qty * rate;
                                const lineGst = (lineTaxable * gstRate) / 100;
                                const lineTotal = lineTaxable + lineGst;

                                return (
                                    <div key={fieldItem.id} className="rounded-xl border bg-muted/15 p-4 space-y-4">
                                        {/* Item Card Header */}
                                        <div className="flex items-center justify-between gap-2 pb-2 border-b">
                                            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                                Item #{index + 1}
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-9 sm:h-8 px-2 text-xs"
                                                    disabled={saving}
                                                    onClick={() => row && append({ ...row })}
                                                >
                                                    <Copy className="mr-1 h-3.5 w-3.5" />
                                                    Duplicate
                                                </Button>
                                                {fields.length > 1 && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-9 sm:h-8 px-2 text-xs text-destructive hover:text-destructive"
                                                        disabled={saving}
                                                        onClick={() => remove(index)}
                                                    >
                                                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                                                        Remove
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Item Code + Description */}
                                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                            <FieldWrapper control={form.control} name={`items.${index}.inventoryItemId`} label="Item Code *">
                                                {field => (
                                                    <ItemCodeCombobox
                                                        value={row?.itemLabel || null}
                                                        allowClear={false}
                                                        placeholder="Search & select item code or name"
                                                        disabled={saving}
                                                        onSelect={selected => {
                                                            if (!selected) return;
                                                            field.onChange(selected.id);
                                                            form.setValue(`items.${index}.itemLabel`, selected.itemCode, { shouldDirty: true });
                                                            form.setValue(`items.${index}.hsnSac`, selected.hsnCode ?? "", { shouldDirty: true });
                                                            if (!form.getValues(`items.${index}.description`)?.trim()) {
                                                                form.setValue(`items.${index}.description`, selected.itemName, {
                                                                    shouldDirty: true,
                                                                    shouldValidate: true,
                                                                });
                                                            }
                                                            form.setValue(`items.${index}.uom`, (selected.unit || "NOS").toUpperCase(), {
                                                                shouldDirty: true,
                                                            });
                                                        }}
                                                    />
                                                )}
                                            </FieldWrapper>

                                            <FieldWrapper control={form.control} name={`items.${index}.description`} label="Description *">
                                                {fieldProps => (
                                                    <Textarea
                                                        {...fieldProps}
                                                        value={fieldProps.value ?? ""}
                                                        placeholder="Enter item description"
                                                        rows={2}
                                                        className="min-h-[44px] sm:min-h-[38px]"
                                                        disabled={saving}
                                                    />
                                                )}
                                            </FieldWrapper>
                                        </div>

                                        {/* HSN / Qty / Unit / Rate / GST % */}
                                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                                            <FieldWrapper control={form.control} name={`items.${index}.hsnSac`} label="HSN/SAC">
                                                {fieldProps => (
                                                    <Input
                                                        value={fieldProps.value ?? ""}
                                                        onChange={e => fieldProps.onChange(e.target.value)}
                                                        maxLength={100}
                                                        placeholder="HSN/SAC"
                                                        className="h-11 sm:h-10 font-mono text-xs"
                                                        disabled={saving}
                                                    />
                                                )}
                                            </FieldWrapper>

                                            <FieldWrapper
                                                control={form.control}
                                                name={`items.${index}.qty`}
                                                label={rowUom ? `Qty (${rowUom}) *` : "Qty *"}
                                            >
                                                {fieldProps => (
                                                    <div className="flex items-center gap-2">
                                                        <NumberInput
                                                            value={fieldProps.value}
                                                            onChange={fieldProps.onChange}
                                                            min={0.01}
                                                            step={0.01}
                                                            placeholder="0"
                                                            className="h-11 sm:h-10"
                                                            disabled={saving}
                                                        />
                                                        {rowUom && (
                                                            <Badge variant="outline" className="shrink-0 font-mono text-xs">
                                                                {rowUom}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                )}
                                            </FieldWrapper>

                                            <FieldWrapper control={form.control} name={`items.${index}.uom`} label="Unit">
                                                {fieldProps => (
                                                    <Input
                                                        value={fieldProps.value ?? ""}
                                                        onChange={e => fieldProps.onChange(e.target.value.toUpperCase())}
                                                        maxLength={20}
                                                        placeholder="NOS"
                                                        className="h-11 sm:h-10"
                                                        disabled={saving}
                                                    />
                                                )}
                                            </FieldWrapper>

                                            <FieldWrapper control={form.control} name={`items.${index}.rate`} label="Rate (₹) *">
                                                {fieldProps => (
                                                    <NumberInput
                                                        value={fieldProps.value}
                                                        onChange={fieldProps.onChange}
                                                        min={0}
                                                        step={0.01}
                                                        placeholder="0.00"
                                                        className="h-11 sm:h-10"
                                                        disabled={saving}
                                                    />
                                                )}
                                            </FieldWrapper>

                                            <FieldWrapper control={form.control} name={`items.${index}.gstPercent`} label="GST % *">
                                                {fieldProps => (
                                                    <Select
                                                        value={String(fieldProps.value ?? 18)}
                                                        onValueChange={v => fieldProps.onChange(Number(v))}
                                                        disabled={saving}
                                                    >
                                                        <SelectTrigger className="h-11 sm:h-10 w-full">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {GST_OPTIONS.map(opt => (
                                                                <SelectItem key={opt} value={opt}>
                                                                    {opt}%
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                )}
                                            </FieldWrapper>
                                        </div>

                                        {/* Per-Item Live Totals Footer */}
                                        <div className="grid grid-cols-3 gap-2 rounded-lg border bg-background/60 px-3 py-2 text-xs">
                                            <div>
                                                <span className="text-muted-foreground block">Taxable</span>
                                                <span className="font-medium tabular-nums">
                                                    {qty > 0 && rate > 0 ? formatINR(lineTaxable) : "—"}
                                                </span>
                                            </div>
                                            <div>
                                                <span className="text-muted-foreground block">GST ({gstRate}%)</span>
                                                <span className="font-medium tabular-nums text-blue-500">
                                                    {qty > 0 && rate > 0 ? formatINR(lineGst) : "—"}
                                                </span>
                                            </div>
                                            <div className="text-right">
                                                <span className="text-muted-foreground block">Total</span>
                                                <span className="font-semibold tabular-nums">
                                                    {qty > 0 && rate > 0 ? formatINR(lineTotal) : "—"}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}

                            <Button
                                type="button"
                                variant="outline"
                                className="w-full h-11 sm:h-10 border-dashed"
                                onClick={() => append({ ...EMPTY_ROW })}
                                disabled={saving}
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Add Another Item
                            </Button>

                            {/* Batch Summary Card */}
                            <div className="rounded-xl border bg-muted/25 p-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <div>
                                    <span className="text-xs uppercase tracking-wide text-muted-foreground block">Subtotal (Taxable)</span>
                                    <span className="text-base font-semibold tabular-nums">{formatINR(totals.subtotal)}</span>
                                </div>
                                <div>
                                    <span className="text-xs uppercase tracking-wide text-muted-foreground block">Total GST</span>
                                    <span className="text-base font-semibold tabular-nums text-blue-500">{formatINR(totals.totalGst)}</span>
                                </div>
                                <div className="sm:text-right">
                                    <span className="text-xs uppercase tracking-wide text-muted-foreground block">Grand Total</span>
                                    <span className="text-lg font-bold tabular-nums">{formatINR(totals.grandTotal)}</span>
                                </div>
                            </div>
                        </div>
                    </CardContent>

                    <CardFooter className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-4 sm:px-6 bg-muted/20">
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11 sm:h-10"
                            onClick={() => navigate(paths.shared.itemEntry)}
                            disabled={saving}
                        >
                            Cancel
                        </Button>
                        <Button type="submit" className="h-11 sm:h-10" disabled={saving}>
                            {saving ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Saving...
                                </>
                            ) : (
                                <>
                                    <ArrowDownLeft className="mr-2 h-4 w-4" />
                                    Record IN ({fields.length})
                                </>
                            )}
                        </Button>
                    </CardFooter>
                </Card>
            </form>
        </Form>
    );
};

export default HoInPage;
