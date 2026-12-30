import { useEffect, useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CreditCard, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { Combobox, type SelectOption } from "@/components/form/SelectField";
import { NumberInput } from "@/components/form/NumberInput";
import { CompactFileUploader } from "@/components/file-upload/CompactFileUploader";
import { handleQueryError } from "@/lib/react-query";
import { useAllProjectMasters } from "@/hooks/api/useProjectMaster";
import { useCreateCreditCardExpense, useCreditCards } from "@/hooks/api/useCreditCardExpenses";
import {
    EXPENSE_TYPE_LABELS,
    addExpenseFormSchema,
    formatCreditCardLabel,
    type AddExpenseFormValues,
} from "../helpers/creditCardExpenses.schema";
import type { CreditCardExpenseType } from "../helpers/creditCardExpenses.types";

interface AddExpenseModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onAddCardClick?: () => void;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

export function AddExpenseModal({ open, onOpenChange, onAddCardClick }: AddExpenseModalProps) {
    const createExpenseMutation = useCreateCreditCardExpense();
    const { data: cards = [], isLoading: isCardsLoading } = useCreditCards();
    const { data: projects = [], isLoading: isProjectsLoading } = useAllProjectMasters(open);

    const form = useForm<AddExpenseFormValues>({
        resolver: zodResolver(addExpenseFormSchema),
        defaultValues: {
            expenseType: "PROJECT_EXPENSE",
            creditCardId: null,
            expenseDate: getTodayIso(),
            amount: null,
            projectId: null,
            invoiceFile: "",
            voucherName: "",
            remarks: "",
        },
    });

    const expenseType = useWatch({ control: form.control, name: "expenseType" });
    const isProjectExpense = expenseType === "PROJECT_EXPENSE";

    useEffect(() => {
        if (open) {
            form.reset({
                expenseType: "PROJECT_EXPENSE",
                creditCardId: null,
                expenseDate: getTodayIso(),
                amount: null,
                projectId: null,
                invoiceFile: "",
                voucherName: "",
                remarks: "",
            });
            createExpenseMutation.reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    // Clear conditional fields when switching between Project Expense and Voucher Purchase
    useEffect(() => {
        if (expenseType === "VOUCHER_PURCHASE") {
            form.setValue("projectId", null, { shouldValidate: false });
            form.setValue("invoiceFile", "", { shouldValidate: false });
            form.clearErrors(["projectId", "invoiceFile"]);
        } else {
            form.setValue("voucherName", "", { shouldValidate: false });
            form.clearErrors("voucherName");
        }
    }, [expenseType, form]);

    const projectOptions = useMemo<SelectOption[]>(
        () =>
            projects.map(p => ({
                id: String(p.id),
                name: [p.projectCode, p.projectName].map(s => s?.trim()).filter(Boolean).join(" — ") || `Project #${p.id}`,
            })),
        [projects],
    );

    const saving = createExpenseMutation.isPending;

    const handleSubmit = async (values: AddExpenseFormValues) => {
        if (!values.creditCardId || values.amount === null) return;
        try {
            await createExpenseMutation.mutateAsync({
                creditCardId: values.creditCardId,
                expenseType: values.expenseType,
                expenseDate: values.expenseDate,
                amount: values.amount,
                projectId: values.expenseType === "PROJECT_EXPENSE" ? (values.projectId ?? null) : null,
                invoiceFile: values.expenseType === "PROJECT_EXPENSE" ? values.invoiceFile?.trim() || null : null,
                voucherName: values.expenseType === "VOUCHER_PURCHASE" ? values.voucherName?.trim() || null : null,
                remarks: values.remarks?.trim() || null,
            });
            onOpenChange(false);
        } catch {
            // Toast and inline Alert display the error
        }
    };

    return (
        <Dialog open={open} onOpenChange={next => !saving && onOpenChange(next)}>
            <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <CreditCard className="h-5 w-5 text-primary" />
                        Add Credit Card Expense
                    </DialogTitle>
                    <DialogDescription>
                        Record a direct Project Expense or a Voucher Purchase charged to a credit card.
                    </DialogDescription>
                </DialogHeader>

                {createExpenseMutation.error && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{handleQueryError(createExpenseMutation.error)}</AlertDescription>
                    </Alert>
                )}

                {!isCardsLoading && cards.length === 0 && (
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

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                        <FieldWrapper control={form.control} name="expenseType" label="Expense Type *">
                            {field => (
                                <Select
                                    value={field.value}
                                    onValueChange={val => field.onChange(val as CreditCardExpenseType)}
                                    disabled={saving}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="Select expense type" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="PROJECT_EXPENSE">{EXPENSE_TYPE_LABELS.PROJECT_EXPENSE}</SelectItem>
                                        <SelectItem value="VOUCHER_PURCHASE">{EXPENSE_TYPE_LABELS.VOUCHER_PURCHASE}</SelectItem>
                                    </SelectContent>
                                </Select>
                            )}
                        </FieldWrapper>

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

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <FieldWrapper control={form.control} name="expenseDate" label="Date of Expense *">
                                {field => <Input type="date" value={field.value} onChange={e => field.onChange(e.target.value)} disabled={saving} />}
                            </FieldWrapper>

                            <FieldWrapper control={form.control} name="amount" label="Amount (₹) *">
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

                        {isProjectExpense ? (
                            <>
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
                            </>
                        ) : (
                            <FieldWrapper
                                control={form.control}
                                name="voucherName"
                                label="Voucher Name *"
                                description="Initializes a tracked voucher with remaining balance equal to the purchase amount."
                            >
                                {field => (
                                    <Input
                                        value={field.value ?? ""}
                                        onChange={e => field.onChange(e.target.value)}
                                        placeholder="e.g., MMT Voucher"
                                        maxLength={150}
                                        disabled={saving}
                                    />
                                )}
                            </FieldWrapper>
                        )}

                        <FieldWrapper control={form.control} name="remarks" label="Remarks (Optional)">
                            {field => (
                                <Input
                                    value={field.value ?? ""}
                                    onChange={e => field.onChange(e.target.value)}
                                    placeholder="Optional note"
                                    maxLength={500}
                                    disabled={saving}
                                />
                            )}
                        </FieldWrapper>

                        <DialogFooter className="pt-2">
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={saving || cards.length === 0}>
                                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                {isProjectExpense ? "Save Expense" : "Save Voucher Purchase"}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
}
