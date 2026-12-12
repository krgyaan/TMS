import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateInventoryItem, useItemCatalog, useItemCodePreview, useItemConversionOptions, useUpdateInventoryItem } from "@/hooks/api/useInventoryItems";
import { handleQueryError } from "@/lib/react-query";
import { paths } from "@/app/routes/paths";
import type { InventoryItem, InventoryItemPayload } from "@/types/inventory-item.types";
import {
    ITEM_CATALOG,
    fieldIsVisible,
    findCatalogItem,
    getAllowedConversionPairs,
    getAllowedUnits,
    getConfiguredHsnCodes,
    getDefaultHsn,
    getDefaultUnit,
    getItemMainCategory,
} from "../helpers/inventoryItem.catalog";
import { type Unit } from "../helpers/inventoryItem.config";
import { buildInventoryItemFormSchema, type InventoryItemFormValues } from "../helpers/inventoryItem.schema";

const formControlClass =
    "h-10 w-full rounded-md border border-slate-400 bg-background px-3 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-slate-600 md:h-9";
const sectionClass = "space-y-3 rounded-lg border bg-card p-3.5 sm:p-4";
const formatPreview = (value: number) => value.toLocaleString("en-IN", { maximumFractionDigits: 6 });
const normalizeFactorText = (value: string) => (value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value);

export type InventoryItemFormProps = { mode: "create"; existingData?: undefined } | { mode: "edit"; existingData: InventoryItem };

export default function InventoryItemForm({ mode, existingData }: InventoryItemFormProps) {
    const isEdit = mode === "edit";
    const item = existingData;
    const itemId = item?.id ?? 0;
    const navigate = useNavigate();
    const catalogQuery = useItemCatalog("master");
    const catalog = catalogQuery.data?.categories ?? ITEM_CATALOG;
    const formSchema = useMemo(() => buildInventoryItemFormSchema(catalog), [catalog]);
    const formSchemaRef = useRef(formSchema);
    formSchemaRef.current = formSchema;
    const form = useForm<InventoryItemFormValues>({
        resolver: ((values: unknown, context: unknown, options: unknown) =>
            (zodResolver(formSchemaRef.current) as (v: unknown, c: unknown, o: unknown) => unknown)(values, context, options)) as never,
        defaultValues: {
            category: "",
            legacyCodeEdit: false,
            itemName: "",
            itemType: "",
            specifications: {},
            description: "",
            unit: "Nos.",
            storedUnit: "",
            conversionEnabled: false,
            conversionUnit: "",
            conversionFactor: "",
            hsnCode: "",
            isActive: true,
        },
    });
    const createItem = useCreateInventoryItem();
    const updateItem = useUpdateInventoryItem();
    const submissionLock = useRef(false);
    const allowNavigation = useRef(false);
    const historyGuardAdded = useRef(false);
    const formUrl = useRef(window.location.href);
    const lastWidth = useRef("");
    const initializedForm = useRef("");
    const legacyCodeCheckFor = useRef("");
    const [unitChangedNotice, setUnitChangedNotice] = useState(false);
    const unit = useWatch({ control: form.control, name: "unit" });
    const categoryName = useWatch({ control: form.control, name: "category" });
    const itemName = useWatch({ control: form.control, name: "itemName" });
    const specifications = useWatch({ control: form.control, name: "specifications" }) || {};
    const conversionEnabled = useWatch({ control: form.control, name: "conversionEnabled" });
    const conversionUnit = useWatch({ control: form.control, name: "conversionUnit" });
    const conversionFactor = useWatch({ control: form.control, name: "conversionFactor" });
    const width = useWatch({ control: form.control, name: "specifications.width" }) || "";
    const isDirty = form.formState.isDirty;
    const category = catalog.find(candidate => candidate.name === categoryName);
    const catalogItem = findCatalogItem(categoryName, itemName, catalog);
    const codePreviewQuery = useItemCodePreview(categoryName, itemName, specifications, Boolean(catalogItem));
    const storedCategory = item ? getItemMainCategory(item.itemName, item.category, catalog) : "";
    const storedSpecifications: Record<string, string> = item
        ? { ...(item.specifications || {}), ...(item.itemType && !item.specifications?.type ? { type: item.itemType } : {}) }
        : {};
    const templateKeys = [...(catalogItem?.codeTemplate || "").matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(match => match[1]);
    const codeFieldsUnchanged = Boolean(
        isEdit &&
        item &&
        categoryName === storedCategory &&
        itemName === item.itemName &&
        templateKeys.every(key => (specifications[key] || "") === (storedSpecifications[key] || ""))
    );
    const itemCodePreview =
        codeFieldsUnchanged && item
            ? item.itemCode
            : codePreviewQuery.data?.message ||
              (catalogItem?.codeTemplate ? "Select all options to generate the code" : itemName ? "ITM sequence assigned on save" : "Select all options to generate the code");
    const typeField = catalogItem?.fields.find(field => field.listColumn === "type");
    const conversionOptionsQuery = useItemConversionOptions(unit, width, conversionEnabled, categoryName, itemName, typeField ? specifications[typeField.key] : undefined);
    const conversionOptions = conversionOptionsQuery.data || [];
    const selectedConversion = conversionOptions.find(option => option.to === conversionUnit);
    const saving = createItem.isPending || updateItem.isPending;
    const allowedConversionPairs = getAllowedConversionPairs(categoryName, itemName, specifications, catalog);
    const conversionApplicable =
        allowedConversionPairs === undefined ? !["Nos.", "Can", "Pair", "Pairs", "Set"].includes(unit) : allowedConversionPairs.some(pair => pair.from === unit);

    useEffect(() => {
        if (isEdit && item) {
            if (initializedForm.current === `edit-${itemId}`) return;
            const editCategory = getItemMainCategory(item.itemName, item.category, catalog);
            form.reset({
                category: editCategory,
                legacyCodeEdit: false,
                itemName: item.itemName,
                itemType: item.itemType || "",
                specifications: storedSpecifications,
                description: item.description || "",
                unit: item.unit as Unit,
                storedUnit: item.unit,
                conversionEnabled: Boolean(item.conversionUnit),
                conversionUnit: item.conversionUnit || "",
                conversionFactor: item.conversionFactor || "",
                hsnCode: item.hsnCode || "",
                isActive: item.isActive,
            });
            lastWidth.current = item.specifications?.width || "";
            initializedForm.current = `edit-${itemId}`;
            formUrl.current = window.location.href;
            setUnitChangedNotice(false);
        } else if (!isEdit && initializedForm.current !== "new") {
            form.reset({
                category: "",
                legacyCodeEdit: false,
                itemName: "",
                itemType: "",
                specifications: {},
                description: "",
                unit: "Nos.",
                storedUnit: "",
                conversionEnabled: false,
                conversionUnit: "",
                conversionFactor: "",
                hsnCode: "",
                isActive: true,
            });
            lastWidth.current = "";
            initializedForm.current = "new";
            formUrl.current = window.location.href;
            setUnitChangedNotice(false);
        }
    }, [isEdit, itemId, item, form]);

    useEffect(() => {
        if (!isEdit || !item || !codeFieldsUnchanged || !codePreviewQuery.isSuccess || legacyCodeCheckFor.current === String(item.id)) return;
        const storedCatalogItem = findCatalogItem(storedCategory, item.itemName, catalog);
        form.setValue("legacyCodeEdit", Boolean(storedCatalogItem?.codeTemplate && codePreviewQuery.data.itemCode !== item.itemCode), { shouldDirty: false });
        legacyCodeCheckFor.current = String(item.id);
    }, [isEdit, item, codeFieldsUnchanged, codePreviewQuery.isSuccess, codePreviewQuery.data, storedCategory, catalog, form]);

    useEffect(() => {
        if (!catalogItem) return;
        for (const field of catalogItem.fields) {
            if (!fieldIsVisible(specifications, field) && specifications[field.key]) {
                form.setValue(`specifications.${field.key}`, "", { shouldValidate: true });
            }
        }
    }, [catalogItem, specifications, form]);

    useEffect(() => {
        if (!catalogItem) return;
        const units = getAllowedUnits(categoryName, itemName, specifications, catalog);
        if (!units.includes(unit)) {
            const nextUnit = getDefaultUnit(categoryName, itemName, specifications, catalog);
            form.setValue("unit", nextUnit as Unit, { shouldDirty: true, shouldValidate: true });
            form.setValue("conversionEnabled", false, { shouldDirty: true });
            form.setValue("conversionUnit", "", { shouldDirty: true });
            form.setValue("conversionFactor", "", { shouldDirty: true });
        }
    }, [catalogItem, categoryName, itemName, specifications, unit, catalog, form]);

    useEffect(() => {
        if (!catalogItem?.defaultHsnByField) return;
        const nextHsn = getDefaultHsn(categoryName, itemName, specifications, catalog);
        if (!nextHsn) return;
        const currentHsn = form.getValues("hsnCode")?.trim() || "";
        const knownHsnCodes = getConfiguredHsnCodes(categoryName, itemName, catalog);
        if (!currentHsn || knownHsnCodes.includes(currentHsn)) {
            if (currentHsn !== nextHsn) {
                form.setValue("hsnCode", nextHsn, { shouldDirty: true, shouldValidate: true });
            }
        }
    }, [catalogItem, categoryName, itemName, specifications, catalog, form]);

    useEffect(() => {
        if (!conversionEnabled || width !== (form.getValues("specifications.width") || "") || width === lastWidth.current) return;
        if (conversionUnit && conversionOptionsQuery.isLoading) return;
        if (selectedConversion?.factorMode === "width" && selectedConversion.factor !== null) {
            form.setValue("conversionFactor", String(selectedConversion.factor), { shouldDirty: true, shouldValidate: true });
        }
        lastWidth.current = width;
    }, [width, conversionUnit, conversionEnabled, selectedConversion, conversionOptionsQuery.isLoading, form]);

    useEffect(() => {
        if (isDirty && !historyGuardAdded.current) {
            window.history.pushState({ ...(window.history.state || {}), itemMasterFormGuard: true }, "", formUrl.current);
            historyGuardAdded.current = true;
        }
        const handlePopState = (event: PopStateEvent) => {
            if (allowNavigation.current) {
                allowNavigation.current = false;
                historyGuardAdded.current = false;
                return;
            }
            if (!historyGuardAdded.current) return;
            event.stopImmediatePropagation();
            if (isDirty && !window.confirm("Discard unsaved item changes?")) {
                window.history.pushState({ ...(window.history.state || {}), itemMasterFormGuard: true }, "", formUrl.current);
                return;
            }
            allowNavigation.current = true;
            window.history.back();
        };
        window.addEventListener("popstate", handlePopState, true);
        return () => window.removeEventListener("popstate", handlePopState, true);
    }, [isDirty]);

    useEffect(() => {
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            if (!isDirty || allowNavigation.current) return;
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", handleBeforeUnload);
        return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    }, [isDirty]);

    const leavePage = () => {
        if (isDirty && !window.confirm("Discard unsaved item changes?")) return;
        allowNavigation.current = true;
        navigate(paths.master.itemMaster, { replace: true });
    };

    const handleUnitChange = (nextUnit: Unit) => {
        if (nextUnit !== unit) {
            form.setValue("unit", nextUnit, { shouldDirty: true, shouldValidate: true });
            const nextApplicable =
                allowedConversionPairs === undefined ? !["Nos.", "Can", "Pair", "Pairs", "Set"].includes(nextUnit) : allowedConversionPairs.some(pair => pair.from === nextUnit);
            if (!nextApplicable) form.setValue("conversionEnabled", false, { shouldDirty: true });
            form.setValue("conversionUnit", "", { shouldDirty: true, shouldValidate: true });
            form.setValue("conversionFactor", "", { shouldDirty: true, shouldValidate: true });
            lastWidth.current = width;
            setUnitChangedNotice(true);
            form.clearErrors(["conversionUnit", "conversionFactor"]);
        }
    };

    const handleConversionChange = (nextUnit: string) => {
        form.setValue("conversionUnit", nextUnit, { shouldDirty: true, shouldValidate: true });
        const option = conversionOptions.find(candidate => candidate.to === nextUnit);
        form.setValue("conversionFactor", option?.factor === null || option?.factor === undefined ? "" : String(option.factor), { shouldDirty: true, shouldValidate: true });
    };

    const onValid = async (values: InventoryItemFormValues) => {
        if (submissionLock.current) return;
        submissionLock.current = true;
        try {
            const selectedOption = values.conversionEnabled ? conversionOptions.find(option => option.to === values.conversionUnit) : undefined;
            if (values.conversionEnabled && values.conversionUnit && !selectedOption) {
                form.setError("conversionUnit", { type: "validate", message: "This stored conversion is not an allowed pair. Choose another target or No conversion." });
                return;
            }
            if (
                values.conversionEnabled &&
                selectedOption?.factorMode === "manual" &&
                (!/^(?:\d+(?:\.\d{0,6})?|\.\d{1,6})$/.test(normalizeFactorText(values.conversionFactor)) || Number(values.conversionFactor) <= 0)
            ) {
                form.setError("conversionFactor", { type: "validate", message: "Enter a positive factor with up to 6 decimals." });
                return;
            }
            const visibleSpecifications = Object.fromEntries(
                Object.entries(values.specifications).filter(([key, value]) => {
                    const field = catalogItem?.fields.find(candidate => candidate.key === key);
                    if (!field) return values.legacyCodeEdit && Boolean(value.trim());
                    return fieldIsVisible(values.specifications, field) && Boolean(value.trim());
                })
            );
            const payload: InventoryItemPayload = {
                category: values.category,
                modelNumber: isEdit ? (item?.modelNumber ?? null) : null,
                itemName: values.itemName,
                itemType: typeField ? values.specifications[typeField.key] || null : values.itemType?.trim() || null,
                specifications: visibleSpecifications,
                description: values.description?.trim() || null,
                unit: values.unit,
                conversionUnit: values.conversionEnabled ? values.conversionUnit || null : null,
                conversionFactor: values.conversionEnabled && values.conversionUnit ? values.conversionFactor : null,
                hsnCode: values.hsnCode.trim(),
                isActive: values.isActive,
                ...(!isEdit ? { makeBrand: null } : {}),
            };
            if (isEdit) await updateItem.mutateAsync({ id: itemId, data: payload });
            else await createItem.mutateAsync(payload);
            allowNavigation.current = true;
            navigate(paths.master.itemMaster, { replace: true });
        } catch (error) {
            form.setError("root.server", { message: handleQueryError(error) });
        } finally {
            submissionLock.current = false;
        }
    };

    const onInvalid = () => {
        requestAnimationFrame(() => {
            const firstInvalid = document.querySelector<HTMLElement>('[aria-invalid="true"]');
            firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
            firstInvalid?.focus({ preventScroll: true });
        });
    };

    const errors = form.formState.errors;
    const errorMessage = errors.root?.server?.message;
    const storedWidthMismatch = Boolean(
        item &&
        item.conversionUnit === conversionUnit &&
        unit === item.unit &&
        item.specifications?.width === width &&
        selectedConversion?.factorMode === "width" &&
        Number(item.conversionFactor) !== Number(selectedConversion.factor)
    );
    const storedFixedMismatch = Boolean(
        item && item.conversionUnit === conversionUnit && selectedConversion?.factorMode === "fixed" && Number(item.conversionFactor) !== Number(selectedConversion.factor)
    );
    const storedPairInvalid = Boolean(
        item?.conversionUnit &&
        conversionUnit === item.conversionUnit &&
        unit === item.unit &&
        !conversionOptions.some(option => option.to === conversionUnit) &&
        !conversionOptionsQuery.isLoading
    );
    const factorNumber = Number(conversionFactor);
    const showPreview = conversionEnabled && conversionUnit && Number.isFinite(factorNumber) && factorNumber > 0;

    return (
        <div className="mx-auto max-w-5xl space-y-3 pb-16">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p className="text-xs text-muted-foreground">Settings / Item Master</p>
                    <div className="flex flex-wrap items-baseline gap-2.5">
                        <h1 className="text-xl font-semibold">{isEdit ? "Edit Item" : "Add Item"}</h1>
                        <span className="text-xs text-muted-foreground">{isEdit && item ? item.itemCode : "Create a shared item."}</span>
                    </div>
                </div>
                <Button type="button" variant="outline" size="sm" className="h-9" onClick={leavePage}>
                    <ArrowLeft className="mr-1.5 h-4 w-4" />
                    Back
                </Button>
            </div>
            {errorMessage && (
                <Alert variant="destructive">
                    <AlertDescription>{errorMessage}</AlertDescription>
                </Alert>
            )}
            <form
                onSubmit={event => event.preventDefault()}
                onKeyDown={event => {
                    const target = event.target as HTMLInputElement;
                    if (event.key === "Enter" && target.tagName === "INPUT" && target.type !== "checkbox" && target.type !== "submit") event.preventDefault();
                }}
                className="space-y-3"
            >
                <section className={sectionClass}>
                    <div>
                        <h2 className="text-sm font-semibold">Item details</h2>
                        <p className="text-xs text-muted-foreground">Choose a category, item name, and HSN code. Item code is auto-generated.</p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <FormField label="Category" required error={errors.category?.message}>
                            <select
                                className={formControlClass}
                                aria-invalid={Boolean(errors.category)}
                                {...form.register("category", {
                                    onChange: () => {
                                        form.setValue("itemName", "", { shouldDirty: true, shouldValidate: true });
                                        form.setValue("itemType", "", { shouldDirty: true });
                                        form.setValue("specifications", {}, { shouldDirty: true });
                                        form.setValue("hsnCode", "", { shouldDirty: true });
                                    },
                                })}
                            >
                                <option value="">Select category</option>
                                {catalog.map(option => (
                                    <option key={option.name} value={option.name}>
                                        {option.name}
                                    </option>
                                ))}
                            </select>
                        </FormField>
                        <FormField label="Item Name" required error={errors.itemName?.message}>
                            <select
                                className={formControlClass}
                                aria-invalid={Boolean(errors.itemName)}
                                disabled={!category}
                                {...form.register("itemName", {
                                    onChange: event => {
                                        form.setValue("itemType", "", { shouldDirty: true });
                                        form.setValue("specifications", {}, { shouldDirty: true });
                                        const selected = category?.items.find(candidate => candidate.name === event.target.value);
                                        if (selected) form.setValue("unit", getDefaultUnit(categoryName, selected.name, {}, catalog) as Unit, { shouldDirty: true });
                                        const nextHsn = selected ? getDefaultHsn(categoryName, selected.name, {}, catalog) || "" : "";
                                        form.setValue("hsnCode", nextHsn, { shouldDirty: true, shouldValidate: Boolean(nextHsn) });
                                    },
                                })}
                            >
                                <option value="">Select item name</option>
                                {isEdit &&
                                    item &&
                                    itemName === item.itemName &&
                                    category?.name === categoryName &&
                                    !category.items.some(option => option.name === item.itemName) && <option value={item.itemName}>{item.itemName} (legacy name)</option>}
                                {category && (
                                    <optgroup label={category.name}>
                                        {category.items.map(option => (
                                            <option key={option.name} value={option.name} disabled={option.pending}>
                                                {option.pending ? `${option.name} (pending finalization)` : option.name}
                                            </option>
                                        ))}
                                    </optgroup>
                                )}
                            </select>
                        </FormField>
                        <FormField
                            label="HSN Code"
                            required
                            helper={getDefaultHsn(categoryName, itemName, specifications, catalog) ? "Prefilled (4–8 digits)" : "4–8 digits"}
                            error={errors.hsnCode?.message}
                        >
                            <Input inputMode="numeric" maxLength={8} className={formControlClass} aria-invalid={Boolean(errors.hsnCode)} {...form.register("hsnCode")} />
                        </FormField>
                        <div className="min-w-0 space-y-1">
                            <Label className="text-sm font-medium">Item Code</Label>
                            <output className="flex min-h-10 items-center break-all rounded-md border bg-muted/40 px-3 py-1.5 text-sm font-medium md:min-h-9" aria-live="polite">
                                {itemCodePreview}
                            </output>
                        </div>
                        {catalogItem?.legacyTypes && (
                            <FormField label="Type" error={errors.itemType?.message}>
                                <select className={formControlClass} aria-invalid={Boolean(errors.itemType)} {...form.register("itemType")}>
                                    <option value="">Select type</option>
                                    {catalogItem.legacyTypes.map(type => (
                                        <option key={type} value={type}>
                                            {type}
                                        </option>
                                    ))}
                                </select>
                            </FormField>
                        )}
                    </div>
                </section>

                <section className={sectionClass}>
                    <div>
                        <h2 className="text-sm font-semibold">Specifications</h2>
                        <p className="text-xs text-muted-foreground">Measurable or descriptive properties for this item.</p>
                    </div>
                    {catalogItem ? (
                        catalogItem.fields.filter(field => fieldIsVisible(specifications, field)).length > 0 ? (
                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                {catalogItem.fields
                                    .filter(field => fieldIsVisible(specifications, field))
                                    .map(field => {
                                        const error = errors.specifications?.[field.key]?.message;
                                        const name = `specifications.${field.key}` as const;
                                        const selectedOption = field.options?.find(option => option.value === specifications[field.key]);
                                        const helper = selectedOption?.helper;
                                        return (
                                            <FormField
                                                key={field.key}
                                                label={field.listColumn === "type" ? "Type" : field.label}
                                                required={field.required}
                                                helper={helper}
                                                error={error}
                                            >
                                                {field.options ? (
                                                    <select className={formControlClass} aria-invalid={Boolean(error)} {...form.register(name)}>
                                                        <option value="">Select {field.label}</option>
                                                        {isEdit &&
                                                            storedSpecifications[field.key] &&
                                                            !field.options.some(option => option.value === storedSpecifications[field.key]) && (
                                                                <option value={storedSpecifications[field.key]}>{storedSpecifications[field.key]} (legacy)</option>
                                                            )}
                                                        {field.options.map(option => (
                                                            <option key={option.value} value={option.value}>
                                                                {option.value}
                                                            </option>
                                                        ))}
                                                    </select>
                                                ) : (
                                                    <div className="relative">
                                                        <Input
                                                            type={field.kind === "number" ? "number" : "text"}
                                                            min={field.min}
                                                            max={field.max}
                                                            step={field.integer ? "1" : field.kind === "number" ? "any" : undefined}
                                                            maxLength={field.kind === "text" ? 200 : undefined}
                                                            className={`${formControlClass} ${field.suffix ? "pr-14" : ""}`}
                                                            aria-invalid={Boolean(error)}
                                                            {...form.register(name)}
                                                        />
                                                        {field.suffix && (
                                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                                                                {field.suffix}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </FormField>
                                        );
                                    })}
                            </div>
                        ) : (
                            <p className="text-xs text-muted-foreground">No additional specifications required for this item.</p>
                        )
                    ) : (
                        <p className="text-xs text-muted-foreground">Choose an item name to see its specification fields.</p>
                    )}
                </section>

                <section className={sectionClass}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-sm font-semibold">Unit &amp; conversion</h2>
                            <p className="text-xs text-muted-foreground">Base unit and optional secondary conversion.</p>
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                className="h-4 w-4"
                                disabled={!conversionApplicable && !conversionEnabled}
                                {...form.register("conversionEnabled", {
                                    onChange: event => {
                                        if (!event.target.checked) {
                                            form.setValue("conversionUnit", "", { shouldDirty: true });
                                            form.setValue("conversionFactor", "", { shouldDirty: true });
                                            form.clearErrors(["conversionUnit", "conversionFactor"]);
                                        }
                                    },
                                })}
                            />
                            Add unit conversion
                            {!conversionApplicable && <span className="text-xs text-muted-foreground">(N/A for {unit})</span>}
                        </label>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <FormField label="Unit" required error={errors.unit?.message}>
                            <select className={formControlClass} aria-invalid={Boolean(errors.unit)} value={unit} onChange={event => handleUnitChange(event.target.value as Unit)}>
                                {getAllowedUnits(categoryName, itemName, specifications, catalog).map(value => (
                                    <option key={value} value={value}>
                                        {value}
                                    </option>
                                ))}
                            </select>
                        </FormField>
                        {conversionEnabled && (
                            <>
                                <FormField label="Convert to" required error={errors.conversionUnit?.message}>
                                    <select
                                        className={formControlClass}
                                        aria-invalid={Boolean(errors.conversionUnit)}
                                        value={conversionUnit}
                                        onChange={event => handleConversionChange(event.target.value)}
                                    >
                                        <option value="">Select unit</option>
                                        {item?.conversionUnit && !conversionOptions.some(option => option.to === item.conversionUnit) && (
                                            <option value={item.conversionUnit}>{item.conversionUnit} (stored pair)</option>
                                        )}
                                        {conversionOptions.map(option => (
                                            <option key={option.to} value={option.to}>
                                                {option.to}
                                            </option>
                                        ))}
                                    </select>
                                </FormField>
                                {conversionUnit && (
                                    <FormField
                                        label="Factor"
                                        required
                                        helper={
                                            selectedConversion?.factorMode === "manual" && (unit === "Kg" || unit === "RMtr" || unit === "Sq. Mtr.")
                                                ? unit === "Kg"
                                                    ? "Weight per metre for this exact item."
                                                    : "Factor for this item."
                                                : selectedConversion?.factorMode === "width"
                                                  ? "Calculated from width."
                                                  : selectedConversion?.factorMode === "fixed"
                                                    ? "Fixed rule."
                                                    : "Positive factor (up to 6 decimals)."
                                        }
                                        error={errors.conversionFactor?.message}
                                    >
                                        <Input
                                            type="number"
                                            inputMode="decimal"
                                            min="0"
                                            step={selectedConversion?.factorMode === "manual" ? "0.000001" : "any"}
                                            className={formControlClass}
                                            aria-invalid={Boolean(errors.conversionFactor)}
                                            readOnly={selectedConversion?.factorMode !== "manual"}
                                            {...form.register("conversionFactor")}
                                        />
                                    </FormField>
                                )}
                            </>
                        )}
                    </div>
                    {conversionEnabled && conversionUnit && conversionOptionsQuery.isLoading && <p className="text-xs text-muted-foreground">Loading valid conversions…</p>}
                    {conversionEnabled && conversionUnit && conversionOptionsQuery.error && (
                        <Alert variant="destructive">
                            <AlertDescription>Unable to load conversion rules. Retry by changing the unit.</AlertDescription>
                        </Alert>
                    )}
                    {conversionEnabled && conversionUnit && !conversionOptionsQuery.isLoading && !selectedConversion && (
                        <Alert variant="destructive">
                            <AlertDescription>This saved conversion pair is invalid. Choose a valid target.</AlertDescription>
                        </Alert>
                    )}
                    {conversionEnabled && storedPairInvalid && (
                        <Alert variant="destructive">
                            <AlertDescription>The stored conversion pair is invalid. Its saved values are shown until you choose a valid pair.</AlertDescription>
                        </Alert>
                    )}
                    {conversionEnabled && storedWidthMismatch && (
                        <Alert>
                            <AlertDescription>
                                The saved factor ({item?.conversionFactor}) differs from the factor derived from Width ({selectedConversion?.factor}). The stored value remains
                                loaded; saving will recalculate it from Width.
                            </AlertDescription>
                        </Alert>
                    )}
                    {conversionEnabled && storedFixedMismatch && (
                        <Alert>
                            <AlertDescription>
                                The saved factor ({item?.conversionFactor}) differs from the fixed rule ({selectedConversion?.factor}). The stored value remains loaded; saving will
                                recalculate it.
                            </AlertDescription>
                        </Alert>
                    )}
                    {showPreview && conversionUnit && (
                        <p className="rounded-md bg-muted/50 px-3 py-2 text-xs" aria-live="polite">
                            1 {unit} = {formatPreview(factorNumber)} {conversionUnit}, 1 {conversionUnit} = {formatPreview(1 / factorNumber)} {unit}
                        </p>
                    )}
                    {unitChangedNotice && (
                        <Alert>
                            <AlertDescription>Unit changed. The previous conversion and factor were cleared.</AlertDescription>
                        </Alert>
                    )}
                </section>

                <section className={sectionClass}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-sm font-semibold">Description &amp; availability</h2>
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" className="h-4 w-4 rounded border-slate-400" {...form.register("isActive")} />
                            Active item
                        </label>
                    </div>
                    <FormField label="Description" helper="Optional, up to 500 characters." error={errors.description?.message}>
                        <textarea
                            rows={2}
                            maxLength={500}
                            className="min-h-16 w-full resize-y rounded-md border border-slate-400 bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-slate-600"
                            aria-invalid={Boolean(errors.description)}
                            {...form.register("description")}
                        />
                    </FormField>
                </section>

                <div className="sticky bottom-0 z-10 flex items-center justify-end gap-2.5 rounded-lg border bg-background/95 px-4 py-2.5 shadow-sm backdrop-blur">
                    <Button type="button" variant="outline" className="h-9" disabled={saving} onClick={leavePage}>
                        Cancel
                    </Button>
                    <Button type="button" className="h-9 min-w-28" onClick={() => void form.handleSubmit(onValid, onInvalid)()} disabled={saving || submissionLock.current}>
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {isEdit ? "Save changes" : "Save item"}
                    </Button>
                </div>
            </form>
        </div>
    );
}

function FormField({ label, required, helper, error, children }: { label: string; required?: boolean; helper?: string; error?: string; children: ReactNode }) {
    const id = useId();
    const control = isValidElement(children) ? cloneElement(children, { id, "aria-describedby": error ? `${id}-error` : undefined } as Record<string, unknown>) : children;
    return (
        <div className="min-w-0 space-y-1">
            <Label htmlFor={id} className="text-sm font-medium">
                {label}
                {required && (
                    <span className="ml-1 text-destructive" aria-hidden="true">
                        *
                    </span>
                )}
            </Label>
            {control}
            {error ? (
                <p id={`${id}-error`} className="text-xs text-red-600 dark:text-red-400" role="alert">
                    {error}
                </p>
            ) : null}
            {helper ? <p className="text-xs text-muted-foreground">{helper}</p> : null}
        </div>
    );
}
