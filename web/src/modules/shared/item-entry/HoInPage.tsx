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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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
import { HO_WAREHOUSE_LABELS, hoInFormSchema, type HoInFormValues, type HoInRowFormValues } from "./helpers/itemEntry.schema";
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
            destinationWarehouse: "HO",
            partyType: "VENDOR",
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
    const watchedItems = useWatch({ control: form.control, name: "items" }) ?? [];

    const { data: vendors = [], isLoading: isVendorsLoading } = useVendorOrganizations(true);
    const { data: projects = [], isLoading: isProjectsLoading } = useAllProjectMasters(true);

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
                name: [p.projectCode, p.projectName].filter(Boolean).join(" — ") || `Project #${p.id}`,
                description: [p.organizationName, p.locationName].filter(Boolean).join(", ") || undefined,
            })),
        [projects],
    );

    // Autofill read-only address whenever Vendor or Project changes
    useEffect(() => {
        if (partyType === "VENDOR") {
            const vendor = vendors.find(v => v.id === selectedVendorId);
            const addr = vendor?.address?.trim() || "";
            form.setValue("partyAddress", addr, { shouldValidate: false });
        } else {
            const project = projects.find(p => p.id === selectedProjectId);
            const addr = project
                ? [project.projectName, project.organizationName, project.locationName].filter(Boolean).join(", ")
                : "";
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
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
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
                            <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" asChild disabled={saving}>
                                <Link to={paths.shared.itemEntry}>
                                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                                    Back to HO Warehouse
                                </Link>
                            </Button>
                        </div>
                    </CardHeader>

                    <CardContent className="space-y-6 px-4 sm:px-6">
                        {recordInMutation.error && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>{handleQueryError(recordInMutation.error)}</AlertDescription>
                            </Alert>
                        )}

                        {/* 1. Destination Warehouse Selector (Top) */}
                        <div className="rounded-lg border bg-muted/15 p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h4 className="text-sm font-semibold">Destination Warehouse *</h4>
                                    <p className="text-xs text-muted-foreground">Choose where this incoming stock will be stored</p>
                                </div>
                                <Tabs
                                    value={destinationWarehouse}
                                    onValueChange={val => {
                                        const next = val as HoWarehouse;
                                        form.setValue("destinationWarehouse", next, { shouldValidate: true });
                                    }}
                                >
                                    <TabsList>
                                        <TabsTrigger value="HO" disabled={saving}>
                                            Central ({HO_WAREHOUSE_LABELS.HO})
                                        </TabsTrigger>
                                        <TabsTrigger value="Project" disabled={saving}>
                                            Project ({HO_WAREHOUSE_LABELS.Project})
                                        </TabsTrigger>
                                    </TabsList>
                                </Tabs>
                            </div>
                        </div>

                        {/* 2. FROM Section (Vendor | Project + Dropdown + Read-Only Address) */}
                        <div className="rounded-lg border bg-muted/15 p-4 space-y-4">
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
                                <div className="md:col-span-4 space-y-2">
                                    <span className="text-sm font-semibold block">FROM *</span>
                                    <Tabs
                                        value={partyType}
                                        onValueChange={val => {
                                            const next = val as HoPartyType;
                                            form.setValue("partyType", next, { shouldValidate: true });
                                            form.clearErrors(["vendorId", "projectId"]);
                                        }}
                                    >
                                        <TabsList className="w-full">
                                            <TabsTrigger value="VENDOR" className="flex-1" disabled={saving}>
                                                Vendor
                                            </TabsTrigger>
                                            <TabsTrigger value="PROJECT" className="flex-1" disabled={saving}>
                                                Project
                                            </TabsTrigger>
                                        </TabsList>
                                    </Tabs>
                                </div>

                                <div className="md:col-span-8">
                                    {partyType === "VENDOR" ? (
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
                                    ) : (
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
                            </div>

                            {destinationWarehouse === "Project" && partyType === "VENDOR" && (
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

                        {/* 3. Upload Proof / Document (Invoice) — Strictly Above Items Table */}
                        <div className="rounded-lg border bg-muted/20 p-4">
                            <FieldWrapper
                                control={form.control}
                                name="proof"
                                label="Upload Proof / Document (Invoice — Optional, applies to this entire batch)"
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

                        {/* 4. PO-Style Line-Item Table */}
                        <div className="space-y-4">
                            <div className="flex items-center justify-between flex-wrap gap-3">
                                <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                                    <Calculator className="h-4 w-4" />
                                    Line Items
                                    <Badge variant="secondary">
                                        {fields.length} {fields.length === 1 ? "item" : "items"}
                                    </Badge>
                                </h4>
                                <Button type="button" variant="outline" size="sm" onClick={() => append({ ...EMPTY_ROW })} disabled={saving}>
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    Add Item
                                </Button>
                            </div>

                            <div className="rounded-md border overflow-x-auto">
                                <Table className="min-w-[1160px]">
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="w-[3%]">#</TableHead>
                                            <TableHead className="w-[15%]">Item Code *</TableHead>
                                            <TableHead className="w-[17%]">Description *</TableHead>
                                            <TableHead className="w-[8%]">HSN/SAC</TableHead>
                                            <TableHead className="w-[8%]">Qty *</TableHead>
                                            <TableHead className="w-[7%]">Unit</TableHead>
                                            <TableHead className="w-[9%]">Rate (₹) *</TableHead>
                                            <TableHead className="w-[7%]">GST % *</TableHead>
                                            <TableHead className="w-[8%] text-right">Taxable</TableHead>
                                            <TableHead className="w-[7%] text-right">GST</TableHead>
                                            <TableHead className="w-[8%] text-right">Total</TableHead>
                                            <TableHead className="w-[3%]"></TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {fields.map((fieldItem, index) => {
                                            const row = watchedItems[index];
                                            const qty = row?.qty ?? 0;
                                            const rate = row?.rate ?? 0;
                                            const gstRate = row?.gstPercent ?? 0;
                                            const lineTaxable = qty * rate;
                                            const lineGst = (lineTaxable * gstRate) / 100;
                                            const lineTotal = lineTaxable + lineGst;

                                            return (
                                                <TableRow key={fieldItem.id} className="group">
                                                    <TableCell className="text-muted-foreground font-medium align-top pt-4">
                                                        {index + 1}
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.inventoryItemId`} label="">
                                                            {field => (
                                                                <ItemCodeCombobox
                                                                    value={row?.itemLabel || null}
                                                                    allowClear={false}
                                                                    placeholder="Select item"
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
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.description`} label="">
                                                            {fieldProps => (
                                                                <Textarea
                                                                    {...fieldProps}
                                                                    value={fieldProps.value ?? ""}
                                                                    placeholder="Enter description"
                                                                    rows={2}
                                                                    className="min-h-[36px]"
                                                                    disabled={saving}
                                                                />
                                                            )}
                                                        </FieldWrapper>
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.hsnSac`} label="">
                                                            {fieldProps => (
                                                                <Input
                                                                    value={fieldProps.value ?? ""}
                                                                    onChange={e => fieldProps.onChange(e.target.value)}
                                                                    maxLength={100}
                                                                    placeholder="HSN/SAC"
                                                                    className="h-9 font-mono text-xs"
                                                                    disabled={saving}
                                                                />
                                                            )}
                                                        </FieldWrapper>
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.qty`} label="">
                                                            {fieldProps => (
                                                                <NumberInput
                                                                    value={fieldProps.value}
                                                                    onChange={fieldProps.onChange}
                                                                    min={0.01}
                                                                    step={0.01}
                                                                    placeholder="0"
                                                                    className="h-9 text-right"
                                                                    disabled={saving}
                                                                />
                                                            )}
                                                        </FieldWrapper>
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.uom`} label="">
                                                            {fieldProps => (
                                                                <Input
                                                                    value={fieldProps.value ?? ""}
                                                                    onChange={e => fieldProps.onChange(e.target.value.toUpperCase())}
                                                                    maxLength={20}
                                                                    placeholder="NOS"
                                                                    className="h-9 text-right"
                                                                    disabled={saving}
                                                                />
                                                            )}
                                                        </FieldWrapper>
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.rate`} label="">
                                                            {fieldProps => (
                                                                <NumberInput
                                                                    value={fieldProps.value}
                                                                    onChange={fieldProps.onChange}
                                                                    min={0}
                                                                    step={0.01}
                                                                    placeholder="0.00"
                                                                    className="h-9 text-right"
                                                                    disabled={saving}
                                                                />
                                                            )}
                                                        </FieldWrapper>
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.gstPercent`} label="">
                                                            {fieldProps => (
                                                                <Select
                                                                    value={String(fieldProps.value ?? 18)}
                                                                    onValueChange={v => fieldProps.onChange(Number(v))}
                                                                    disabled={saving}
                                                                >
                                                                    <SelectTrigger className="h-9">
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
                                                    </TableCell>
                                                    <TableCell className="p-1 text-right align-top pt-4 font-medium tabular-nums">
                                                        {qty > 0 && rate > 0 ? formatINR(lineTaxable) : "-"}
                                                    </TableCell>
                                                    <TableCell className="p-1 text-right align-top pt-4 font-medium tabular-nums text-blue-500">
                                                        {qty > 0 && rate > 0 ? formatINR(lineGst) : "-"}
                                                    </TableCell>
                                                    <TableCell className="p-1 text-right align-top pt-4 font-semibold tabular-nums">
                                                        {qty > 0 && rate > 0 ? formatINR(lineTotal) : "-"}
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <div className="flex items-center gap-0.5">
                                                            <TooltipProvider>
                                                                <Tooltip>
                                                                    <TooltipTrigger asChild>
                                                                        <Button
                                                                            type="button"
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            className="h-8 w-8"
                                                                            disabled={saving}
                                                                            onClick={() => row && append({ ...row })}
                                                                        >
                                                                            <Copy className="h-4 w-4" />
                                                                        </Button>
                                                                    </TooltipTrigger>
                                                                    <TooltipContent>Duplicate</TooltipContent>
                                                                </Tooltip>
                                                            </TooltipProvider>
                                                            {fields.length > 1 && (
                                                                <TooltipProvider>
                                                                    <Tooltip>
                                                                        <TooltipTrigger asChild>
                                                                            <Button
                                                                                type="button"
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                                                                disabled={saving}
                                                                                onClick={() => remove(index)}
                                                                            >
                                                                                <Trash2 className="h-4 w-4" />
                                                                            </Button>
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>Remove</TooltipContent>
                                                                    </Tooltip>
                                                                </TooltipProvider>
                                                            )}
                                                        </div>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </TableBody>
                                    <TableFooter>
                                        <TableRow>
                                            <TableCell colSpan={8} className="text-right font-medium">
                                                Subtotal
                                            </TableCell>
                                            <TableCell className="text-right font-medium tabular-nums">
                                                {formatINR(totals.subtotal)}
                                            </TableCell>
                                            <TableCell className="text-right font-medium tabular-nums text-blue-500">
                                                {formatINR(totals.totalGst)}
                                            </TableCell>
                                            <TableCell className="text-right font-bold tabular-nums">
                                                {formatINR(totals.grandTotal)}
                                            </TableCell>
                                            <TableCell />
                                        </TableRow>
                                    </TableFooter>
                                </Table>
                            </div>

                            <Button
                                type="button"
                                variant="outline"
                                className="w-full border-dashed"
                                onClick={() => append({ ...EMPTY_ROW })}
                                disabled={saving}
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Add Another Item
                            </Button>
                        </div>
                    </CardContent>

                    <CardFooter className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-4 sm:px-6 bg-muted/20">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => navigate(paths.shared.itemEntry)}
                            disabled={saving}
                        >
                            Cancel
                        </Button>
                        <Button type="submit" disabled={saving}>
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
