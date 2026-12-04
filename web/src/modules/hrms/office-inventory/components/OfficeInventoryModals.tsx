import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { type SubmitHandler, useFieldArray, useForm, useWatch } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { NumberInput } from "@/components/form/NumberInput";
import { SelectField, type SelectOption } from "@/components/form/SelectField";
import { DateInput } from "@/components/form/DateInput";
import { formatINR } from "@/hooks/useINRFormatter";
import { indexById } from "../helpers/officeInventory.mappers";
import {
    ApplianceCleaningFormSchema,
    ApplianceFormSchema,
    ApplianceServiceFormSchema,
    ConsumptionFormSchema,
    EquipmentFormSchema,
    EquipmentLogFormSchema,
    ItemFormSchema,
    PurchaseBulkFormSchema,
    PurchaseEditFormSchema,
    type ApplianceCleaningFormValues,
    type ApplianceFormValues,
    type ApplianceServiceFormValues,
    type ConsumptionFormValues,
    type EquipmentFormValues,
    type EquipmentLogFormValues,
    type ItemFormValues,
    type PurchaseBulkFormValues,
    type PurchaseEditFormValues,
} from "../helpers/officeInventory.schemas";
import { officeInventoryApi } from "../officeInventory.service";
import {
    APPLIANCE_CLEANING_FREQUENCIES,
    APPLIANCE_CLEANING_TYPES,
    APPLIANCE_SERVICE_FREQUENCIES,
    APPLIANCE_STATUSES,
    APPLIANCE_VISIT_TYPES,
    EQUIPMENT_CATEGORIES,
    EQUIPMENT_CONDITIONS,
    EQUIPMENT_MOVEMENT_TYPES,
    ITEM_CATEGORIES,
    type ItemCategory,
    type OfficeAppliance,
    type OfficeApplianceCleaning,
    type OfficeApplianceService,
    type OfficeEquipment,
    type OfficeEquipmentLog,
    type OfficeInventoryConsumption,
    type OfficeInventoryItem,
    type OfficeInventoryPurchase,
} from "../types";
import { formatQty, todayIso } from "../utils";

export type ModalState =
    | { type: "closed" }
    | { type: "item"; editing?: OfficeInventoryItem }
    | { type: "item-detail"; item: OfficeInventoryItem }
    | { type: "purchase"; editing?: OfficeInventoryPurchase; presetItemId?: number }
    | { type: "consumption"; editing?: OfficeInventoryConsumption; presetItemId?: number }
    | { type: "equipment"; editing?: OfficeEquipment }
    | { type: "equipment-log"; editing?: OfficeEquipmentLog }
    | { type: "appliance"; editing?: OfficeAppliance }
    | { type: "appliance-service"; editing?: OfficeApplianceService }
    | { type: "appliance-cleaning"; editing?: OfficeApplianceCleaning };

type Mutations = ReturnType<typeof import("../useOfficeInventory").useOfficeInventoryMutations>;

interface ModalsProps {
    modal: ModalState;
    onClose: () => void;
    items: OfficeInventoryItem[];
    purchases: OfficeInventoryPurchase[];
    equipment: OfficeEquipment[];
    appliances: OfficeAppliance[];
    mutations: Mutations;
}

type PurchaseCategoryScope = "All" | ItemCategory;

const SUPPLIER_PREF_STORAGE_KEY = "hrms-office-inventory-last-suppliers";

const EMPTY_PURCHASE_LINES: PurchaseBulkFormValues["lines"] = [];

const toSelectOptions = (values: readonly string[]): SelectOption[] =>
    values.map(v => ({ id: v, name: v }));

const ITEM_CATEGORY_OPTIONS = toSelectOptions(ITEM_CATEGORIES);
const EQUIPMENT_CATEGORY_OPTIONS = toSelectOptions(EQUIPMENT_CATEGORIES);
const EQUIPMENT_CONDITION_OPTIONS = toSelectOptions(EQUIPMENT_CONDITIONS);
const EQUIPMENT_MOVEMENT_OPTIONS = toSelectOptions(EQUIPMENT_MOVEMENT_TYPES);
const APPLIANCE_SERVICE_FREQ_OPTIONS = toSelectOptions(APPLIANCE_SERVICE_FREQUENCIES);
const APPLIANCE_CLEANING_FREQ_OPTIONS = toSelectOptions(APPLIANCE_CLEANING_FREQUENCIES);
const APPLIANCE_STATUS_OPTIONS = toSelectOptions(APPLIANCE_STATUSES);
const APPLIANCE_VISIT_TYPE_OPTIONS = toSelectOptions(APPLIANCE_VISIT_TYPES);
const APPLIANCE_CLEANING_TYPE_OPTIONS = toSelectOptions(APPLIANCE_CLEANING_TYPES);

function readStoredSuppliersByCategory(): Partial<Record<ItemCategory, string>> {
    try {
        const raw = window.localStorage.getItem(SUPPLIER_PREF_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === "object") {
            return parsed as Partial<Record<ItemCategory, string>>;
        }
    } catch {
        // Ignore storage errors
    }
    return {};
}

function saveStoredSuppliersByCategory(updates: Partial<Record<ItemCategory, string>>) {
    try {
        const current = readStoredSuppliersByCategory();
        window.localStorage.setItem(
            SUPPLIER_PREF_STORAGE_KEY,
            JSON.stringify({ ...current, ...updates })
        );
    } catch {
        // Ignore storage errors
    }
}

// ============================================================================
// 1. ITEM MASTER FORM (React Hook Form + Zod, TenderForm structure)
// ============================================================================

function ItemModalForm({
    editing,
    onClose,
    mutations,
}: {
    editing?: OfficeInventoryItem;
    onClose: () => void;
    mutations: Mutations;
}) {
    const mode = editing ? "edit" : "create";
    const codeReqSeqRef = useRef(0);

    const form = useForm<ItemFormValues>({
        resolver: zodResolver(ItemFormSchema) as never,
        defaultValues: editing
            ? {
                  category: editing.category,
                  itemCode: editing.itemCode,
                  itemName: editing.itemName,
                  unit: editing.unit,
                  minStockLevel: editing.minStockLevel,
                  openingStock: editing.openingStock,
              }
            : {
                  category: "Housekeeping",
                  itemCode: "",
                  itemName: "",
                  unit: "Piece",
                  minStockLevel: 0,
                  openingStock: 0,
              },
    });

    const watchedCategory = useWatch({ control: form.control, name: "category" });

    useEffect(() => {
        if (mode !== "create" || !watchedCategory) return;
        const reqId = ++codeReqSeqRef.current;
        officeInventoryApi
            .getNextItemCode(watchedCategory)
            .then(r => {
                if (codeReqSeqRef.current === reqId) {
                    form.setValue("itemCode", r.code, { shouldValidate: false });
                }
            })
            .catch(() => {});
    }, [mode, watchedCategory, form]);

    const saving = mutations.createItem.isPending || mutations.updateItem.isPending;

    const handleSubmit: SubmitHandler<ItemFormValues> = async values => {
        const payload = {
            category: values.category,
            itemCode: values.itemCode.trim() || undefined,
            itemName: values.itemName.trim(),
            unit: values.unit.trim(),
            minStockLevel: values.minStockLevel ?? 0,
            openingStock: values.openingStock ?? 0,
        };
        if (editing) {
            await mutations.updateItem.mutateAsync({ id: editing.id, data: payload });
        } else {
            await mutations.createItem.mutateAsync(payload);
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <SelectField<ItemFormValues, "category">
                        control={form.control}
                        name="category"
                        label="Category *"
                        options={ITEM_CATEGORY_OPTIONS}
                        placeholder="Select Category"
                        valueType="string"
                    />
                    <FieldWrapper<ItemFormValues, "itemCode">
                        control={form.control}
                        name="itemCode"
                        label="Item Code *"
                    >
                        {field => <Input className="font-mono" placeholder="HK-001" {...field} />}
                    </FieldWrapper>
                    <FieldWrapper<ItemFormValues, "itemName">
                        control={form.control}
                        name="itemName"
                        label="Item Name *"
                    >
                        {field => <Input placeholder="e.g. Floor Cleaner (5L)" {...field} />}
                    </FieldWrapper>
                    <FieldWrapper<ItemFormValues, "unit">
                        control={form.control}
                        name="unit"
                        label="Unit *"
                    >
                        {field => <Input placeholder="Piece / Bottle / Can" {...field} />}
                    </FieldWrapper>
                    <FieldWrapper<ItemFormValues, "minStockLevel">
                        control={form.control}
                        name="minStockLevel"
                        label="Minimum Stock Level"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<ItemFormValues, "openingStock">
                        control={form.control}
                        name="openingStock"
                        label="Opening Stock"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save Changes" : "Add Item"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 2a. BULK PURCHASE FORM (React Hook Form + useFieldArray + Zod)
// ============================================================================

function PurchaseBulkModalForm({
    presetItemId,
    items,
    itemsById,
    latestSupplierByCategory,
    uniqueSuppliers,
    onClose,
    mutations,
}: {
    presetItemId?: number;
    items: OfficeInventoryItem[];
    itemsById: Map<number, OfficeInventoryItem>;
    latestSupplierByCategory: Map<ItemCategory, string>;
    uniqueSuppliers: string[];
    onClose: () => void;
    mutations: Mutations;
}) {
    const [categoryScope, setCategoryScope] = useState<PurchaseCategoryScope>("All");
    const [supplierTouched, setSupplierTouched] = useState(false);

    const form = useForm<PurchaseBulkFormValues>({
        resolver: zodResolver(PurchaseBulkFormSchema) as never,
        defaultValues: {
            purchaseDate: todayIso(),
            supplier: "",
            notes: "",
            lines: [
                {
                    itemId: presetItemId ?? (undefined as unknown as number),
                    qtyPurchased: undefined as unknown as number,
                    rate: 0,
                    notes: "",
                },
            ],
        },
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "lines",
    });

    const watchedLines = useWatch({ control: form.control, name: "lines" }) ?? EMPTY_PURCHASE_LINES;
    const watchedSupplier = useWatch({ control: form.control, name: "supplier" }) ?? "";

    // Options for searchable Item Code SelectField, filtered by categoryScope
    const scopedItemOptions = useMemo<SelectOption[]>(() => {
        const list =
            categoryScope === "All" ? items : items.filter(i => i.category === categoryScope);
        return list.map(item => ({
            id: String(item.id),
            name: `${item.itemCode} — ${item.itemName}`,
            description: `${item.category} · Stock: ${formatQty(item.currentStock)} ${item.unit}`,
        }));
    }, [items, categoryScope]);

    // Auto-fill remembered Supplier/Vendor when switching category filter (e.g., Stationery)
    const handleCategoryScopeChange = useCallback(
        (scope: PurchaseCategoryScope) => {
            setCategoryScope(scope);
            if (!supplierTouched && scope !== "All") {
                const remembered = latestSupplierByCategory.get(scope);
                if (remembered) {
                    form.setValue("supplier", remembered, { shouldValidate: false });
                }
            }
        },
        [supplierTouched, latestSupplierByCategory, form]
    );

    // Also auto-fill supplier on first picked item if supplier is blank and untouched
    useEffect(() => {
        if (supplierTouched || watchedSupplier.trim()) return;
        const firstId = watchedLines[0]?.itemId;
        if (!firstId) return;
        const picked = itemsById.get(Number(firstId));
        if (!picked) return;
        const remembered = latestSupplierByCategory.get(picked.category);
        if (remembered) {
            form.setValue("supplier", remembered, { shouldValidate: false });
        }
    }, [watchedLines, supplierTouched, watchedSupplier, itemsById, latestSupplierByCategory, form]);

    const batchTotalAmount = useMemo(() => {
        let sum = 0;
        for (let i = 0; i < watchedLines.length; i++) {
            const qty = Number(watchedLines[i]?.qtyPurchased) || 0;
            const rate = Number(watchedLines[i]?.rate) || 0;
            sum += qty * rate;
        }
        return sum;
    }, [watchedLines]);

    const addRows = useCallback(
        (count: number) => {
            const batch = Array.from({ length: count }, () => ({
                itemId: undefined as unknown as number,
                qtyPurchased: undefined as unknown as number,
                rate: 0,
                notes: "",
            }));
            append(batch);
        },
        [append]
    );

    const saving = mutations.createPurchasesBulk.isPending;

    const handleSubmit: SubmitHandler<PurchaseBulkFormValues> = async values => {
        const trimmedSupplier = values.supplier?.trim() || null;
        const trimmedSharedNotes = values.notes?.trim() || null;

        const lines = values.lines.map(line => ({
            itemId: Number(line.itemId),
            qtyPurchased: Number(line.qtyPurchased),
            rate: Number(line.rate) || 0,
            notes: line.notes?.trim() || trimmedSharedNotes,
        }));

        await mutations.createPurchasesBulk.mutateAsync({
            purchaseDate: values.purchaseDate,
            supplier: trimmedSupplier,
            notes: trimmedSharedNotes,
            lines,
        });

        if (trimmedSupplier) {
            const catUpdates: Partial<Record<ItemCategory, string>> = {};
            for (let i = 0; i < lines.length; i++) {
                const item = itemsById.get(lines[i].itemId);
                if (item) catUpdates[item.category] = trimmedSupplier;
            }
            saveStoredSuppliersByCategory(catUpdates);
        }
        onClose();
    };

    const rememberedForScope =
        categoryScope !== "All" ? latestSupplierByCategory.get(categoryScope) : undefined;

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <datalist id="oi-supplier-suggestions">
                    {uniqueSuppliers.map(sup => (
                        <option key={sup} value={sup} />
                    ))}
                </datalist>

                {/* Shared Batch Header */}
                <div className="rounded-xl border bg-muted/20 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                        <span className="text-xs font-medium text-muted-foreground">
                            Filter Item Codes by Category:
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {(["All", ...ITEM_CATEGORIES] as PurchaseCategoryScope[]).map(scope => (
                                <Button
                                    key={scope}
                                    type="button"
                                    size="sm"
                                    variant={categoryScope === scope ? "default" : "outline"}
                                    className="h-7 px-2.5 text-xs"
                                    onClick={() => handleCategoryScopeChange(scope)}
                                >
                                    {scope}
                                </Button>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                        <FieldWrapper<PurchaseBulkFormValues, "purchaseDate">
                            control={form.control}
                            name="purchaseDate"
                            label="Purchase Date *"
                        >
                            {field => (
                                <DateInput value={field.value} onChange={field.onChange} />
                            )}
                        </FieldWrapper>

                        <FieldWrapper<PurchaseBulkFormValues, "supplier">
                            control={form.control}
                            name="supplier"
                            label={
                                <span className="flex w-full items-center justify-between gap-2">
                                    <span>Supplier / Vendor (Shared)</span>
                                    {rememberedForScope &&
                                        watchedSupplier !== rememberedForScope && (
                                            <button
                                                type="button"
                                                className="text-xs font-normal text-primary hover:underline"
                                                onClick={() => {
                                                    form.setValue("supplier", rememberedForScope, {
                                                        shouldValidate: false,
                                                    });
                                                    setSupplierTouched(true);
                                                }}
                                            >
                                                Use last {categoryScope} vendor
                                            </button>
                                        )}
                                </span>
                            }
                        >
                            {field => (
                                <Input
                                    list="oi-supplier-suggestions"
                                    placeholder="Applies to all items below"
                                    value={field.value ?? ""}
                                    onChange={e => {
                                        field.onChange(e.target.value);
                                        setSupplierTouched(true);
                                    }}
                                />
                            )}
                        </FieldWrapper>

                        <FieldWrapper<PurchaseBulkFormValues, "notes">
                            control={form.control}
                            name="notes"
                            label="Bill / Invoice Notes (Shared)"
                        >
                            {field => (
                                <Input
                                    placeholder="Invoice no. or common remarks"
                                    {...field}
                                    value={field.value ?? ""}
                                />
                            )}
                        </FieldWrapper>
                    </div>
                </div>

                {/* Multi-Item Lines (useFieldArray) */}
                <div className="rounded-xl border">
                    <div className="hidden grid-cols-12 gap-3 border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground md:grid">
                        <div className="col-span-5">Item Code & Name *</div>
                        <div className="col-span-2">Qty *</div>
                        <div className="col-span-2">Rate (₹) *</div>
                        <div className="col-span-2 text-right">Amount</div>
                        <div className="col-span-1 text-center">Remove</div>
                    </div>

                    <div className="max-h-72 divide-y overflow-y-auto">
                        {fields.map((rowField, index) => {
                            const lineVal = watchedLines[index];
                            const lineItem = lineVal?.itemId
                                ? itemsById.get(Number(lineVal.itemId))
                                : undefined;
                            const lineAmt =
                                (Number(lineVal?.qtyPurchased) || 0) *
                                (Number(lineVal?.rate) || 0);

                            return (
                                <div
                                    key={rowField.id}
                                    className="grid grid-cols-1 items-start gap-3 p-3 md:grid-cols-12"
                                >
                                    <div className="md:col-span-5">
                                        <SelectField
                                            control={form.control}
                                            name={`lines.${index}.itemId`}
                                            label=""
                                            options={scopedItemOptions}
                                            placeholder={`#${index + 1} Choose item code...`}
                                            valueType="number"
                                            descriptionPlacement="below"
                                        />
                                    </div>

                                    <div className="md:col-span-2">
                                        <FieldWrapper
                                            control={form.control}
                                            name={`lines.${index}.qtyPurchased`}
                                            label=""
                                        >
                                            {field => (
                                                <div className="relative">
                                                    <NumberInput
                                                        min={0.01}
                                                        step={0.01}
                                                        placeholder="Qty"
                                                        value={field.value}
                                                        onChange={field.onChange}
                                                        className={lineItem ? "pr-12" : undefined}
                                                    />
                                                    {lineItem && (
                                                        <span className="pointer-events-none absolute right-2 top-2 max-w-11 truncate text-[11px] text-muted-foreground">
                                                            {lineItem.unit}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </FieldWrapper>
                                    </div>

                                    <div className="md:col-span-2">
                                        <FieldWrapper
                                            control={form.control}
                                            name={`lines.${index}.rate`}
                                            label=""
                                        >
                                            {field => (
                                                <NumberInput
                                                    min={0}
                                                    step={0.01}
                                                    placeholder="0.00"
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </div>

                                    <div className="flex h-9 items-center justify-end rounded-md bg-muted/40 px-2.5 text-sm font-semibold tabular-nums md:col-span-2">
                                        {formatINR(lineAmt)}
                                    </div>

                                    <div className="flex items-center justify-end md:col-span-1 md:justify-center">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            className="h-9 w-9 text-muted-foreground hover:text-destructive"
                                            disabled={fields.length === 1 || saving}
                                            onClick={() => remove(index)}
                                            title="Remove row"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-3 py-2.5">
                        <div className="flex items-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => addRows(1)}
                                disabled={saving}
                            >
                                <Plus className="mr-1.5 h-3.5 w-3.5" />
                                Add Item Row
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => addRows(5)}
                                disabled={saving}
                            >
                                + Add 5 Rows
                            </Button>
                        </div>
                        <div className="text-sm">
                            <span className="text-muted-foreground">
                                {fields.length} row{fields.length === 1 ? "" : "s"} · Total:{" "}
                            </span>
                            <strong className="font-semibold tabular-nums">
                                {formatINR(batchTotalAmount)}
                            </strong>
                        </div>
                    </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                            form.reset();
                            setSupplierTouched(false);
                        }}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving
                            ? "Saving..."
                            : fields.length === 1
                              ? "Log Purchase"
                              : `Log ${fields.length} Purchases`}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 2b. SINGLE PURCHASE EDIT FORM (React Hook Form + Zod)
// ============================================================================

function PurchaseEditModalForm({
    editing,
    items,
    itemsById,
    uniqueSuppliers,
    onClose,
    mutations,
}: {
    editing: OfficeInventoryPurchase;
    items: OfficeInventoryItem[];
    itemsById: Map<number, OfficeInventoryItem>;
    uniqueSuppliers: string[];
    onClose: () => void;
    mutations: Mutations;
}) {
    const form = useForm<PurchaseEditFormValues>({
        resolver: zodResolver(PurchaseEditFormSchema) as never,
        defaultValues: {
            purchaseDate: editing.purchaseDate.slice(0, 10),
            itemId: editing.itemId,
            qtyPurchased: editing.qtyPurchased,
            rate: editing.rate,
            supplier: editing.supplier || "",
            notes: editing.notes || "",
        },
    });

    const watchedQty = useWatch({ control: form.control, name: "qtyPurchased" });
    const watchedRate = useWatch({ control: form.control, name: "rate" });
    const amountPreview = (Number(watchedQty) || 0) * (Number(watchedRate) || 0);

    const itemOptions = useMemo<SelectOption[]>(
        () =>
            items.map(i => ({
                id: String(i.id),
                name: `${i.itemCode} — ${i.itemName}`,
                description: `${i.category} · ${i.unit}`,
            })),
        [items]
    );

    const saving = mutations.updatePurchase.isPending;

    const handleSubmit: SubmitHandler<PurchaseEditFormValues> = async values => {
        const trimmedSupplier = values.supplier?.trim() || null;
        await mutations.updatePurchase.mutateAsync({
            id: editing.id,
            data: {
                purchaseDate: values.purchaseDate,
                itemId: Number(values.itemId),
                qtyPurchased: Number(values.qtyPurchased),
                rate: Number(values.rate) || 0,
                supplier: trimmedSupplier,
                notes: values.notes?.trim() || null,
            },
        });
        if (trimmedSupplier) {
            const editedItem = itemsById.get(Number(values.itemId));
            if (editedItem) {
                saveStoredSuppliersByCategory({ [editedItem.category]: trimmedSupplier });
            }
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <datalist id="oi-supplier-suggestions">
                    {uniqueSuppliers.map(sup => (
                        <option key={sup} value={sup} />
                    ))}
                </datalist>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <FieldWrapper<PurchaseEditFormValues, "purchaseDate">
                        control={form.control}
                        name="purchaseDate"
                        label="Date *"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>

                    <SelectField<PurchaseEditFormValues, "itemId">
                        control={form.control}
                        name="itemId"
                        label="Item Code & Name *"
                        options={itemOptions}
                        placeholder="Select item code..."
                        valueType="number"
                        descriptionPlacement="below"
                    />

                    <FieldWrapper<PurchaseEditFormValues, "qtyPurchased">
                        control={form.control}
                        name="qtyPurchased"
                        label="Qty Purchased *"
                    >
                        {field => (
                            <NumberInput
                                min={0.01}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>

                    <FieldWrapper<PurchaseEditFormValues, "rate">
                        control={form.control}
                        name="rate"
                        label="Rate (₹) *"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>

                    <FieldWrapper<PurchaseEditFormValues, "supplier">
                        control={form.control}
                        name="supplier"
                        label="Supplier / Vendor"
                    >
                        {field => (
                            <Input
                                list="oi-supplier-suggestions"
                                placeholder="e.g. CleanKart Supplies"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>

                    <div className="space-y-2">
                        <div className="text-sm font-medium leading-none">Amount (Auto)</div>
                        <div className="flex h-9 items-center rounded-md border bg-muted px-3 text-sm font-semibold tabular-nums">
                            {formatINR(amountPreview)}
                        </div>
                    </div>

                    <FieldWrapper<PurchaseEditFormValues, "notes">
                        control={form.control}
                        name="notes"
                        label="Notes"
                        className="md:col-span-2"
                    >
                        {field => (
                            <Textarea
                                rows={2}
                                placeholder="Invoice no. or remarks"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : "Save Changes"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 3. CONSUMPTION FORM (React Hook Form + Zod)
// ============================================================================

function ConsumptionModalForm({
    editing,
    presetItemId,
    items,
    itemsById,
    onClose,
    mutations,
}: {
    editing?: OfficeInventoryConsumption;
    presetItemId?: number;
    items: OfficeInventoryItem[];
    itemsById: Map<number, OfficeInventoryItem>;
    onClose: () => void;
    mutations: Mutations;
}) {
    const form = useForm<ConsumptionFormValues>({
        resolver: zodResolver(ConsumptionFormSchema) as never,
        defaultValues: editing
            ? {
                  consumptionDate: editing.consumptionDate.slice(0, 10),
                  itemId: editing.itemId,
                  qtyIssued: editing.qtyIssued,
                  issuedTo: editing.issuedTo || "",
                  notes: editing.notes || "",
              }
            : {
                  consumptionDate: todayIso(),
                  itemId: presetItemId ?? items[0]?.id ?? (undefined as unknown as number),
                  qtyIssued: undefined as unknown as number,
                  issuedTo: "",
                  notes: "",
              },
    });

    const watchedItemId = useWatch({ control: form.control, name: "itemId" });
    const selectedItem = watchedItemId ? itemsById.get(Number(watchedItemId)) : undefined;

    const itemOptions = useMemo<SelectOption[]>(
        () =>
            items.map(i => ({
                id: String(i.id),
                name: `${i.itemCode} — ${i.itemName}`,
                description: `Stock: ${formatQty(i.currentStock)} ${i.unit}`,
            })),
        [items]
    );

    const saving = mutations.createConsumption.isPending || mutations.updateConsumption.isPending;

    const handleSubmit: SubmitHandler<ConsumptionFormValues> = async values => {
        const payload = {
            consumptionDate: values.consumptionDate,
            itemId: Number(values.itemId),
            qtyIssued: Number(values.qtyIssued),
            issuedTo: values.issuedTo?.trim() || null,
            notes: values.notes?.trim() || null,
        };
        if (editing) {
            await mutations.updateConsumption.mutateAsync({ id: editing.id, data: payload });
        } else {
            await mutations.createConsumption.mutateAsync(payload);
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <FieldWrapper<ConsumptionFormValues, "consumptionDate">
                        control={form.control}
                        name="consumptionDate"
                        label="Date *"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>

                    <SelectField<ConsumptionFormValues, "itemId">
                        control={form.control}
                        name="itemId"
                        label="Item *"
                        options={itemOptions}
                        placeholder="Select item..."
                        valueType="number"
                        descriptionPlacement="below"
                    />

                    <FieldWrapper<ConsumptionFormValues, "qtyIssued">
                        control={form.control}
                        name="qtyIssued"
                        label={
                            <span>
                                Qty Issued *{" "}
                                {selectedItem && (
                                    <span className="text-xs font-normal text-muted-foreground">
                                        (Avail: {formatQty(selectedItem.currentStock)}{" "}
                                        {selectedItem.unit})
                                    </span>
                                )}
                            </span>
                        }
                    >
                        {field => (
                            <NumberInput
                                min={0.01}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>

                    <FieldWrapper<ConsumptionFormValues, "issuedTo">
                        control={form.control}
                        name="issuedTo"
                        label="Issued To / Department"
                    >
                        {field => (
                            <Input
                                placeholder="e.g. Pantry / Admin / Housekeeping"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>

                    <FieldWrapper<ConsumptionFormValues, "notes">
                        control={form.control}
                        name="notes"
                        label="Notes"
                        className="md:col-span-2"
                    >
                        {field => <Textarea rows={2} {...field} value={field.value ?? ""} />}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save Changes" : "Log Consumption"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 4. EQUIPMENT FORM (React Hook Form + Zod)
// ============================================================================

function EquipmentModalForm({
    editing,
    onClose,
    mutations,
}: {
    editing?: OfficeEquipment;
    onClose: () => void;
    mutations: Mutations;
}) {
    const mode = editing ? "edit" : "create";
    const codeReqSeqRef = useRef(0);

    const form = useForm<EquipmentFormValues>({
        resolver: zodResolver(EquipmentFormSchema) as never,
        defaultValues: editing
            ? {
                  category: editing.category,
                  equipmentCode: editing.equipmentCode,
                  itemName: editing.itemName,
                  unit: editing.unit,
                  location: editing.location || "",
                  openingQty: editing.openingQty,
                  unitCost: editing.unitCost,
                  condition: editing.condition,
                  remarks: editing.remarks || "",
              }
            : {
                  category: "Housekeeping",
                  equipmentCode: "",
                  itemName: "",
                  unit: "Piece",
                  location: "",
                  openingQty: 0,
                  unitCost: 0,
                  condition: "Good",
                  remarks: "",
              },
    });

    const watchedCategory = useWatch({ control: form.control, name: "category" });

    useEffect(() => {
        if (mode !== "create" || !watchedCategory) return;
        const reqId = ++codeReqSeqRef.current;
        officeInventoryApi
            .getNextEquipmentCode(watchedCategory)
            .then(r => {
                if (codeReqSeqRef.current === reqId) {
                    form.setValue("equipmentCode", r.code, { shouldValidate: false });
                }
            })
            .catch(() => {});
    }, [mode, watchedCategory, form]);

    const saving = mutations.createEquipment.isPending || mutations.updateEquipment.isPending;

    const handleSubmit: SubmitHandler<EquipmentFormValues> = async values => {
        const payload = {
            category: values.category,
            equipmentCode: values.equipmentCode.trim() || undefined,
            itemName: values.itemName.trim(),
            unit: values.unit.trim(),
            location: values.location?.trim() || null,
            openingQty: values.openingQty ?? 0,
            unitCost: values.unitCost ?? 0,
            condition: values.condition,
            remarks: values.remarks?.trim() || null,
        };
        if (editing) {
            await mutations.updateEquipment.mutateAsync({ id: editing.id, data: payload });
        } else {
            await mutations.createEquipment.mutateAsync(payload);
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <SelectField<EquipmentFormValues, "category">
                        control={form.control}
                        name="category"
                        label="Category *"
                        options={EQUIPMENT_CATEGORY_OPTIONS}
                        placeholder="Select Category"
                        valueType="string"
                    />
                    <FieldWrapper<EquipmentFormValues, "equipmentCode">
                        control={form.control}
                        name="equipmentCode"
                        label="Equipment Code *"
                    >
                        {field => (
                            <Input className="font-mono" placeholder="EQ-HK-001" {...field} />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentFormValues, "itemName">
                        control={form.control}
                        name="itemName"
                        label="Equipment Name *"
                    >
                        {field => <Input placeholder="e.g. Broom (Soft)" {...field} />}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentFormValues, "unit">
                        control={form.control}
                        name="unit"
                        label="Unit *"
                    >
                        {field => <Input placeholder="Piece" {...field} />}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentFormValues, "location">
                        control={form.control}
                        name="location"
                        label="Location"
                    >
                        {field => (
                            <Input
                                placeholder="e.g. All Floors / Pantry"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>
                    <SelectField<EquipmentFormValues, "condition">
                        control={form.control}
                        name="condition"
                        label="Condition"
                        options={EQUIPMENT_CONDITION_OPTIONS}
                        placeholder="Select Condition"
                        valueType="string"
                    />
                    <FieldWrapper<EquipmentFormValues, "openingQty">
                        control={form.control}
                        name="openingQty"
                        label="Opening Qty"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentFormValues, "unitCost">
                        control={form.control}
                        name="unitCost"
                        label="Unit Cost (₹)"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentFormValues, "remarks">
                        control={form.control}
                        name="remarks"
                        label="Remarks"
                        className="md:col-span-2"
                    >
                        {field => <Textarea rows={2} {...field} value={field.value ?? ""} />}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save Changes" : "Add Equipment"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 5. EQUIPMENT MOVEMENT LOG FORM (React Hook Form + Zod)
// ============================================================================

function EquipmentLogModalForm({
    editing,
    equipment,
    onClose,
    mutations,
}: {
    editing?: OfficeEquipmentLog;
    equipment: OfficeEquipment[];
    onClose: () => void;
    mutations: Mutations;
}) {
    const form = useForm<EquipmentLogFormValues>({
        resolver: zodResolver(EquipmentLogFormSchema) as never,
        defaultValues: editing
            ? {
                  logDate: editing.logDate.slice(0, 10),
                  equipmentId: editing.equipmentId,
                  movementType: editing.movementType,
                  qty: editing.qty,
                  cost: editing.cost,
                  reasonNotes: editing.reasonNotes || "",
                  approvedBy: editing.approvedBy || "",
              }
            : {
                  logDate: todayIso(),
                  equipmentId: equipment[0]?.id ?? (undefined as unknown as number),
                  movementType: "New Purchase",
                  qty: undefined as unknown as number,
                  cost: null,
                  reasonNotes: "",
                  approvedBy: "",
              },
    });

    const equipmentOptions = useMemo<SelectOption[]>(
        () =>
            equipment.map(eq => ({
                id: String(eq.id),
                name: `${eq.equipmentCode} — ${eq.itemName}`,
                description: eq.category,
            })),
        [equipment]
    );

    const saving = mutations.createEquipmentLog.isPending || mutations.updateEquipmentLog.isPending;

    const handleSubmit: SubmitHandler<EquipmentLogFormValues> = async values => {
        const payload = {
            logDate: values.logDate,
            equipmentId: Number(values.equipmentId),
            movementType: values.movementType,
            qty: Number(values.qty),
            cost: values.cost ?? null,
            reasonNotes: values.reasonNotes?.trim() || null,
            approvedBy: values.approvedBy?.trim() || null,
        };
        if (editing) {
            await mutations.updateEquipmentLog.mutateAsync({ id: editing.id, data: payload });
        } else {
            await mutations.createEquipmentLog.mutateAsync(payload);
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <FieldWrapper<EquipmentLogFormValues, "logDate">
                        control={form.control}
                        name="logDate"
                        label="Date *"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>
                    <SelectField<EquipmentLogFormValues, "equipmentId">
                        control={form.control}
                        name="equipmentId"
                        label="Equipment *"
                        options={equipmentOptions}
                        placeholder="Select equipment..."
                        valueType="number"
                        descriptionPlacement="below"
                    />
                    <SelectField<EquipmentLogFormValues, "movementType">
                        control={form.control}
                        name="movementType"
                        label="Movement Type *"
                        options={EQUIPMENT_MOVEMENT_OPTIONS}
                        placeholder="Select Movement Type"
                        valueType="string"
                    />
                    <FieldWrapper<EquipmentLogFormValues, "qty">
                        control={form.control}
                        name="qty"
                        label="Qty *"
                    >
                        {field => (
                            <NumberInput
                                min={0.01}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentLogFormValues, "cost">
                        control={form.control}
                        name="cost"
                        label="Cost (₹)"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                placeholder="Optional"
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentLogFormValues, "approvedBy">
                        control={form.control}
                        name="approvedBy"
                        label="Approved By"
                    >
                        {field => (
                            <Input
                                placeholder="e.g. Admin Head"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<EquipmentLogFormValues, "reasonNotes">
                        control={form.control}
                        name="reasonNotes"
                        label="Reason / Notes"
                        className="md:col-span-2"
                    >
                        {field => <Textarea rows={2} {...field} value={field.value ?? ""} />}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save Changes" : "Log Movement"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 6. APPLIANCE FORM (React Hook Form + Zod)
// ============================================================================

function ApplianceModalForm({
    editing,
    onClose,
    mutations,
}: {
    editing?: OfficeAppliance;
    onClose: () => void;
    mutations: Mutations;
}) {
    const mode = editing ? "edit" : "create";

    const form = useForm<ApplianceFormValues>({
        resolver: zodResolver(ApplianceFormSchema) as never,
        defaultValues: editing
            ? {
                  applianceCode: editing.applianceCode,
                  applianceName: editing.applianceName,
                  brandModel: editing.brandModel || "",
                  location: editing.location || "",
                  purchaseDate: editing.purchaseDate?.slice(0, 10) || "",
                  purchaseCost: editing.purchaseCost,
                  warrantyExpiry: editing.warrantyExpiry?.slice(0, 10) || "",
                  serviceFrequency: editing.serviceFrequency,
                  cleaningFrequency: editing.cleaningFrequency,
                  status: editing.status,
                  discardDate: editing.discardDate?.slice(0, 10) || "",
                  notes: editing.notes || "",
              }
            : {
                  applianceCode: "",
                  applianceName: "",
                  brandModel: "",
                  location: "Pantry",
                  purchaseDate: "",
                  purchaseCost: null,
                  warrantyExpiry: "",
                  serviceFrequency: "Quarterly",
                  cleaningFrequency: "Weekly",
                  status: "In Service",
                  discardDate: "",
                  notes: "",
              },
    });

    const watchedStatus = useWatch({ control: form.control, name: "status" });

    useEffect(() => {
        if (mode !== "create") return;
        let cancelled = false;
        officeInventoryApi
            .getNextApplianceCode()
            .then(r => {
                if (!cancelled) form.setValue("applianceCode", r.code, { shouldValidate: false });
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [mode, form]);

    const saving = mutations.createAppliance.isPending || mutations.updateAppliance.isPending;

    const handleSubmit: SubmitHandler<ApplianceFormValues> = async values => {
        const payload = {
            applianceCode: values.applianceCode.trim() || undefined,
            applianceName: values.applianceName.trim(),
            brandModel: values.brandModel?.trim() || null,
            location: values.location?.trim() || null,
            purchaseDate: values.purchaseDate || null,
            purchaseCost: values.purchaseCost ?? null,
            warrantyExpiry: values.warrantyExpiry || null,
            serviceFrequency: values.serviceFrequency,
            cleaningFrequency: values.cleaningFrequency,
            status: values.status,
            discardDate: values.discardDate || null,
            notes: values.notes?.trim() || null,
        };
        if (editing) {
            await mutations.updateAppliance.mutateAsync({ id: editing.id, data: payload });
        } else {
            await mutations.createAppliance.mutateAsync(payload);
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                    <FieldWrapper<ApplianceFormValues, "applianceCode">
                        control={form.control}
                        name="applianceCode"
                        label="Appliance Code *"
                    >
                        {field => <Input className="font-mono" placeholder="AP-001" {...field} />}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceFormValues, "applianceName">
                        control={form.control}
                        name="applianceName"
                        label="Appliance Name *"
                        className="md:col-span-2"
                    >
                        {field => <Input placeholder="e.g. Refrigerator" {...field} />}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceFormValues, "brandModel">
                        control={form.control}
                        name="brandModel"
                        label="Brand / Model"
                        className="md:col-span-2"
                    >
                        {field => (
                            <Input
                                placeholder="e.g. Samsung 253L Double Door"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceFormValues, "location">
                        control={form.control}
                        name="location"
                        label="Location"
                    >
                        {field => <Input {...field} value={field.value ?? ""} />}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceFormValues, "purchaseDate">
                        control={form.control}
                        name="purchaseDate"
                        label="Purchase Date"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceFormValues, "purchaseCost">
                        control={form.control}
                        name="purchaseCost"
                        label="Purchase Cost (₹)"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceFormValues, "warrantyExpiry">
                        control={form.control}
                        name="warrantyExpiry"
                        label="Warranty / AMC Expiry"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>
                    <SelectField<ApplianceFormValues, "serviceFrequency">
                        control={form.control}
                        name="serviceFrequency"
                        label="Service Frequency"
                        options={APPLIANCE_SERVICE_FREQ_OPTIONS}
                        placeholder="Select Frequency"
                        valueType="string"
                    />
                    <SelectField<ApplianceFormValues, "cleaningFrequency">
                        control={form.control}
                        name="cleaningFrequency"
                        label="Cleaning Frequency"
                        options={APPLIANCE_CLEANING_FREQ_OPTIONS}
                        placeholder="Select Frequency"
                        valueType="string"
                    />
                    <SelectField<ApplianceFormValues, "status">
                        control={form.control}
                        name="status"
                        label="Status"
                        options={APPLIANCE_STATUS_OPTIONS}
                        placeholder="Select Status"
                        valueType="string"
                    />
                    {watchedStatus === "Discarded" && (
                        <FieldWrapper<ApplianceFormValues, "discardDate">
                            control={form.control}
                            name="discardDate"
                            label="Discard Date"
                            className="md:col-span-3"
                        >
                            {field => <DateInput value={field.value} onChange={field.onChange} />}
                        </FieldWrapper>
                    )}
                    <FieldWrapper<ApplianceFormValues, "notes">
                        control={form.control}
                        name="notes"
                        label="Notes"
                        className="md:col-span-3"
                    >
                        {field => <Textarea rows={2} {...field} value={field.value ?? ""} />}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save Changes" : "Add Appliance"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 7. APPLIANCE SERVICE VISIT FORM (React Hook Form + Zod)
// ============================================================================

function ApplianceServiceModalForm({
    editing,
    appliances,
    onClose,
    mutations,
}: {
    editing?: OfficeApplianceService;
    appliances: OfficeAppliance[];
    onClose: () => void;
    mutations: Mutations;
}) {
    const form = useForm<ApplianceServiceFormValues>({
        resolver: zodResolver(ApplianceServiceFormSchema) as never,
        defaultValues: editing
            ? {
                  serviceDate: editing.serviceDate.slice(0, 10),
                  applianceId: editing.applianceId,
                  visitType: editing.visitType,
                  vendorTechnician: editing.vendorTechnician || "",
                  expense: editing.expense,
                  nextServiceDue: editing.nextServiceDue?.slice(0, 10) || "",
                  notes: editing.notes || "",
              }
            : {
                  serviceDate: todayIso(),
                  applianceId: appliances[0]?.id ?? (undefined as unknown as number),
                  visitType: "Routine Service",
                  vendorTechnician: "",
                  expense: 0,
                  nextServiceDue: "",
                  notes: "",
              },
    });

    const applianceOptions = useMemo<SelectOption[]>(
        () =>
            appliances.map(a => ({
                id: String(a.id),
                name: `${a.applianceCode} — ${a.applianceName}`,
                description: a.location ?? undefined,
            })),
        [appliances]
    );

    const saving =
        mutations.createApplianceService.isPending || mutations.updateApplianceService.isPending;

    const handleSubmit: SubmitHandler<ApplianceServiceFormValues> = async values => {
        const payload = {
            serviceDate: values.serviceDate,
            applianceId: Number(values.applianceId),
            visitType: values.visitType,
            vendorTechnician: values.vendorTechnician?.trim() || null,
            expense: values.expense ?? 0,
            nextServiceDue: values.nextServiceDue || null,
            notes: values.notes?.trim() || null,
        };
        if (editing) {
            await mutations.updateApplianceService.mutateAsync({ id: editing.id, data: payload });
        } else {
            await mutations.createApplianceService.mutateAsync(payload);
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <FieldWrapper<ApplianceServiceFormValues, "serviceDate">
                        control={form.control}
                        name="serviceDate"
                        label="Service Date *"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>
                    <SelectField<ApplianceServiceFormValues, "applianceId">
                        control={form.control}
                        name="applianceId"
                        label="Appliance *"
                        options={applianceOptions}
                        placeholder="Select appliance..."
                        valueType="number"
                        descriptionPlacement="below"
                    />
                    <SelectField<ApplianceServiceFormValues, "visitType">
                        control={form.control}
                        name="visitType"
                        label="Visit Type *"
                        options={APPLIANCE_VISIT_TYPE_OPTIONS}
                        placeholder="Select Visit Type"
                        valueType="string"
                    />
                    <FieldWrapper<ApplianceServiceFormValues, "vendorTechnician">
                        control={form.control}
                        name="vendorTechnician"
                        label="Vendor / Technician"
                    >
                        {field => (
                            <Input
                                placeholder="e.g. Kent Service Centre"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceServiceFormValues, "expense">
                        control={form.control}
                        name="expense"
                        label="Expense (₹)"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceServiceFormValues, "nextServiceDue">
                        control={form.control}
                        name="nextServiceDue"
                        label="Next Service Due"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceServiceFormValues, "notes">
                        control={form.control}
                        name="notes"
                        label="Notes"
                        className="md:col-span-2"
                    >
                        {field => <Textarea rows={2} {...field} value={field.value ?? ""} />}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save Changes" : "Log Service Visit"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// 8. APPLIANCE CLEANING LOG FORM (React Hook Form + Zod)
// ============================================================================

function ApplianceCleaningModalForm({
    editing,
    appliances,
    onClose,
    mutations,
}: {
    editing?: OfficeApplianceCleaning;
    appliances: OfficeAppliance[];
    onClose: () => void;
    mutations: Mutations;
}) {
    const form = useForm<ApplianceCleaningFormValues>({
        resolver: zodResolver(ApplianceCleaningFormSchema) as never,
        defaultValues: editing
            ? {
                  cleaningDate: editing.cleaningDate.slice(0, 10),
                  applianceId: editing.applianceId,
                  cleaningType: editing.cleaningType,
                  doneBy: editing.doneBy || "",
                  cost: editing.cost,
                  notes: editing.notes || "",
              }
            : {
                  cleaningDate: todayIso(),
                  applianceId: appliances[0]?.id ?? (undefined as unknown as number),
                  cleaningType: "Routine Cleaning",
                  doneBy: "",
                  cost: 0,
                  notes: "",
              },
    });

    const applianceOptions = useMemo<SelectOption[]>(
        () =>
            appliances.map(a => ({
                id: String(a.id),
                name: `${a.applianceCode} — ${a.applianceName}`,
                description: a.location ?? undefined,
            })),
        [appliances]
    );

    const saving =
        mutations.createApplianceCleaning.isPending || mutations.updateApplianceCleaning.isPending;

    const handleSubmit: SubmitHandler<ApplianceCleaningFormValues> = async values => {
        const payload = {
            cleaningDate: values.cleaningDate,
            applianceId: Number(values.applianceId),
            cleaningType: values.cleaningType,
            doneBy: values.doneBy?.trim() || null,
            cost: values.cost ?? 0,
            notes: values.notes?.trim() || null,
        };
        if (editing) {
            await mutations.updateApplianceCleaning.mutateAsync({ id: editing.id, data: payload });
        } else {
            await mutations.createApplianceCleaning.mutateAsync(payload);
        }
        onClose();
    };

    return (
        <Form {...form}>
            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <FieldWrapper<ApplianceCleaningFormValues, "cleaningDate">
                        control={form.control}
                        name="cleaningDate"
                        label="Cleaning Date *"
                    >
                        {field => <DateInput value={field.value} onChange={field.onChange} />}
                    </FieldWrapper>
                    <SelectField<ApplianceCleaningFormValues, "applianceId">
                        control={form.control}
                        name="applianceId"
                        label="Appliance *"
                        options={applianceOptions}
                        placeholder="Select appliance..."
                        valueType="number"
                        descriptionPlacement="below"
                    />
                    <SelectField<ApplianceCleaningFormValues, "cleaningType">
                        control={form.control}
                        name="cleaningType"
                        label="Cleaning Type *"
                        options={APPLIANCE_CLEANING_TYPE_OPTIONS}
                        placeholder="Select Cleaning Type"
                        valueType="string"
                    />
                    <FieldWrapper<ApplianceCleaningFormValues, "doneBy">
                        control={form.control}
                        name="doneBy"
                        label="Done By"
                    >
                        {field => (
                            <Input
                                placeholder="e.g. Pantry Boy / Housekeeping"
                                {...field}
                                value={field.value ?? ""}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceCleaningFormValues, "cost">
                        control={form.control}
                        name="cost"
                        label="Cost (₹)"
                        className="md:col-span-2"
                    >
                        {field => (
                            <NumberInput
                                min={0}
                                step={0.01}
                                value={field.value}
                                onChange={field.onChange}
                            />
                        )}
                    </FieldWrapper>
                    <FieldWrapper<ApplianceCleaningFormValues, "notes">
                        control={form.control}
                        name="notes"
                        label="Notes"
                        className="md:col-span-2"
                    >
                        {field => <Textarea rows={2} {...field} value={field.value ?? ""} />}
                    </FieldWrapper>
                </div>

                <div className="flex items-center justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => form.reset()}
                        disabled={saving}
                    >
                        Reset
                    </Button>
                    <Button type="submit" disabled={saving}>
                        {saving ? "Saving..." : editing ? "Save Changes" : "Log Cleaning"}
                    </Button>
                </div>
            </form>
        </Form>
    );
}

// ============================================================================
// MODAL ORCHESTRATOR (Mounts only the active React Hook Form dialog)
// ============================================================================

export const OfficeInventoryModals = memo(function OfficeInventoryModals({
    modal,
    onClose,
    items,
    purchases,
    equipment,
    appliances,
    mutations,
}: ModalsProps) {
    const itemsById = useMemo(() => indexById(items), [items]);

    const { latestSupplierByCategory, uniqueSuppliers } = useMemo(() => {
        const byCat = new Map<ItemCategory, string>();
        const supplierSet = new Set<string>();

        for (let i = 0; i < purchases.length; i++) {
            const p = purchases[i];
            const sup = p.supplier?.trim();
            if (!sup) continue;
            supplierSet.add(sup);
            if (!byCat.has(p.category)) byCat.set(p.category, sup);
        }

        const stored = readStoredSuppliersByCategory();
        for (const cat of ITEM_CATEGORIES) {
            const s = stored[cat]?.trim();
            if (s) {
                supplierSet.add(s);
                if (!byCat.has(cat)) byCat.set(cat, s);
            }
        }

        return {
            latestSupplierByCategory: byCat,
            uniqueSuppliers: Array.from(supplierSet),
        };
    }, [purchases]);

    const handleDialogOpenChange = useCallback(
        (open: boolean) => {
            if (!open) onClose();
        },
        [onClose]
    );

    if (modal.type === "closed") {
        return null;
    }

    return (
        <>
            {modal.type === "item" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing
                                    ? `Edit Item (${modal.editing.itemCode})`
                                    : "Add Inventory Item"}
                            </DialogTitle>
                            <DialogDescription>
                                Item code follows HK / PN / ST numbering automatically and can be
                                customized.
                            </DialogDescription>
                        </DialogHeader>
                        <ItemModalForm
                            key={modal.editing?.id ?? "new-item"}
                            editing={modal.editing}
                            onClose={onClose}
                            mutations={mutations}
                        />
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "item-detail" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-md">
                        <DialogHeader>
                            <DialogTitle>{modal.item.itemName}</DialogTitle>
                            <DialogDescription className="font-mono">
                                {modal.item.itemCode} · {modal.item.category}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="grid grid-cols-2 gap-3 text-sm">
                            <div className="rounded-md border bg-muted/30 p-3">
                                <div className="text-xs text-muted-foreground">Current Stock</div>
                                <div className="mt-0.5 text-lg font-bold tabular-nums">
                                    {formatQty(modal.item.currentStock)} {modal.item.unit}
                                </div>
                            </div>
                            <div className="rounded-md border bg-muted/30 p-3">
                                <div className="text-xs text-muted-foreground">Status</div>
                                <div className="mt-1">
                                    <Badge
                                        variant={
                                            modal.item.status === "LOW STOCK"
                                                ? "destructive"
                                                : "secondary"
                                        }
                                    >
                                        {modal.item.status}
                                    </Badge>
                                </div>
                            </div>
                            <div className="rounded-md border p-2.5">
                                <div className="text-xs text-muted-foreground">Opening Stock</div>
                                <div className="font-semibold tabular-nums">
                                    {formatQty(modal.item.openingStock)}
                                </div>
                            </div>
                            <div className="rounded-md border p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Min Stock Level
                                </div>
                                <div className="font-semibold tabular-nums">
                                    {formatQty(modal.item.minStockLevel)}
                                </div>
                            </div>
                            <div className="rounded-md border p-2.5">
                                <div className="text-xs text-muted-foreground">
                                    Total Purchased
                                </div>
                                <div className="font-semibold tabular-nums">
                                    +{formatQty(modal.item.totalPurchased)}
                                </div>
                            </div>
                            <div className="rounded-md border p-2.5">
                                <div className="text-xs text-muted-foreground">Total Consumed</div>
                                <div className="font-semibold tabular-nums">
                                    -{formatQty(modal.item.totalConsumed)}
                                </div>
                            </div>
                        </div>
                        <DialogFooter>
                            <Button onClick={onClose}>Close</Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "purchase" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent
                        className={
                            modal.editing
                                ? "sm:max-w-lg"
                                : "max-h-[92vh] overflow-y-auto sm:max-w-4xl"
                        }
                    >
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing ? "Edit Purchase Entry" : "Log Purchases"}
                            </DialogTitle>
                            {!modal.editing && (
                                <DialogDescription>
                                    Enter purchase date and supplier once, then choose item codes to
                                    log multiple items together.
                                </DialogDescription>
                            )}
                        </DialogHeader>
                        {modal.editing ? (
                            <PurchaseEditModalForm
                                key={modal.editing.id}
                                editing={modal.editing}
                                items={items}
                                itemsById={itemsById}
                                uniqueSuppliers={uniqueSuppliers}
                                onClose={onClose}
                                mutations={mutations}
                            />
                        ) : (
                            <PurchaseBulkModalForm
                                key={`bulk-purchase-${modal.presetItemId ?? "none"}`}
                                presetItemId={modal.presetItemId}
                                items={items}
                                itemsById={itemsById}
                                latestSupplierByCategory={latestSupplierByCategory}
                                uniqueSuppliers={uniqueSuppliers}
                                onClose={onClose}
                                mutations={mutations}
                            />
                        )}
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "consumption" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing
                                    ? "Edit Consumption Entry"
                                    : "Log Consumption / Issue"}
                            </DialogTitle>
                        </DialogHeader>
                        <ConsumptionModalForm
                            key={modal.editing?.id ?? `new-consumption-${modal.presetItemId ?? ""}`}
                            editing={modal.editing}
                            presetItemId={modal.presetItemId}
                            items={items}
                            itemsById={itemsById}
                            onClose={onClose}
                            mutations={mutations}
                        />
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "equipment" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing
                                    ? `Edit Equipment (${modal.editing.equipmentCode})`
                                    : "Add Equipment"}
                            </DialogTitle>
                        </DialogHeader>
                        <EquipmentModalForm
                            key={modal.editing?.id ?? "new-equipment"}
                            editing={modal.editing}
                            onClose={onClose}
                            mutations={mutations}
                        />
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "equipment-log" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing
                                    ? "Edit Equipment Movement"
                                    : "Log Equipment Movement"}
                            </DialogTitle>
                        </DialogHeader>
                        <EquipmentLogModalForm
                            key={modal.editing?.id ?? "new-eq-log"}
                            editing={modal.editing}
                            equipment={equipment}
                            onClose={onClose}
                            mutations={mutations}
                        />
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "appliance" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing
                                    ? `Edit Appliance (${modal.editing.applianceCode})`
                                    : "Add Pantry Appliance"}
                            </DialogTitle>
                        </DialogHeader>
                        <ApplianceModalForm
                            key={modal.editing?.id ?? "new-appliance"}
                            editing={modal.editing}
                            onClose={onClose}
                            mutations={mutations}
                        />
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "appliance-service" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing
                                    ? "Edit Service Visit"
                                    : "Log Service / Maintenance Visit"}
                            </DialogTitle>
                        </DialogHeader>
                        <ApplianceServiceModalForm
                            key={modal.editing?.id ?? "new-service"}
                            editing={modal.editing}
                            appliances={appliances}
                            onClose={onClose}
                            mutations={mutations}
                        />
                    </DialogContent>
                </Dialog>
            )}

            {modal.type === "appliance-cleaning" && (
                <Dialog open onOpenChange={handleDialogOpenChange}>
                    <DialogContent className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>
                                {modal.editing ? "Edit Cleaning Entry" : "Log Appliance Cleaning"}
                            </DialogTitle>
                        </DialogHeader>
                        <ApplianceCleaningModalForm
                            key={modal.editing?.id ?? "new-cleaning"}
                            editing={modal.editing}
                            appliances={appliances}
                            onClose={onClose}
                            mutations={mutations}
                        />
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
});
