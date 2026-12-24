import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, FormProvider, useWatch, type Resolver } from 'react-hook-form';
import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import DateTimeInput from '@/components/form/DateTimeInput';
import FieldWrapper from '@/components/form/FieldWrapper';
import { formatDateTime } from '@/hooks/useFormatedDate';
import { formatINR } from '@/hooks/useINRFormatter';
import {
    useSuretyBondActionFormData,
    useSubmitSuretyBondAction,
} from '@/hooks/api/useSuretyBonds';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const ActionSchema = z
    .object({
        decision: z.enum(['Accepted', 'Rejected'], { message: 'Decision is required' }),
        paymentDateTime: z.string().optional(),
        utr: z.string().optional(),
        remarks: z.string().optional(),
        reason: z.string().optional(),
    })
    .superRefine((data, ctx) => {
        if (data.decision === 'Accepted') {
            if (!data.paymentDateTime) {
                ctx.addIssue({
                    code: 'custom',
                    message: 'Date and time of payment is required',
                    path: ['paymentDateTime'],
                });
            }
            if (!data.utr || data.utr.trim() === '') {
                ctx.addIssue({
                    code: 'custom',
                    message: 'UTR is required',
                    path: ['utr'],
                });
            }
        } else if (data.decision === 'Rejected') {
            if (!data.reason || data.reason.trim() === '') {
                ctx.addIssue({
                    code: 'custom',
                    message: 'Reason for rejection is required',
                    path: ['reason'],
                });
            }
        }
    });

type ActionFormValues = z.infer<typeof ActionSchema>;

const toDateTimeLocal = (value: Date | string | null): string => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export default function SuretyBondActionPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const instrumentId = id ? Number(id) : 0;

    const { data, isLoading, error } = useSuretyBondActionFormData(instrumentId);
    const submitAction = useSubmitSuretyBondAction();

    const form = useForm<ActionFormValues>({
        resolver: zodResolver(ActionSchema) as Resolver<ActionFormValues>,
        defaultValues: {
            decision: 'Accepted',
            paymentDateTime: '',
            utr: '',
            remarks: '',
            reason: '',
        },
    });

    const decision = useWatch({ control: form.control, name: 'decision' });

    useEffect(() => {
        if (!data) return;
        if (data.decision) {
            form.reset({
                decision: data.decision,
                paymentDateTime: toDateTimeLocal(data.paymentDateTime),
                utr: data.utr ?? '',
                remarks: '',
                reason: data.reason ?? '',
            });
        }
    }, [data, form]);

    const isLocked = Boolean(
        data?.decision ||
            data?.status === 'ACCOUNTS_FORM_ACCEPTED' ||
            data?.status === 'ACCOUNTS_FORM_REJECTED' ||
            data?.status === 'BOND_CREATED' ||
            data?.requestType === 'Old Entries',
    );

    const handleSubmit = async (values: ActionFormValues) => {
        try {
            await submitAction.mutateAsync({
                instrumentId,
                payload: {
                    decision: values.decision,
                    paymentDateTime: values.decision === 'Accepted' ? values.paymentDateTime : undefined,
                    utr: values.decision === 'Accepted' ? values.utr?.trim() : undefined,
                    remarks: values.decision === 'Accepted' ? values.remarks?.trim() || undefined : undefined,
                    reason: values.decision === 'Rejected' ? values.reason?.trim() : undefined,
                },
            });
            toast.success(`Accounts form ${values.decision.toLowerCase()} successfully`);
            navigate(-1);
        } catch (err: any) {
            console.error(err);
            toast.error(err?.message || 'Failed to save the accounts form');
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
                    {error instanceof Error ? error.message : 'Failed to load the Surety Bond action form'}
                </AlertDescription>
            </Alert>
        );
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Surety Bond Action Form</CardTitle>
                <CardDescription className="text-sm text-muted-foreground">
                    {[
                        [data.tenderNo, data.tenderName].filter(Boolean).join(' - ') || `Instrument #${data.instrumentId}`,
                        data.amount != null ? formatINR(data.amount) : null,
                        data.bondNo ? `Bond No. ${data.bondNo}` : null,
                    ]
                        .filter(Boolean)
                        .join(' / ')}
                </CardDescription>
                <CardAction>
                    <Button variant="outline" onClick={() => navigate(-1)}>
                        <ArrowLeft className="mr-2 h-4 w-4" /> Back
                    </Button>
                </CardAction>
            </CardHeader>

            <CardContent>
                <div className="space-y-4 rounded-lg border bg-background p-4">
                    <div className="flex items-center gap-2 border-b pb-3">
                        <h3 className="text-base font-semibold">Accounts Form</h3>
                        {isLocked && data.decision && (
                            <Badge
                                variant="outline"
                                className="ml-auto rounded-full border-emerald-300 bg-emerald-50 text-emerald-700"
                            >
                                <CheckCircle2 className="mr-1 h-3 w-3" /> {data.decision}
                            </Badge>
                        )}
                    </div>

                    {isLocked && data.requestType === 'Old Entries' ? (
                        <p className="text-sm text-muted-foreground">
                            Accounts action is not available for old entries.
                        </p>
                    ) : (
                        <FormProvider {...form}>
                            <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                                <fieldset disabled={isLocked} className="space-y-4">
                                    <FieldWrapper control={form.control} name="decision" label="Decision *">
                                        {(field) => (
                                            <RadioGroup
                                                value={field.value}
                                                onValueChange={field.onChange}
                                                className="flex gap-6"
                                            >
                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Accepted" id="sb_accepted" />
                                                    <Label htmlFor="sb_accepted">Accepted</Label>
                                                </div>
                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Rejected" id="sb_rejected" />
                                                    <Label htmlFor="sb_rejected">Rejected</Label>
                                                </div>
                                            </RadioGroup>
                                        )}
                                    </FieldWrapper>

                                    {decision === 'Accepted' && (
                                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                            <FieldWrapper
                                                control={form.control}
                                                name="paymentDateTime"
                                                label="Date &amp; Time of Payment *"
                                            >
                                                {(field) => (
                                                    <DateTimeInput
                                                        value={field.value}
                                                        onChange={field.onChange}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="utr" label="UTR *">
                                                {(field) => (
                                                    <Input {...field} placeholder="Enter UTR number" />
                                                )}
                                            </FieldWrapper>
                                        </div>
                                    )}

                                    {decision === 'Accepted' && (
                                        <FieldWrapper control={form.control} name="remarks" label="Remarks">
                                            {(field) => (
                                                <Textarea
                                                    {...field}
                                                    placeholder="Optional remarks"
                                                    className="min-h-[70px]"
                                                />
                                            )}
                                        </FieldWrapper>
                                    )}

                                    {decision === 'Rejected' && (
                                        <FieldWrapper
                                            control={form.control}
                                            name="reason"
                                            label="Reason for Rejection *"
                                        >
                                            {(field) => (
                                                <Textarea
                                                    {...field}
                                                    placeholder="Enter reason for rejection"
                                                    className="min-h-[80px]"
                                                />
                                            )}
                                        </FieldWrapper>
                                    )}
                                </fieldset>

                                <div className="flex flex-wrap items-center gap-4 border-t pt-4 text-sm text-muted-foreground">
                                    {data.utr && <span>UTR: {data.utr}</span>}
                                    {data.paymentDateTime && (
                                        <span>Payment: {formatDateTime(data.paymentDateTime)}</span>
                                    )}
                                </div>

                                {!isLocked && (
                                    <div className="flex justify-end gap-4 border-t pt-4">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={() => navigate(-1)}
                                            disabled={submitAction.isPending}
                                        >
                                            Cancel
                                        </Button>
                                        <Button type="submit" disabled={submitAction.isPending}>
                                            {submitAction.isPending ? (
                                                <>
                                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                                    Saving...
                                                </>
                                            ) : (
                                                'Save Changes'
                                            )}
                                        </Button>
                                    </div>
                                )}
                            </form>
                        </FormProvider>
                    )}
                </div>
            </CardContent>
        </Card>
    );
}
