import { FieldWrapper } from '@/components/form/FieldWrapper';
import { SelectField } from '@/components/form/SelectField';
import { NumberInput } from '@/components/form/NumberInput';
import { Input } from '@/components/ui/input';
import { FileUploader } from '@/components/file-upload';
import { useEffect } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { BOND_TYPE_OPTIONS } from '../constants';

interface PaymentFormBaseProps {
    amount?: number;
    prefix?: string;
    readOnly?: boolean;
}

export function SuretyBondForm({ amount, prefix = 'EMD.details', readOnly = false }: PaymentFormBaseProps) {
    const { control, setValue } = useFormContext();
    const bondType = useWatch({ control, name: `${prefix}.bondType` });
    const nbiDocument = useWatch({ control, name: `${prefix}.nbiDocument` });

    useEffect(() => {
        if (!bondType) {
            setValue(`${prefix}.bondType`, 'ONLINE', { shouldValidate: false });
        }
    }, [bondType, prefix, setValue]);

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                <FieldWrapper control={control} name={`${prefix}.sbAmount`} label="Amount *">
                    {(field) => (
                        <NumberInput
                            value={field.value ?? amount}
                            onChange={field.onChange}
                            disabled={readOnly}
                        />
                    )}
                </FieldWrapper>
                <SelectField
                    control={control}
                    name={`${prefix}.bondType`}
                    label="Bond Type *"
                    options={BOND_TYPE_OPTIONS}
                    placeholder="Select bond type"
                />
                <FieldWrapper control={control} name={`${prefix}.bondValidity`} label="Bond Validity (in days) *">
                    {(field) => <NumberInput min={1} {...field} />}
                </FieldWrapper>
            </div>

            {bondType === 'ONLINE' && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <FieldWrapper
                        control={control}
                        name={`${prefix}.paymentLink`}
                        label="Payment Link *"
                        className="md:col-span-2 lg:col-span-3"
                    >
                        {(field) => (
                            <Input
                                value={field.value ?? ''}
                                onChange={field.onChange}
                                placeholder="https://..."
                            />
                        )}
                    </FieldWrapper>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <FieldWrapper control={control} name={`${prefix}.totalCharges`} label="Net Premium Amount *">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.stampCharges`} label="Stamp Charges">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.premiumCharges`} label="Premium Charges">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.processingCharges`} label="Processing Charges">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <FileUploader
                    context="surety-bond-nbi"
                    label="NBI Document"
                    value={nbiDocument ?? []}
                    onChange={(next) => setValue(`${prefix}.nbiDocument`, next)}
                />
            </div>
        </div>
    );
}
