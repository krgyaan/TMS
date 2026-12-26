import { useEffect, useMemo, useState, useRef } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { type SubmitHandler, useForm, useFieldArray } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardAction } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { FieldWrapper } from '@/components/form/FieldWrapper';
import { NumberInput } from '@/components/form/NumberInput';
import { SelectField } from '@/components/form/SelectField';
import { MultiSelectField } from '@/components/form/MultiSelectField';
import { DateTimeInput } from '@/components/form/DateTimeInput';
import { FileUploader } from '@/components/file-upload';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useTenderApproval } from '@/hooks/api/useTenderApprovals';
import { Badge } from '@/components/ui/badge';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { ArrowLeft, Plus, Trash2, Save, AlertCircle, Sparkles, Loader2, Check, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { paths } from '@/app/routes/paths';
import { infoSheetsService } from '@/services/api';
import { populateFormFromExtraction, extractFieldIndicators, type ExtractedField } from '@/modules/tendering/info-sheet/helpers/tenderInfoSheet.autoExtract';
import { ExtractionPreviewPanel } from './ExtractionPreviewPanel';
import { AiIndicatorsContext, type FieldIndicator } from '@/components/form/AiIndicatorsContext';
import { useCreateInfoSheet, useUpdateInfoSheet } from '@/hooks/api/useInfoSheets';
import { handleInfoSheetFormErrors } from '@/modules/tendering/info-sheet/helpers/tenderInfoSheet.errors';
import type { TenderInfoWithNames } from '@/modules/tendering/tenders/helpers/tenderInfo.types';
import { yesNoOptions, emdRequiredOptions, processingFeeOptions, tenderFeeOptions, paymentModeOptions, bidValidityOptions, commercialEvaluationOptions, mafRequiredOptions, pbgFormOptions, sdFormOptions, pbgDurationOptions, aatOptions, scOptions, wcOptions, nwOptions, physicalDocTypeOptions } from '@/modules/tendering/info-sheet/helpers/tenderInfoSheet.types';
import { useDnbStatusOptions, usePqrOptions, useFinanceDocumentOptions } from '@/hooks/useSelectOptions';
import type { TenderInfoSheetFormValues, TenderInfoSheetResponse } from '@/modules/tendering/info-sheet/helpers/tenderInfoSheet.types';
import { TenderView } from '@/modules/tendering/tenders/components/TenderView';
import { infoSheetFieldOptions } from '@/modules/tendering/tender-approval/helpers/tenderApproval.types';
import { TenderInformationFormSchema } from '@/modules/tendering/info-sheet/helpers/tenderInfoSheet.schema';
import { workValueTypeOptions } from '@/modules/tendering/info-sheet/helpers/tenderInfoSheet.types';
import { buildDefaultValues, mapResponseToForm, mapFormToPayload } from '@/modules/tendering/info-sheet/helpers/tenderInfoSheet.mappers';
import { getIdentityMismatchBanner, type DocumentIdentityCheck } from '@/modules/tendering/info-sheet/helpers/documentIdentity';

interface TenderInformationFormProps {
    tenderId: number;
    tender?: TenderInfoWithNames | null;
    initialData?: TenderInfoSheetResponse | null;
    mode: 'create' | 'edit';
    isTenderLoading?: boolean;
    isInfoSheetLoading?: boolean;
}

const IncompleteFieldAlert = ({ comment }: { comment: string }) => (
    <div className="mt-2 space-y-1">
        <p className="text-sm text-amber-600 dark:text-amber-400">
            <strong>TL Said:</strong> {comment}
        </p>
    </div>
);

export function TenderInformationForm({
    tenderId,
    tender,
    initialData,
    mode,
    isTenderLoading,
    isInfoSheetLoading,
}: TenderInformationFormProps) {
    const navigate = useNavigate();
    const { data: approvalData } = useTenderApproval(tenderId);
    const rejectionReasonOptions = useDnbStatusOptions();
    const pqrOptions = usePqrOptions();
    const financeDocumentOptions = useFinanceDocumentOptions();

    const [isExtracting, setIsExtracting] = useState(false);
    const [isExtractionSaved, setIsExtractionSaved] = useState(false);
    const [fieldIndicators, setFieldIndicators] = useState<Record<string, FieldIndicator>>({});
    const [showPreview, setShowPreview] = useState(false);
    const [extractionData, setExtractionData] = useState<{
        fields?: Record<string, ExtractedField>;
        self_classified_atc?: boolean;
        has_atc?: boolean;
        missing_fields?: string[];
        processing_time_ms?: number;
        documentIdentityCheck?: DocumentIdentityCheck | null;
        llm_status?: string;
        last_error?: {
            status?: number | null;
            type?: string;
            message?: string;
            detail?: string;
        } | null;
        failed_categories?: string[];
        stale?: boolean;
        isStale?: boolean;
    } | null>(null);
    const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);

    const identityMismatch = getIdentityMismatchBanner(extractionData?.documentIdentityCheck);

    const discrepancyCount = useMemo(() => {
        if (!extractionData?.fields) return 0;
        return Object.values(extractionData.fields).filter((f) => f?.sources?.has_conflict).length;
    }, [extractionData]);

    // Clean up polling interval when component unmounts
    useEffect(() => {
        return () => {
            if (pollIntervalRef.current) {
                clearInterval(pollIntervalRef.current);
            }
        };
    }, []);

    // Hydrate form and extraction preview from saved extraction on mount
    useEffect(() => {
        let isMounted = true;
        async function checkSavedExtraction() {
            if (!tenderId || isTenderLoading) return;
            try {
                const saved = await infoSheetsService.getSavedExtraction(tenderId);
                if (isMounted && saved && saved.fields && Object.keys(saved.fields).length > 0) {
                    setExtractionData(saved);
                    setIsExtractionSaved(true);
                    if (mode === 'create') {
                        console.log('[AutoExtract] Hydrating form from saved extraction', {
                            event_type: 'autoextract_save',
                            action: 'hydration_success',
                            tender_id: tenderId,
                        });
                        const populateResult = populateFormFromExtraction(form, saved.fields as any);
                        const indicators = extractFieldIndicators(saved.fields as any, saved.missing_fields);
                        setFieldIndicators(indicators);
                        toast.info(
                            `Restored saved AI extraction (${populateResult.populatedCount} fields auto-populated).`,
                            { duration: 4000 }
                        );
                    }
                }
            } catch (err) {
                console.warn('[AutoExtract] Error checking for saved extraction:', err);
            }
        }
        checkSavedExtraction();
        return () => {
            isMounted = false;
        };
    }, [tenderId, mode, isTenderLoading]);

    const handleAutoExtract = async (force = false) => {
        if (!tenderId) {
            toast.error('Invalid tender reference.');
            return;
        }

        if (!tender?.documents || !tender.documents.toLowerCase().includes('.pdf')) {
            toast.error('No PDF document uploaded for this tender.');
            return;
        }

        if (isExtracting) return;

        setIsExtracting(true);
        console.log('[AutoExtract] Requesting auto-extract', {
            event_type: 'autoextract_save',
            action: 'extraction_started',
            tender_id: tenderId,
            force,
        });
        toast.loading(force ? 'Re-extracting clauses and values with AI...' : 'Initiating AI extraction from tender PDF...', { id: 'auto-extract' });

        try {
            const res = await infoSheetsService.autoExtract(tenderId, force);

            // If backend already has completed extraction and force was not requested:
            if (res.status === 'existing_completed' && res.fields) {
                setIsExtracting(false);
                setExtractionData({
                    fields: res.fields,
                    self_classified_atc: res.self_classified_atc,
                    has_atc: res.has_atc,
                    missing_fields: res.missing_fields,
                    processing_time_ms: res.processing_time_ms,
                    documentIdentityCheck: res.documentIdentityCheck,
                    llm_status: res.llm_status,
                    last_error: (res as any)?.last_error || (res?.fields as any)?.metadata?.last_error || null,
                    failed_categories: res.failed_categories,
                });
                const populateResult = populateFormFromExtraction(form, res.fields as any);
                const indicators = extractFieldIndicators(res.fields as any, res.missing_fields);
                setFieldIndicators(indicators);
                setIsExtractionSaved(true);
                console.log('[AutoExtract] Using existing completed extraction (zero token cost)', {
                    event_type: 'autoextract_save',
                    action: 'cached_result_used',
                    tender_id: tenderId,
                });
                toast.success(
                    `Existing AI extraction loaded! ${populateResult.populatedCount} fields populated without re-extraction.`,
                    { id: 'auto-extract', duration: 5000 }
                );
                return;
            }

            const jobId = res.jobId;

            toast.loading('Analyzing PDF with VolksAI... extracting clauses and values', { id: 'auto-extract' });

            let attempts = 0;
            const maxAttempts = 65; // ~130 seconds timeout limit

            pollIntervalRef.current = setInterval(async () => {
                attempts++;
                try {
                    const statusRes = await infoSheetsService.getAutoExtractStatus(jobId);

                    if (statusRes.status === 'completed') {
                        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
                        setIsExtracting(false);

                        console.log('[AutoExtract] Extraction result received from worker', {
                            event_type: 'autoextract_save',
                            action: 'extraction_result_received',
                            tender_id: tenderId,
                            job_id: jobId,
                        });

                        setExtractionData({
                            fields: statusRes.fields,
                            self_classified_atc: statusRes.self_classified_atc,
                            has_atc: statusRes.has_atc,
                            missing_fields: statusRes.missing_fields,
                            processing_time_ms: statusRes.processing_time_ms,
                            documentIdentityCheck: statusRes.documentIdentityCheck,
                            llm_status: statusRes.llm_status,
                            last_error: (statusRes as any)?.last_error || (statusRes?.fields as any)?.metadata?.last_error || null,
                            failed_categories: statusRes.failed_categories,
                        });

                        const populateResult = populateFormFromExtraction(form, statusRes.fields as any);
                        const indicators = extractFieldIndicators(statusRes.fields as any, statusRes.missing_fields);
                        setFieldIndicators(indicators);

                        setIsExtractionSaved(true);
                        const missingCount = statusRes.missing_fields?.length || 0;
                        const fallbackCount = Object.values(indicators).filter((i) => i.type === 'fallback').length;

                        const lastErr = (statusRes as any)?.last_error || (statusRes?.fields as any)?.metadata?.last_error;
                        const isLlmFailed = statusRes.llm_status && statusRes.llm_status !== 'ok';

                        if (isLlmFailed) {
                            const errMessage = lastErr?.type === 'auth_error' || lastErr?.status === 401 || statusRes.llm_status === 'auth_error'
                                ? 'AI step failed: Anthropic API key rejected'
                                : lastErr?.type === 'timeout' || lastErr?.status === 408 || statusRes.llm_status === 'timeout'
                                ? 'AI step failed: Request timed out'
                                : lastErr?.type === 'rate_limited' || lastErr?.status === 429 || statusRes.llm_status === 'rate_limited'
                                ? 'AI step failed: Rate limit exceeded (429)'
                                : lastErr?.type === 'model_not_found' || lastErr?.status === 404 || statusRes.llm_status === 'model_not_found'
                                ? 'AI step failed: Model not found'
                                : 'AI step failed, some fields were not extracted';
                            toast.warning(
                                `${errMessage}. Partial extraction completed (${populateResult.populatedCount} fields auto-populated).`,
                                { id: 'auto-extract', duration: 7000 },
                            );
                        } else {
                            toast.success(
                                `AI Extraction complete! ${populateResult.populatedCount} fields auto-populated.${
                                    fallbackCount > 0 ? ` (${fallbackCount} fallback values)` : ''
                                }${missingCount > 0 ? ` (${missingCount} missing)` : ''}`,
                                { id: 'auto-extract', duration: 6000 },
                            );
                        }
                    } else if (statusRes.status === 'failed') {
                        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
                        setIsExtracting(false);
                        console.error('[AutoExtract] Extraction worker failed', {
                            event_type: 'autoextract_save',
                            action: 'extraction_failed',
                            tender_id: tenderId,
                            job_id: jobId,
                            error: statusRes.error,
                        });
                        toast.error(
                            statusRes.error || 'AI extraction failed for this tender document.',
                            { id: 'auto-extract', duration: 6000 },
                        );
                    } else if (attempts >= maxAttempts) {
                        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
                        setIsExtracting(false);
                        console.warn('[AutoExtract] Extraction timed out', {
                            event_type: 'autoextract_save',
                            action: 'extraction_timeout',
                            tender_id: tenderId,
                            job_id: jobId,
                        });
                        toast.error('Extraction timed out. You may check back in a moment or retry.', {
                            id: 'auto-extract',
                            duration: 6000,
                        });
                    }
                } catch (pollErr: any) {
                    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
                    setIsExtracting(false);
                    toast.error(
                        pollErr?.response?.data?.message || pollErr.message || 'Failed to poll extraction status.',
                        { id: 'auto-extract' },
                    );
                }
            }, 2000);
        } catch (err: any) {
            setIsExtracting(false);
            const msg = err?.response?.data?.message || err.message || 'Failed to initiate PDF auto-extraction.';
            toast.error(msg, { id: 'auto-extract' });
        }
    };

    const initialFormValues = useMemo(() => {
        if (mode === 'create') {
            // Set default teRecommendation to 'YES'
            const defaults = buildDefaultValues(tender);
            return { ...defaults, teRecommendation: defaults.teRecommendation || 'YES' };
        }
        return mapResponseToForm(initialData ?? null, tender);
    }, [initialData, tender, mode]);

    const form = useForm<TenderInfoSheetFormValues>({
        resolver: zodResolver(TenderInformationFormSchema) as any,
        defaultValues: initialFormValues,
    });

    useEffect(() => {
        form.reset(initialFormValues);
    }, [form, initialFormValues]);

    const { fields: clientFields, append: appendClient, remove: removeClient } = useFieldArray({
        control: form.control,
        name: 'clients',
    });

    const isIncomplete = approvalData?.tlDecision === '3';
    const incompleteFields = approvalData?.incompleteFields || [];

    const getIncompleteFieldComment = (fieldName: string): string | null => {
        const field = incompleteFields.find((f: { fieldName: string; comment?: string }) => f.fieldName === fieldName);
        return field?.comment || null;
    };

    // Watch for conditional fields
    const teRecommendation = form.watch('teRecommendation');
    const processingFeeRequired = form.watch('processingFeeRequired');
    const tenderFeeRequired = form.watch('tenderFeeRequired');
    const emdRequired = form.watch('emdRequired');
    const pbgRequired = form.watch('pbgRequired');
    const sdRequired = form.watch('sdRequired');
    const physicalDocsRequired = form.watch('physicalDocsRequired');
    const deliveryTimeInstallationInclusive = form.watch('deliveryTimeInstallationInclusive');
    const workValueType = form.watch('workValueType');
    const avgAnnualTurnoverCriteria = form.watch('avgAnnualTurnoverCriteria');
    const workingCapitalCriteria = form.watch('workingCapitalCriteria');
    const solvencyCertificateCriteria = form.watch('solvencyCertificateCriteria');
    const netWorthCriteria = form.watch('netWorthCriteria');

    // Derived: is the recommendation YES (show full form) or NO (show rejection only)
    const isRecommended = teRecommendation !== 'NO';

    // Clear deliveryTimeInstallation when inclusive is true
    useEffect(() => {
        if (deliveryTimeInstallationInclusive) {
            form.setValue('deliveryTimeInstallation', undefined, { shouldValidate: false });
        }
    }, [deliveryTimeInstallationInclusive, form]);

    // Courier details only apply when physical docs are required. The schema
    // still requires an answer, so keep a safe value when the section is hidden.
    useEffect(() => {
        if (physicalDocsRequired !== 'YES' && !form.getValues('courierDetailsPresent')) {
            form.setValue('courierDetailsPresent', 'NO', { shouldValidate: false });
        }
    }, [physicalDocsRequired, form]);

    // Clear rejection fields when switching to YES
    useEffect(() => {
        if (isRecommended) {
            form.setValue('teRejectionReason', undefined, { shouldValidate: false });
            form.setValue('teRejectionRemarks', undefined, { shouldValidate: false });
            form.setValue('teRejectionProof', [], { shouldValidate: false });
        }
    }, [isRecommended, form]);

    const isLoading = isTenderLoading || (mode === 'edit' && isInfoSheetLoading);
    const createInfoSheet = useCreateInfoSheet();
    const updateInfoSheet = useUpdateInfoSheet();
    const isSubmitting = createInfoSheet.isPending || updateInfoSheet.isPending;
    const teRejectionProof = form.watch('teRejectionProof');

    const handleSubmit: SubmitHandler<TenderInfoSheetFormValues> = async (values) => {
        try {
            const payload = mapFormToPayload(values);

            if (mode === 'create') {
                await createInfoSheet.mutateAsync({ tenderId, data: payload });
            } else {
                await updateInfoSheet.mutateAsync({ tenderId, data: payload });
            }

            navigate(paths.tendering.tenders);
        } catch (error) {
            console.error('Info sheet submission error:', error);
        }
    };

    if (isLoading) {
        return (
            <Card className="max-w-7xl mx-auto">
                <CardHeader>
                    <Skeleton className="h-8 w-64" />
                    <Skeleton className="h-4 w-48 mt-2" />
                </CardHeader>
                <CardContent>
                    <Skeleton className="h-[800px] w-full" />
                </CardContent>
            </Card>
        );
    }

    if (mode === 'edit' && !initialData && !isInfoSheetLoading) {
        return (
            <Card className="max-w-3xl mx-auto">
                <CardHeader>
                    <CardTitle>Info Sheet Not Found</CardTitle>
                    <CardDescription>
                        The selected tender does not have an info sheet yet.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                            Create a new info sheet to continue.
                        </AlertDescription>
                    </Alert>
                    <div className="mt-6 flex gap-3">
                        <Button variant="outline" onClick={() => navigate(-1)}>
                            <ArrowLeft className="mr-2 h-4 w-4" /> Back
                        </Button>
                        <Button onClick={() => navigate(paths.tendering.infoSheetCreate(tenderId))}>
                            Fill Info Sheet
                        </Button>
                    </div>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="max-w-7xl mx-auto">
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>
                            {mode === 'create' ? 'Create' : 'Edit'} Tender Information
                        </CardTitle>
                        <CardDescription className="mt-2">
                            {tender ? (
                                <>
                                    <span className="font-medium">{tender.tenderName}</span>{' '}
                                    • Tender No: {tender.tenderNo}
                                </>
                            ) : (
                                'Linked tender details'
                            )}
                            {Boolean(extractionData?.fields?.gemBidEndDate?.value) && (
                                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                                    <span
                                        className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                                        title={
                                            extractionData?.fields?.gemBidEndDate?.sources?.main_tender?.page
                                                ? `Extracted from Main Tender (Page ${extractionData.fields.gemBidEndDate.sources.main_tender.page})`
                                                : 'Extracted from GeM Tender Document'
                                        }
                                    >
                                        <Sparkles className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                                        GeM Bid End Date: {String(extractionData.fields.gemBidEndDate.value)}
                                    </span>
                                    {Boolean(extractionData?.fields?.gemBidOpeningDate?.value) && (
                                        <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                            Opening: {String(extractionData.fields.gemBidOpeningDate.value)}
                                        </span>
                                    )}
                                </div>
                            )}
                        </CardDescription>
                    </div>
                    <CardAction className="flex items-center gap-2">
                        {isExtractionSaved && (
                            (extractionData?.stale || extractionData?.isStale) ? (
                                <Badge
                                    variant="outline"
                                    data-testid="ai-extracted-outdated-badge"
                                    className="bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800 flex items-center gap-1 py-1 px-2.5"
                                >
                                    <AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                    <span>AI Extracted (Outdated)</span>
                                </Badge>
                            ) : ((extractionData?.llm_status && extractionData?.llm_status !== 'ok') || Boolean(extractionData?.last_error)) ? (
                                <Badge
                                    variant="outline"
                                    data-testid="ai-extracted-partial-badge"
                                    className="bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800 flex items-center gap-1 py-1 px-2.5"
                                >
                                    <AlertCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                    <span>AI Extracted (Partial)</span>
                                </Badge>
                            ) : (
                                <Badge
                                    variant="outline"
                                    data-testid="ai-extracted-badge"
                                    className="bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800 flex items-center gap-1 py-1 px-2.5"
                                >
                                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                    <span>AI Extracted</span>
                                </Badge>
                            )
                        )}
                        {extractionData?.fields && Object.keys(extractionData.fields).length > 0 && (
                            <Button
                                type="button"
                                variant={showPreview ? 'secondary' : 'outline'}
                                onClick={() => setShowPreview((prev) => !prev)}
                                className="flex items-center gap-1.5 cursor-pointer border-slate-700 hover:bg-slate-800"
                                title="Toggle side-by-side document extraction and citation preview"
                            >
                                <Eye className="h-4 w-4" />
                                <span>{showPreview ? 'Hide Preview' : 'Document Preview'}</span>
                                {discrepancyCount > 0 && (
                                    <Badge variant="outline" className="border-amber-500/50 bg-amber-500/20 text-amber-300 text-[10px] px-1.5 py-0 ml-0.5">
                                        {discrepancyCount} discrepanc{discrepancyCount > 1 ? 'ies' : 'y'}
                                    </Badge>
                                )}
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="default"
                            className="bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-sm transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={isExtracting || isTenderLoading || isInfoSheetLoading || !tender?.documents?.toLowerCase().includes('.pdf')}
                            title={!tender?.documents?.toLowerCase().includes('.pdf') ? 'A PDF document must be uploaded to the tender for AI extraction' : undefined}
                            onClick={() => handleAutoExtract(isExtractionSaved)}
                        >
                            {isExtracting ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Extracting from PDF...
                                </>
                            ) : isExtractionSaved ? (
                                <>
                                    <Sparkles className="mr-2 h-4 w-4" />
                                    {(extractionData?.stale || extractionData?.isStale)
                                        ? 'Analyze with AI again'
                                        : 'Re-Extract with AI'}
                                </>
                            ) : (
                                <>
                                    <Sparkles className="mr-2 h-4 w-4" />
                                    Auto-Extract with AI
                                </>
                            )}
                        </Button>
                        <Button variant="outline" onClick={() => navigate(-1)}>
                            <ArrowLeft className="mr-2 h-4 w-4" /> Back
                        </Button>
                    </CardAction>
                </div>
            </CardHeader>

            <CardContent>
                {(extractionData?.stale || extractionData?.isStale) && (
                    <Alert
                        role="alert"
                        data-testid="ai-extraction-stale"
                        className="mb-6 border-amber-500 bg-amber-50 dark:bg-amber-950/60"
                    >
                        <AlertCircle className="h-4 w-4 text-amber-600" />
                        <AlertDescription className="text-amber-800 dark:text-amber-200">
                            <div className="space-y-1.5">
                                <p className="font-semibold text-base">
                                    Tender documents changed since the last analysis; run Analyze with AI again
                                </p>
                                <p className="text-sm">
                                    Previously extracted values are displayed below for reference labelled as outdated. Run Analyze with AI again to update them against the latest uploaded documents.
                                </p>
                            </div>
                        </AlertDescription>
                    </Alert>
                )}
                {((extractionData?.llm_status && extractionData.llm_status !== 'ok') || Boolean(extractionData?.last_error)) && (
                    <Alert
                        role="alert"
                        data-testid="ai-extraction-unavailable"
                        className="mb-6 border-amber-500 bg-amber-50 dark:bg-amber-950/60"
                    >
                        <AlertCircle className="h-4 w-4 text-amber-600" />
                        <AlertDescription className="text-amber-800 dark:text-amber-200">
                            <div className="space-y-1.5">
                                <p className="font-semibold text-base">
                                    {extractionData?.last_error?.type === 'auth_error' || extractionData?.last_error?.status === 401 || extractionData?.llm_status === 'auth_error'
                                        ? 'AI step failed: Anthropic API key rejected (401 Unauthorized)'
                                        : extractionData?.last_error?.type === 'timeout' || extractionData?.last_error?.status === 408 || extractionData?.llm_status === 'timeout'
                                        ? 'AI step failed: Request timed out'
                                        : extractionData?.last_error?.type === 'rate_limited' || extractionData?.last_error?.status === 429 || extractionData?.llm_status === 'rate_limited'
                                        ? 'AI step failed: Rate limit exceeded (429)'
                                        : extractionData?.last_error?.type === 'model_not_found' || extractionData?.last_error?.status === 404 || extractionData?.llm_status === 'model_not_found'
                                        ? 'AI step failed: Model not found'
                                        : 'AI step failed, some fields were not extracted'}
                                </p>
                                <p className="text-sm">
                                    {extractionData?.last_error?.type === 'auth_error' || extractionData?.last_error?.status === 401 || extractionData?.llm_status === 'auth_error'
                                        ? 'The Anthropic API key was rejected by the service. Please verify ANTHROPIC_API_KEY in the environment configuration. Document parsing completed using rule-based pattern matching only.'
                                        : extractionData?.last_error?.type === 'timeout' || extractionData?.last_error?.status === 408 || extractionData?.llm_status === 'timeout'
                                        ? 'The AI request timed out before finishing. Document parsing completed using rule-based pattern matching only.'
                                        : 'The AI service could not be reached or encountered an error. Document parsing completed using rule-based pattern matching only. Some complex fields may require manual review.'}
                                    {extractionData?.failed_categories && extractionData.failed_categories.length > 0 && (
                                        <span className="block mt-1 text-xs opacity-90 font-medium">
                                            Skipped categories: {extractionData.failed_categories.join(', ')}
                                        </span>
                                    )}
                                </p>
                            </div>
                        </AlertDescription>
                    </Alert>
                )}
                {identityMismatch && (
                    <Alert
                        role="alert"
                        data-testid="document-identity-mismatch"
                        className="mb-6 border-red-500 bg-red-50 dark:bg-red-950/60"
                    >
                        <AlertCircle className="h-4 w-4 text-red-600" />
                        <AlertDescription className="text-red-800 dark:text-red-200">
                            <div className="space-y-1.5">
                                <p className="font-semibold">
                                    The main tender and the ATC document appear to belong to different tenders.
                                </p>
                                <p className="text-sm">
                                    Main tender states{' '}
                                    <span className="font-mono font-semibold">{identityMismatch.mainDocumentNumber}</span>
                                    {' '}but the ATC states{' '}
                                    <span className="font-mono font-semibold">{identityMismatch.atcDocumentNumber}</span>.
                                    Values extracted from the ATC may come from another tender. Check the uploaded
                                    documents before relying on this info sheet.
                                </p>
                            </div>
                        </AlertDescription>
                    </Alert>
                )}
                {showPreview && extractionData && (
                    <ExtractionPreviewPanel
                        fields={extractionData.fields}
                        selfClassifiedAtc={extractionData.self_classified_atc}
                        hasAtc={extractionData.has_atc}
                        missingFields={extractionData.missing_fields}
                        processingTimeMs={extractionData.processing_time_ms}
                        tenderDocuments={tender?.documents}
                        isStale={Boolean(extractionData?.stale || extractionData?.isStale)}
                        onClose={() => setShowPreview(false)}
                    />
                )}
                <Accordion type="single" collapsible className="w-full">
                    <AccordionItem value="tender-details">
                        <AccordionTrigger className="text-lg font-semibold bg-accent p-4 rounded-md cursor-pointer">
                            Tender Basic Details
                        </AccordionTrigger>
                        <AccordionContent>
                            <TenderView tender={tender as TenderInfoWithNames} />
                        </AccordionContent>
                    </AccordionItem>
                </Accordion>

                {isIncomplete && incompleteFields.length > 0 && (
                    <Alert className="mb-6 border-amber-500 bg-amber-50 dark:bg-amber-950">
                        <AlertCircle className="h-4 w-4 text-amber-600" />
                        <AlertDescription className="text-amber-800 dark:text-amber-200">
                            <div className="space-y-2">
                                <p className="font-semibold">
                                    This info sheet has been marked as incomplete by the TL.
                                </p>
                                <p className="text-sm">
                                    Please review and correct the following{' '}
                                    {incompleteFields.length} field(s) marked below:
                                </p>
                                <div className="flex flex-wrap gap-2 mt-2">
                                    {incompleteFields.map(
                                        (field: { fieldName: string; comment?: string }, idx: number) => (
                                            <Badge key={idx} variant="outline" className="border-amber-600">
                                                {infoSheetFieldOptions.find(
                                                    (opt: { value: string }) => opt.value === field.fieldName
                                                )?.label || field.fieldName}
                                            </Badge>
                                        )
                                    )}
                                </div>
                            </div>
                        </AlertDescription>
                    </Alert>
                )}

                {Object.keys(fieldIndicators).length > 0 && (() => {
                    const highCount = Object.values(fieldIndicators).filter(i => i.type === 'high').length;
                    const flaggedCount = Object.values(fieldIndicators).filter(i => i.type !== 'high').length;
                    return (
                        <Alert className="mt-6 mb-6 border-amber-500/60 bg-gradient-to-r from-amber-50/70 via-emerald-50/40 to-transparent dark:from-amber-950/40 dark:via-emerald-950/20 dark:to-transparent text-amber-900 dark:text-amber-200">
                            <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between w-full gap-2">
                                <div>
                                    <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                                        <span>AI Auto-Extraction Complete</span>
                                        {highCount > 0 && (
                                            <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                                ✓ {highCount} High Confidence
                                            </span>
                                        )}
                                        {flaggedCount > 0 && (
                                            <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                                                ⚠ {flaggedCount} Review Needed
                                            </span>
                                        )}
                                    </p>
                                    <AlertDescription className="text-xs text-muted-foreground mt-1">
                                        Green indicators show high-confidence extraction. Amber and red badges mark fallback clauses or missing values needing verification. Dropdowns also highlight AI-suggested choices.
                                    </AlertDescription>
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 text-xs border-muted-foreground/30 hover:bg-accent self-start sm:self-auto cursor-pointer"
                                    onClick={() => setFieldIndicators({})}
                                >
                                    Dismiss Badges
                                </Button>
                            </div>
                        </Alert>
                    );
                })()}

                <AiIndicatorsContext.Provider value={fieldIndicators}>
                    <Form {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit, handleInfoSheetFormErrors)}>
                        <div className="space-y-6 pt-4">
                            {/* ──────────────────────────────────────────────
                                TE Recommendation Toggle (always visible)
                               ────────────────────────────────────────────── */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                <div>
                                    <SelectField
                                        control={form.control}
                                        name="teRecommendation"
                                        label="Recommendation by TE"
                                        options={yesNoOptions}
                                        placeholder="Select recommendation"
                                    />
                                    {getIncompleteFieldComment('teRecommendation') && (
                                        <IncompleteFieldAlert
                                            comment={getIncompleteFieldComment('teRecommendation')!}
                                        />
                                    )}
                                </div>
                            </div>

                            {/* ──────────────────────────────────────────────
                                REJECTION SECTION (only when NO)
                               ────────────────────────────────────────────── */}
                            {!isRecommended && (
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                    <div>
                                        <SelectField
                                            control={form.control}
                                            name="teRejectionReason"
                                            label="Reason of Rejection *"
                                            options={rejectionReasonOptions}
                                            placeholder="Select rejection reason"
                                        />
                                        {getIncompleteFieldComment('teRejectionReason') && (
                                            <IncompleteFieldAlert
                                                comment={getIncompleteFieldComment('teRejectionReason')!}
                                            />
                                        )}
                                    </div>
                                    <div>
                                        <FieldWrapper
                                            control={form.control}
                                            name="teRejectionRemarks"
                                            label="Rejection Remarks *"
                                        >
                                            {(field) => (
                                                <textarea
                                                    className="border-input placeholder:text-muted-foreground h-24 w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                                                    placeholder="Enter rejection remarks..."
                                                    maxLength={1000}
                                                    {...field}
                                                />
                                            )}
                                        </FieldWrapper>
                                        {getIncompleteFieldComment('teRejectionRemarks') && (
                                            <IncompleteFieldAlert
                                                comment={getIncompleteFieldComment('teRejectionRemarks')!}
                                            />
                                        )}
                                    </div>
                                    <div>
                                        <FileUploader
                                            context="tender-rejection-proof"
                                            value={teRejectionProof}
                                            onChange={(paths) =>
                                                form.setValue('teRejectionProof', paths, {
                                                    shouldValidate: true,
                                                })
                                            }
                                            label="Proof of Rejection *"
                                            disabled={isSubmitting}
                                        />
                                        {getIncompleteFieldComment('teRejectionProof') && (
                                            <IncompleteFieldAlert
                                                comment={getIncompleteFieldComment('teRejectionProof')!}
                                            />
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* ──────────────────────────────────────────────
                                FULL FORM SECTION (only when YES / recommended)
                               ────────────────────────────────────────────── */}
                            {isRecommended && (
                                <>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                        {/* Processing Fee */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="processingFeeRequired"
                                                label="Processing Fees Required"
                                                options={yesNoOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('processingFeeRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('processingFeeRequired')!}
                                                />
                                            )}
                                        </div>
                                        {processingFeeRequired === 'YES' && (
                                            <>
                                                <div>
                                                    <MultiSelectField
                                                        control={form.control}
                                                        name="processingFeeModes"
                                                        label="Processing Fees Mode"
                                                        options={processingFeeOptions.map((option) => ({
                                                            value: String(option.value),
                                                            label: option.label,
                                                        }))}
                                                        placeholder="Select payment modes"
                                                    />
                                                    {getIncompleteFieldComment('processingFeeModes') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('processingFeeModes')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="processingFeeAmount"
                                                        label="Processing Fees Amount"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                placeholder="0.00"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('processingFeeAmount') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('processingFeeAmount')!}
                                                        />
                                                    )}
                                                </div>
                                            </>
                                        )}

                                        {/* Tender Fee */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="tenderFeeRequired"
                                                label="Tender Fees Required"
                                                options={yesNoOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('tenderFeeRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('tenderFeeRequired')!}
                                                />
                                            )}
                                        </div>
                                        {tenderFeeRequired === 'YES' && (
                                            <>
                                                <div>
                                                    <MultiSelectField
                                                        control={form.control}
                                                        name="tenderFeeModes"
                                                        label="Tender Fees Mode"
                                                        options={tenderFeeOptions.map((option) => ({
                                                            value: String(option.value),
                                                            label: option.label,
                                                        }))}
                                                        placeholder="Select payment modes"
                                                    />
                                                    {getIncompleteFieldComment('tenderFeeModes') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('tenderFeeModes')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="tenderFeeAmount"
                                                        label="Tender Fees Amount"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                placeholder="0.00"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('tenderFeeAmount') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('tenderFeeAmount')!}
                                                        />
                                                    )}
                                                </div>
                                            </>
                                        )}

                                        {/* EMD */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="emdRequired"
                                                label="EMD Required"
                                                options={emdRequiredOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('emdRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('emdRequired')!}
                                                />
                                            )}
                                        </div>
                                        {emdRequired === 'YES' && (
                                            <>
                                                <div>
                                                    <MultiSelectField
                                                        control={form.control}
                                                        name="emdModes"
                                                        label="EMD Mode"
                                                        options={paymentModeOptions.map((option) => ({
                                                            value: String(option.value),
                                                            label: option.label,
                                                        }))}
                                                        placeholder="Select payment modes"
                                                    />
                                                    {getIncompleteFieldComment('emdModes') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('emdModes')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="emdAmount"
                                                        label="EMD Amount"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                placeholder="0.00"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('emdAmount') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('emdAmount')!}
                                                        />
                                                    )}
                                                </div>
                                            </>
                                        )}

                                        {/* Tender Value */}
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="tenderValue"
                                                label="Tender Value (GST Inclusive)"
                                            >
                                                {(field) => (
                                                    <NumberInput
                                                        step={0.01}
                                                        placeholder="0.00"
                                                        value={
                                                            typeof field.value === 'number' ? field.value : null
                                                        }
                                                        onChange={field.onChange}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('tenderValue') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('tenderValue')!}
                                                />
                                            )}
                                        </div>

                                        {/* Bid Validity */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="bidValidityDays"
                                                label="Bid Validity (Days)"
                                                options={bidValidityOptions.map((option) => ({
                                                    value: String(option.value),
                                                    label: option.label,
                                                }))}
                                                placeholder="Select days"
                                            />
                                            {getIncompleteFieldComment('bidValidityDays') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('bidValidityDays')!}
                                                />
                                            )}
                                        </div>

                                        {/* MAF */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="mafRequired"
                                                label="MAF Required"
                                                options={mafRequiredOptions.map((option) => ({
                                                    value: String(option.value),
                                                    label: option.label,
                                                }))}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('mafRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('mafRequired')!}
                                                />
                                            )}
                                        </div>

                                        {/* PBG */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="pbgRequired"
                                                label="PBG Required"
                                                options={yesNoOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('pbgRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('pbgRequired')!}
                                                />
                                            )}
                                        </div>
                                        {pbgRequired === 'YES' && (
                                            <>
                                                <div>
                                                    <MultiSelectField
                                                        control={form.control}
                                                        name="pbgForm"
                                                        label="PBG (in form of)"
                                                        options={pbgFormOptions.map((option) => ({
                                                            value: String(option.value),
                                                            label: option.label,
                                                        }))}
                                                        placeholder="Select forms"
                                                    />
                                                    {getIncompleteFieldComment('pbgForm') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('pbgForm')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="pbgPercentage"
                                                        label="PBG %age"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                min={0}
                                                                max={100}
                                                                placeholder="Enter percentage (0-100)"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('pbgPercentage') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('pbgPercentage')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <SelectField
                                                        control={form.control}
                                                        name="pbgDurationMonths"
                                                        label="PBG Duration (Months)"
                                                        options={pbgDurationOptions.map((option) => ({
                                                            value: String(option.value),
                                                            label: option.label,
                                                        }))}
                                                        placeholder="Select duration"
                                                    />
                                                    {getIncompleteFieldComment('pbgDurationMonths') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('pbgDurationMonths')!}
                                                        />
                                                    )}
                                                </div>
                                            </>
                                        )}

                                        {/* SD */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="sdRequired"
                                                label="SD Required"
                                                options={yesNoOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('sdRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('sdRequired')!}
                                                />
                                            )}
                                        </div>
                                        {sdRequired === 'YES' && (
                                            <>
                                                <div>
                                                    <MultiSelectField
                                                        control={form.control}
                                                        name="sdForm"
                                                        label="SD (in form of)"
                                                        options={sdFormOptions.map((option) => ({
                                                            value: String(option.value),
                                                            label: option.label,
                                                        }))}
                                                        placeholder="Select forms"
                                                    />
                                                    {getIncompleteFieldComment('sdForm') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('sdForm')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="securityDepositPercentage"
                                                        label="SD %age"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                min={0}
                                                                max={100}
                                                                placeholder="Enter percentage (0-100)"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('securityDepositPercentage') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment(
                                                                'securityDepositPercentage'
                                                            )!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="sdDurationMonths"
                                                        label="SD Duration (Months)"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={1}
                                                                placeholder="Enter months"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={(value) => {
                                                                    field.onChange(value === 0 ? null : value);
                                                                }}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('sdDurationMonths') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('sdDurationMonths')!}
                                                        />
                                                    )}
                                                </div>
                                            </>
                                        )}

                                        {/* Commercial Evaluation */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="commercialEvaluation"
                                                label="Commercial Evaluation"
                                                options={commercialEvaluationOptions.map((option) => ({
                                                    value: String(option.value),
                                                    label: option.label,
                                                }))}
                                                placeholder="Select evaluation type"
                                            />
                                            {getIncompleteFieldComment('commercialEvaluation') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('commercialEvaluation')!}
                                                />
                                            )}
                                        </div>

                                        {/* Reverse Auction */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="reverseAuctionApplicable"
                                                label="Reverse Auction Applicable"
                                                options={yesNoOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('reverseAuctionApplicable') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment(
                                                        'reverseAuctionApplicable'
                                                    )!}
                                                />
                                            )}
                                        </div>

                                        {/* Payment Terms */}
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="paymentTermsSupply"
                                                label="Payment Terms on Supply (%)"
                                            >
                                                {(field) => (
                                                    <NumberInput
                                                        step={0.01}
                                                        min={0}
                                                        max={100}
                                                        placeholder="Enter percentage (0-100)"
                                                        value={
                                                            typeof field.value === 'number'
                                                                ? field.value
                                                                : null
                                                        }
                                                        onChange={field.onChange}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('paymentTermsSupply') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('paymentTermsSupply')!}
                                                />
                                            )}
                                        </div>
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="paymentTermsInstallation"
                                                label="Payment Terms on Installation (%)"
                                            >
                                                {(field) => (
                                                    <NumberInput
                                                        step={0.01}
                                                        min={0}
                                                        max={100}
                                                        placeholder="Enter percentage (0-100)"
                                                        value={
                                                            typeof field.value === 'number'
                                                                ? field.value
                                                                : null
                                                        }
                                                        onChange={field.onChange}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('paymentTermsInstallation') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment(
                                                        'paymentTermsInstallation'
                                                    )!}
                                                />
                                            )}
                                        </div>

                                        {/* Delivery Time */}
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="deliveryTimeSupply"
                                                label="Delivery Time (Supply/Total) - Days"
                                            >
                                                {(field) => (
                                                    <NumberInput
                                                        step={1}
                                                        placeholder="Enter number of days"
                                                        value={
                                                            typeof field.value === 'number'
                                                                ? field.value
                                                                : null
                                                        }
                                                        onChange={(value) => {
                                                            field.onChange(value === 0 ? null : value);
                                                        }}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('deliveryTimeSupply') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('deliveryTimeSupply')!}
                                                />
                                            )}
                                        </div>
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="deliveryTimeInstallationInclusive"
                                                label="Delivery Time for Installation"
                                            >
                                                {(field) => (
                                                    <div className="flex items-center space-x-2 h-10">
                                                        <Checkbox
                                                            id="deliveryTimeInstallationInclusive"
                                                            checked={field.value}
                                                            onCheckedChange={field.onChange}
                                                        />
                                                        <label
                                                            htmlFor="deliveryTimeInstallationInclusive"
                                                            className="text-sm font-medium cursor-pointer"
                                                        >
                                                            Inclusive in Supply/Total time
                                                        </label>
                                                    </div>
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment(
                                                'deliveryTimeInstallationInclusive'
                                            ) && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment(
                                                        'deliveryTimeInstallationInclusive'
                                                    )!}
                                                />
                                            )}
                                        </div>
                                        {!deliveryTimeInstallationInclusive && (
                                            <>
                                                <FieldWrapper
                                                    control={form.control}
                                                    name="deliveryTimeInstallation"
                                                    label="Installation Days (if not inclusive)"
                                                >
                                                    {(field) => (
                                                        <NumberInput
                                                            step={1}
                                                            placeholder="Enter number of days"
                                                            value={
                                                                typeof field.value === 'number'
                                                                    ? field.value
                                                                    : null
                                                            }
                                                            onChange={(value) => {
                                                                field.onChange(value === 0 ? null : value);
                                                            }}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                                {getIncompleteFieldComment('deliveryTimeInstallation') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment(
                                                            'deliveryTimeInstallation'
                                                        )!}
                                                    />
                                                )}
                                            </>
                                        )}

                                        {/* LD */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="ldRequired"
                                                label="LD Applicable"
                                                options={yesNoOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('ldRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('ldRequired')!}
                                                />
                                            )}
                                        </div>
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="ldPercentagePerWeek"
                                                label="LD/PRS Percentage (per week)"
                                            >
                                                {(field) => (
                                                    <NumberInput
                                                        step={0.01}
                                                        min={0}
                                                        max={5}
                                                        placeholder="Enter percentage (0-5)"
                                                        value={
                                                            typeof field.value === 'number'
                                                                ? field.value
                                                                : null
                                                        }
                                                        onChange={field.onChange}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('ldPercentagePerWeek') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('ldPercentagePerWeek')!}
                                                />
                                            )}
                                        </div>
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="maxLdPercentage"
                                                label="Maximum LD Percentage"
                                            >
                                                {(field) => (
                                                    <NumberInput
                                                        step={0.01}
                                                        min={0}
                                                        max={100}
                                                        placeholder="Enter percentage (0-100)"
                                                        value={
                                                            typeof field.value === 'number'
                                                                ? field.value
                                                                : null
                                                        }
                                                        onChange={field.onChange}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('maxLdPercentage') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('maxLdPercentage')!}
                                                />
                                            )}
                                        </div>

                                        {/* Physical Docs */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="physicalDocsRequired"
                                                label="Physical Docs Submission Required"
                                                options={yesNoOptions}
                                                placeholder="Select option"
                                            />
                                            {getIncompleteFieldComment('physicalDocsRequired') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('physicalDocsRequired')!}
                                                />
                                            )}
                                        </div>
                                        {physicalDocsRequired === 'YES' && (
                                            <>
                                                <div>
                                                    <SelectField
                                                        control={form.control}
                                                        name="physicalDocType"
                                                        label="Physical Document Type"
                                                        options={physicalDocTypeOptions}
                                                        placeholder="Select type"
                                                    />
                                                    {getIncompleteFieldComment('physicalDocType') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('physicalDocType')!}
                                                        />
                                                    )}
                                                </div>
                                                <FieldWrapper
                                                    control={form.control}
                                                    name="physicalDocsDeadline"
                                                    label="Physical Docs Submission Deadline"
                                                >
                                                    {(field) => (
                                                        <div className="space-y-1">
                                                            <DateTimeInput
                                                                value={
                                                                    typeof field.value === 'string'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                                className="bg-background"
                                                            />
                                                            <p className="text-xs text-muted-foreground flex items-center gap-1.5 pt-0.5">
                                                                <span className="inline-block px-1.5 py-0.5 rounded text-[11px] bg-amber-500/15 text-amber-500 font-medium">
                                                                    Derived rule
                                                                </span>
                                                                <span>Within 7 days of bid due date</span>
                                                            </p>
                                                        </div>
                                                    )}
                                                </FieldWrapper>
                                                {getIncompleteFieldComment('physicalDocsDeadline') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment(
                                                            'physicalDocsDeadline'
                                                        )!}
                                                    />
                                                )}
                                            </>
                                        )}

                                        {/* Pre-Bid Meeting */}
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="preBidMeeting"
                                                label="Pre-Bid Meeting Details"
                                            >
                                                {(field) => (
                                                    <textarea
                                                        className="border-input placeholder:text-muted-foreground h-24 w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                                                        placeholder="Date & time, venue, MS Teams ID / passcode..."
                                                        maxLength={2000}
                                                        {...field}
                                                        value={field.value ?? ''}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('preBidMeeting') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('preBidMeeting')!}
                                                />
                                            )}
                                        </div>

                                        {/* Site Visit / Survey */}
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="siteVisit"
                                                label="Site Visit / Survey Requirement"
                                            >
                                                {(field) => (
                                                    <textarea
                                                        className="border-input placeholder:text-muted-foreground h-24 w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                                                        placeholder="Mandatory / deemed / advisory details, certificate requirements, deadline..."
                                                        maxLength={2000}
                                                        {...field}
                                                        value={field.value ?? ''}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('siteVisit') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('siteVisit')!}
                                                />
                                            )}
                                        </div>

                                        {/* Sample Submission / Testing */}
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="sampleSubmission"
                                                label="Sample Submission / Testing Requirement"
                                            >
                                                {(field) => (
                                                    <textarea
                                                        className="border-input placeholder:text-muted-foreground h-24 w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                                                        placeholder="Submission timeline, sample quantity, testing lab/charges..."
                                                        maxLength={2000}
                                                        {...field}
                                                        value={field.value ?? ''}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('sampleSubmission') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('sampleSubmission')!}
                                                />
                                            )}
                                        </div>

                                        {/* Eligibility */}
                                        <div>
                                            <FieldWrapper
                                                control={form.control}
                                                name="techEligibilityAgeYears"
                                                label="Eligibility Criterion (Years)"
                                            >
                                                {(field) => (
                                                    <NumberInput
                                                        step={1}
                                                        placeholder="Enter number of years"
                                                        value={
                                                            typeof field.value === 'number'
                                                                ? field.value
                                                                : null
                                                        }
                                                        onChange={field.onChange}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('techEligibilityAgeYears') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment(
                                                        'techEligibilityAgeYears'
                                                    )!}
                                                />
                                            )}
                                        </div>
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="oemExperience"
                                                label="OEM Experience"
                                                options={yesNoOptions.map((option) => ({
                                                    value: option.value,
                                                    label: option.label,
                                                }))}
                                                placeholder="Select type"
                                            />
                                            {getIncompleteFieldComment('oemExperience') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('oemExperience')!}
                                                />
                                            )}
                                        </div>
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="workValueType"
                                                label="Work Value Type"
                                                options={workValueTypeOptions.map((option) => ({
                                                    value: option.value,
                                                    label: option.label,
                                                }))}
                                                placeholder="Select type"
                                            />
                                            {getIncompleteFieldComment('workValueType') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('workValueType')!}
                                                />
                                            )}
                                        </div>

                                        {/* Work Values */}
                                        {workValueType === 'WORKS_VALUES' && (
                                            <>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="orderValue1"
                                                        label="1 Work Value"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                placeholder="0.00"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('orderValue1') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('orderValue1')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="orderValue2"
                                                        label="2 Works Value"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                placeholder="0.00"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('orderValue2') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('orderValue2')!}
                                                        />
                                                    )}
                                                </div>
                                                <div>
                                                    <FieldWrapper
                                                        control={form.control}
                                                        name="orderValue3"
                                                        label="3 Works Value"
                                                    >
                                                        {(field) => (
                                                            <NumberInput
                                                                step={0.01}
                                                                placeholder="0.00"
                                                                value={
                                                                    typeof field.value === 'number'
                                                                        ? field.value
                                                                        : null
                                                                }
                                                                onChange={field.onChange}
                                                            />
                                                        )}
                                                    </FieldWrapper>
                                                    {getIncompleteFieldComment('orderValue3') && (
                                                        <IncompleteFieldAlert
                                                            comment={getIncompleteFieldComment('orderValue3')!}
                                                        />
                                                    )}
                                                </div>
                                            </>
                                        )}

                                        {/* Custom Eligibility */}
                                        {workValueType === 'CUSTOM' && (
                                            <div>
                                                <FieldWrapper
                                                    control={form.control}
                                                    name="customEligibilityCriteria"
                                                    label="Custom Eligibility Criteria"
                                                >
                                                    {(field) => (
                                                        <textarea
                                                            className="border-input placeholder:text-muted-foreground h-24 w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                                                            placeholder="Enter custom eligibility criteria..."
                                                            maxLength={1000}
                                                            {...field}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                                {getIncompleteFieldComment('customEligibilityCriteria') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment(
                                                            'customEligibilityCriteria'
                                                        )!}
                                                    />
                                                )}
                                            </div>
                                        )}

                                        {/* Technical & Commercial Documents */}
                                        <div>
                                            <MultiSelectField
                                                control={form.control}
                                                name="technicalWorkOrders"
                                                label="PO Selected for Technical Eligibility"
                                                options={pqrOptions}
                                                placeholder="Select documents"
                                            />
                                            {getIncompleteFieldComment('technicalWorkOrders') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('technicalWorkOrders')!}
                                                />
                                            )}
                                        </div>
                                        <div>
                                            <MultiSelectField
                                                control={form.control}
                                                name="commercialDocuments"
                                                label="Financial PQC Documents"
                                                options={financeDocumentOptions}
                                                placeholder="Select documents"
                                            />
                                            {getIncompleteFieldComment('commercialDocuments') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('commercialDocuments')!}
                                                />
                                            )}
                                        </div>

                                        {/* Financial Criteria */}
                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="avgAnnualTurnoverCriteria"
                                                label="Average Annual Turnover"
                                                options={aatOptions}
                                                placeholder="Select criteria"
                                            />
                                            {getIncompleteFieldComment('avgAnnualTurnoverCriteria') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment(
                                                        'avgAnnualTurnoverCriteria'
                                                    )!}
                                                />
                                            )}
                                        </div>
                                        {avgAnnualTurnoverCriteria === 'AMOUNT' && (
                                            <>
                                                <FieldWrapper
                                                    control={form.control}
                                                    name="avgAnnualTurnoverValue"
                                                    label="Amount"
                                                >
                                                    {(field) => (
                                                        <NumberInput
                                                            step={0.01}
                                                            placeholder="0.00"
                                                            value={
                                                                typeof field.value === 'number'
                                                                    ? field.value
                                                                    : null
                                                            }
                                                            onChange={field.onChange}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                                {getIncompleteFieldComment('avgAnnualTurnoverValue') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment(
                                                            'avgAnnualTurnoverValue'
                                                        )!}
                                                    />
                                                )}
                                            </>
                                        )}

                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="workingCapitalCriteria"
                                                label="Working Capital"
                                                options={wcOptions}
                                                placeholder="Select criteria"
                                            />
                                            {getIncompleteFieldComment('workingCapitalCriteria') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment(
                                                        'workingCapitalCriteria'
                                                    )!}
                                                />
                                            )}
                                        </div>
                                        {workingCapitalCriteria === 'AMOUNT' && (
                                            <div>
                                                <FieldWrapper
                                                    control={form.control}
                                                    name="workingCapitalValue"
                                                    label="Amount"
                                                >
                                                    {(field) => (
                                                        <NumberInput
                                                            step={0.01}
                                                            placeholder="0.00"
                                                            value={
                                                                typeof field.value === 'number'
                                                                    ? field.value
                                                                    : null
                                                            }
                                                            onChange={field.onChange}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                                {getIncompleteFieldComment('workingCapitalValue') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment(
                                                            'workingCapitalValue'
                                                        )!}
                                                    />
                                                )}
                                            </div>
                                        )}

                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="solvencyCertificateCriteria"
                                                label="Solvency Certificate"
                                                options={scOptions}
                                                placeholder="Select criteria"
                                            />
                                            {getIncompleteFieldComment('solvencyCertificateCriteria') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment(
                                                        'solvencyCertificateCriteria'
                                                    )!}
                                                />
                                            )}
                                        </div>
                                        {solvencyCertificateCriteria === 'AMOUNT' && (
                                            <div>
                                                <FieldWrapper
                                                    control={form.control}
                                                    name="solvencyCertificateValue"
                                                    label="Amount"
                                                >
                                                    {(field) => (
                                                        <NumberInput
                                                            step={0.01}
                                                            placeholder="0.00"
                                                            value={
                                                                typeof field.value === 'number'
                                                                    ? field.value
                                                                    : null
                                                            }
                                                            onChange={field.onChange}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                                {getIncompleteFieldComment('solvencyCertificateValue') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment(
                                                            'solvencyCertificateValue'
                                                        )!}
                                                    />
                                                )}
                                            </div>
                                        )}

                                        <div>
                                            <SelectField
                                                control={form.control}
                                                name="netWorthCriteria"
                                                label="Net Worth"
                                                options={nwOptions}
                                                placeholder="Select criteria"
                                            />
                                            {getIncompleteFieldComment('netWorthCriteria') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('netWorthCriteria')!}
                                                />
                                            )}
                                        </div>
                                        {netWorthCriteria === 'AMOUNT' && (
                                            <div>
                                                <FieldWrapper
                                                    control={form.control}
                                                    name="netWorthValue"
                                                    label="Amount"
                                                >
                                                    {(field) => (
                                                        <NumberInput
                                                            step={0.01}
                                                            placeholder="0.00"
                                                            value={
                                                                typeof field.value === 'number'
                                                                    ? field.value
                                                                    : null
                                                            }
                                                            onChange={field.onChange}
                                                        />
                                                    )}
                                                </FieldWrapper>
                                                {getIncompleteFieldComment('netWorthValue') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment('netWorthValue')!}
                                                    />
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {/* Client Details */}
                                    <div className="space-y-4 mt-6">
                                        <div className="">
                                            <h4 className="font-medium text-sm text-primary border-b pb-2">
                                                Client Details
                                            </h4>
                                            <div className='flex justify-between items-center'>  
                                                <div className='flex align-center'>
                                                {/* dropdowns for client details present and in contact*/}
                                                    <div className='p-3'>
                                                        <SelectField
                                                            control={form.control}
                                                            name="clientDetailsPresent"
                                                            label="Client Details Present"
                                                            options={yesNoOptions}
                                                            placeholder="Select option"
                                                        />
                                                        {getIncompleteFieldComment('clientDetailsPresent') && (
                                                            <IncompleteFieldAlert
                                                                comment={getIncompleteFieldComment('clientDetailsPresent')!}
                                                            />
                                                        )}
                                                    </div>

                                                    <div className='p-3'>
                                                        <SelectField
                                                            control={form.control}
                                                            name="customerInContact"
                                                            label="Customer In Contact"
                                                            options={yesNoOptions}
                                                            placeholder="Select option"
                                                        />
                                                        {getIncompleteFieldComment('customerInContact') && (
                                                            <IncompleteFieldAlert
                                                                comment={getIncompleteFieldComment('customerInContact')!}
                                                            />
                                                        )}
                                                    </div>

                                                </div>

                                                <div className='p-3 pt-5'>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() =>
                                                            appendClient({
                                                                clientName: '',
                                                                clientDesignation: '',
                                                                clientMobile: '',
                                                                clientEmail: '',
                                                            })
                                                        }
                                                    >
                                                        <Plus className="mr-2 h-4 w-4" /> Add Client
                                                    </Button>
                                                </div>
                                            </div>
                                            <p className="text-xs text-muted-foreground">
                                                At least one client contact is required.
                                            </p>
                                        </div>

                                        {clientFields.map((field, index) => (
                                            <div
                                                key={field.id}
                                                className="p-4 border rounded-lg space-y-4 bg-muted/20"
                                            >
                                                <div className="flex items-center justify-between">
                                                    <h5 className="font-medium text-sm">
                                                        Client {index + 1}
                                                    </h5>
                                                    {clientFields.length > 1 && (
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="sm"
                                                            onClick={() => removeClient(index)}
                                                        >
                                                            <Trash2 className="h-4 w-4 text-destructive" />
                                                        </Button>
                                                    )}
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                                    <div>
                                                        <FieldWrapper
                                                            control={form.control}
                                                            name={`clients.${index}.clientName`}
                                                            label="Name"
                                                        >
                                                            {(field) => (
                                                                <Input placeholder="Enter name" {...field} />
                                                            )}
                                                        </FieldWrapper>
                                                        {getIncompleteFieldComment(
                                                            `clients.${index}.clientName`
                                                        ) && (
                                                            <IncompleteFieldAlert
                                                                comment={getIncompleteFieldComment(
                                                                    `clients.${index}.clientName`
                                                                )!}
                                                            />
                                                        )}
                                                    </div>
                                                    <div>
                                                        <FieldWrapper
                                                            control={form.control}
                                                            name={`clients.${index}.clientDesignation`}
                                                            label="Designation"
                                                        >
                                                            {(field) => (
                                                                <Input
                                                                    placeholder="Enter designation"
                                                                    {...field}
                                                                />
                                                            )}
                                                        </FieldWrapper>
                                                        {getIncompleteFieldComment(
                                                            `clients.${index}.clientDesignation`
                                                        ) && (
                                                            <IncompleteFieldAlert
                                                                comment={getIncompleteFieldComment(
                                                                    `clients.${index}.clientDesignation`
                                                                )!}
                                                            />
                                                        )}
                                                    </div>
                                                    <div>
                                                        <FieldWrapper
                                                            control={form.control}
                                                            name={`clients.${index}.clientEmail`}
                                                            label="Email"
                                                        >
                                                            {(field) => (
                                                                <Input
                                                                    type="email"
                                                                    placeholder="Enter email"
                                                                    {...field}
                                                                />
                                                            )}
                                                        </FieldWrapper>
                                                        {getIncompleteFieldComment(
                                                            `clients.${index}.clientEmail`
                                                        ) && (
                                                            <IncompleteFieldAlert
                                                                comment={getIncompleteFieldComment(
                                                                    `clients.${index}.clientEmail`
                                                                )!}
                                                            />
                                                        )}
                                                    </div>
                                                    <div>
                                                        <FieldWrapper
                                                            control={form.control}
                                                            name={`clients.${index}.clientMobile`}
                                                            label="Number"
                                                            description="e.g., 1234567890, 9876543210"
                                                        >
                                                            {(field) => (
                                                                <div>
                                                                    <Input
                                                                        placeholder="Enter phone number(s), separated by comma"
                                                                        {...field}
                                                                    />
                                                                </div>
                                                            )}
                                                        </FieldWrapper>
                                                        {getIncompleteFieldComment(
                                                            `clients.${index}.clientMobile`
                                                        ) && (
                                                            <IncompleteFieldAlert
                                                                comment={getIncompleteFieldComment(
                                                                    `clients.${index}.clientMobile`
                                                                )!}
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="space-y-4 mt-6">
                                        {physicalDocsRequired === 'YES' && (
                                            <>
                                        <h3 className="text-lg font-semibold border-b pb-2">Courier Delivery Address</h3>

                                        <div className='w-1/5'>
                                            <div>
                                                <SelectField
                                                    control={form.control}
                                                    name="courierDetailsPresent"
                                                    label="Courier Details Present"
                                                    options={yesNoOptions}
                                                    placeholder="Select option"
                                                />
                                                {getIncompleteFieldComment('courierDetailsPresent') && (
                                                    <IncompleteFieldAlert
                                                        comment={getIncompleteFieldComment('courierDetailsPresent')!}
                                                    />
                                                )}
                                            </div>
                                        </div>
                                        
                                        {form.watch('courierAddress') && (
                                            <div className="bg-amber-50 dark:bg-amber-950/50 p-4 rounded-md mb-4">
                                                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 mb-2">
                                                    <AlertCircle className="h-4 w-4" />
                                                    <span className="text-sm font-semibold">Legacy Address Found</span>
                                                </div>
                                                <p className="text-sm text-amber-700 dark:text-amber-400 whitespace-pre-wrap">
                                                    {form.watch('courierAddress')}
                                                </p>
                                                <p className="text-xs text-amber-600 dark:text-amber-500 mt-2 italic">
                                                    Note: Please migrate this to the structured fields below.
                                                </p>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                                <FieldWrapper control={form.control} name="courierName" label="Name">
                                                    {(field) => <Input placeholder="Contact person name" {...field} value={field.value || ''} />}
                                                </FieldWrapper>
                                                <FieldWrapper control={form.control} name="courierPhone" label="Phone No">
                                                    {(field) => <Input placeholder="Contact phone number" {...field} value={field.value || ''} />}
                                                </FieldWrapper>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                                <FieldWrapper control={form.control} name="courierAddressLine1" label="Address Line 1">
                                                    {(field) => <Input placeholder="Building, Street, etc." {...field} value={field.value || ''} />}
                                                </FieldWrapper>
                                                <FieldWrapper control={form.control} name="courierAddressLine2" label="Address Line 2">
                                                    {(field) => <Input placeholder="Area, Landmark, etc." {...field} value={field.value || ''} />}
                                                </FieldWrapper>
                                            </div>

                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:col-span-2">
                                                <FieldWrapper control={form.control} name="courierCity" label="City">
                                                    {(field) => <Input placeholder="City" {...field} value={field.value || ''} />}
                                                </FieldWrapper>
                                                <FieldWrapper control={form.control} name="courierState" label="State">
                                                    {(field) => <Input placeholder="State" {...field} value={field.value || ''} />}
                                                </FieldWrapper>
                                                <FieldWrapper control={form.control} name="courierPincode" label="Pin Code">
                                                    {(field) => <Input placeholder="Pin Code" {...field} value={field.value || ''} />}
                                                </FieldWrapper>
                                            </div>
                                        </div>
                                            </>
                                        )}

                                        <div className="grid grid-cols-1 gap-6 mt-2">
                                            <FieldWrapper
                                                control={form.control}
                                                name="teRemark"
                                                label="TE Final Remark"
                                            >
                                                {(field) => (
                                                    <textarea
                                                        className="border-input placeholder:text-muted-foreground h-24 w-full rounded-md border bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
                                                        placeholder="Enter final remarks..."
                                                        maxLength={1000}
                                                        {...field}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            {getIncompleteFieldComment('teRemark') && (
                                                <IncompleteFieldAlert
                                                    comment={getIncompleteFieldComment('teRemark')!}
                                                />
                                            )}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* Submit Buttons */}
                        <div className="flex items-center justify-end gap-2 pt-6 border-t mt-6">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => navigate(-1)}
                                disabled={isSubmitting}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => form.reset(initialFormValues)}
                                disabled={isSubmitting}
                            >
                                Reset
                            </Button>
                            <Button type="submit" disabled={isSubmitting}>
                                {isSubmitting ? (
                                    <>
                                        <span className="animate-spin mr-2">⏳</span>
                                        {mode === 'create' ? 'Creating...' : 'Updating...'}
                                    </>
                                ) : (
                                    <>
                                        <Save className="mr-2 h-4 w-4" />
                                        {mode === 'create' ? 'Create' : 'Update'} Tender Information
                                    </>
                                )}
                            </Button>
                        </div>
                    </form>
                </Form>
                </AiIndicatorsContext.Provider>
            </CardContent>
        </Card>
    );
}