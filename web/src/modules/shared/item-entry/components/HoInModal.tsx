import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowDownLeft, Loader2 } from "lucide-react";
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
import { CompactFileUploader } from "@/components/file-upload/CompactFileUploader";
import { handleQueryError } from "@/lib/react-query";
import { useHoItemDropdownOptions, useRecordHoIn } from "@/hooks/api/useHoItems";
import { hoInFormSchema, type HoInFormValues } from "../helpers/itemEntry.schema";
import type { CreateHoInPayload } from "../helpers/itemEntry.types";

interface HoInModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSuccess?: () => void;
}

const DEFAULT_VALUES: HoInFormValues = {
    hoItemId: null,
    qty: null,
    amount: null,
    make: "",
    model: "",
    proof: "",
};

export const HoInModal = ({ open, onOpenChange, onSuccess }: HoInModalProps) => {
    const recordInMutation = useRecordHoIn();

    const form = useForm<HoInFormValues>({
        resolver: zodResolver(hoInFormSchema),
        defaultValues: DEFAULT_VALUES,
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
                const whTag =
                    entry.warehouse === "Project" && entry.projectCode
                        ? `Project: ${entry.projectCode}`
                        : entry.warehouse;
                return {
                    id: String(entry.id),
                    name: `${entry.itemCodeLabel} — ${namePart}`,
                    description: `${whTag} · Current Qty: ${entry.qty}`,
                };
            }),
        [hoItems],
    );

    useEffect(() => {
        if (!open) return;
        form.reset(DEFAULT_VALUES);
        recordInMutation.reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const saving = recordInMutation.isPending;

    const handleSubmit = async (values: HoInFormValues) => {
        if (!values.hoItemId || values.qty === null || values.amount === null) return;

        const payload: CreateHoInPayload = {
            hoItemId: values.hoItemId,
            qty: values.qty,
            amount: values.amount,
            make: values.make?.trim() || null,
            model: values.model?.trim() || null,
            proof: values.proof?.trim() || null,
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
            <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <ArrowDownLeft className="h-5 w-5 text-emerald-600" />
                        Stock IN Entry
                    </DialogTitle>
                    <DialogDescription>
                        Record incoming stock for an existing HO Warehouse item and optionally attach an invoice proof.
                    </DialogDescription>
                </DialogHeader>

                <Separator />

                {recordInMutation.error && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{handleQueryError(recordInMutation.error)}</AlertDescription>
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
                        <FieldWrapper
                            control={form.control}
                            name="hoItemId"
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
                            <FieldWrapper control={form.control} name="qty" label="Qty *">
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

                            <FieldWrapper control={form.control} name="amount" label="Amount *">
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
                            <FieldWrapper control={form.control} name="make" label="Make">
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

                            <FieldWrapper control={form.control} name="model" label="Model">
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
                            name="proof"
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
                                        <ArrowDownLeft className="mr-2 h-4 w-4" />
                                        Record IN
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
