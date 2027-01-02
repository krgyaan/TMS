import { ConditionalSection } from "@/components/form/ConditionalSection";
import { DateInput } from "@/components/form/DateInput";
import { SelectField } from "@/components/form/SelectField";
import { FileUploader } from "@/components/file-upload/FileUploader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useInfoSheet } from "@/hooks/api/useInfoSheets";
import { zodResolver } from "@hookform/resolvers/zod";
import { Info, Link2, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useForm } from "react-hook-form";
import { WIZARD_CONFIG, YES_NO_OPTIONS } from "../../helpers/constants";
import { calculateMaxLdDate } from "../../helpers/ldDate";
import { Page2FormSchema } from "../../helpers/woDetail.schema";
import { WizardNavigation } from "../WizardNavigation";

import FieldWrapper from "@/components/form/FieldWrapper";
import { BiBankGuaranteeRequestForm } from "@/modules/operations/project-dashboard/components/BiBankGuaranteeRequestForm";
import type { Page2FormValues, PageFormProps } from "../../helpers/woDetail.types";

interface Page2ComplianceProps extends PageFormProps {
    initialData?: Partial<Page2FormValues>;
    projectId?: number | null;
    isPbgLocked?: boolean;
}

const defaultValues: Page2FormValues = {
    ldApplicable: "false",
    maxLd: "",
    ldStartDate: "",
    maxLdDate: "",
    isPbgApplicable: "false",
    filledBgFormat: [],
    pbgBgDetails: undefined,
    isContractAgreement: "false",
    contractAgreementFormat: [],
    detailedPoApplicable: "false",
};

export function Page2Compliance({
    woBasicDetailId,
    tenderId,
    initialData,
    projectId,
    isPbgLocked = false,
    onSaveDraft,
    onSaveDraftOnly,
    onSkip,
    onBack,
    isSaving,
}: Page2ComplianceProps) {
    const form = useForm<Page2FormValues>({
        resolver: zodResolver(Page2FormSchema),
        defaultValues: { ...defaultValues, ...initialData },
    });

    const { data: infoSheet } = useInfoSheet(tenderId ?? null);
    const seededRef = useRef(false);
    const hasInitializedRef = useRef(Boolean(initialData));
    const lastLdStartRef = useRef<string | null>(null);

    const watchLdApplicable = form.watch("ldApplicable");
    const watchLdStartDate = form.watch("ldStartDate");
    const watchMaxLd = form.watch("maxLd");
    const watchPbgApplicable = form.watch("isPbgApplicable");
    const watchPbgBgDetails = form.watch("pbgBgDetails");
    const watchPbgBgId = form.watch("pbgBgId");
    const watchFilledBgFormat = form.watch("filledBgFormat");
    const watchContractAgreement = form.watch("isContractAgreement");
    const { dirtyFields, errors: formErrors } = form.formState;

    const pbgRootError = useMemo(() => {
        const pbgErrors = (formErrors as any)?.pbgBgDetails;
        return typeof pbgErrors?.message === "string" ? pbgErrors.message : undefined;
    }, [formErrors]);

    const pbgExternalErrors = useMemo(() => {
        const pbgErrors = (formErrors as any)?.pbgBgDetails;
        if (!pbgErrors || typeof pbgErrors !== "object") return undefined;
        const mapped: Record<string, string> = {};
        for (const [key, value] of Object.entries(pbgErrors)) {
            if (key === "message" || key === "type" || key === "ref") continue;
            const message = (value as { message?: unknown } | null)?.message;
            if (typeof message === "string" && message.trim() !== "") {
                mapped[key] = message;
            }
        }
        return Object.keys(mapped).length ? mapped : undefined;
    }, [formErrors]);

    const handlePbgChange = useCallback(
        (details: Record<string, any>) => {
            form.setValue("pbgBgDetails", details, { shouldDirty: true, shouldValidate: false });
            const files = Array.isArray(details?.bgFormatFiles)
                ? details.bgFormatFiles.filter((file: unknown): file is string => typeof file === "string" && file.trim() !== "")
                : [];
            form.setValue("filledBgFormat", files, { shouldDirty: true, shouldValidate: false });
            if ((form.formState.errors as any)?.pbgBgDetails) {
                form.clearErrors("pbgBgDetails");
            }
        },
        [form],
    );

    useEffect(() => {
        if (!initialData || hasInitializedRef.current) return;
        hasInitializedRef.current = true;
        form.reset({ ...defaultValues, ...initialData });
    }, [initialData, form]);

    useEffect(() => {
        if (!infoSheet || seededRef.current) return;
        seededRef.current = true;

        const isNew = !initialData;
        const current = form.getValues();
        const ldRequired = infoSheet.ldRequired?.toUpperCase();

        const ldApplicable = ldRequired === "YES" ? "true" : ldRequired === "NO" ? "false" : undefined;
        if (ldApplicable && (isNew || !current.ldApplicable)) {
            form.setValue("ldApplicable", ldApplicable, { shouldDirty: false, shouldValidate: false });
        }

        if (infoSheet.maxLdPercentage != null && (isNew || !current.maxLd)) {
            form.setValue("maxLd", String(infoSheet.maxLdPercentage), { shouldDirty: false, shouldValidate: false });
        }
    }, [infoSheet, initialData, form]);

    useEffect(() => {
        const startDate = watchLdStartDate ?? "";
        if (lastLdStartRef.current === null) {
            lastLdStartRef.current = startDate;
            return;
        }
        if (!dirtyFields.ldStartDate || startDate === lastLdStartRef.current) return;
        lastLdStartRef.current = startDate;

        const maxLd = watchMaxLd || infoSheet?.maxLdPercentage;
        const computed = calculateMaxLdDate(startDate, maxLd, infoSheet?.ldPercentagePerWeek);
        if (computed) {
            form.setValue("maxLdDate", computed, { shouldValidate: true });
        }
    }, [watchLdStartDate, watchMaxLd, dirtyFields.ldStartDate, infoSheet, form]);

    useEffect(() => {
        if (watchLdApplicable !== "true") {
            form.resetField("maxLd", { defaultValue: "" });
            form.resetField("ldStartDate", { defaultValue: "" });
            form.resetField("maxLdDate", { defaultValue: "" });
            form.clearErrors(["maxLd", "ldStartDate", "maxLdDate"]);
        }
    }, [watchLdApplicable, form]);

    useEffect(() => {
        if (watchPbgApplicable !== "true") {
            form.setValue("filledBgFormat", [], { shouldValidate: false });
            form.setValue("pbgBgDetails", null, { shouldValidate: false });
            form.setValue("pbgBgId", undefined, { shouldValidate: false });
            form.clearErrors(["filledBgFormat", "pbgBgDetails", "pbgBgId"] as any);
        }
    }, [watchPbgApplicable, form]);

    useEffect(() => {
        if (watchContractAgreement !== "true") {
            form.setValue("contractAgreementFormat", [], { shouldValidate: false });
            form.clearErrors("contractAgreementFormat");
        }
    }, [watchContractAgreement, form]);

    const handleSaveAndContinue = useCallback(async () => {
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

    return (
        <Form {...form}>
            <form onSubmit={(e) => e.preventDefault()} className="space-y-8">
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <ShieldCheck className="h-5 w-5 text-muted-foreground" />
                            Compliance Obligations
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-8">
                        {/* LD Section */}
                        <div>
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                <SelectField
                                    control={form.control}
                                    name="ldApplicable"
                                    label="LD Applicable?"
                                    options={YES_NO_OPTIONS}
                                    placeholder="Select"
                                />
                                <ConditionalSection show={watchLdApplicable === "true"}>
                                    <FieldWrapper control={form.control} name="maxLd" label="Max LD %">
                                        {(field) => <Input {...field} placeholder="e.g., 10.00" type="number" step="0.01" min="0" max="100" />}
                                    </FieldWrapper>
                                </ConditionalSection>
                                <ConditionalSection show={watchLdApplicable === "true"}>
                                    <FormField
                                        control={form.control}
                                        name="ldStartDate"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>LD Start Date</FormLabel>
                                                <FormControl>
                                                    <DateInput {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                </ConditionalSection>
                                <ConditionalSection show={watchLdApplicable === "true"}>
                                    <FormField
                                        control={form.control}
                                        name="maxLdDate"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Max LD Date</FormLabel>
                                                <FormControl>
                                                    <DateInput {...field} />
                                                </FormControl>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                </ConditionalSection>
                            </div>
                            {infoSheet && watchLdApplicable === "true" && (infoSheet.ldPercentagePerWeek != null || infoSheet.maxLdPercentage != null) && (
                                <p className="mt-2 text-xs text-muted-foreground">
                                    From tender info sheet: LD {infoSheet.ldPercentagePerWeek ?? "-"}% per week, max {infoSheet.maxLdPercentage ?? "-"}%. Max LD Date is calculated from the LD Start Date.
                                </p>
                            )}
                        </div>

                        <Separator />

                        {/* PBG Section */}
                        <div className="space-y-4">
                            <div className="max-w-xs">
                                <SelectField
                                    control={form.control}
                                    name="isPbgApplicable"
                                    label="PBG Applicable?"
                                    options={YES_NO_OPTIONS}
                                    placeholder="Select"
                                    disabled={isPbgLocked}
                                />
                            </div>

                            {isPbgLocked && watchPbgApplicable === "true" && (
                                <Alert>
                                    <Link2 className="h-4 w-4" />
                                    <AlertDescription>
                                        {watchPbgBgId
                                            ? `This performance bank guarantee is linked to the BI Bank Guarantee record #${watchPbgBgId}. Details are read-only after WO acceptance.`
                                            : "Bank Guarantee details are read-only after WO acceptance."}
                                    </AlertDescription>
                                </Alert>
                            )}

                            {pbgRootError && (
                                <Alert variant="destructive">
                                    <Info className="h-4 w-4" />
                                    <AlertDescription>{pbgRootError}</AlertDescription>
                                </Alert>
                            )}

                            <ConditionalSection show={watchPbgApplicable === "true"}>
                                <BiBankGuaranteeRequestForm
                                    embedded
                                    projectId={projectId ?? 0}
                                    woBasicDetailId={woBasicDetailId}
                                    tenderId={tenderId ?? undefined}
                                    initialData={
                                        (watchPbgBgDetails as Record<string, any> | null | undefined) ??
                                        (watchFilledBgFormat?.length
                                            ? { bgFormatFiles: watchFilledBgFormat }
                                            : null)
                                    }
                                    readOnly={isPbgLocked}
                                    onChange={handlePbgChange}
                                    externalErrors={pbgExternalErrors}
                                />
                            </ConditionalSection>
                        </div>

                        <Separator />

                        {/* Contract Agreement Section */}
                        <div className="space-y-4">
                            <div className="max-w-xs">
                                <SelectField
                                    control={form.control}
                                    name="isContractAgreement"
                                    label="Contract Agreement Required?"
                                    options={YES_NO_OPTIONS}
                                    placeholder="Select"
                                />
                            </div>
                            <ConditionalSection show={watchContractAgreement === "true"}>
                                <div className="space-y-1">
                                    <label className="text-sm font-medium">Contract Agreement File</label>
                                    <FileUploader
                                        context="tender-documents"
                                        value={form.watch("contractAgreementFormat") || []}
                                        onChange={(paths) => form.setValue("contractAgreementFormat", paths, { shouldValidate: true })}
                                    />
                                </div>
                            </ConditionalSection>
                        </div>

                        <Separator />

                        {/* PO Section */}
                        <div>
                            <div className="max-w-xs">
                                <SelectField
                                    control={form.control}
                                    name="detailedPoApplicable"
                                    label="Detailed PO/SAP Applicable?"
                                    options={YES_NO_OPTIONS}
                                    placeholder="Select"
                                />
                            </div>
                            <ConditionalSection show={form.watch("detailedPoApplicable") === "true"}>
                                <Alert className="mt-3">
                                    <Info className="h-4 w-4" />
                                    <AlertDescription>
                                        A followup for SAP PO will be automatically initiated once the TL accepts the PO.
                                    </AlertDescription>
                                </Alert>
                            </ConditionalSection>
                            <ConditionalSection show={form.watch("detailedPoApplicable") === "false"}>
                                <Alert className="mt-3">
                                    <Info className="h-4 w-4" />
                                    <AlertDescription>
                                        The WO Upload step will be skipped as Detailed PO is not applicable for this project.
                                    </AlertDescription>
                                </Alert>
                            </ConditionalSection>
                        </div>
                    </CardContent>
                </Card>

                <WizardNavigation
                    currentPage={2}
                    totalPages={WIZARD_CONFIG.TOTAL_PAGES}
                    canSkip={true}
                    isSubmitting={isSaving}
                    isSaving={isSaving}
                    onBack={onBack}
                    onSubmit={handleSaveAndContinue}
                    onSkip={onSkip}
                    onSaveDraft={handleSaveDraftOnly}
                />
            </form>
        </Form>
    );
}
