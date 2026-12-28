import { useEffect, useMemo } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, ArrowUpRight, Calculator, Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { Combobox, type SelectOption } from "@/components/form/SelectField";
import { NumberInput } from "@/components/form/NumberInput";
import { paths } from "@/app/routes/paths";
import { handleQueryError } from "@/lib/react-query";
import { formatINR } from "@/hooks/useINRFormatter";
import { useHoItemDropdownOptions, useRecordHoOut } from "@/hooks/api/useHoItems";
import { useAllProjectMasters } from "@/hooks/api/useProjectMaster";
import { formatQtyWithUnit, getHoWarehouseLabel, hoOutFormSchema, type HoOutFormValues, type HoOutRowFormValues } from "./helpers/itemEntry.schema";
import type { CreateHoOutBatchPayload } from "./helpers/itemEntry.types";

const EMPTY_ROW: HoOutRowFormValues = {
    hoItemId: null,
    description: "",
    hsnSac: "",
    uom: "",
    qty: null,
    rate: null,
    gstPercent: 18,
    amount: null,
    remark: "",
};

const GST_OPTIONS = ["0", "5", "12", "18", "28"] as const;

const HoOutPage = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const initialIdRaw = Number(searchParams.get("hoItemId"));
    const initialHoItemId = Number.isInteger(initialIdRaw) && initialIdRaw > 0 ? initialIdRaw : null;

    const recordOutMutation = useRecordHoOut();

    const form = useForm<HoOutFormValues>({
        resolver: zodResolver(hoOutFormSchema),
        defaultValues: {
            projectId: null,
            partyAddress: "",
            items: [{ ...EMPTY_ROW, hoItemId: initialHoItemId }],
        },
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const selectedProjectId = useWatch({ control: form.control, name: "projectId" });
    const watchedItems = useWatch({ control: form.control, name: "items" }) ?? [];

    const {
        data: hoItems = [],
        isLoading: isItemsLoading,
        isError: isItemsError,
        refetch: refetchItems,
    } = useHoItemDropdownOptions(true);

    const { data: projects = [], isLoading: isProjectsLoading } = useAllProjectMasters(true);

    const itemsById = useMemo(() => new Map(hoItems.map(item => [item.id, item])), [hoItems]);

    const projectOptions = useMemo<SelectOption[]>(
        () =>
            projects.map(p => ({
                id: String(p.id),
                name: [p.projectCode, p.projectName].filter(Boolean).join(" — ") || `Project #${p.id}`,
                description: [p.organizationName, p.locationName].filter(Boolean).join(", ") || undefined,
            })),
        [projects],
    );

    const itemOptions = useMemo<SelectOption[]>(
        () =>
            hoItems.map(entry => {
                const namePart = entry.itemName?.trim() || entry.itemDescription;
                const whLabel = getHoWarehouseLabel(entry.warehouse);
                const whTag = entry.warehouse === "Project" && entry.projectCode ? `${whLabel}: ${entry.projectCode}` : whLabel;
                return {
                    id: String(entry.id),
                    name: `${entry.itemCodeLabel} — ${namePart}`,
                    description: `${whTag} · Available: ${formatQtyWithUnit(entry.qty, entry.uom)}`,
                };
            }),
        [hoItems],
    );

    // Autofill TO project address
    useEffect(() => {
        const project = projects.find(p => p.id === selectedProjectId);
        const addr = project
            ? [project.projectName, project.organizationName, project.locationName].filter(Boolean).join(", ")
            : "";
        form.setValue("partyAddress", addr, { shouldValidate: false });
    }, [selectedProjectId, projects, form]);

    // Prefill description/unit/rate if opened with ?hoItemId=
    useEffect(() => {
        if (!initialHoItemId) return;
        const entry = itemsById.get(initialHoItemId);
        if (!entry) return;
        if (!form.getValues("items.0.description")?.trim()) {
            form.setValue("items.0.description", entry.itemDescription);
            form.setValue("items.0.uom", (entry.uom || "NOS").toUpperCase());
            form.setValue("items.0.rate", entry.price);
        }
    }, [initialHoItemId, itemsById, form]);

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

    const saving = recordOutMutation.isPending;

    const handleSubmit = async (values: HoOutFormValues) => {
        const requestedUnits = new Map<number, number>();
        let hasStockError = false;

        values.items.forEach((row, index) => {
            if (row.hoItemId === null || row.qty === null) return;
            const units = Math.round(row.qty * 100);
            const nextTotal = (requestedUnits.get(row.hoItemId) ?? 0) + units;
            requestedUnits.set(row.hoItemId, nextTotal);

            const entry = itemsById.get(row.hoItemId);
            if (entry) {
                const availableUnits = Math.round(entry.qty * 100);
                if (nextTotal > availableUnits) {
                    hasStockError = true;
                    form.setError(`items.${index}.qty`, {
                        type: "manual",
                        message: `Exceeds available (${formatQtyWithUnit(entry.qty, entry.uom)})`,
                    });
                }
            }
        });

        if (hasStockError) return;

        const payload: CreateHoOutBatchPayload = {
            projectId: values.projectId ?? null,
            partyAddress: values.partyAddress?.trim() || null,
            items: values.items.map(row => {
                const qty = row.qty!;
                const rate = row.rate ?? 0;
                const gstPercent = row.gstPercent ?? 0;
                const taxable = Math.round(qty * rate * 100) / 100;
                const gst = Math.round(taxable * gstPercent) / 100;
                return {
                    hoItemId: row.hoItemId!,
                    description: row.description?.trim() || null,
                    hsnSac: row.hsnSac?.trim() || null,
                    unit: row.uom?.trim() || null,
                    qty,
                    rate,
                    gstPercent,
                    amount: Math.round((taxable + gst) * 100) / 100,
                    remark: row.remark?.trim() || null,
                };
            }),
        };

        try {
            await recordOutMutation.mutateAsync(payload);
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
                                <ArrowUpRight className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                                Stock OUT Entry (PLO Batch)
                                <Badge variant="secondary">
                                    {fields.length} {fields.length === 1 ? "item" : "items"}
                                </Badge>
                            </CardTitle>
                            <CardDescription>
                                Issue stock to a project as a single Packaging List OUT batch. Quantities are validated against available stock.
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
                        {recordOutMutation.error && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>{handleQueryError(recordOutMutation.error)}</AlertDescription>
                            </Alert>
                        )}

                        {isItemsError && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription className="flex items-center justify-between gap-3">
                                    <span>Unable to load items list.</span>
                                    <Button type="button" variant="outline" size="sm" onClick={() => void refetchItems()}>
                                        Retry
                                    </Button>
                                </AlertDescription>
                            </Alert>
                        )}

                        {/* 1. TO Section (Project Code + Read-Only Address) */}
                        <div className="rounded-lg border bg-muted/15 p-4 space-y-4">
                            <FieldWrapper control={form.control} name="projectId" label="TO — Project Code *">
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

                            <FieldWrapper control={form.control} name="partyAddress" label="Project Address (Auto-filled)">
                                {field => (
                                    <Textarea
                                        value={field.value ?? ""}
                                        readOnly
                                        rows={2}
                                        placeholder="Select a Project Code above to autofill address"
                                        className="bg-muted/40 text-muted-foreground resize-none"
                                    />
                                )}
                            </FieldWrapper>
                        </div>

                        {/* 2. PO-Style Line-Item Table */}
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
                                            <TableHead className="w-[16%]">Item Code *</TableHead>
                                            <TableHead className="w-[16%]">Description *</TableHead>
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
                                            const selectedEntry = row?.hoItemId ? itemsById.get(row.hoItemId) : undefined;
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
                                                        <FieldWrapper control={form.control} name={`items.${index}.hoItemId`} label="">
                                                            {field => (
                                                                <div className="space-y-1">
                                                                    <Combobox
                                                                        value={field.value !== null ? String(field.value) : ""}
                                                                        onChange={val => {
                                                                            const parsed = Number(val);
                                                                            const validId = Number.isInteger(parsed) && parsed > 0 ? parsed : null;
                                                                            field.onChange(validId);
                                                                            const entry = validId ? itemsById.get(validId) : undefined;
                                                                            if (entry) {
                                                                                form.setValue(`items.${index}.description`, entry.itemDescription, { shouldDirty: true });
                                                                                form.setValue(`items.${index}.uom`, (entry.uom || "NOS").toUpperCase(), { shouldDirty: true });
                                                                                form.setValue(`items.${index}.rate`, entry.price, { shouldDirty: true });
                                                                            }
                                                                        }}
                                                                        options={itemOptions}
                                                                        placeholder={isItemsLoading ? "Loading..." : "Select item"}
                                                                        disabled={saving || isItemsLoading}
                                                                    />
                                                                    {selectedEntry && (
                                                                        <span className="text-[11px] text-muted-foreground block">
                                                                            Avail: {formatQtyWithUnit(selectedEntry.qty, selectedEntry.uom)}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </FieldWrapper>
                                                    </TableCell>
                                                    <TableCell className="p-1 align-top pt-2">
                                                        <FieldWrapper control={form.control} name={`items.${index}.description`} label="">
                                                            {fieldProps => (
                                                                <Textarea
                                                                    {...fieldProps}
                                                                    value={fieldProps.value ?? ""}
                                                                    placeholder="Description"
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
                        <Button type="submit" disabled={saving || isItemsLoading}>
                            {saving ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Saving...
                                </>
                            ) : (
                                <>
                                    <ArrowUpRight className="mr-2 h-4 w-4" />
                                    Record OUT ({fields.length})
                                </>
                            )}
                        </Button>
                    </CardFooter>
                </Card>
            </form>
        </Form>
    );
};

export default HoOutPage;
