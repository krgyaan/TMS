import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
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
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { SelectField, type SelectOption } from "@/components/form/SelectField";
import { NumberInput } from "@/components/form/NumberInput";
import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { handleQueryError } from "@/lib/react-query";
import { cn } from "@/lib/utils";
import { useCreateHoItem, useHoProjectOptions, useUpdateHoItem } from "@/hooks/api/useHoItems";
import { HO_WAREHOUSE_LABELS, HO_WAREHOUSE_OPTIONS, buildHoItemFormSchema, type HoItemFormValues } from "../helpers/itemEntry.schema";
import type { CreateHoItemPayload, HoItemRow, UpdateHoItemPayload } from "../helpers/itemEntry.types";
import { AlertCircle, Loader2, Pencil, Plus } from "lucide-react";

interface ItemEntryModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    item: HoItemRow | null;
    onSuccess?: () => void;
}

const DEFAULT_VALUES: HoItemFormValues = {
    itemCode: null,
    itemDescription: "",
    warehouse: "HO",
    projectId: null,
    qty: null,
    price: null,
};

export const ItemEntryModal = ({ open, onOpenChange, item, onSuccess }: ItemEntryModalProps) => {
    const isEdit = item !== null;
    const createMutation = useCreateHoItem();
    const updateMutation = useUpdateHoItem();
    const [selectedItemCodeLabel, setSelectedItemCodeLabel] = useState("");

    const formSchema = useMemo(() => buildHoItemFormSchema(isEdit), [isEdit]);

    const form = useForm<HoItemFormValues>({
        resolver: zodResolver(formSchema),
        defaultValues: DEFAULT_VALUES,
    });

    const selectedWarehouse = useWatch({
        control: form.control,
        name: "warehouse",
    });

    const isProjectWarehouse = selectedWarehouse === "Project";

    const {
        data: projects = [],
        isLoading: isProjectsLoading,
        isError: isProjectsError,
        refetch: refetchProjects,
    } = useHoProjectOptions(open && isProjectWarehouse);

    const projectOptions = useMemo<SelectOption[]>(
        () =>
            projects.map(project => {
                const namePart = project.projectName?.trim() || `Project #${project.id}`;
                const codePart = project.projectCode?.trim() || "";
                return {
                    id: String(project.id),
                    name: codePart ? `${namePart} (${codePart})` : namePart,
                    description: codePart || undefined,
                };
            }),
        [projects],
    );

    useEffect(() => {
        if (!open) return;

        if (item) {
            form.reset({
                itemCode: item.itemCode,
                itemDescription: item.itemDescription,
                warehouse: item.warehouse,
                projectId: item.warehouse === "Project" ? item.projectId : null,
                qty: item.qty,
                price: item.price,
            });
            setSelectedItemCodeLabel(item.itemCodeLabel);
        } else {
            form.reset(DEFAULT_VALUES);
            setSelectedItemCodeLabel("");
        }

        createMutation.reset();
        updateMutation.reset();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, item]);

    useEffect(() => {
        if (selectedWarehouse === "HO") {
            if (form.getValues("projectId") !== null) {
                form.setValue("projectId", null, { shouldValidate: false });
            }
            form.clearErrors("projectId");
        }
    }, [selectedWarehouse, form]);

    const saving = createMutation.isPending || updateMutation.isPending;
    const mutationError = createMutation.error ?? updateMutation.error;

    const handleSubmit = async (values: HoItemFormValues) => {
        if (values.itemCode === null || values.price === null) {
            return;
        }

        try {
            if (isEdit && item) {
                const payload: UpdateHoItemPayload = {
                    itemCode: values.itemCode,
                    itemDescription: values.itemDescription.trim(),
                    warehouse: values.warehouse,
                    projectId: values.warehouse === "Project" ? (values.projectId ?? null) : null,
                    price: values.price,
                };
                await updateMutation.mutateAsync({ id: item.id, data: payload });
            } else {
                if (values.qty === null) {
                    return;
                }
                const payload: CreateHoItemPayload = {
                    itemCode: values.itemCode,
                    itemDescription: values.itemDescription.trim(),
                    warehouse: values.warehouse,
                    projectId: values.warehouse === "Project" ? (values.projectId ?? null) : null,
                    qty: values.qty,
                    price: values.price,
                };
                await createMutation.mutateAsync(payload);
            }
            onOpenChange(false);
            onSuccess?.();
        } catch {
            // Toast notification is handled in the mutation hook
        }
    };

    return (
        <Dialog open={open} onOpenChange={nextOpen => !saving && onOpenChange(nextOpen)}>
            <DialogContent className="sm:max-w-[540px] p-0 gap-0 overflow-hidden">
                <DialogHeader className="px-6 pt-6 pb-4">
                    <div className="flex items-start gap-4">
                        <div
                            className={cn(
                                "flex h-11 w-11 shrink-0 items-center justify-center rounded-full",
                                isEdit
                                    ? "bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400"
                                    : "bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400",
                            )}
                        >
                            {isEdit ? <Pencil className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
                        </div>
                        <div className="space-y-1 flex-1">
                            <DialogTitle className="text-lg">
                                {isEdit ? "Edit Item Entry" : "Add Item Entry"}
                            </DialogTitle>
                            <DialogDescription className="text-sm">
                                {isEdit
                                    ? "Update item details, warehouse assignment, or price."
                                    : `Enter item details and assign stock to ${HO_WAREHOUSE_LABELS.HO} or ${HO_WAREHOUSE_LABELS.Project}.`}
                            </DialogDescription>
                        </div>
                        {isEdit && item && (
                            <Badge variant="secondary" className="font-mono text-xs shrink-0">
                                ID: {item.id}
                            </Badge>
                        )}
                    </div>
                </DialogHeader>

                <Separator />

                <div className="px-6 py-5 max-h-[calc(100vh-260px)] overflow-y-auto">
                    {mutationError && (
                        <Alert variant="destructive" className="mb-5">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{handleQueryError(mutationError)}</AlertDescription>
                        </Alert>
                    )}

                    <Form {...form}>
                        <form
                            id="ho-item-entry-form"
                            onSubmit={form.handleSubmit(handleSubmit)}
                            className="space-y-4"
                        >
                            <FieldWrapper
                                control={form.control}
                                name="itemCode"
                                label={
                                    <span>
                                        Item Code <span className="text-destructive">*</span>
                                    </span>
                                }
                            >
                                {field => (
                                    <ItemCodeCombobox
                                        value={selectedItemCodeLabel}
                                        disabled={saving}
                                        placeholder="Select item code from Item Master"
                                        onSelect={selected => {
                                            if (!selected) {
                                                field.onChange(null);
                                                setSelectedItemCodeLabel("");
                                                return;
                                            }
                                            field.onChange(selected.id);
                                            setSelectedItemCodeLabel(selected.itemCode);
                                            if (!form.getValues("itemDescription").trim()) {
                                                form.setValue("itemDescription", selected.itemName, {
                                                    shouldDirty: true,
                                                    shouldValidate: true,
                                                });
                                            }
                                        }}
                                    />
                                )}
                            </FieldWrapper>

                            <FieldWrapper
                                control={form.control}
                                name="itemDescription"
                                label={
                                    <span>
                                        Item Description <span className="text-destructive">*</span>
                                    </span>
                                }
                            >
                                {field => (
                                    <Input
                                        placeholder="Enter item description"
                                        maxLength={500}
                                        disabled={saving}
                                        value={field.value}
                                        onChange={field.onChange}
                                        onBlur={field.onBlur}
                                    />
                                )}
                            </FieldWrapper>

                            <SelectField
                                control={form.control}
                                name="warehouse"
                                label={
                                    <span>
                                        Warehouse <span className="text-destructive">*</span>
                                    </span>
                                }
                                options={[...HO_WAREHOUSE_OPTIONS]}
                                placeholder="Select warehouse"
                                valueType="string"
                                disabled={saving}
                            />

                            {isProjectWarehouse && (
                                <div className="space-y-2">
                                    <SelectField
                                        control={form.control}
                                        name="projectId"
                                        label={
                                            <span>
                                                Project <span className="text-destructive">*</span>
                                            </span>
                                        }
                                        options={projectOptions}
                                        placeholder={
                                            isProjectsLoading
                                                ? "Loading projects..."
                                                : "Select project (Name / Code)"
                                        }
                                        valueType="number"
                                        descriptionPlacement="below"
                                        disabled={saving || isProjectsLoading}
                                    />
                                    {isProjectsError && (
                                        <div className="flex items-center justify-between text-xs text-destructive">
                                            <span>Failed to load projects.</span>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="h-7 px-2 text-xs"
                                                onClick={() => void refetchProjects()}
                                            >
                                                Retry
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className={cn("grid grid-cols-1 gap-4", !isEdit && "sm:grid-cols-2")}>
                                {!isEdit && (
                                    <FieldWrapper
                                        control={form.control}
                                        name="qty"
                                        label={
                                            <span>
                                                Quantity (Qty) <span className="text-destructive">*</span>
                                            </span>
                                        }
                                    >
                                        {field => (
                                            <NumberInput
                                                placeholder="0.00"
                                                min="0.01"
                                                step="0.01"
                                                disabled={saving}
                                                value={field.value}
                                                onChange={value => field.onChange(value)}
                                                onBlur={field.onBlur}
                                            />
                                        )}
                                    </FieldWrapper>
                                )}

                                <FieldWrapper
                                    control={form.control}
                                    name="price"
                                    label={
                                        <span>
                                            Price (INR) <span className="text-destructive">*</span>
                                        </span>
                                    }
                                >
                                    {field => (
                                        <NumberInput
                                            placeholder="0.00"
                                            min="0"
                                            step="0.01"
                                            disabled={saving}
                                            value={field.value}
                                            onChange={value => field.onChange(value)}
                                            onBlur={field.onBlur}
                                        />
                                    )}
                                </FieldWrapper>
                            </div>
                        </form>
                    </Form>
                </div>

                <Separator />

                <DialogFooter className="px-6 py-4 bg-muted/30">
                    <div className="flex items-center justify-between w-full">
                        <p className="text-xs text-muted-foreground hidden sm:block">
                            <span className="text-destructive">*</span> Required field
                        </p>
                        <div className="flex gap-2 ml-auto">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => onOpenChange(false)}
                                disabled={saving}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                form="ho-item-entry-form"
                                disabled={saving}
                                className="min-w-[120px]"
                            >
                                {saving ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        {isEdit ? "Saving..." : "Adding..."}
                                    </>
                                ) : isEdit ? (
                                    "Save Changes"
                                ) : (
                                    "Add Item"
                                )}
                            </Button>
                        </div>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

export default ItemEntryModal;
