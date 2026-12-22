import type { Control } from "react-hook-form";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import SelectField from "@/components/form/SelectField";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import type { PurchaseOrderFormValues } from "../helpers/purchaseOrder.schema";

interface VendorContactBlockProps {
    control: Control<PurchaseOrderFormValues>;
    options: Array<{ id: string; name: string }>;
    placeholder: string;
    disabled?: boolean;
    onAddContact: () => void;
}

export function VendorContactBlock({
    control,
    options,
    placeholder,
    disabled,
    onAddContact,
}: VendorContactBlockProps) {
    return (
        <div className="md:col-span-2 space-y-4">
            <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                    <SelectField
                        control={control}
                        name="vendorPersonId"
                        label="Vendor Contact Person"
                        options={options}
                        placeholder={placeholder}
                        disabled={disabled}
                    />
                </div>
                <Button
                    type="button"
                    variant="outline"
                    onClick={onAddContact}
                    className="mb-0.5 shrink-0"
                >
                    <Plus className="mr-1 h-4 w-4" />
                    Add Contact
                </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <FieldWrapper control={control} name="vendorContactPersonName" label="Vendor Contact Name">
                    {field => <Input {...field} placeholder="Enter vendor contact name" />}
                </FieldWrapper>
                <FieldWrapper
                    control={control}
                    name="vendorContactPersonPhone"
                    label={
                        <>
                            
                            Vendor Contact Phone
                        </>
                    }
                >
                    {field => <Input {...field} placeholder="e.g. +91-9876543210" />}
                </FieldWrapper>
                <FieldWrapper
                    control={control}
                    name="vendorContactPersonEmail"
                    label={
                        <>
                            
                            Vendor Contact Email
                        </>
                    }
                >
                    {field => <Input {...field} type="email" placeholder="contact@example.com" />}
                </FieldWrapper>
            </div>
        </div>
    );
}
