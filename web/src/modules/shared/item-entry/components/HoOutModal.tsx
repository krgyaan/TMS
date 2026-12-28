import { useEffect, useMemo } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowUpRight, Loader2, Plus, Trash2 } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { Combobox, type SelectOption } from "@/components/form/SelectField";
import { NumberInput } from "@/components/form/NumberInput";
import { handleQueryError } from "@/lib/react-query";
import { useHoItemDropdownOptions, useRecordHoOut } from "@/hooks/api/useHoItems";
import { getHoWarehouseLabel, hoOutFormSchema, type HoOutFormValues, type HoOutRowFormValues } from "../helpers/itemEntry.schema";
import type { CreateHoOutBatchPayload } from "../helpers/itemEntry.types";

interface HoOutModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialHoItemId?: number | null;
    onSuccess?: () => void;
}

const EMPTY_ROW: HoOutRowFormValues = {
    hoItemId: null,
    qty: null,
    amount: null,
    remark: "",
};

const DEFAULT_VALUES: HoOutFormValues = {
    items: [{ ...EMPTY_ROW }],
};

export const HoOutModal = ({ open, onOpenChange, initialHoItemId = null, onSuccess }: HoOutModalProps) => {
    const recordOutMutation = useRecordHoOut();

    const form = useForm<HoOutFormValues>({
        resolver: zodResolver(hoOutFormSchema),
        defaultValues: DEFAULT_VALUES,
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const {
        data: hoItems = [],
        isLoading: isItemsLoading,
        isError: isItemsError,
        refetch: refetchItems,
    } = useHoItemDropdownOptions(open);

    const itemOptions = useMemo<SelectOption[]>(
        () =>
            hoItems.map(entry => {
                const namePart = entry.itemName?.trim() || entry.itemDescription;
                const whLabel = getHoWarehouseLabel(entry.warehouse);
                const whTag =
                    entry.warehouse === "Project" && entry.projectCode
                        ? `${whLabel}: ${entry.projectCode}`
                        : whLabel;
                return {
                    id: String(entry.id),
                    name: `${entry.itemCodeLabel} — ${namePart}`,
                    description: `${whTag} · Available Qty: ${entry.qty}`,
                };
            }),
        [hoItems],
    );

    useEffect(() => {
        if (!open) return;
        form.reset({
            items: [{ ...EMPTY_ROW, hoItemId: initialHoItemId ?? null }],
        });
        recordOutMutation.reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, initialHoItemId]);

    const saving = recordOutMutation.isPending;

    const handleSubmit = async (values: HoOutFormValues) => {
        const itemsById = new Map(hoItems.map(item => [item.id, item]));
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
                        message: `Exceeds available stock (${entry.qty})`,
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
            onOpenChange(false);
            onSuccess?.();
        } catch {
            // Error is surfaced via toast and inline Alert
        }
    };

    return (
        <Dialog open={open} onOpenChange={nextOpen => !saving && onOpenChange(nextOpen)}>
            <DialogContent className="sm:max-w-[720px] max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <ArrowUpRight className="h-5 w-5 text-amber-600" />
                        Stock OUT Entry
                    </DialogTitle>
                    <DialogDescription>
                        Issue stock for one or more HO Warehouse items. Quantities are validated against available stock.
                    </DialogDescription>
                </DialogHeader>

                <Separator />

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

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                        <div className="space-y-4">
                            {fields.map((fieldItem, index) => (
                                <div key={fieldItem.id} className="rounded-lg border bg-muted/20 p-4 space-y-4">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                            Item #{index + 1}
                                        </span>
                                        {fields.length > 1 && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="h-7 px-2 text-destructive hover:text-destructive"
                                                onClick={() => remove(index)}
                                                disabled={saving}
                                            >
                                                <Trash2 className="h-4 w-4 mr-1" />
                                                Remove
                                            </Button>
                                        )}
                                    </div>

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

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <FieldWrapper control={form.control} name={`items.${index}.qty`} label="Qty *">
                                            {field => (
                                                <NumberInput
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                    placeholder="Enter quantity to issue"
                                                    min={0.01}
                                                    step="any"
                                                    disabled={saving}
                                                />
                                            )}
                                        </FieldWrapper>

                                        <FieldWrapper control={form.control} name={`items.${index}.amount`} label="Amount">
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
                            ))}

                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full border-dashed"
                                onClick={() => append({ ...EMPTY_ROW })}
                                disabled={saving}
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Add Another Item
                            </Button>
                        </div>

                        <DialogFooter className="pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => onOpenChange(false)}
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
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
};
