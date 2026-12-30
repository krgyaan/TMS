import { useEffect, useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2, Ticket } from "lucide-react";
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
import { useCreditCardVouchers, useRedeemVoucher } from "@/hooks/api/useCreditCardExpenses";
import { useVoucherFormSchema, type UseVoucherFormValues } from "../helpers/creditCardExpenses.schema";

interface UseVoucherModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialVoucherId?: number | null;
}

const getTodayIso = () => new Date().toISOString().slice(0, 10);

export function UseVoucherModal({ open, onOpenChange, initialVoucherId = null }: UseVoucherModalProps) {
    const redeemMutation = useRedeemVoucher();
    const { data: vouchers = [], isLoading: isVouchersLoading } = useCreditCardVouchers(true);
    const { data: projects = [], isLoading: isProjectsLoading } = useAllProjectMasters(open);

    const form = useForm<UseVoucherFormValues>({
        resolver: zodResolver(useVoucherFormSchema),
        defaultValues: {
            voucherId: initialVoucherId,
            usageDate: getTodayIso(),
            amountUsed: null,
            projectId: null,
            invoiceFile: "",
            remarks: "",
        },
    });

    const selectedVoucherId = useWatch({ control: form.control, name: "voucherId" });
    const amountUsed = useWatch({ control: form.control, name: "amountUsed" });

    useEffect(() => {
        if (open) {
            form.reset({
                voucherId: initialVoucherId,
                usageDate: getTodayIso(),
                amountUsed: null,
                projectId: null,
                invoiceFile: "",
                remarks: "",
            });
            redeemMutation.reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, initialVoucherId]);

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

    const isOverdraft =
        selectedVoucher !== null &&
        amountUsed !== null &&
        Number.isFinite(amountUsed) &&
        Math.round(amountUsed * 100) > Math.round(selectedVoucher.remainingBalance * 100);

    const saving = redeemMutation.isPending;

    const handleSubmit = async (values: UseVoucherFormValues) => {
        if (!values.voucherId || values.amountUsed === null || !values.projectId) return;

        // Client-side integer-paise overdraft check (also enforced atomically on backend with FOR UPDATE)
        if (selectedVoucher && Math.round(values.amountUsed * 100) > Math.round(selectedVoucher.remainingBalance * 100)) {
            form.setError("amountUsed", {
                type: "manual",
                message: `Exceeds remaining balance (${formatINR(selectedVoucher.remainingBalance)})`,
            });
            return;
        }

        try {
            await redeemMutation.mutateAsync({
                voucherId: values.voucherId,
                usageDate: values.usageDate,
                amountUsed: values.amountUsed,
                projectId: values.projectId,
                invoiceFile: values.invoiceFile.trim(),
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
                        <Ticket className="h-5 w-5 text-primary" />
                        Use Voucher
                    </DialogTitle>
                    <DialogDescription>
                        Spend from an available voucher against a project. This updates the voucher balance and counts toward Project Cost only.
                    </DialogDescription>
                </DialogHeader>

                {redeemMutation.error && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{handleQueryError(redeemMutation.error)}</AlertDescription>
                    </Alert>
                )}

                {!isVouchersLoading && vouchers.length === 0 && (
                    <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>No vouchers with available balance. Record a Voucher Purchase first.</AlertDescription>
                    </Alert>
                )}

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                        <FieldWrapper control={form.control} name="voucherId" label="Select Voucher *">
                            {field => (
                                <Select
                                    value={field.value ? String(field.value) : ""}
                                    onValueChange={val => field.onChange(Number(val) || null)}
                                    disabled={saving || isVouchersLoading || vouchers.length === 0}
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

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <FieldWrapper control={form.control} name="usageDate" label="Date Used *">
                                {field => <Input type="date" value={field.value} onChange={e => field.onChange(e.target.value)} disabled={saving} />}
                            </FieldWrapper>

                            <FieldWrapper control={form.control} name="amountUsed" label="Amount Used (₹) *">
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
                                    placeholder="e.g., Flight ticket, Hotel booking"
                                    maxLength={500}
                                    disabled={saving}
                                />
                            )}
                        </FieldWrapper>

                        <DialogFooter className="pt-2">
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={saving || vouchers.length === 0 || isOverdraft}>
                                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Record Voucher Usage
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
}
