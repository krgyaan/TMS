import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, FormProvider, useWatch, type Resolver } from 'react-hook-form';
import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, History, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import DateInput from '@/components/form/DateInput';
import FieldWrapper from '@/components/form/FieldWrapper';
import { SelectField } from '@/components/form/SelectField';
import { NumberInput } from '@/components/form/NumberInput';
import { FileUploader } from '@/components/file-upload';
import { useTenders } from '@/hooks/api/useTenders';
import { useCreateSuretyBondOldEntry } from '@/hooks/api/useSuretyBonds';
import { paths } from '@/app/routes/paths';
import { BOND_TYPE_OPTIONS } from '@/modules/tendering/emds-tenderfees/constants';
import {
    SuretyBondOldEntrySchema,
    type SuretyBondOldEntryFormValues,
} from './helpers/suretyBondOldEntry.schema';

type FormValues = SuretyBondOldEntryFormValues;

const PURPOSE_OPTIONS = [{ value: 'EMD', label: 'EMD' }];

export default function SuretyBondOldEntryPage() {
    const navigate = useNavigate();
    const createOldEntry = useCreateSuretyBondOldEntry();

    const { data: tenderList } = useTenders(undefined, undefined, { page: 1, limit: 500 });

    const tenderOptions = useMemo(
        () =>
            (tenderList?.data ?? []).map((tender) => {
                const emd = Number(tender.emd) || 0;
                return {
                    id: String(tender.id),
                    name: tender.tenderName || tender.tenderNo || `Tender #${tender.id}`,
                    description: [tender.tenderNo, emd ? `EMD ₹${emd.toLocaleString('en-IN')}` : null]
                        .filter(Boolean)
                        .join(' · '),
                };
            }),
        [tenderList],
    );

    const form = useForm<FormValues>({
        resolver: zodResolver(SuretyBondOldEntrySchema) as Resolver<FormValues>,
        defaultValues: {
            tenderId: undefined as unknown as number,
            purpose: 'EMD',
            EMD: {
                mode: 'SURETY_BOND',
                details: {
                    sbPurpose: 'EMD',
                    sbAmount: undefined as unknown as number,
                    applicationNo: '',
                    bondNo: '',
                    bondType: undefined as any,
                    paymentLink: '',
                    totalCharges: undefined as unknown as number,
                    stampCharges: undefined,
                    premiumCharges: undefined,
                    processingCharges: undefined,
                    bondStartDate: '',
                    bondEndDate: '',
                    bondValidity: '',
                    nbiDocument: [],
                    indemnityAgreement: [],
                    suretyAuthorizationLetter: [],
                    suretyProposal: [],
                    suretyBond: [],
                },
            },
        },
    });

    const tenderId = useWatch({ control: form.control, name: 'tenderId' });

    const selectedTender = useMemo(
        () => (tenderList?.data ?? []).find((tender) => String(tender.id) === String(tenderId)),
        [tenderList, tenderId],
    );
    const selectedEmd = selectedTender ? Number(selectedTender.emd) || 0 : 0;

    const nbiDocument = useWatch({ control: form.control, name: 'EMD.details.nbiDocument' });
    const indemnityAgreement = useWatch({ control: form.control, name: 'EMD.details.indemnityAgreement' });
    const suretyAuthorizationLetter = useWatch({ control: form.control, name: 'EMD.details.suretyAuthorizationLetter' });
    const suretyProposal = useWatch({ control: form.control, name: 'EMD.details.suretyProposal' });
    const suretyBond = useWatch({ control: form.control, name: 'EMD.details.suretyBond' });

    useEffect(() => {
        const id = Number(tenderId);
        if (!Number.isInteger(id) || id <= 0) return;

        const tender = (tenderList?.data ?? []).find((entry) => entry.id === id);
        if (!tender) return;

        const emd = Number(tender.emd);
        form.setValue('EMD.details.sbAmount', Number.isFinite(emd) && emd > 0 ? emd : undefined);
    }, [tenderId]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleSubmit = async (values: FormValues) => {
        const details = values.EMD.details;

        try {
            await createOldEntry.mutateAsync({
                tenderId: values.tenderId,
                amount: details.sbAmount,
                bondType: details.bondType,
                applicationNo: details.applicationNo || undefined,
                bondNo: details.bondNo,
                bondStartDate: details.bondStartDate,
                bondEndDate: details.bondEndDate,
                bondValidity: details.bondValidity,
                totalCharges: details.totalCharges,
                stampCharges: details.stampCharges,
                premiumCharges: details.premiumCharges,
                processingCharges: details.processingCharges,
                nbiDocument: details.nbiDocument ?? [],
                indemnityAgreement: details.indemnityAgreement ?? [],
                suretyAuthorizationLetter: details.suretyAuthorizationLetter ?? [],
                suretyProposal: details.suretyProposal ?? [],
                suretyBond: details.suretyBond ?? [],
            });
            toast.success('Old surety bond saved successfully');
            navigate(paths.bi.suretyBond);
        } catch (error) {
            console.error(error);
            toast.error('Could not save the old surety bond. Please try again.');
        }
    };

    const isPending = createOldEntry.isPending;

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-2xl flex items-center gap-2">
                    <History className="h-6 w-6" />
                    Add Old Surety Bond
                </CardTitle>
                <CardDescription>
                    <p className="text-muted-foreground">
                        Record an already-issued surety bond so it is tracked on the dashboard.
                    </p>
                </CardDescription>
                <CardAction>
                    <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        <span className="hidden md:inline">Back</span>
                    </Button>
                </CardAction>
            </CardHeader>

            <CardContent>
                <FormProvider {...form}>
                    <form
                        onSubmit={form.handleSubmit(handleSubmit, (errors) => {
                            console.error('Form validation errors:', errors);
                            toast.error('Please fix the errors in the form before submitting');
                        })}
                        className="space-y-8"
                    >
                        <div className="space-y-4">
                            <h3 className="text-lg font-semibold">Tender &amp; Purpose</h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                                <SelectField
                                    control={form.control}
                                    name="tenderId"
                                    label="Tender *"
                                    options={tenderOptions}
                                    placeholder="Search and select a tender"
                                    valueType="number"
                                    descriptionPlacement="below"
                                />
                                <SelectField
                                    control={form.control}
                                    name="purpose"
                                    label="Purpose"
                                    options={PURPOSE_OPTIONS}
                                    placeholder="Select purpose"
                                    valueType="string"
                                />
                                <div className="space-y-2">
                                    <label className="text-sm font-medium">EMD Amount</label>
                                    <NumberInput
                                        value={selectedTender ? selectedEmd : null}
                                        onChange={() => {}}
                                        disabled
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="border rounded-lg p-6 bg-muted/20 space-y-4">
                            <h3 className="text-lg font-semibold">Surety Bond Details</h3>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                                <FieldWrapper control={form.control} name="EMD.details.applicationNo" label="Application No.">
                                    {(field) => <Input {...field} placeholder="Application number" />}
                                </FieldWrapper>
                                <FieldWrapper control={form.control} name="EMD.details.bondNo" label="Bond No. *">
                                    {(field) => <Input {...field} placeholder="Bond number" />}
                                </FieldWrapper>
                                <SelectField
                                    control={form.control}
                                    name="EMD.details.bondType"
                                    label="Bond Type *"
                                    options={BOND_TYPE_OPTIONS}
                                    placeholder="Select bond type"
                                />
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
                                <FieldWrapper control={form.control} name="EMD.details.bondStartDate" label="Bond Start Date">
                                    {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                                </FieldWrapper>
                                <FieldWrapper control={form.control} name="EMD.details.bondEndDate" label="Bond End Date">
                                    {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                                </FieldWrapper>
                                <FieldWrapper control={form.control} name="EMD.details.bondValidity" label="Bond Validity">
                                    {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                                </FieldWrapper>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                                <FieldWrapper control={form.control} name="EMD.details.totalCharges" label="Total Charges *">
                                    {(field) => <NumberInput min={0} {...field} />}
                                </FieldWrapper>
                                <FieldWrapper control={form.control} name="EMD.details.stampCharges" label="Stamp Charges">
                                    {(field) => <NumberInput min={0} {...field} />}
                                </FieldWrapper>
                                <FieldWrapper control={form.control} name="EMD.details.premiumCharges" label="Premium Charges">
                                    {(field) => <NumberInput min={0} {...field} />}
                                </FieldWrapper>
                                <FieldWrapper control={form.control} name="EMD.details.processingCharges" label="Processing Charges">
                                    {(field) => <NumberInput min={0} {...field} />}
                                </FieldWrapper>
                            </div>
                        </div>

                        <div className="space-y-4">
                            <h3 className="text-lg font-semibold">Documents</h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <FileUploader
                                    context="surety-bond-nbi"
                                    label="NBI Document"
                                    value={nbiDocument ?? []}
                                    onChange={(next) => form.setValue('EMD.details.nbiDocument', next)}
                                />
                                <FileUploader
                                    context="surety-bond-indemnity"
                                    label="Indemnity Agreement"
                                    value={indemnityAgreement ?? []}
                                    onChange={(next) => form.setValue('EMD.details.indemnityAgreement', next)}
                                />
                                <FileUploader
                                    context="surety-bond-authorization-letter"
                                    label="Surety Authorization Letter"
                                    value={suretyAuthorizationLetter ?? []}
                                    onChange={(next) => form.setValue('EMD.details.suretyAuthorizationLetter', next)}
                                />
                                <FileUploader
                                    context="surety-bond-proposal"
                                    label="Surety Proposal"
                                    value={suretyProposal ?? []}
                                    onChange={(next) => form.setValue('EMD.details.suretyProposal', next)}
                                />
                                <FileUploader
                                    context="surety-bond-copy"
                                    label="Surety Bond Copy *"
                                    value={suretyBond ?? []}
                                    onChange={(next) => form.setValue('EMD.details.suretyBond', next)}
                                />
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-4 pt-6 border-t">
                            <Button
                                type="button"
                                variant="outline"
                                size="lg"
                                onClick={() => navigate(-1)}
                                disabled={isPending}
                            >
                                Cancel
                            </Button>
                            <Button type="submit" size="lg" disabled={isPending} className="min-w-48">
                                {isPending ? (
                                    <>
                                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                                        Saving...
                                    </>
                                ) : (
                                    <>
                                        <Save className="mr-2 h-5 w-5" />
                                        Save Old Surety Bond
                                    </>
                                )}
                            </Button>
                        </div>
                    </form>
                </FormProvider>
            </CardContent>
        </Card>
    );
}
