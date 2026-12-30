import { useEffect, useMemo } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, ArrowUpRight, Calculator, Copy, Loader2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
    uom: "",
    qty: null,
    rate: null,
    gstPercent: 0,
    amount: null,
    make: "",
    model: "",
};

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
            items: [{ ...EMPTY_ROW, hoItemId: initialHoItemId }],
        },
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const watchedItemsRaw = useWatch({ control: form.control, name: "items" });
    const watchedItems = useMemo(() => watchedItemsRaw ?? [], [watchedItemsRaw]);

    const {
        data: hoItems = [],
        isLoading: isItemsLoading,
        isError: isItemsError,
        refetch: refetchItems,
    } = useHoItemDropdownOptions(true);

    const {
        data: projects = [],
        isLoading: isProjectsLoading,
        isError: isProjectsError,
        refetch: refetchProjects,
    } = useAllProjectMasters(true);

    const itemsById = useMemo(() => new Map(hoItems.map(item => [item.id, item])), [hoItems]);

    const projectOptions = useMemo<SelectOption[]>(
        () =>
            projects.map(p => ({
                id: String(p.id),
                name: [p.projectCode, p.projectName].map(s => s?.trim()).filter(Boolean).join(" — ") || `Project #${p.id}`,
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

    // Prefill rate/unit if opened with ?hoItemId=
    useEffect(() => {
        if (!initialHoItemId) return;
        const entry = itemsById.get(initialHoItemId);
        if (!entry) return;
        if (form.getValues("items.0.rate") === null) {
            form.setValue("items.0.uom", entry.uom?.trim() || "");
            form.setValue("items.0.rate", entry.price);
        }
    }, [initialHoItemId, itemsById, form]);

    const grandTotal = useMemo(() => {
        let totalCents = 0;
        for (const row of watchedItems) {
            const qty = row?.qty ?? 0;
            const rate = row?.rate ?? 0;
            totalCents += Math.round(qty * rate * 100);
        }
        return totalCents / 100;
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
            partyAddress: null,
            items: values.items.map(row => {
                const qty = row.qty!;
                const rate = row.rate ?? 0;
                const lineTotal = Math.round(qty * rate * 100) / 100;
                return {
                    hoItemId: row.hoItemId!,
                    unit: row.uom?.trim() || null,
                    qty,
                    rate,
                    gstPercent: 0,
                    amount: lineTotal,
                    make: row.make?.trim() || null,
                    model: row.model?.trim() || null,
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
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6 min-w-0">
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
                            <Button variant="outline" size="sm" className="h-10 sm:h-9 sm:px-4" asChild disabled={saving}>
                                <Link to={paths.shared.itemEntry}>
                                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                                    Back to HO Warehouse
                                </Link>
                            </Button>
                        </div>
                    </CardHeader>

                    <CardContent className="space-y-5 px-4 sm:px-6 min-w-0">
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

                        {/* 1. TO Section (Project Code Only) */}
                        <div className="rounded-xl border bg-muted/15 p-4 md:p-5">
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
                        </div>

                        {/* 2. Mobile/PWA-Friendly Stacked Item Cards */}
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
                                const selectedEntry = row?.hoItemId ? itemsById.get(row.hoItemId) : undefined;
                                const qty = row?.qty ?? 0;
                                const rate = row?.rate ?? 0;
                                const rowUom = row?.uom?.trim() || selectedEntry?.uom?.trim() || "";
                                const lineTotal = qty * rate;

                                return (
                                    <div key={fieldItem.id} className="rounded-xl border bg-muted/15 p-4 space-y-4">
                                        {/* Item Card Header */}
                                        <div className="flex items-center justify-between gap-2 pb-2 border-b">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                                    Item #{index + 1}
                                                </span>
                                                {selectedEntry && (
                                                    <Badge variant="outline" className="text-[11px] font-normal">
                                                        Avail: {formatQtyWithUnit(selectedEntry.qty, selectedEntry.uom)}
                                                    </Badge>
                                                )}
                                            </div>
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

                                        {/* Item Code / Qty / Rate */}
                                        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                                            <div className="md:col-span-6">
                                                <FieldWrapper control={form.control} name={`items.${index}.hoItemId`} label="Item Code *">
                                                    {field => (
                                                        <Combobox
                                                            value={field.value !== null ? String(field.value) : ""}
                                                            onChange={val => {
                                                                const parsed = Number(val);
                                                                const validId = Number.isInteger(parsed) && parsed > 0 ? parsed : null;
                                                                field.onChange(validId);
                                                                const entry = validId ? itemsById.get(validId) : undefined;
                                                                if (entry) {
                                                                    form.setValue(`items.${index}.uom`, entry.uom?.trim() || "", { shouldDirty: true });
                                                                    form.setValue(`items.${index}.rate`, entry.price, { shouldDirty: true });
                                                                }
                                                            }}
                                                            options={itemOptions}
                                                            placeholder={isItemsLoading ? "Loading items..." : "Search & select item"}
                                                            disabled={saving || isItemsLoading}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                            </div>

                                            <div className="md:col-span-3">
                                                <FieldWrapper
                                                    control={form.control}
                                                    name={`items.${index}.qty`}
                                                    label={rowUom ? `Qty (${rowUom}) *` : "Qty *"}
                                                >
                                                    {fieldProps => (
                                                        <NumberInput
                                                            value={fieldProps.value}
                                                            onChange={fieldProps.onChange}
                                                            min={0.01}
                                                            step={0.01}
                                                            placeholder="0"
                                                            className="h-11 sm:h-10"
                                                            disabled={saving}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                            </div>

                                            <div className="md:col-span-3">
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
                                            </div>
                                        </div>

                                        {/* Optional Make & Model */}
                                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                            <FieldWrapper control={form.control} name={`items.${index}.make`} label="Make (Optional)">
                                                {fieldProps => (
                                                    <Input
                                                        value={fieldProps.value ?? ""}
                                                        onChange={e => fieldProps.onChange(e.target.value)}
                                                        placeholder="e.g., Carrier, Finolex"
                                                        maxLength={255}
                                                        className="min-h-[44px] sm:min-h-[40px] sm:h-10"
                                                        disabled={saving}
                                                    />
                                                )}
                                            </FieldWrapper>

                                            <FieldWrapper control={form.control} name={`items.${index}.model`} label="Model (Optional)">
                                                {fieldProps => (
                                                    <Input
                                                        value={fieldProps.value ?? ""}
                                                        onChange={e => fieldProps.onChange(e.target.value)}
                                                        placeholder="e.g., CAI24XD5R36WO"
                                                        maxLength={255}
                                                        className="min-h-[44px] sm:min-h-[40px] sm:h-10"
                                                        disabled={saving}
                                                    />
                                                )}
                                            </FieldWrapper>
                                        </div>

                                        {/* Per-Item Live Total Footer */}
                                        <div className="flex items-center justify-between rounded-lg border bg-background/60 px-3 py-2 text-xs">
                                            <span className="text-muted-foreground">Total</span>
                                            <span className="font-semibold tabular-nums">
                                                {qty > 0 && rate > 0 ? formatINR(lineTotal) : "—"}
                                            </span>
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
                            <div className="rounded-xl border bg-muted/25 p-4 flex items-center justify-between gap-3">
                                <span className="text-xs uppercase tracking-wide text-muted-foreground font-medium">Grand Total</span>
                                <span className="text-lg font-bold tabular-nums">{formatINR(grandTotal)}</span>
                            </div>
                        </div>
                    </CardContent>

                    <CardFooter className="flex flex-wrap items-center justify-end gap-2 border-t px-4 pt-4 pb-6 sm:px-6 sm:pb-4 bg-muted/20">
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11 sm:h-10"
                            onClick={() => navigate(paths.shared.itemEntry)}
                            disabled={saving}
                        >
                            Cancel
                        </Button>
                        <Button type="submit" className="h-11 sm:h-10" disabled={saving || isItemsLoading}>
                            {saving ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Recording OUT...
                                </>
                            ) : (
                                <>
                                    <ArrowUpRight className="mr-1.5 h-4 w-4" />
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
