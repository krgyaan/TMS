import { FieldWrapper } from "@/components/form/FieldWrapper";
import { NumberInput } from "@/components/form/NumberInput";
import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { AlertCircle, Calculator, Copy, Plus, Trash2, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { useFieldArray, useFormContext, useWatch, type Control } from "react-hook-form";
import { calculateTotals, toPoUnit } from "../helpers/purchaseOrder.mapper";
import type { PurchaseOrderFormValues } from "../helpers/purchaseOrder.schema";
import { ProductsCsvImportDialog } from "../../products-csv/ProductsCsvImportDialog";
import { PO_PRODUCTS_CSV, isBlankProductRow, type ProductsCsvRow } from "../../products-csv/productsCsv";
import { formatINR } from "@/hooks/useINRFormatter";

interface ProductsFieldProps {
    control: Control<PurchaseOrderFormValues>;
}

const emptyProduct = {
    inventoryItemId: null,
    itemCode: "",
    hsnSac: "",
    description: "",
    qty: null,
    rate: null,
    gstRate: 18,
    unit: "",
};

export function ProductsField({ control }: ProductsFieldProps) {
    const { setValue, getValues } = useFormContext<PurchaseOrderFormValues>();
    const { fields, append, remove } = useFieldArray({
        control,
        name: "products",
    });

    const [isCsvOpen, setIsCsvOpen] = useState(false);
    const products = useWatch({ control, name: "products" }) || [];

    const calculations = useMemo(() => calculateTotals(products), [products]);

    const addProduct = () => {
        append({ ...emptyProduct });
    };

    const duplicateProduct = (index: number) => {
        const source = products[index];
        if (!source) return;
        append({ ...source });
    };

    const importProducts = (rows: ProductsCsvRow[]) => {
        const blankIndexes = products.flatMap((product, index) => (isBlankProductRow(product) ? [index] : []));
        if (blankIndexes.length > 0) remove(blankIndexes);
        append(rows);
    };

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-4">
                <div>
                    <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                        <Calculator className="h-4 w-4" />
                        Products / Services
                        <Badge variant="secondary" className="ml-2">
                            {fields.length} {fields.length === 1 ? "item" : "items"}
                        </Badge>
                    </h4>
                    <p className="text-sm text-muted-foreground">
                        Add products or services to this purchase order
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setIsCsvOpen(true)}>
                        <Upload className="mr-2 h-4 w-4" />
                        Import CSV
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={addProduct}>
                        <Plus className="mr-2 h-4 w-4" />
                        Add Product
                    </Button>
                </div>
            </div>

            <div className="rounded-md border overflow-x-auto">
                <Table className="min-w-[1180px]">
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[3%]">#</TableHead>
                            <TableHead className="w-[15%]">Item Code *</TableHead>
                            <TableHead className="w-[17%]">Description *</TableHead>
                            <TableHead className="w-[8%]">HSN/SAC</TableHead>
                            <TableHead className="w-[7%]">Qty *</TableHead>
                            <TableHead className="w-[7%]">Unit</TableHead>
                            <TableHead className="w-[9%]">Rate (₹) *</TableHead>
                            <TableHead className="w-[6%]">GST % *</TableHead>
                            <TableHead className="w-[8%] text-right">Taxable</TableHead>
                            <TableHead className="w-[8%] text-right">GST</TableHead>
                            <TableHead className="w-[9%] text-right">Total</TableHead>
                            <TableHead className="w-[3%]"></TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {fields.map((field, index) => {
                            const product = products[index];
                            const qty = product?.qty ?? 0;
                            const rate = product?.rate ?? 0;
                            const gstRate = product?.gstRate ?? 0;
                            const lineTotal = qty * rate;
                            const gstAmount = (lineTotal * gstRate) / 100;
                            const total = lineTotal + gstAmount;

                            return (
                                <TableRow key={field.id} className="group">
                                    <TableCell className="text-muted-foreground font-medium align-top pt-4">
                                        {index + 1}
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FieldWrapper control={control} name={`products.${index}.itemCode`} label="">
                                            {() => (
                                                <ItemCodeCombobox
                                                    value={product?.itemCode ?? ""}
                                                    placeholder="Select item"
                                                    allowClear={false}
                                                    onSelect={(item) => {
                                                        if (!item) return;
                                                        setValue(`products.${index}.inventoryItemId`, item.id, { shouldDirty: true });
                                                        setValue(`products.${index}.itemCode`, item.itemCode, { shouldDirty: true, shouldValidate: true });
                                                        setValue(`products.${index}.hsnSac`, item.hsnCode ?? "", { shouldDirty: true });
                                                        if (!getValues(`products.${index}.description`)?.trim()) {
                                                            setValue(`products.${index}.description`, item.itemName, { shouldDirty: true });
                                                        }
                                                        if (!getValues(`products.${index}.unit`)?.trim()) {
                                                            setValue(`products.${index}.unit`, toPoUnit(item.unit), { shouldDirty: true });
                                                        }
                                                    }}
                                                />
                                            )}
                                        </FieldWrapper>
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FieldWrapper control={control} name={`products.${index}.description`} label="">
                                            {(fieldProps) => (
                                                <Textarea {...fieldProps} placeholder="Enter description" rows={2} className="min-h-[36px]" />
                                            )}
                                        </FieldWrapper>
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FieldWrapper control={control} name={`products.${index}.hsnSac`} label="">
                                            {(fieldProps) => (
                                                <Input
                                                    value={fieldProps.value ?? ""}
                                                    onChange={(e) => fieldProps.onChange(e.target.value)}
                                                    readOnly={Boolean(product?.inventoryItemId)}
                                                    maxLength={100}
                                                    placeholder="HSN/SAC"
                                                    className="h-9 font-mono text-xs"
                                                />
                                            )}
                                        </FieldWrapper>
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FieldWrapper control={control} name={`products.${index}.qty`} label="">
                                            {(fieldProps) => (
                                                <NumberInput
                                                    value={fieldProps.value}
                                                    onChange={fieldProps.onChange}
                                                    min={0}
                                                    step={0.01}
                                                    placeholder="0"
                                                    className="h-9 text-right"
                                                />
                                            )}
                                        </FieldWrapper>
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FieldWrapper control={control} name={`products.${index}.unit`} label="">
                                            {(fieldProps) => (
                                                <Input
                                                    value={fieldProps.value}
                                                    onChange={(e) => fieldProps.onChange(e.target.value.toUpperCase())}
                                                    maxLength={10}
                                                    placeholder="NOS"
                                                    className="h-9 text-right"
                                                />
                                            )}
                                        </FieldWrapper>
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FieldWrapper control={control} name={`products.${index}.rate`} label="">
                                            {(fieldProps) => (
                                                <NumberInput
                                                    value={fieldProps.value}
                                                    onChange={fieldProps.onChange}
                                                    min={0}
                                                    step={0.01}
                                                    placeholder="0"
                                                    className="h-9 text-right"
                                                />
                                            )}
                                        </FieldWrapper>
                                    </TableCell>
                                    <TableCell className="p-1 align-top pt-2">
                                        <FieldWrapper control={control} name={`products.${index}.gstRate`} label="">
                                            {(fieldProps) => (
                                                <Select
                                                    value={String(fieldProps.value ?? 18)}
                                                    onValueChange={(v) => fieldProps.onChange(Number(v))}
                                                >
                                                    <SelectTrigger className="h-9">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="0">0%</SelectItem>
                                                        <SelectItem value="5">5%</SelectItem>
                                                        <SelectItem value="12">12%</SelectItem>
                                                        <SelectItem value="18">18%</SelectItem>
                                                        <SelectItem value="28">28%</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            )}
                                        </FieldWrapper>
                                    </TableCell>
                                    <TableCell className="p-1 text-right align-top pt-4 font-medium tabular-nums">
                                        {qty > 0 && rate > 0 ? formatINR(lineTotal) : "-"}
                                    </TableCell>
                                    <TableCell className="p-1 text-right align-top pt-4 font-medium tabular-nums text-blue-600">
                                        {qty > 0 && rate > 0 ? formatINR(gstAmount) : "-"}
                                    </TableCell>
                                    <TableCell className="p-1 text-right align-top pt-4">
                                        {qty > 0 && rate > 0 ? formatINR(total) : "-"}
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
                                                            className="h-8 w-8"
                                                            onClick={() => duplicateProduct(index)}
                                                        >
                                                            <Copy className="h-4 w-4" />
                                                        </Button>
                                                    </TooltipTrigger>
                                                    <TooltipContent>Duplicate</TooltipContent>
                                                </Tooltip>
                                            </TooltipProvider>
                                            {fields.length > 1 && (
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
                                            )}
                                        </div>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                        {fields.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">
                                    <AlertCircle className="h-8 w-8 mx-auto mb-2 opacity-40" />
                                    No products added yet. Click "Add Product" to begin.
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                    <TableFooter>
                        <TableRow>
                            <TableCell colSpan={8} className="text-right font-medium">
                                Subtotal
                            </TableCell>
                            <TableCell className="text-right font-medium tabular-nums">
                                {formatINR(calculations.subtotal)}
                            </TableCell>
                            <TableCell className="text-right font-medium tabular-nums text-blue-600">
                                {formatINR(calculations.totalGst)}
                            </TableCell>
                            <TableCell className="text-right font-bold tabular-nums">
                                {formatINR(calculations.grandTotal)}
                            </TableCell>
                            <TableCell></TableCell>
                        </TableRow>
                    </TableFooter>
                </Table>
            </div>
            <ProductsCsvImportDialog
                open={isCsvOpen}
                onOpenChange={setIsCsvOpen}
                config={PO_PRODUCTS_CSV}
                onImport={importProducts}
            />
        </div>
    );
}
