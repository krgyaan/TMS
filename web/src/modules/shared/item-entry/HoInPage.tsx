import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, ArrowDownLeft, ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { NumberInput } from "@/components/form/NumberInput";
import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { CompactFileUploader } from "@/components/file-upload/CompactFileUploader";
import { paths } from "@/app/routes/paths";
import { handleQueryError } from "@/lib/react-query";
import { useRecordHoIn } from "@/hooks/api/useHoItems";
import { HO_WAREHOUSE_LABELS, hoInFormSchema, type HoInFormValues, type HoInRowFormValues } from "./helpers/itemEntry.schema";
import type { CreateHoInBatchPayload } from "./helpers/itemEntry.types";

const EMPTY_ROW: HoInRowFormValues = {
    inventoryItemId: null,
    itemLabel: "",
    uom: "",
    qty: null,
    amount: null,
    make: "",
    model: "",
    proof: "",
};

const HoInPage = () => {
    const navigate = useNavigate();
    const recordInMutation = useRecordHoIn();

    const form = useForm<HoInFormValues>({
        resolver: zodResolver(hoInFormSchema),
        defaultValues: {
            proof: "",
            items: [{ ...EMPTY_ROW }],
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

    const saving = recordInMutation.isPending;

    const handleSubmit = async (values: HoInFormValues) => {
        const batchProof = values.proof?.trim() || null;
        const payload: CreateHoInBatchPayload = {
            ...(batchProof ? { proof: batchProof } : {}),
            items: values.items.map(row => ({
                inventoryItemId: row.inventoryItemId!,
                qty: row.qty!,
                amount: row.amount!,
                make: row.make?.trim() || null,
                model: row.model?.trim() || null,
                proof: batchProof,
            })),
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
                <Card>
                    <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                        <div className="space-y-1.5 min-w-0">
                            <CardTitle className="flex flex-wrap items-center gap-2">
                                <ArrowDownLeft className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                                Stock IN Entry
                                <Badge variant="secondary">{fields.length} {fields.length === 1 ? "item" : "items"}</Badge>
                            </CardTitle>
                            <CardDescription>
                                Record incoming stock into {HO_WAREHOUSE_LABELS.HO}. Optionally attach one shared invoice or challan proof for the entire batch.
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
                        {recordInMutation.error && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>{handleQueryError(recordInMutation.error)}</AlertDescription>
                            </Alert>
                        )}

                        {/* Line Item Rows */}
                        <div className="space-y-4">
                            {fields.map((fieldItem, index) => {
                                const rowUom = watchedItems?.[index]?.uom?.trim();
                                return (
                                    <div key={fieldItem.id} className="rounded-lg border bg-muted/15 p-4 space-y-4">
                                        <div className="flex items-center justify-between gap-2">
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
                                                    <Trash2 className="mr-1 h-4 w-4" />
                                                    Remove
                                                </Button>
                                            )}
                                        </div>

                                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                                            <div className="lg:col-span-5">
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
                                                                    form.setValue(`items.${index}.uom`, "");
                                                                    return;
                                                                }
                                                                field.onChange(selected.id);
                                                                form.setValue(
                                                                    `items.${index}.itemLabel`,
                                                                    `${selected.itemCode} — ${selected.itemName}`,
                                                                );
                                                                form.setValue(`items.${index}.uom`, selected.unit || "");
                                                            }}
                                                            placeholder="Search & select item code or name"
                                                            disabled={saving}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                            </div>

                                            <div className="lg:col-span-3">
                                                <FieldWrapper
                                                    control={form.control}
                                                    name={`items.${index}.qty`}
                                                    label={rowUom ? `Qty (${rowUom}) *` : "Qty *"}
                                                >
                                                    {field => (
                                                        <div className="flex items-center gap-2">
                                                            <NumberInput
                                                                value={field.value}
                                                                onChange={field.onChange}
                                                                placeholder="Enter qty"
                                                                min={0.01}
                                                                step="any"
                                                                disabled={saving}
                                                            />
                                                            {rowUom && (
                                                                <Badge variant="outline" className="shrink-0 whitespace-nowrap font-mono text-xs">
                                                                    {rowUom}
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    )}
                                                </FieldWrapper>
                                            </div>

                                            <div className="lg:col-span-4">
                                                <FieldWrapper control={form.control} name={`items.${index}.amount`} label="Amount (INR) *">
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
                                        </div>

                                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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

                        {/* Single Optional Batch Proof Upload */}
                        <div className="rounded-lg border bg-muted/20 p-4">
                            <FieldWrapper
                                control={form.control}
                                name="proof"
                                label="Upload Proof / Document (Optional — applies to all items in this batch)"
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
