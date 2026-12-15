import { useEffect } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowDownLeft, Loader2, Plus, Trash2 } from "lucide-react";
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
import { NumberInput } from "@/components/form/NumberInput";
import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { CompactFileUploader } from "@/components/file-upload/CompactFileUploader";
import { handleQueryError } from "@/lib/react-query";
import { useRecordHoIn } from "@/hooks/api/useHoItems";
import { hoInFormSchema, type HoInFormValues, type HoInRowFormValues } from "../helpers/itemEntry.schema";
import type { CreateHoInBatchPayload } from "../helpers/itemEntry.types";

interface HoInModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSuccess?: () => void;
}

const EMPTY_ROW: HoInRowFormValues = {
    inventoryItemId: null,
    itemLabel: "",
    qty: null,
    amount: null,
    make: "",
    model: "",
    proof: "",
};

const DEFAULT_VALUES: HoInFormValues = {
    items: [{ ...EMPTY_ROW }],
};

export const HoInModal = ({ open, onOpenChange, onSuccess }: HoInModalProps) => {
    const recordInMutation = useRecordHoIn();

    const form = useForm<HoInFormValues>({
        resolver: zodResolver(hoInFormSchema),
        defaultValues: DEFAULT_VALUES,
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const watchedItems = useWatch({
        control: form.control,
        name: "items",
    });

    useEffect(() => {
        if (!open) return;
        form.reset({ items: [{ ...EMPTY_ROW }] });
        recordInMutation.reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const saving = recordInMutation.isPending;

    const handleSubmit = async (values: HoInFormValues) => {
        const payload: CreateHoInBatchPayload = {
            items: values.items.map(row => ({
                inventoryItemId: row.inventoryItemId!,
                qty: row.qty!,
                amount: row.amount!,
                make: row.make?.trim() || null,
                model: row.model?.trim() || null,
                proof: row.proof?.trim() || null,
            })),
        };

        try {
            await recordInMutation.mutateAsync(payload);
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
                        <ArrowDownLeft className="h-5 w-5 text-emerald-600" />
                        Stock IN Entry
                    </DialogTitle>
                    <DialogDescription>
                        Record incoming stock for one or more items from Item Master and optionally attach invoice proofs.
                    </DialogDescription>
                </DialogHeader>

                <Separator />

                {recordInMutation.error && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{handleQueryError(recordInMutation.error)}</AlertDescription>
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
                                        name={`items.${index}.inventoryItemId`}
                                        label="Item *"
                                    >
                                        {field => (
                                            <ItemCodeCombobox
                                                value={watchedItems?.[index]?.itemLabel || null}
                                                onSelect={selected => {
                                                    if (!selected) {
                                                        field.onChange(null);
                                                        form.setValue(`items.${index}.itemLabel`, "");
                                                        return;
                                                    }
                                                    field.onChange(selected.id);
                                                    form.setValue(
                                                        `items.${index}.itemLabel`,
                                                        `${selected.itemCode} — ${selected.itemName}`,
                                                    );
                                                }}
                                                placeholder="Search & select item code or name"
                                                disabled={saving}
                                            />
                                        )}
                                    </FieldWrapper>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <FieldWrapper control={form.control} name={`items.${index}.qty`} label="Qty *">
                                            {field => (
                                                <NumberInput
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                    placeholder="Enter quantity"
                                                    min={0.01}
                                                    step="any"
                                                    disabled={saving}
                                                />
                                            )}
                                        </FieldWrapper>

                                        <FieldWrapper control={form.control} name={`items.${index}.amount`} label="Amount *">
                                            {field => (
                                                <NumberInput
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                    placeholder="Enter amount (INR)"
                                                    min={0}
                                                    step="any"
                                                    disabled={saving}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <FieldWrapper control={form.control} name={`items.${index}.make`} label="Make">
                                            {field => (
                                                <Input
                                                    {...field}
                                                    value={field.value ?? ""}
                                                    placeholder="e.g., Daikin, Schneider"
                                                    maxLength={255}
                                                    disabled={saving}
                                                />
                                            )}
                                        </FieldWrapper>

                                        <FieldWrapper control={form.control} name={`items.${index}.model`} label="Model">
                                            {field => (
                                                <Input
                                                    {...field}
                                                    value={field.value ?? ""}
                                                    placeholder="e.g., FXFQ100A"
                                                    maxLength={255}
                                                    disabled={saving}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </div>

                                    <FieldWrapper
                                        control={form.control}
                                        name={`items.${index}.proof`}
                                        label="Proof"
                                        description="Optional invoice or delivery challan (PDF, JPG, PNG, DOC, XLS — max 10 MB)"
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
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
};
