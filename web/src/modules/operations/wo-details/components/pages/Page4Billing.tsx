import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { FileUploader } from "@/components/file-upload";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, ExternalLink, MapPin, Package, Plus, Receipt, Trash2, Truck, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFieldArray, useForm, useWatch, type Resolver } from "react-hook-form";

import { FieldWrapper } from "@/components/form/FieldWrapper";
import { SelectField } from "@/components/form/SelectField";
import { useAutoSave } from "@/hooks/api/useWoDetails";
import { useUpdateWoBasicDetail } from "@/hooks/api/useWoBasicDetails";
import { parseFileArray } from "@/lib/utils";
import { resolveFileUrl } from "@/modules/operations/helpers/resolveFileUrl";
import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { WizardNavigation } from "@/modules/operations/wo-details/components/WizardNavigation";
import { WIZARD_CONFIG, GST_OPTIONS, ORDER_NATURE_OPTIONS, YES_NO_OPTIONS } from "@/modules/operations/wo-details/helpers/constants";
import { Page4FormSchema } from "@/modules/operations/wo-details/helpers/woDetail.schema";
import type { WoBasicDetail } from "@/modules/operations/types/wo.types";
import { formToApi } from "../../helpers/woDetail.mapper";

import NumberInput from "@/components/form/NumberInput";
import type { BOQItem, Page4FormValues, PageFormProps } from "@/modules/operations/wo-details/helpers/woDetail.types";
import { ProductsCsvImportDialog } from "@/modules/operations/products-csv/ProductsCsvImportDialog";
import { WO_DETAILS_BOQ_CSV, type ProductsCsvRow } from "@/modules/operations/products-csv/productsCsv";
import { isBlankBoqItem, mapProductsCsvRowsToBoqItems } from "../../helpers/woBoqCsv";

interface Page4BillingProps extends PageFormProps {
    initialData?: Partial<Page4FormValues>;
    basicDetail?: WoBasicDetail | null;
}

const defaultBoqItem: BOQItem = {
    srNo: 1,
    inventoryItemId: null,
    itemCode: "",
    itemDescription: "",
    hsnSac: "",
    unit: "",
    quantity: 0,
    rate: 0,
    gstRate: 0,
};

const defaultAddress: NonNullable<Page4FormValues["billingAddresses"]>[number] = {
    srNos: "all",
    customerName: "",
    address: "",
    gst: "",
};

interface BoqTotals {
    basic: number;
    gst: number;
    total: number;
}

const roundCurrency = (value: number): number => Number(value.toFixed(2));

const calculateBasicAmount = (quantity: number | undefined, rate = 0): number =>
    roundCurrency((quantity ?? 0) * (rate ?? 0));

const calculateGstAmount = (basicAmount: number, gstRate = 0): number =>
    roundCurrency((basicAmount * (gstRate ?? 0)) / 100);

const calculateRowTotals = (quantity: number | undefined, rate = 0, gstRate = 0): BoqTotals => {
    const basic = calculateBasicAmount(quantity, rate);
    const gst = calculateGstAmount(basic, gstRate);
    return { basic, gst, total: roundCurrency(basic + gst) };
};

const calculateBoqTotals = (items: BOQItem[] | undefined): BoqTotals =>
    (items ?? []).reduce<BoqTotals>(
        (acc, item) => {
            const row = calculateRowTotals(item.quantity, item.rate, item.gstRate);
            return {
                basic: roundCurrency(acc.basic + row.basic),
                gst: roundCurrency(acc.gst + row.gst),
                total: roundCurrency(acc.total + row.total),
            };
        },
        { basic: 0, gst: 0, total: 0 }
    );

const formatAmount = (value: number): string =>
    `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Page4Billing({ woDetailId, initialData, basicDetail, onSaveDraft, onSaveDraftOnly, onSkip, onBack, isSaving }: Page4BillingProps) {
    const [csvOpenFor, setCsvOpenFor] = useState<"billingBoq" | "buybackBoq" | null>(null);
    const hasInitializedRef = useRef(Boolean(initialData));
    const form = useForm<Page4FormValues>({
        resolver: zodResolver(Page4FormSchema) as Resolver<Page4FormValues>,
        defaultValues: {
            orderNature: initialData?.orderNature ?? (basicDetail?.orderNature as Page4FormValues["orderNature"]) ?? "",
            buybackBoqApplicable: initialData?.buybackBoqApplicable ?? "false",
            billingBoq: initialData?.billingBoq?.length ? initialData.billingBoq : [defaultBoqItem],
            buybackBoq: initialData?.buybackBoq || [],
            billingAddresses: initialData?.billingAddresses?.length ? initialData.billingAddresses : [defaultAddress],
            shippingAddresses: initialData?.shippingAddresses?.length ? initialData.shippingAddresses : [defaultAddress],
        },
    });

    const woDraftFiles = parseFileArray(basicDetail?.woDraft);
    const sapPoFiles = parseFileArray(basicDetail?.sapPoUpload);
    const updateBasicDetail = useUpdateWoBasicDetail();
    const needsSapPoUpload =
        basicDetail?.poReceivedStatus === "not_received" &&
        sapPoFiles.length === 0;

    const handleSapPoUpload = useCallback(
        async (files: string[]) => {
            if (!basicDetail?.id || files.length === 0) return;
            try {
                await updateBasicDetail.mutateAsync({
                    id: basicDetail.id,
                    data: {
                        sapPoUpload: JSON.stringify(files),
                        poReceivedStatus: "received",
                    },
                });
            } catch {
                // The mutation hook surfaces the error via toast.
            }
        },
        [basicDetail?.id, updateBasicDetail],
    );

    const {
        fields: billingBoqFields,
        append: appendBillingBoq,
        remove: removeBillingBoq,
    } = useFieldArray({ control: form.control, name: "billingBoq" });

    const {
        fields: buybackBoqFields,
        append: appendBuybackBoq,
        remove: removeBuybackBoq,
    } = useFieldArray({ control: form.control, name: "buybackBoq" });

    const {
        fields: billingAddressFields,
        append: appendBillingAddress,
        remove: removeBillingAddress,
    } = useFieldArray({ control: form.control, name: "billingAddresses" });

    const {
        fields: shippingAddressFields,
        append: appendShippingAddress,
        remove: removeShippingAddress,
    } = useFieldArray({ control: form.control, name: "shippingAddresses" });

    const { autoSave, isSaving: isAutoSaving } = useAutoSave(woDetailId, 4, true, 4000, formToApi.page4);

    const watchBillingBoq = useWatch({ control: form.control, name: "billingBoq" });
    const watchBuybackBoq = useWatch({ control: form.control, name: "buybackBoq" });
    const watchBuybackBoqApplicable = useWatch({ control: form.control, name: "buybackBoqApplicable" });

    const billingTotals = useMemo(() => calculateBoqTotals(watchBillingBoq), [watchBillingBoq]);

    const buybackTotals = useMemo(() => calculateBoqTotals(watchBuybackBoq), [watchBuybackBoq]);

    const importBoqRows = (namePrefix: "billingBoq" | "buybackBoq", rows: ProductsCsvRow[]) => {
        const items = form.getValues(namePrefix) ?? [];
        const blankIndexes = items.flatMap((item, index) => (isBlankBoqItem(item) ? [index] : []));
        const existingItems = items.filter((item) => !isBlankBoqItem(item));
        const firstSrNo =
            existingItems.reduce((highest, item, index) => Math.max(highest, item.srNo ?? index + 1), 0) + 1;
        const importedItems = mapProductsCsvRowsToBoqItems(rows, firstSrNo);

        if (namePrefix === "billingBoq") {
            if (blankIndexes.length > 0) removeBillingBoq(blankIndexes);
            appendBillingBoq(importedItems);
        } else {
            if (blankIndexes.length > 0) removeBuybackBoq(blankIndexes);
            appendBuybackBoq(importedItems);
        }
    };

    useEffect(() => {
        const subscription = form.watch((values) => {
            if (values) autoSave(values);
        });
        return () => subscription.unsubscribe();
    }, [form, autoSave]);

    useEffect(() => {
        if (!initialData || hasInitializedRef.current) return;
        hasInitializedRef.current = true;
        form.reset({
            orderNature: form.getValues("orderNature") ?? "",
            buybackBoqApplicable: initialData.buybackBoqApplicable ?? "false",
            billingBoq: initialData.billingBoq?.length ? initialData.billingBoq : [defaultBoqItem],
            buybackBoq: initialData.buybackBoq || [],
            billingAddresses: initialData.billingAddresses?.length ? initialData.billingAddresses : [defaultAddress],
            shippingAddresses: initialData.shippingAddresses?.length ? initialData.shippingAddresses : [defaultAddress],
        });
    }, [initialData, form]);

    useEffect(() => {
        if (!basicDetail?.orderNature) return;
        if (!form.getValues("orderNature")) {
            form.setValue("orderNature", basicDetail.orderNature as Page4FormValues["orderNature"]);
        }
    }, [basicDetail?.orderNature, form]);

    const handleSaveAndContinue = useCallback(async () => {
        const valid = await form.trigger(["billingBoq", "buybackBoq"]);
        if (!valid) return;
        const errors = await onSaveDraft(form.getValues());
        if (errors?.length) {
            for (const err of errors) {
                form.setError(err.field as any, { message: err.message });
            }
        }
    }, [onSaveDraft, form]);

    const handleSaveDraftOnly = useCallback(async () => {
        const errors = await onSaveDraftOnly(form.getValues());
        if (errors?.length) {
            for (const err of errors) {
                form.setError(err.field as any, { message: err.message });
            }
        }
    }, [onSaveDraftOnly, form]);

    const renderBoqTable = (
        fields: typeof billingBoqFields,
        namePrefix: "billingBoq" | "buybackBoq",
        onRemove: (index: number) => void,
        onAdd: () => void,
        onImport: () => void,
        totals: BoqTotals,
        title: string,
        minRows: number = 0
    ) => (
        <div>
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
                <Package className="h-4 w-4 text-muted-foreground" />
                {title}
            </h3>
            <div className="border rounded-lg overflow-x-auto">
                <table className="w-full text-sm min-w-[1500px]">
                    <thead className="bg-muted">
                        <tr>
                            <th className="p-3 text-left w-16">Sr. No.</th>
                            <th className="p-3 text-left min-w-[180px]">Item Code *</th>
                            <th className="p-3 text-left min-w-[200px]">Item Description</th>
                            <th className="p-3 text-left w-32">HSN/SAC</th>
                            <th className="p-3 text-left w-24">Qty</th>
                            <th className="p-3 text-left w-24">Unit</th>
                            <th className="p-3 text-left w-28">Rate</th>
                            <th className="p-3 text-left w-40">Basic Amount</th>
                            <th className="p-3 text-left w-28">GST %age</th>
                            <th className="p-3 text-left w-36">GST Amount</th>
                            <th className="p-3 text-left w-36">Total Amount</th>
                            <th className="p-3 text-left w-12"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {fields.map((field, index) => {
                            const watchedItems = namePrefix === "billingBoq" ? watchBillingBoq : watchBuybackBoq;
                            const quantity = watchedItems?.[index]?.quantity;
                            const rate = watchedItems?.[index]?.rate;
                            const gstRate = watchedItems?.[index]?.gstRate;
                            const rowTotals = calculateRowTotals(quantity, rate, gstRate);

                            return (
                                <tr key={field.id}>
                                    <td className="p-2">
                                        <FieldWrapper control={form.control} name={`${namePrefix}.${index}.srNo`} label="">
                                            {(field) => <NumberInput min={1} {...field} className="h-8 text-xs w-16" />}
                                        </FieldWrapper>
                                    </td>
                                    <td className="p-2">
                                        <FieldWrapper control={form.control} name={`${namePrefix}.${index}.itemCode`} label="">
                                            {() => (
                                                <ItemCodeCombobox
                                                    value={watchedItems?.[index]?.itemCode}
                                                    allowClear={false}
                                                    onSelect={(item) => {
                                                        if (!item) return;
                                                        const prefix = `${namePrefix}.${index}` as const;
                                                        form.setValue(`${prefix}.inventoryItemId`, item.id, { shouldDirty: true });
                                                        form.setValue(`${prefix}.itemCode`, item.itemCode, { shouldDirty: true, shouldValidate: true });
                                                        form.setValue(`${prefix}.hsnSac`, item.hsnCode ?? "", { shouldDirty: true });
                                                        if (!watchedItems?.[index]?.unit?.trim()) {
                                                            form.setValue(`${prefix}.unit`, item.unit ?? "", { shouldDirty: true });
                                                        }
                                                        if (!watchedItems?.[index]?.itemDescription?.trim()) {
                                                            form.setValue(`${prefix}.itemDescription`, item.itemName, { shouldDirty: true });
                                                        }
                                                    }}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </td>
                                    <td className="p-2">
                                        <FieldWrapper control={form.control} name={`${namePrefix}.${index}.itemDescription`} label="">
                                            {(field) => <Input {...field} placeholder="Item description" className="h-8 text-xs" />}
                                        </FieldWrapper>
                                    </td>
                                    <td className="p-2">
                                        <FieldWrapper control={form.control} name={`${namePrefix}.${index}.hsnSac`} label="">
                                            {(field) => <Input {...field} value={field.value ?? ""} readOnly={Boolean(watchedItems?.[index]?.inventoryItemId)} placeholder="HSN/SAC" className="h-8 text-xs font-mono" />}
                                        </FieldWrapper>
                                    </td>
                                    <td className="p-2">
                                        <FieldWrapper control={form.control} name={`${namePrefix}.${index}.quantity`} label="">
                                            {(field) => <NumberInput min={0} step={0.01} className="h-8 text-xs text-right" {...field} />}
                                        </FieldWrapper>
                                    </td>
                                    <td className="p-2">
                                        <FieldWrapper control={form.control} name={`${namePrefix}.${index}.unit`} label="">
                                            {(field) => (
                                                <Input
                                                    {...field}
                                                    value={field.value ?? ""}
                                                    maxLength={20}
                                                    placeholder="e.g. NOS"
                                                    className="h-8 text-xs"
                                                />
                                            )}
                                        </FieldWrapper>
                                    </td>
                                    <td className="p-2">
                                        <FieldWrapper control={form.control} name={`${namePrefix}.${index}.rate`} label="">
                                            {(field) => <NumberInput min={0} step={0.01} className="h-8 text-xs text-right" {...field} />}
                                        </FieldWrapper>
                                    </td>
                                    <td className="p-2">
                                        <span className="text-sm font-medium tabular-nums">{formatAmount(rowTotals.basic)}</span>
                                    </td>
                                    <td className="p-2">
                                        <SelectField
                                            control={form.control}
                                            name={`${namePrefix}.${index}.gstRate`}
                                            label=""
                                            options={GST_OPTIONS}
                                            placeholder="GST"
                                            valueType="number"
                                        />
                                    </td>
                                    <td className="p-2">
                                        <span className="text-sm font-medium tabular-nums text-blue-600">{formatAmount(rowTotals.gst)}</span>
                                    </td>
                                    <td className="p-2">
                                        <span className="text-sm font-semibold tabular-nums">{formatAmount(rowTotals.total)}</span>
                                    </td>
                                    <td className="p-2">
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            type="button"
                                            onClick={() => onRemove(index)}
                                            disabled={fields.length <= minRows}
                                            className="text-destructive"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </Button>
                                    </td>
                                </tr>
                            );
                        })}
                        {fields.length === 0 && (
                            <tr>
                                <td colSpan={12} className="p-4 text-center text-muted-foreground">
                                    No items. Add one using the button below.
                                </td>
                            </tr>
                        )}
                    </tbody>
                    {fields.length > 0 && (
                        <tfoot className="bg-muted/50">
                            <tr>
                                <td colSpan={7} className="p-3 text-right font-semibold">Total:</td>
                                <td className="p-3 font-semibold tabular-nums">{formatAmount(totals.basic)}</td>
                                <td></td>
                                <td className="p-3 font-semibold tabular-nums text-blue-600">{formatAmount(totals.gst)}</td>
                                <td className="p-3 font-bold tabular-nums">{formatAmount(totals.total)}</td>
                                <td></td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={onImport}>
                    <Upload className="h-4 w-4 mr-2" />
                    Import CSV
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={onAdd}>
                    <Plus className="h-4 w-4 mr-2" />
                    Add Row
                </Button>
            </div>
        </div>
    );

    const renderAddressSection = (
        fields: typeof billingAddressFields,
        namePrefix: "billingAddresses" | "shippingAddresses",
        onRemove: (index: number) => void,
        onAdd: () => void,
        title: string,
        icon: React.ReactNode
    ) => (
        <div>
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
                {icon}
                {title}
            </h3>
            <div className="space-y-4">
                {fields.map((field, index) => (
                    <div key={field.id} className="p-4 border rounded-lg space-y-4">
                        <div className="flex justify-between items-center">
                            <h4 className="font-medium text-sm">{title.replace("es", "")} {index + 1}</h4>
                            <Button
                                variant="ghost"
                                size="sm"
                                type="button"
                                onClick={() => onRemove(index)}
                                disabled={fields.length === 1}
                                className="text-destructive"
                            >
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        </div>

                        <div className="grid gap-4 md:grid-cols-4 items-start">
                            <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                    <Checkbox
                                        id={`${namePrefix}-all-${index}`}
                                        checked={form.watch(`${namePrefix}.${index}.srNos`) === "all"}
                                        onCheckedChange={(checked) => {
                                            form.setValue(`${namePrefix}.${index}.srNos`, checked ? "all" : []);
                                        }}
                                    />
                                    <Label htmlFor={`${namePrefix}-all-${index}`}>For All Items</Label>
                                </div>
                                {form.watch(`${namePrefix}.${index}.srNos`) !== "all" && (
                                    <Input
                                        placeholder="e.g., 1, 2, 3"
                                        onChange={(e) => {
                                            const nums = e.target.value
                                                .split(",")
                                                .map((s) => parseInt(s.trim()))
                                                .filter((n) => !isNaN(n));
                                            form.setValue(`${namePrefix}.${index}.srNos`, nums);
                                        }}
                                    />
                                )}
                            </div>

                            <FieldWrapper control={form.control} name={`${namePrefix}.${index}.customerName`} label="Customer Name">
                                {(field) => <Input {...field} placeholder="Customer name" />}
                            </FieldWrapper>

                            <FieldWrapper
                                control={form.control}
                                name={`${namePrefix}.${index}.gst`}
                                label={
                                    <>
                                        GST Number <span className="text-destructive">*</span>
                                    </>
                                }
                            >
                                {(field) => (
                                    <Input
                                        {...field}
                                        value={field.value ?? ""}
                                        placeholder="07AADCV9396C1ZZ"
                                        className="font-mono"
                                        maxLength={15}
                                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                                    />
                                )}
                            </FieldWrapper>

                            <FieldWrapper control={form.control} name={`${namePrefix}.${index}.address`} label="Address">
                                {(field) => <Textarea {...field} placeholder="Full address" rows={2} />}
                            </FieldWrapper>
                        </div>
                    </div>
                ))}

                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onAdd}
                >
                    <Plus className="h-4 w-4 mr-2" />
                    Add {title.replace("es", "")}
                </Button>
            </div>
        </div>
    );

    const renderDocLinks = (files: string[], context: string, label: string) =>
        files.length > 0 ? (
            <div className="flex flex-col gap-1">
                {files.map((file, index) => (
                    <a
                        key={`${file}-${index}`}
                        href={resolveFileUrl(file, context)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sm text-primary underline underline-offset-4"
                    >
                        <ExternalLink className="h-3.5 w-3.5" />
                        View {label}{files.length > 1 ? ` ${index + 1}` : ""}
                    </a>
                ))}
            </div>
        ) : (
            <p className="text-sm text-muted-foreground">Not uploaded</p>
        );

    return (
        <Form {...form}>
            <form onSubmit={(e) => e.preventDefault()} className="space-y-8">
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <Package className="h-5 w-5 text-muted-foreground" />
                            Order &amp; PO Details
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid gap-6 md:grid-cols-3">
                            <div className="max-w-xs">
                                <SelectField
                                    control={form.control}
                                    name="orderNature"
                                    label="Order Nature"
                                    options={ORDER_NATURE_OPTIONS}
                                    placeholder="Select order nature"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label>PO (WO Draft)</Label>
                                {renderDocLinks(woDraftFiles, "wo-draft", "PO")}
                            </div>
                            <div className="space-y-2">
                                <Label>SAP PO</Label>
                                {needsSapPoUpload ? (
                                    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/20">
                                        <p className="flex items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-300">
                                            <AlertTriangle className="h-4 w-4" />
                                            SAP PO not received
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            SAP PO is marked as not received and
                                            has not been uploaded. Please upload
                                            the SAP PO document.
                                        </p>
                                        <FileUploader
                                            context="sap-po"
                                            value={sapPoFiles}
                                            onChange={(paths) =>
                                                void handleSapPoUpload(paths)
                                            }
                                            disabled={updateBasicDetail.isPending}
                                        />
                                    </div>
                                ) : (
                                    renderDocLinks(sapPoFiles, "sap-po", "SAP PO")
                                )}
                            </div>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <Receipt className="h-5 w-5 text-muted-foreground" />
                            Billing
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-8">
                        {renderBoqTable(
                            billingBoqFields,
                            "billingBoq",
                            removeBillingBoq,
                            () => appendBillingBoq({ ...defaultBoqItem, srNo: billingBoqFields.length + 1 }),
                            () => setCsvOpenFor("billingBoq"),
                            billingTotals,
                            "Billing BOQ",
                            1
                        )}

                        <Separator />

                        <div>
                            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
                                <Package className="h-4 w-4 text-muted-foreground" />
                                Buyback Purchase BOQ
                            </h3>
                            <div className="max-w-xs mb-4">
                                <SelectField
                                    control={form.control}
                                    name="buybackBoqApplicable"
                                    label="Buyback Purchase BOQ Applicable?"
                                    options={YES_NO_OPTIONS}
                                    placeholder="Select"
                                />
                            </div>

                            {watchBuybackBoqApplicable === "true" ? (
                                renderBoqTable(
                                    buybackBoqFields,
                                    "buybackBoq",
                                    removeBuybackBoq,
                                    () => appendBuybackBoq({ ...defaultBoqItem, srNo: buybackBoqFields.length + 1 }),
                                    () => setCsvOpenFor("buybackBoq"),
                                    buybackTotals,
                                    "Buyback Purchase BOQ Items",
                                    0
                                )
                            ) : (
                                <p className="text-sm text-muted-foreground italic">
                                    Buyback Purchase BOQ is not applicable for this work order.
                                </p>
                            )}
                        </div>

                        <Separator />

                        {renderAddressSection(
                            billingAddressFields,
                            "billingAddresses",
                            removeBillingAddress,
                            () => appendBillingAddress(defaultAddress),
                            "Billing Addresses",
                            <MapPin className="h-4 w-4 text-muted-foreground" />
                        )}

                        <Separator />

                        {renderAddressSection(
                            shippingAddressFields,
                            "shippingAddresses",
                            removeShippingAddress,
                            () => appendShippingAddress(defaultAddress),
                            "Shipping Addresses",
                            <Truck className="h-4 w-4 text-muted-foreground" />
                        )}
                    </CardContent>
                </Card>

                <WizardNavigation
                    currentPage={4}
                    totalPages={WIZARD_CONFIG.TOTAL_PAGES}
                    canSkip={true}
                    isSubmitting={isSaving}
                    isSaving={isSaving}
                    isAutoSaving={isAutoSaving}
                    onBack={onBack}
                    onSubmit={handleSaveAndContinue}
                    onSkip={onSkip}
                    onSaveDraft={handleSaveDraftOnly}
                />
            </form>
            <ProductsCsvImportDialog
                open={csvOpenFor === "billingBoq"}
                onOpenChange={(open) => {
                    if (!open) setCsvOpenFor(null);
                }}
                config={WO_DETAILS_BOQ_CSV}
                onImport={(rows) => importBoqRows("billingBoq", rows)}
            />
            <ProductsCsvImportDialog
                open={csvOpenFor === "buybackBoq"}
                onOpenChange={(open) => {
                    if (!open) setCsvOpenFor(null);
                }}
                config={WO_DETAILS_BOQ_CSV}
                onImport={(rows) => importBoqRows("buybackBoq", rows)}
            />
        </Form>
    );
}
