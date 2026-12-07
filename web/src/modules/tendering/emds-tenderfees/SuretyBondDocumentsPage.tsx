import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, FormProvider, useWatch, type Resolver } from 'react-hook-form';
import { useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import DateInput from '@/components/form/DateInput';
import FieldWrapper from '@/components/form/FieldWrapper';
import { FileUploader } from '@/components/file-upload';
import { useSuretyBondDocuments, useUpdateSuretyBondDocuments } from '@/hooks/api/usePaymentRequests';
import { AlertCircle, ArrowLeft, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';

const DocumentsSchema = z
    .object({
        applicationNo: z.string().trim().min(1, 'Application No. is required'),
        bondNo: z.string().trim().min(1, 'Bond No. is required'),
        bondStartDate: z.string().min(1, 'Bond Start Date is required'),
        bondEndDate: z.string().min(1, 'Bond End Date is required'),
        indemnityAgreement: z.array(z.string()).optional(),
        suretyAuthorizationLetter: z.array(z.string()).optional(),
        suretyProposal: z.array(z.string()).optional(),
        suretyBond: z.array(z.string()).optional(),
    })
    .superRefine((data, ctx) => {
        if (data.bondStartDate && data.bondEndDate && data.bondEndDate < data.bondStartDate) {
            ctx.addIssue({
                code: 'custom',
                message: 'Bond End Date cannot be before Bond Start Date',
                path: ['bondEndDate'],
            });
        }
        if (!Array.isArray(data.suretyBond) || data.suretyBond.length === 0) {
            ctx.addIssue({
                code: 'custom',
                message: 'Surety Bond Copy is required',
                path: ['suretyBond'],
            });
        }
    });

type DocumentsFormValues = z.infer<typeof DocumentsSchema>;

const addDays = (dateText: string, days: number): string => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateText);
    if (!match) return '';
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (Number.isNaN(date.getTime())) return '';
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
};

const toDateOnly = (value: string | null | undefined): string => {
    if (!value) return '';
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value));
    return match ? match[1] : '';
};

export default function SuretyBondDocumentsPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const instrumentId = id ? Number(id) : 0;

    const { data, isLoading, error } = useSuretyBondDocuments(instrumentId);
    const updateMutation = useUpdateSuretyBondDocuments();

    const form = useForm<DocumentsFormValues>({
        resolver: zodResolver(DocumentsSchema) as Resolver<DocumentsFormValues>,
        defaultValues: {
            applicationNo: '',
            bondNo: '',
            bondStartDate: '',
            bondEndDate: '',
            indemnityAgreement: [],
            suretyAuthorizationLetter: [],
            suretyProposal: [],
            suretyBond: [],
        },
    });

    const initializedRef = useRef(false);
    const previousStartRef = useRef('');

    const bondStartDate = useWatch({ control: form.control, name: 'bondStartDate' });
    const bondValidity = data?.bondValidity ?? null;
    const indemnityAgreement = useWatch({ control: form.control, name: 'indemnityAgreement' });
    const suretyAuthorizationLetter = useWatch({ control: form.control, name: 'suretyAuthorizationLetter' });
    const suretyProposal = useWatch({ control: form.control, name: 'suretyProposal' });
    const suretyBond = useWatch({ control: form.control, name: 'suretyBond' });

    useEffect(() => {
        if (!data) return;
        const start = toDateOnly(data.bondStartDate);
        form.reset({
            applicationNo: data.applicationNo ?? '',
            bondNo: data.bondNo ?? '',
            bondStartDate: start,
            bondEndDate: toDateOnly(data.bondEndDate),
            indemnityAgreement: data.indemnityAgreement ?? [],
            suretyAuthorizationLetter: data.suretyAuthorizationLetter ?? [],
            suretyProposal: data.suretyProposal ?? [],
            suretyBond: data.suretyBond ?? [],
        });
        previousStartRef.current = start;
        initializedRef.current = true;
    }, [data, form]);

    useEffect(() => {
        if (!initializedRef.current) return;
        if (!bondStartDate || previousStartRef.current === bondStartDate) return;
        previousStartRef.current = bondStartDate;
        if (bondValidity != null) {
            form.setValue('bondEndDate', addDays(bondStartDate, bondValidity));
        }
    }, [bondStartDate, bondValidity, form]);

    const handleSubmit = async (values: DocumentsFormValues) => {
        try {
            await updateMutation.mutateAsync({
                instrumentId,
                data: {
                    applicationNo: values.applicationNo.trim(),
                    bondNo: values.bondNo.trim(),
                    bondStartDate: values.bondStartDate,
                    bondEndDate: values.bondEndDate,
                    indemnityAgreement: values.indemnityAgreement ?? [],
                    suretyAuthorizationLetter: values.suretyAuthorizationLetter ?? [],
                    suretyProposal: values.suretyProposal ?? [],
                    suretyBond: values.suretyBond ?? [],
                },
            });
            toast.success('Surety Bond documents saved successfully');
            navigate(-1);
        } catch (err: any) {
            console.error(err);
            toast.error(err?.message || 'Failed to save the Surety Bond documents');
        }
    };

    if (!instrumentId) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>Invalid instrument ID</AlertDescription>
            </Alert>
        );
    }

    if (isLoading) {
        return (
            <Card>
                <CardContent className="flex min-h-[280px] items-center justify-center">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </CardContent>
            </Card>
        );
    }

    if (error || !data) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                    {error instanceof Error ? error.message : 'Failed to load the Surety Bond documents'}
                </AlertDescription>
            </Alert>
        );
    }

    const canEdit = data.status === 'ACCOUNTS_FORM_ACCEPTED' || data.status === 'BOND_CREATED';

    if (!canEdit) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Surety Bond Documents</CardTitle>
                    <CardDescription className="text-sm text-muted-foreground">
                        Accounts form must be accepted before uploading documents.
                    </CardDescription>
                    <CardAction>
                        <Button variant="outline" onClick={() => navigate(-1)}>
                            <ArrowLeft className="mr-2 h-4 w-4" /> Back
                        </Button>
                    </CardAction>
                </CardHeader>
                <CardContent>
                    <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                            This Surety Bond has not been accepted by accounts yet. Please complete the Accounts Form action first.
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Surety Bond Documents</CardTitle>
                <CardDescription className="text-sm text-muted-foreground">
                    {data.bondType ? `${data.bondType} bond` : 'Surety Bond'}
                    {bondValidity != null ? ` · Validity ${bondValidity} days` : ''}
                </CardDescription>
                <CardAction>
                    <Button variant="outline" onClick={() => navigate(-1)}>
                        <ArrowLeft className="mr-2 h-4 w-4" /> Back
                    </Button>
                </CardAction>
            </CardHeader>

            <CardContent>
                <FormProvider {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-6">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                            <FieldWrapper control={form.control} name="applicationNo" label="Application Number *">
                                {(field) => <Input {...field} placeholder="Application number" />}
                            </FieldWrapper>
                            <FieldWrapper control={form.control} name="bondNo" label="Bond Number *">
                                {(field) => <Input {...field} placeholder="Bond number" />}
                            </FieldWrapper>
                            <FieldWrapper control={form.control} name="bondStartDate" label="Bond Start Date *">
                                {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                            </FieldWrapper>
                            <FieldWrapper control={form.control} name="bondEndDate" label="Bond End Date *">
                                {(field) => <DateInput value={field.value || null} onChange={field.onChange} />}
                            </FieldWrapper>
                        </div>

                        <div className="space-y-4 border-t pt-4">
                            <h3 className="text-base font-semibold">Documents</h3>
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <FileUploader
                                    context="surety-bond-indemnity"
                                    label="Indemnity Agreement"
                                    value={indemnityAgreement ?? []}
                                    onChange={(next) => form.setValue('indemnityAgreement', next)}
                                />
                                <FileUploader
                                    context="surety-bond-authorization-letter"
                                    label="Surety Authorization Letter"
                                    value={suretyAuthorizationLetter ?? []}
                                    onChange={(next) => form.setValue('suretyAuthorizationLetter', next)}
                                />
                                <FileUploader
                                    context="surety-bond-proposal"
                                    label="Surety Proposal"
                                    value={suretyProposal ?? []}
                                    onChange={(next) => form.setValue('suretyProposal', next)}
                                />
                                <FileUploader
                                    context="surety-bond-copy"
                                    label="Surety Bond Copy *"
                                    value={suretyBond ?? []}
                                    onChange={(next) => form.setValue('suretyBond', next, { shouldValidate: true })}
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-4 border-t pt-4">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => navigate(-1)}
                                disabled={updateMutation.isPending}
                            >
                                Cancel
                            </Button>
                            <Button type="submit" disabled={updateMutation.isPending}>
                                {updateMutation.isPending ? (
                                    <>
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Saving...
                                    </>
                                ) : (
                                    <>
                                        <Save className="mr-2 h-4 w-4" />
                                        Save Documents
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
