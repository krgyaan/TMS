import { useMemo } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, ArrowUpRight, Loader2, Plus, Trash2 } from "lucide-react";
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
import { useHoItemDropdownOptions, useRecordHoOut } from "@/hooks/api/useHoItems";
import { formatQtyWithUnit, getHoWarehouseLabel, hoOutFormSchema, type HoOutFormValues, type HoOutRowFormValues } from "./helpers/itemEntry.schema";
import type { CreateHoOutBatchPayload } from "./helpers/itemEntry.types";

const EMPTY_ROW: HoOutRowFormValues = {
    hoItemId: null,
    qty: null,
    amount: null,
    remark: "",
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
            items: [{ ...EMPTY_ROW, hoItemId: initialHoItemId }],
        },
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const watchedItems = useWatch({
        control: form.control,
        name: "items",
    });

    const {
        data: hoItems = [],
        isLoading: isItemsLoading,
        isError: isItemsError,
        refetch: refetchItems,
    } = useHoItemDropdownOptions(true);

    const itemsById = useMemo(() => new Map(hoItems.map(item => [item.id, item])), [hoItems]);

    const itemOptions = useMemo<SelectOption[]>(
        () =>
            hoItems.map(entry => {
                const namePart = entry.itemName?.trim() || entry.itemDescription;
                const whLabel = getHoWarehouseLabel(entry.warehouse);
                const whTag = entry.warehouse === "Project" && entry.projectCode ? `${whLabel}: ${entry.projectCode}` : whLabel;
                return {
                    id: String(entry.id),
                    name: `${entry.itemCodeLabel} — ${namePart}`,
                    description: `${whTag} · Available Qty: ${formatQtyWithUnit(entry.qty, entry.uom)}`,
                };
            }),
        [hoItems],
    );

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
                        message: `Exceeds available stock (${formatQtyWithUnit(entry.qty, entry.uom)})`,
                    });
                }
            }
        });

        if (hasStockError) return;

        const payload: CreateHoOutBatchPayload = {
            items: values.items.map(row => ({
                hoItemId: row.hoItemId!,
                qty: row.qty!,
                ...(row.amount !== null ? { amount: row.amount } : {}),
                remark: row.remark?.trim() || null,
            })),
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
                <Card>
                    <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                        <div className="space-y-1.5 min-w-0">
                            <CardTitle className="flex flex-wrap items-center gap-2">
                                <ArrowUpRight className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                                Stock OUT Entry
                                <Badge variant="secondary">{fields.length} {fields.length === 1 ? "item" : "items"}</Badge>
                            </CardTitle>
                            <CardDescription>
                                Issue stock for one or more HO Warehouse items. Quantities are validated against available stock.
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

                    <CardContent className="space-y-5 px-4 sm:px-6">
                        {recordOutMutation.error && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>{handleQueryError(recordOutMutation.error)}</AlertDescription>
                            </Alert>
                        )}

                        {!isItemsLoading && !isItemsError && hoItems.length === 0 && (
                            <Alert>
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>
                                    No items in HO Warehouse yet. Record an IN entry or click Add Item first.
                                </AlertDescription>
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

                        <div className="space-y-4">
                            {fields.map((fieldItem, index) => {
                                const selectedHoItemId = watchedItems?.[index]?.hoItemId ?? null;
                                const selectedEntry = selectedHoItemId ? itemsById.get(selectedHoItemId) : undefined;
                                const uom = selectedEntry?.uom?.trim();

                                return (
                                    <div key={fieldItem.id} className="rounded-lg border bg-muted/15 p-4 space-y-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                                Item #{index + 1}
                                            </span>
                                            <div className="flex items-center gap-2">
                                                {selectedEntry && (
                                                    <Badge variant="outline" className="text-xs font-normal whitespace-nowrap">
                                                        Available: {formatQtyWithUnit(selectedEntry.qty, selectedEntry.uom)}
                                                    </Badge>
                                                )}
                                                {fields.length > 1 && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-7 px-2 text-destructive hover:text-destructive"
                                                        onClick={() => remove(index)}
                                                        disabled={saving}
                                                    >
                                                        <Trash2 className="mr-1 h-4 w-4" />
                                                        Remove
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                                            <div className="lg:col-span-5">
                                                <FieldWrapper
                                                    control={form.control}
                                                    name={`items.${index}.hoItemId`}
                                                    label="Item *"
                                                >
                                                    {field => (
                                                        <Combobox
                                                            value={field.value !== null ? String(field.value) : ""}
                                                            onChange={val => {
                                                                const parsed = Number(val);
                                                                field.onChange(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
                                                            }}
                                                            options={itemOptions}
                                                            placeholder={isItemsLoading ? "Loading items..." : "Select item by code or name"}
                                                            disabled={saving || isItemsLoading}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                            </div>

                                            <div className="lg:col-span-3">
                                                <FieldWrapper
                                                    control={form.control}
                                                    name={`items.${index}.qty`}
                                                    label={uom ? `Qty (${uom}) *` : "Qty *"}
                                                >
                                                    {field => (
                                                        <div className="flex items-center gap-2">
                                                            <NumberInput
                                                                value={field.value}
                                                                onChange={field.onChange}
                                                                placeholder="Enter qty to issue"
                                                                min={0.01}
                                                                step="any"
                                                                disabled={saving}
                                                            />
                                                            {uom && (
                                                                <Badge variant="outline" className="shrink-0 whitespace-nowrap font-mono text-xs">
                                                                    {uom}
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    )}
                                                </FieldWrapper>
                                            </div>

                                            <div className="lg:col-span-4">
                                                <FieldWrapper control={form.control} name={`items.${index}.amount`} label="Amount (INR)">
                                                    {field => (
                                                        <NumberInput
                                                            value={field.value}
                                                            onChange={field.onChange}
                                                            placeholder="Optional amount (INR)"
                                                            min={0}
                                                            step="any"
                                                            disabled={saving}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                            </div>
                                        </div>

                                        <FieldWrapper control={form.control} name={`items.${index}.remark`} label="Remark">
                                            {field => (
                                                <Input
                                                    {...field}
                                                    value={field.value ?? ""}
                                                    placeholder="Optional issue remark or recipient"
                                                    maxLength={500}
                                                    disabled={saving}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </div>
                                );
                            })}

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
