import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2, Ticket } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { NumberInput } from "@/components/form/NumberInput";
import { handleQueryError } from "@/lib/react-query";
import { useCreateCreditCardExpense, useCreditCards, useUpdateCreditCardExpense } from "@/hooks/api/useCreditCardExpenses";
import {
    addVoucherFormSchema,
    formatCreditCardLabel,
    type AddVoucherFormValues,
} from "../helpers/creditCardExpenses.schema";
import type { CreditCardExpenseRow } from "../helpers/creditCardExpenses.types";

interface AddVoucherModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    editingVoucherExpense?: CreditCardExpenseRow | null;
    onAddCardClick?: () => void;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

export function AddVoucherModal({ open, onOpenChange, editingVoucherExpense = null, onAddCardClick }: AddVoucherModalProps) {
    const isEdit = editingVoucherExpense !== null;
    const createExpenseMutation = useCreateCreditCardExpense();
    const updateExpenseMutation = useUpdateCreditCardExpense();
    const { data: cards = [], isLoading: isCardsLoading } = useCreditCards();

    const form = useForm<AddVoucherFormValues>({
        resolver: zodResolver(addVoucherFormSchema),
        defaultValues: {
            creditCardId: null,
            expenseDate: getTodayIso(),
            amount: null,
            voucherName: "",
            remarks: "",
        },
    });

    useEffect(() => {
        if (open) {
            if (editingVoucherExpense) {
                form.reset({
                    creditCardId: editingVoucherExpense.creditCardId,
                    expenseDate: String(editingVoucherExpense.expenseDate).slice(0, 10),
                    amount: editingVoucherExpense.amount,
                    voucherName: editingVoucherExpense.voucherName ?? "",
                    remarks: editingVoucherExpense.remarks ?? "",
                });
            } else {
                form.reset({
                    creditCardId: null,
                    expenseDate: getTodayIso(),
                    amount: null,
                    voucherName: "",
                    remarks: "",
                });
            }
            createExpenseMutation.reset();
            updateExpenseMutation.reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, editingVoucherExpense]);

    const saving = createExpenseMutation.isPending || updateExpenseMutation.isPending;
    const mutationError = isEdit ? updateExpenseMutation.error : createExpenseMutation.error;

    const handleSubmit = async (values: AddVoucherFormValues) => {
        if (!values.creditCardId || values.amount === null) return;
        try {
            if (isEdit && editingVoucherExpense) {
                await updateExpenseMutation.mutateAsync({
                    id: editingVoucherExpense.id,
                    data: {
                        creditCardId: values.creditCardId,
                        expenseDate: values.expenseDate,
                        amount: values.amount,
                        voucherName: values.voucherName.trim(),
                        remarks: values.remarks?.trim() || null,
                    },
                });
            } else {
                await createExpenseMutation.mutateAsync({
                    creditCardId: values.creditCardId,
                    expenseType: "VOUCHER_PURCHASE",
                    expenseDate: values.expenseDate,
                    amount: values.amount,
                    projectId: null,
                    invoiceFile: null,
                    voucherName: values.voucherName.trim(),
                    remarks: values.remarks?.trim() || null,
                });
            }
            onOpenChange(false);
        } catch {
            // Toast and inline Alert display the error
        }
    };

    return (
        <Dialog open={open} onOpenChange={next => !saving && onOpenChange(next)}>
            <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Ticket className="h-5 w-5 text-primary" />
                        {isEdit ? "Edit Voucher Purchase" : "Add Voucher"}
                    </DialogTitle>
                    <DialogDescription>
                        Purchase a voucher on a credit card (no project code or invoice required). Counted once in Card Spend.
                    </DialogDescription>
                </DialogHeader>

                {mutationError && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{handleQueryError(mutationError)}</AlertDescription>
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
                            <FieldWrapper control={form.control} name="expenseDate" label="Date of Purchase *">
                                {field => (
                                    <Input
                                        type="date"
                                        value={field.value}
                                        onChange={e => field.onChange(e.target.value)}
                                        disabled={saving}
                                    />
                                )}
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

                        <FieldWrapper
                            control={form.control}
                            name="voucherName"
                            label="Voucher Name *"
                            description="Initializes a tracked voucher with remaining balance equal to the purchase amount."
                        >
                            {field => (
                                <Input
                                    value={field.value}
                                    onChange={e => field.onChange(e.target.value)}
                                    placeholder="e.g., MMT Voucher"
                                    maxLength={150}
                                    disabled={saving}
                                />
                            )}
                        </FieldWrapper>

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
                                {isEdit ? "Update Voucher" : "Save Voucher"}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
}
