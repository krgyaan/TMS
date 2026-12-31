import { useEffect, useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CreditCard, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { Combobox, type SelectOption } from "@/components/form/SelectField";
import { NumberInput } from "@/components/form/NumberInput";
import { CompactFileUploader } from "@/components/file-upload/CompactFileUploader";
import { handleQueryError } from "@/lib/react-query";
import { formatINR } from "@/hooks/useINRFormatter";
import { useAllProjectMasters } from "@/hooks/api/useProjectMaster";
import {
    useCreateCreditCardExpense,
    useCreditCards,
    useCreditCardVouchers,
    useRedeemVoucher,
    useUpdateCreditCardExpense,
    useUpdateVoucherUsage,
} from "@/hooks/api/useCreditCardExpenses";
import {
    ADD_EXPENSE_MODAL_LABELS,
    addExpenseFormSchema,
    formatCreditCardLabel,
    type AddExpenseFormValues,
    type AddExpenseModalType,
} from "../helpers/creditCardExpenses.schema";
import type { CreditCardExpenseRow, CreditCardVoucherUsageRow } from "../helpers/creditCardExpenses.types";

interface AddExpenseModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialExpenseType?: AddExpenseModalType;
    initialVoucherId?: number | null;
    editingProjectExpense?: CreditCardExpenseRow | null;
    editingVoucherUsage?: CreditCardVoucherUsageRow | null;
    onAddCardClick?: () => void;
    onAddVoucherClick?: () => void;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

export function AddExpenseModal({
    open,
    onOpenChange,
    initialExpenseType = "PROJECT_EXPENSE",
    initialVoucherId = null,
    editingProjectExpense = null,
    editingVoucherUsage = null,
    onAddCardClick,
    onAddVoucherClick,
}: AddExpenseModalProps) {
    const isEditProject = editingProjectExpense !== null;
    const isEditUsage = editingVoucherUsage !== null;
    const isEdit = isEditProject || isEditUsage;

    const createExpenseMutation = useCreateCreditCardExpense();
    const updateExpenseMutation = useUpdateCreditCardExpense();
    const redeemVoucherMutation = useRedeemVoucher();
    const updateUsageMutation = useUpdateVoucherUsage();

    const { data: cards = [], isLoading: isCardsLoading } = useCreditCards();
    const { data: vouchers = [], isLoading: isVouchersLoading } = useCreditCardVouchers(!isEditUsage);
    const { data: projects = [], isLoading: isProjectsLoading } = useAllProjectMasters(open);

    const form = useForm<AddExpenseFormValues>({
        resolver: zodResolver(addExpenseFormSchema),
        defaultValues: {
            expenseType: initialExpenseType,
            creditCardId: null,
            voucherId: initialVoucherId,
            expenseDate: getTodayIso(),
            amount: null,
            projectId: null,
            invoiceFile: "",
            remarks: "",
        },
    });

    const expenseType = useWatch({ control: form.control, name: "expenseType" });
    const selectedVoucherId = useWatch({ control: form.control, name: "voucherId" });
    const amount = useWatch({ control: form.control, name: "amount" });

    const isProjectExpense = expenseType === "PROJECT_EXPENSE";

    useEffect(() => {
        if (open) {
            if (editingProjectExpense) {
                form.reset({
                    expenseType: "PROJECT_EXPENSE",
                    creditCardId: editingProjectExpense.creditCardId,
                    voucherId: null,
                    expenseDate: String(editingProjectExpense.expenseDate).slice(0, 10),
                    amount: editingProjectExpense.amount,
                    projectId: editingProjectExpense.projectId,
                    invoiceFile: editingProjectExpense.invoiceFile ?? "",
                    remarks: editingProjectExpense.remarks ?? "",
                });
            } else if (editingVoucherUsage) {
                form.reset({
                    expenseType: "VOUCHER_EXPENSE",
                    creditCardId: null,
                    voucherId: editingVoucherUsage.voucherId,
                    expenseDate: String(editingVoucherUsage.usageDate).slice(0, 10),
                    amount: editingVoucherUsage.amountUsed,
                    projectId: editingVoucherUsage.projectId,
                    invoiceFile: editingVoucherUsage.invoiceFile ?? "",
                    remarks: editingVoucherUsage.remarks ?? "",
                });
            } else {
                form.reset({
                    expenseType: initialExpenseType,
                    creditCardId: null,
                    voucherId: initialExpenseType === "VOUCHER_EXPENSE" ? initialVoucherId : null,
                    expenseDate: getTodayIso(),
                    amount: null,
                    projectId: null,
                    invoiceFile: "",
                    remarks: "",
                });
            }
            createExpenseMutation.reset();
            updateExpenseMutation.reset();
            redeemVoucherMutation.reset();
            updateUsageMutation.reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, initialExpenseType, initialVoucherId, editingProjectExpense, editingVoucherUsage]);

    // Clear opposite source selector when switching between Project Expense and Voucher Expense
    useEffect(() => {
        if (expenseType === "VOUCHER_EXPENSE") {
            form.setValue("creditCardId", null, { shouldValidate: false });
            form.clearErrors("creditCardId");
        } else {
            form.setValue("voucherId", null, { shouldValidate: false });
            form.clearErrors("voucherId");
        }
    }, [expenseType, form]);

    const selectedVoucher = useMemo(
        () => vouchers.find(v => Number(v.id) === Number(selectedVoucherId)) ?? null,
        [vouchers, selectedVoucherId],
    );

    const projectOptions = useMemo<SelectOption[]>(
        () =>
            projects.map(p => ({
                id: String(p.id),
                name: [p.projectCode, p.projectName].map(s => s?.trim()).filter(Boolean).join(" — ") || `Project #${p.id}`,
            })),
        [projects],
    );

    const availableBalanceForCurrentUsage = useMemo(() => {
        if (!selectedVoucher) return 0;
        const base = Math.round(selectedVoucher.remainingBalance * 100);
        const refunded = editingVoucherUsage ? Math.round(editingVoucherUsage.amountUsed * 100) : 0;
        return (base + refunded) / 100;
    }, [selectedVoucher, editingVoucherUsage]);

    const isOverdraft =
        !isProjectExpense &&
        selectedVoucher !== null &&
        amount !== null &&
        Number.isFinite(amount) &&
        Math.round(amount * 100) > Math.round(availableBalanceForCurrentUsage * 100);

    const saving =
        createExpenseMutation.isPending ||
        updateExpenseMutation.isPending ||
        redeemVoucherMutation.isPending ||
        updateUsageMutation.isPending;

    const mutationError = isEditProject
        ? updateExpenseMutation.error
        : isEditUsage
          ? updateUsageMutation.error
          : isProjectExpense
            ? createExpenseMutation.error
            : redeemVoucherMutation.error;

    const handleSubmit = async (values: AddExpenseFormValues) => {
        if (values.amount === null || !values.projectId) return;

        if (values.expenseType === "PROJECT_EXPENSE") {
            if (!values.creditCardId) return;
            try {
                if (isEditProject && editingProjectExpense) {
                    await updateExpenseMutation.mutateAsync({
                        id: editingProjectExpense.id,
                        data: {
                            creditCardId: values.creditCardId,
                            expenseDate: values.expenseDate,
                            amount: values.amount,
                            projectId: values.projectId,
                            invoiceFile: values.invoiceFile.trim(),
                            remarks: values.remarks?.trim() || null,
                        },
                    });
                } else {
                    await createExpenseMutation.mutateAsync({
                        creditCardId: values.creditCardId,
                        expenseType: "PROJECT_EXPENSE",
                        expenseDate: values.expenseDate,
                        amount: values.amount,
                        projectId: values.projectId,
                        invoiceFile: values.invoiceFile.trim(),
                        remarks: values.remarks?.trim() || null,
                    });
                }
                onOpenChange(false);
            } catch {
                // Toast and inline Alert display the error
            }
            return;
        }

        // VOUCHER_EXPENSE -> redeems from purchased voucher (counts as Project Cost only)
        if (!values.voucherId) return;
        if (selectedVoucher && Math.round(values.amount * 100) > Math.round(availableBalanceForCurrentUsage * 100)) {
            form.setError("amount", {
                type: "manual",
                message: `Exceeds available balance (${formatINR(availableBalanceForCurrentUsage)})`,
            });
            return;
        }

        try {
            if (isEditUsage && editingVoucherUsage) {
                await updateUsageMutation.mutateAsync({
                    id: editingVoucherUsage.id,
                    data: {
                        usageDate: values.expenseDate,
                        amountUsed: values.amount,
                        projectId: values.projectId,
                        invoiceFile: values.invoiceFile.trim(),
                        remarks: values.remarks?.trim() || null,
                    },
                });
            } else {
                await redeemVoucherMutation.mutateAsync({
                    voucherId: values.voucherId,
                    usageDate: values.expenseDate,
                    amountUsed: values.amount,
                    projectId: values.projectId,
                    invoiceFile: values.invoiceFile.trim(),
                    remarks: values.remarks?.trim() || null,
                });
            }
            onOpenChange(false);
        } catch {
            // Toast and inline Alert display the error
        }
    };

    const submitDisabled =
        saving ||
        (isProjectExpense ? cards.length === 0 : vouchers.length === 0 || isOverdraft);

    return (
        <Dialog open={open} onOpenChange={next => !saving && onOpenChange(next)}>
            <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <CreditCard className="h-5 w-5 text-primary" />
                        {isEditProject
                            ? "Edit Project Expense"
                            : isEditUsage
                              ? "Edit Voucher Expense"
                              : "Add Credit Card Expense"}
                    </DialogTitle>
                    <DialogDescription>
                        Record a direct Project Expense or a Voucher Expense (redeemed from a purchased voucher).
                    </DialogDescription>
                </DialogHeader>

                {mutationError && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{handleQueryError(mutationError)}</AlertDescription>
                    </Alert>
                )}

                {isProjectExpense && !isCardsLoading && cards.length === 0 && (
                    <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex items-center justify-between gap-2">
                            <span>No credit cards added yet. Add a card first.</span>
                            {onAddCardClick && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        onOpenChange(false);
                                        onAddCardClick();
                                    }}
                                >
                                    Add Card
                                </Button>
                            )}
                        </AlertDescription>
                    </Alert>
                )}

                {!isProjectExpense && !isVouchersLoading && vouchers.length === 0 && (
                    <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex items-center justify-between gap-2">
                            <span>No vouchers with available balance. Add a voucher first.</span>
                            {onAddVoucherClick && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                        onOpenChange(false);
                                        onAddVoucherClick();
                                    }}
                                >
                                    Add Voucher
                                </Button>
                            )}
                        </AlertDescription>
                    </Alert>
                )}

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                        <FieldWrapper control={form.control} name="expenseType" label="Expense Type *">
                            {field => (
                                <Select
                                    value={field.value}
                                    onValueChange={val => field.onChange(val as AddExpenseModalType)}
                                    disabled={saving || isEdit}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Select expense type" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="PROJECT_EXPENSE">{ADD_EXPENSE_MODAL_LABELS.PROJECT_EXPENSE}</SelectItem>
                                        <SelectItem value="VOUCHER_EXPENSE">{ADD_EXPENSE_MODAL_LABELS.VOUCHER_EXPENSE}</SelectItem>
                                    </SelectContent>
                                </Select>
                            )}
                        </FieldWrapper>

                        {isProjectExpense ? (
                            <FieldWrapper control={form.control} name="creditCardId" label="Credit Card *">
                                {field => (
                                    <Select
                                        value={field.value ? String(field.value) : ""}
                                        onValueChange={val => field.onChange(Number(val) || null)}
                                        disabled={saving || isCardsLoading || cards.length === 0}
                                    >
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder={isCardsLoading ? "Loading cards..." : "Select credit card"} />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {cards.map(card => (
                                                <SelectItem key={card.id} value={String(card.id)}>
                                                    {formatCreditCardLabel(card.name, card.last4)}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                )}
                            </FieldWrapper>
                        ) : (
                            <>
                                <FieldWrapper control={form.control} name="voucherId" label="Select Voucher *">
                                    {field => (
                                        <Select
                                            value={field.value ? String(field.value) : ""}
                                            onValueChange={val => field.onChange(Number(val) || null)}
                                            disabled={saving || isEditUsage || isVouchersLoading || vouchers.length === 0}
                                        >
                                            <SelectTrigger className="w-full">
                                                <SelectValue placeholder={isVouchersLoading ? "Loading vouchers..." : "Select available voucher"} />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {vouchers.map(v => (
                                                    <SelectItem key={v.id} value={String(v.id)}>
                                                        {v.voucherName} — Rem: {formatINR(v.remainingBalance)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    )}
                                </FieldWrapper>

                                {selectedVoucher && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2 text-xs">
                                        <span className="text-muted-foreground">
                                            Original: <strong className="text-foreground">{formatINR(selectedVoucher.purchaseAmount)}</strong>
                                        </span>
                                        <Badge variant="secondary" className="font-mono">
                                            Remaining: {formatINR(selectedVoucher.remainingBalance)}
                                        </Badge>
                                    </div>
                                )}
                            </>
                        )}

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <FieldWrapper
                                control={form.control}
                                name="expenseDate"
                                label={isProjectExpense ? "Date of Expense *" : "Date Used *"}
                            >
                                {field => (
                                    <Input
                                        type="date"
                                        value={field.value}
                                        onChange={e => field.onChange(e.target.value)}
                                        disabled={saving}
                                    />
                                )}
                            </FieldWrapper>

                            <FieldWrapper
                                control={form.control}
                                name="amount"
                                label={isProjectExpense ? "Amount (₹) *" : "Amount Used (₹) *"}
                            >
                                {field => (
                                    <NumberInput
                                        value={field.value}
                                        onChange={field.onChange}
                                        min={0.01}
                                        step={0.01}
                                        placeholder="0.00"
                                        disabled={saving}
                                    />
                                )}
                            </FieldWrapper>
                        </div>

                        {isOverdraft && selectedVoucher && (
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>
                                    Amount used exceeds the voucher&apos;s remaining balance of {formatINR(selectedVoucher.remainingBalance)}.
                                </AlertDescription>
                            </Alert>
                        )}

                        <FieldWrapper control={form.control} name="projectId" label="Project Code *">
                            {field => (
                                <Combobox
                                    value={field.value ? String(field.value) : ""}
                                    onChange={val => {
                                        const parsed = Number(val);
                                        field.onChange(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
                                    }}
                                    options={projectOptions}
                                    placeholder={isProjectsLoading ? "Loading projects..." : "Select project code"}
                                    disabled={saving || isProjectsLoading}
                                />
                            )}
                        </FieldWrapper>

                        <FieldWrapper
                            control={form.control}
                            name="invoiceFile"
                            label="Invoice *"
                            description="PDF, JPG, PNG, DOC, or XLS — max 10 MB"
                        >
                            {field => (
                                <CompactFileUploader
                                    context="credit-card-invoice"
                                    value={field.value || undefined}
                                    onChange={path => field.onChange(path ?? "")}
                                    disabled={saving}
                                />
                            )}
                        </FieldWrapper>

                        <FieldWrapper control={form.control} name="remarks" label="Remarks (Optional)">
                            {field => (
                                <Input
                                    value={field.value ?? ""}
                                    onChange={e => field.onChange(e.target.value)}
                                    placeholder={isProjectExpense ? "Optional note" : "e.g., Flight ticket, Hotel booking"}
                                    maxLength={500}
                                    disabled={saving}
                                />
                            )}
                        </FieldWrapper>

                        <DialogFooter className="pt-2">
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={submitDisabled}>
                                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                {isEdit
                                    ? isProjectExpense
                                        ? "Update Expense"
                                        : "Update Voucher Expense"
                                    : isProjectExpense
                                      ? "Save Expense"
                                      : "Save Voucher Expense"}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
}
