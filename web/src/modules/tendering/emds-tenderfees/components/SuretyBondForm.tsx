import { FieldWrapper } from '@/components/form/FieldWrapper';
import { SelectField } from '@/components/form/SelectField';
import { NumberInput } from '@/components/form/NumberInput';
import { Input } from '@/components/ui/input';
import { FileUploader } from '@/components/file-upload';
import DateInput from '@/components/form/DateInput';
import { useFormContext, useWatch } from 'react-hook-form';
import { BOND_TYPE_OPTIONS } from '../constants';

interface PaymentFormBaseProps {
    amount?: number;
    prefix?: string;
    readOnly?: boolean;
}

export function SuretyBondForm({ amount, prefix = 'EMD.details', readOnly = false }: PaymentFormBaseProps) {
    const { control, setValue } = useFormContext();

    const nbiDocument = useWatch({ control, name: `${prefix}.nbiDocument` });
    const indemnityAgreement = useWatch({ control, name: `${prefix}.indemnityAgreement` });
    const suretyAuthorizationLetter = useWatch({ control, name: `${prefix}.suretyAuthorizationLetter` });
    const suretyProposal = useWatch({ control, name: `${prefix}.suretyProposal` });
    const suretyBond = useWatch({ control, name: `${prefix}.suretyBond` });

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
                <FieldWrapper control={control} name={`${prefix}.sbAmount`} label="Amount *">
                    {(field) => (
                        <NumberInput
                            value={field.value ?? amount}
                            onChange={field.onChange}
                            disabled={readOnly}
                        />
                    )}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.applicationNo`} label="Application No. *">
                    {(field) => <Input {...field} placeholder="Enter application number" />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.bondNo`} label="Bond No. *">
                    {(field) => <Input {...field} placeholder="Enter bond number" />}
                </FieldWrapper>
                <SelectField
                    control={control}
                    name={`${prefix}.bondType`}
                    label="Bond Type *"
                    options={BOND_TYPE_OPTIONS}
                    placeholder="Select bond type"
                />
                <FieldWrapper control={control} name={`${prefix}.bondDate`} label="Bond Date *">
                    {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.bondStartDate`} label="Bond Start Date *">
                    {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.bondEndDate`} label="Bond End Date *">
                    {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                </FieldWrapper>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <FieldWrapper control={control} name={`${prefix}.totalCharges`} label="Total Charges *">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.stampCharges`} label="Stamp Charges *">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.premiumCharges`} label="Premium Charges *">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
                <FieldWrapper control={control} name={`${prefix}.processingCharges`} label="Processing Charges *">
                    {(field) => <NumberInput min={0} {...field} />}
                </FieldWrapper>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FileUploader
                    context="surety-bond-nbi"
                    label="NBI Document * (Max 5 files)"
                    value={nbiDocument}
                    onChange={(paths) => setValue(`${prefix}.nbiDocument`, paths, { shouldValidate: true, shouldDirty: true })}
                />
                <FileUploader
                    context="surety-bond-indemnity"
                    label="Indemnity Agreement * (Max 5 files)"
                    value={indemnityAgreement}
                    onChange={(paths) => setValue(`${prefix}.indemnityAgreement`, paths, { shouldValidate: true, shouldDirty: true })}
                />
                <FileUploader
                    context="surety-bond-authorization-letter"
                    label="Surety Authorization Letter * (Max 5 files)"
                    value={suretyAuthorizationLetter}
                    onChange={(paths) => setValue(`${prefix}.suretyAuthorizationLetter`, paths, { shouldValidate: true, shouldDirty: true })}
                />
                <FileUploader
                    context="surety-bond-proposal"
                    label="Surety Proposal * (Max 5 files)"
                    value={suretyProposal}
                    onChange={(paths) => setValue(`${prefix}.suretyProposal`, paths, { shouldValidate: true, shouldDirty: true })}
                />
                <FileUploader
                    context="surety-bond-copy"
                    label="Surety Bond * (Max 5 files)"
                    value={suretyBond}
                    onChange={(paths) => setValue(`${prefix}.suretyBond`, paths, { shouldValidate: true, shouldDirty: true })}
                />
            </div>
        </div>
    );
}
