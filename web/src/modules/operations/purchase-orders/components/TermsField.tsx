import { useState } from "react";
import {
    Controller,
    useController,
    useFieldArray,
    useWatch,
    type Control,
} from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Plus, Trash2, AlertCircle, FileText, X, ChevronDown, ChevronUp } from "lucide-react";
import type { PurchaseOrderFormValues } from "../helpers/purchaseOrder.schema";
import {
    buildInvoiceDocumentsValue,
    getTermDefinition,
    INVOICE_DOCUMENT_OPTIONS,
    isFixedTermsTemplate,
    PRIMARY_INVOICE_DOCUMENT_OPTIONS,
    type PoTermDefinition,
} from "../helpers/purchaseOrderTerms";

export const TERMS_FIELD_OPTIONS = [
    "Payment Terms",
    "Freight",
    "Transit Insurance",
    "Warranty (Dispatch)",
    "Warranty (Installation)",
    "Delivery Period",
    "Delivery Location",
    "Technical Specifications",
    "Accessories / Packaging List",
    "Pre-Dispatch Inspection",
    "Material Unloading",
    "Acceptance of Order",
    "Documentation",
    "PO Validity",
    "Warranty",
    "Remarks/Note",
] as const;

interface TermsFieldProps {
    control: Control<PurchaseOrderFormValues>;
}

export function TermsField({ control }: TermsFieldProps) {
    const rows = useWatch({ control, name: "termsAndConditions" }) || [];

    if (isFixedTermsTemplate(rows)) {
        return <FixedTermsField control={control} />;
    }

    return <LegacyTermsField control={control} />;
}

function FixedTermsField({ control }: TermsFieldProps) {
    const rows = useWatch({ control, name: "termsAndConditions" }) || [];

    return (
        <div className="space-y-4">
            <div>
                <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                    <FileText className="h-4 w-4" />
                    Terms & Conditions
                    <Badge variant="secondary" className="ml-2">
                        {rows.length} terms
                    </Badge>
                </h4>
                <p className="text-sm text-muted-foreground">
                    Standard terms for this purchase order. Fields marked * are required.
                </p>
            </div>

            <div className="rounded-md border overflow-hidden">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[5%]">#</TableHead>
                            <TableHead className="w-[30%]">Term</TableHead>
                            <TableHead className="w-[65%]">Value</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((row, index) => {
                            const definition = getTermDefinition(row?.key);
                            if (!definition) return null;

                            return (
                                <TableRow key={row.key || index} className="group">
                                    <TableCell className="text-muted-foreground font-medium align-top pt-4">
                                        {index + 1}
                                    </TableCell>
                                    <TableCell className="align-top pt-3 text-sm font-medium">
                                        {definition.label}
                                        {definition.required && <span className="text-destructive ml-1">*</span>}
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FixedTermValue control={control} index={index} definition={definition} />
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}

interface FixedTermValueProps {
    control: Control<PurchaseOrderFormValues>;
    index: number;
    definition: PoTermDefinition;
}

function FixedTermValue({ control, index, definition }: FixedTermValueProps) {
    if (definition.input === "invoiceDocuments") {
        return <InvoiceDocumentsField control={control} index={index} />;
    }

    if (definition.input === "select") {
        return (
            <Controller
                control={control}
                name={`termsAndConditions.${index}.value`}
                render={({ field, fieldState }) => (
                    <div className="space-y-1">
                        <Select value={field.value || ""} onValueChange={field.onChange}>
                            <SelectTrigger className="h-9" aria-invalid={Boolean(fieldState.error)}>
                                <SelectValue placeholder={`Select ${definition.label.toLowerCase()}...`} />
                            </SelectTrigger>
                            <SelectContent>
                                {definition.options?.map(option => (
                                    <SelectItem key={option} value={option}>
                                        {option}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        {fieldState.error && (
                            <p className="text-xs text-destructive">{fieldState.error.message}</p>
                        )}
                    </div>
                )}
            />
        );
    }

    return (
        <Controller
            control={control}
            name={`termsAndConditions.${index}.value`}
            render={({ field, fieldState }) => (
                <div className="space-y-1">
                    <Textarea
                        {...field}
                        placeholder={definition.required ? "Required" : "Enter value"}
                        rows={2}
                        className="min-h-[36px]"
                        aria-invalid={Boolean(fieldState.error)}
                    />
                    {fieldState.error && (
                        <p className="text-xs text-destructive">{fieldState.error.message}</p>
                    )}
                </div>
            )}
        />
    );
}

interface InvoiceDocumentsFieldProps {
    control: Control<PurchaseOrderFormValues>;
    index: number;
}

function InvoiceDocumentsField({ control, index }: InvoiceDocumentsFieldProps) {
    const { field: valuesField, fieldState } = useController({
        control,
        name: `termsAndConditions.${index}.values`,
    });
    const { field: valueField } = useController({
        control,
        name: `termsAndConditions.${index}.value`,
    });
    const [showMore, setShowMore] = useState(false);

    const selected = valuesField.value?.length
        ? valuesField.value
        : valueField.value
            ? valueField.value.split(",").map(name => name.trim()).filter(Boolean)
            : [];

    const coreNames = [...PRIMARY_INVOICE_DOCUMENT_OPTIONS];
    const moreDocumentNames = INVOICE_DOCUMENT_OPTIONS.filter(name => !coreNames.includes(name));
    const extraSelected = selected.filter(name => !coreNames.includes(name));

    const updateSelection = (nextValues: string[]) => {
        const ordered = [
            ...coreNames.filter(name => nextValues.includes(name)),
            ...nextValues.filter(name => !coreNames.includes(name)),
        ];
        valuesField.onChange(ordered);
        valueField.onChange(buildInvoiceDocumentsValue(ordered));
    };

    const toggleDocument = (name: string, checked: boolean) => {
        const next = checked
            ? selected.includes(name)
                ? selected
                : [...selected, name]
            : selected.filter(selectedName => selectedName !== name);
        updateSelection(next);
    };

    return (
        <div className="space-y-3 py-1">
            <div className="flex flex-wrap gap-x-5 gap-y-2">
                {coreNames.map(name => (
                    <label key={name} className="flex items-center gap-2 text-sm cursor-pointer">
                        <Checkbox
                            checked={selected.includes(name)}
                            onCheckedChange={checked => toggleDocument(name, checked === true)}
                        />
                        {name}
                    </label>
                ))}
            </div>

            {extraSelected.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                    {extraSelected.map(name => (
                        <Badge key={name} variant="secondary" className="gap-1 pr-1">
                            {name}
                            <button
                                type="button"
                                aria-label={`Remove ${name}`}
                                className="rounded-full p-0.5 hover:bg-muted"
                                onClick={() => toggleDocument(name, false)}
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </Badge>
                    ))}
                </div>
            )}

            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowMore(open => !open)}
            >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add More
                {showMore ? (
                    <ChevronUp className="ml-1 h-3.5 w-3.5" />
                ) : (
                    <ChevronDown className="ml-1 h-3.5 w-3.5" />
                )}
            </Button>

            {showMore && (
                <div className="rounded-md border bg-muted/20 p-3">
                    {moreDocumentNames.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {moreDocumentNames.map(name => (
                                <label key={name} className="flex items-center gap-2 text-sm cursor-pointer">
                                    <Checkbox
                                        checked={selected.includes(name)}
                                        onCheckedChange={checked => toggleDocument(name, checked === true)}
                                    />
                                    {name}
                                </label>
                            ))}
                        </div>
                    ) : (
                        <p className="text-xs text-muted-foreground">
                            No additional document options are configured.
                        </p>
                    )}
                </div>
            )}

            {fieldState.error && (
                <p className="text-xs text-destructive">{fieldState.error.message}</p>
            )}
        </div>
    );
}

function LegacyTermsField({ control }: TermsFieldProps) {
    const { fields, append, remove } = useFieldArray({
        control,
        name: "termsAndConditions",
    });

    const rows = useWatch({ control, name: "termsAndConditions" }) || [];

    const usedFields = new Set(
        rows.map(row => row?.field).filter(Boolean)
    );

    const availableOptions = TERMS_FIELD_OPTIONS.filter(
        option => !usedFields.has(option)
    );

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-4">
                <div>
                    <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                        <FileText className="h-4 w-4" />
                        Terms & Conditions
                        <Badge variant="secondary" className="ml-2">
                            {fields.length} {fields.length === 1 ? "row" : "rows"}
                        </Badge>
                    </h4>
                    <p className="text-sm text-muted-foreground">
                        Legacy terms for this purchase order
                    </p>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => append({ field: "", value: "" })}
                    disabled={availableOptions.length === 0 && fields.length > 0}
                >
                    <Plus className="mr-2 h-4 w-4" />
                    Add Row
                </Button>
            </div>

            <div className="rounded-md border overflow-hidden">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[5%]">#</TableHead>
                            <TableHead className="w-[30%]">Field *</TableHead>
                            <TableHead className="w-[55%]">Value</TableHead>
                            <TableHead className="w-[10%]"></TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {fields.map((field, index) => (
                            <TableRow key={field.id} className="group">
                                <TableCell className="text-muted-foreground font-medium align-top pt-4">
                                    {index + 1}
                                </TableCell>
                                <TableCell className="p-1 align-top pt-2">
                                    <Controller
                                        control={control}
                                        name={`termsAndConditions.${index}.field`}
                                        render={({ field: selectField }) => (
                                            <Select
                                                value={selectField.value || ""}
                                                onValueChange={value => selectField.onChange(value)}
                                            >
                                                <SelectTrigger className="h-9">
                                                    <SelectValue placeholder="Select term..." />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {TERMS_FIELD_OPTIONS.map(option => {
                                                        const isUsed = usedFields.has(option) && selectField.value !== option;
                                                        return (
                                                            <SelectItem key={option} value={option} disabled={isUsed}>
                                                                {option}
                                                            </SelectItem>
                                                        );
                                                    })}
                                                </SelectContent>
                                            </Select>
                                        )}
                                    />
                                </TableCell>
                                <TableCell className="p-1 align-top pt-2">
                                    <Controller
                                        control={control}
                                        name={`termsAndConditions.${index}.value`}
                                        render={({ field: valueField }) => (
                                            <Textarea
                                                {...valueField}
                                                placeholder="Enter value"
                                                rows={2}
                                                className="min-h-[36px]"
                                            />
                                        )}
                                    />
                                </TableCell>
                                <TableCell className="p-1 align-top pt-2">
                                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <TooltipProvider>
                                            <Tooltip>
                                                <TooltipTrigger asChild>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                                        onClick={() => remove(index)}
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </TooltipTrigger>
                                                <TooltipContent>Remove</TooltipContent>
                                            </Tooltip>
                                        </TooltipProvider>
                                    </div>
                                </TableCell>
                            </TableRow>
                        ))}
                        {fields.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                                    <AlertCircle className="h-8 w-8 mx-auto mb-2 opacity-40" />
                                    No terms added yet. Click "Add Row" to begin.
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
