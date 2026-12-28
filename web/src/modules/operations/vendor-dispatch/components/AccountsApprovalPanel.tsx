import React, { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Form } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import SelectField from "@/components/form/SelectField";
import { formatINR } from "@/hooks/useINRFormatter";
import type { VendorDispatchStatus, VendorSendPayload } from "@/services/api/vendor-dispatch.api";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { VendorSendPicker } from "./VendorSendPicker";
import { TDS_RATES, parsePercentage } from "../tdsRates";

export interface AccountsApprovalPayload {
    approve: boolean;
    tdsPercentage?: number;
    remark?: string;
    vendorAdditions: { emails: string[]; numbers: string[] };
    /** Admin-only: force rejection even when a payment is done or an invoice exists. */
    overrideReject?: boolean;
}

interface AccountsApprovalPanelProps {
    docLabel: string;
    number: string;
    itemsTaxable: number;
    itemsGst: number;
    extraChargesTaxable: number;
    extraChargesGst: number;
    grandTotal: number;
    status: VendorDispatchStatus | undefined;
    contactEmails: Array<string | null | undefined>;
    contactNumbers: Array<string | null | undefined>;
    /** True when Accounts has already approved this document. */
    approved: boolean;
    /** TL approval state; Accounts may only reject until this is 1. */
    tlStatus: number;
    /** Rejection is blocked once a payment is done or an invoice is received. */
    rejectBlockedReason?: "payment_done" | "invoice_received" | null;
    /** True only for the Admin role; Super Users are intentionally excluded. */
    canOverrideReject?: boolean;
    /** Sale Invoice accounts approval has no TDS requirement. */
    showTds?: boolean;
    partyLabel?: string;
    approveCopyHint?: string;
    isPending: boolean;
    onSubmit: (payload: AccountsApprovalPayload) => Promise<void>;
}

const errorText = (err: unknown) => {
    const e = err as { response?: { data?: { message?: string | string[] } }; message?: string } | null;
    const msg = e?.response?.data?.message || e?.message || "Failed to save the Accounts decision.";
    return Array.isArray(msg) ? msg.join(", ") : String(msg);
};

/**
 * Stage 2 approval, shown on the same page as the TL review. Accounts can add
 * recipients but cannot remove the ones the Team Leader chose.
 */
export const AccountsApprovalPanel: React.FC<AccountsApprovalPanelProps> = ({
    docLabel,
    number,
    itemsTaxable,
    itemsGst,
    extraChargesTaxable,
    extraChargesGst,
    grandTotal,
    status,
    contactEmails,
    contactNumbers,
    approved,
    tlStatus,
    rejectBlockedReason,
    canOverrideReject = false,
    showTds = true,
    partyLabel = "vendor",
    approveCopyHint,
    isPending,
    onSubmit,
}) => {
    const tlApproved = tlStatus === 1;
    const [action, setAction] = useState<"approve" | "reject">(tlApproved ? "approve" : "reject");
    const [remark, setRemark] = useState("");
    const [additions, setAdditions] = useState<VendorSendPayload>({ sendCopy: true, emails: [], numbers: [] });
    const [error, setError] = useState<string | null>(null);
    const [overrideConfirmed, setOverrideConfirmed] = useState(false);

    const form = useForm<{ tdsRate: string }>({ defaultValues: { tdsRate: "" } });
    const selectedRate = form.watch("tdsRate");
    const isReject = action === "reject";
    const copyLocked = Boolean(status?.copySentAt);
    const tdsPercentage = selectedRate ? parsePercentage(selectedRate) : 0;
    const tdsAmount = (itemsTaxable * tdsPercentage) / 100;
    const amountAfterTds = grandTotal - tdsAmount;
    const selectOptions = useMemo(() => TDS_RATES.map(rate => ({ value: rate.value, label: rate.label })), []);
    const rejectBlocked = isReject && Boolean(rejectBlockedReason) && !(canOverrideReject && overrideConfirmed);
    const canSave = isReject
        ? remark.trim().length > 0 && !rejectBlocked
        : tlApproved && (!showTds || Boolean(selectedRate));

    useEffect(() => {
        setAction(tlApproved ? "approve" : "reject");
    }, [approved, tlApproved]);

    useEffect(() => {
        if (!isReject) setOverrideConfirmed(false);
    }, [isReject]);

    const blockedMessage =
        rejectBlockedReason === "payment_done"
            ? `A payment has already been marked done for this ${docLabel}, so it can no longer be rejected.`
            : rejectBlockedReason === "invoice_received"
              ? `A vendor invoice has already been received for this ${docLabel}, so it can no longer be rejected.`
              : null;

    const handleSave = async () => {
        if (!canSave || isPending) return;
        setError(null);
        try {
            await onSubmit({
                approve: !isReject,
                tdsPercentage: isReject || !showTds ? undefined : tdsPercentage,
                remark: remark.trim() || undefined,
                vendorAdditions: { emails: additions.emails, numbers: additions.numbers },
                ...(isReject && rejectBlockedReason && canOverrideReject ? { overrideReject: true } : {}),
            });
        } catch (err) {
            setError(errorText(err));
        }
    };

    return (
        <Card className="border-primary/30 shadow-sm">
            <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-5 w-5 text-primary" />
                    Accounts Approval (Stage 2)
                </CardTitle>
                <CardDescription className="text-xs">
                    {!tlApproved
                        ? `TL approval is still pending for this ${docLabel}; Accounts can only reject it at this stage.`
                        : approved
                          ? showTds
                              ? `This ${docLabel} is already approved. You can correct the TDS rate or reject it until a payment is done or an invoice is received. Admins can override this block with an explicit confirmation.`
                              : `This ${docLabel} is already approved.`
                          : showTds
                            ? `Review the ${docLabel} and choose a TDS section. Saving approves it and sends the vendor copy.`
                            : approveCopyHint ?? `Review the ${docLabel} and approve or reject.`}
                </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
                {tlApproved ? (
                    <RadioGroup value={action} onValueChange={v => setAction(v as "approve" | "reject")} className="flex gap-6">
                        <div className="flex items-center gap-2">
                            <RadioGroupItem value="approve" id="accounts-approve" />
                            <Label htmlFor="accounts-approve">{approved && showTds ? "Correct TDS" : "Approve"}</Label>
                        </div>
                        <div className="flex items-center gap-2">
                            <RadioGroupItem value="reject" id="accounts-reject" />
                            <Label htmlFor="accounts-reject">Reject</Label>
                        </div>
                    </RadioGroup>
                ) : (
                    <Alert className="py-2">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="text-xs">
                            Approval becomes available after the Team Leader approves this {docLabel}.
                        </AlertDescription>
                    </Alert>
                )}

                {blockedMessage && (
                    <Alert variant="destructive" className="py-2">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="text-xs">
                            {blockedMessage}
                            {canOverrideReject
                                ? " As an Admin you may override this block below; the payment or invoice already on record is not reverted."
                                : " Only an Admin can override this block."}
                        </AlertDescription>
                    </Alert>
                )}

                {isReject && rejectBlockedReason && canOverrideReject && (
                    <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2">
                        <Checkbox
                            id="override-reject"
                            className="mt-0.5"
                            checked={overrideConfirmed}
                            onCheckedChange={value => setOverrideConfirmed(value === true)}
                            disabled={isPending}
                        />
                        <Label htmlFor="override-reject" className="text-xs font-normal leading-snug">
                            I understand this is an Admin override: the payment/invoice already on record is not
                            reverted, and this rejection will be logged against my account.
                        </Label>
                    </div>
                )}

                {!isReject && showTds && (
                    <Form {...form}>
                        <SelectField
                            control={form.control}
                            name="tdsRate"
                            label="TDS Section"
                            options={selectOptions}
                            placeholder="Select TDS rate"
                        />
                    </Form>
                )}

                {!isReject && showTds && selectedRate && (
                    <div className="space-y-2 rounded-md border border-border p-3 text-sm">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Items Total (Pre-GST)</span>
                            <span>{formatINR(itemsTaxable)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Other Charges (Pre-GST)</span>
                            <span>{formatINR(extraChargesTaxable)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">GST Amount</span>
                            <span>{formatINR(itemsGst)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Other Charges GST</span>
                            <span>{formatINR(extraChargesGst)}</span>
                        </div>
                        <div className="flex justify-between font-medium">
                            <span>Grand Total</span>
                            <span>{formatINR(grandTotal)}</span>
                        </div>

                        <Separator />

                        <div className="flex justify-between text-destructive">
                            <span>TDS {TDS_RATES.find(rate => rate.value === selectedRate)?.label}</span>
                            <span>- {formatINR(tdsAmount)}</span>
                        </div>
                        <div className="flex justify-between text-base font-semibold">
                            <span>Amount After TDS</span>
                            <span>{formatINR(amountAfterTds)}</span>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            This amount is the maximum limit for raising payment requests against this {docLabel}.
                        </p>
                    </div>
                )}

                {!isReject && (
                    <div className="space-y-1">
                        <p className="text-xs font-medium capitalize">{partyLabel} recipients</p>
                        <p className="text-xs text-muted-foreground">
                            {copyLocked
                                ? `${number}: recipients are locked because the ${partyLabel} copy has already been sent.`
                                : showTds
                                  ? `${number}: the Team Leader's choices cannot be removed. Add any extra emails or numbers here; they are saved with the approval and the copy goes out on approval.`
                                  : `${number}: the Team Leader's choices cannot be removed. Add any extra emails or numbers; they are saved with the approval and the copy goes out after e-Invoiced.`}
                        </p>
                        <VendorSendPicker
                            value={additions}
                            onChange={setAdditions}
                            emailOptions={contactEmails}
                            numberOptions={contactNumbers}
                            docLabel={docLabel}
                            partyLabel={partyLabel}
                            lockedEmails={status?.recipients.tl.emails ?? []}
                            lockedNumbers={status?.recipients.tl.numbers ?? []}
                            disabled={isPending || copyLocked}
                            showToggle={false}
                        />
                    </div>
                )}

                <div className="space-y-1.5">
                    <Label htmlFor="accounts-remark" className="text-xs font-medium">
                        {isReject ? "Rejection Remark *" : "Remark (Optional)"}
                    </Label>
                    <Textarea
                        id="accounts-remark"
                        rows={3}
                        value={remark}
                        onChange={e => {
                            setRemark(e.target.value);
                            if (error) setError(null);
                        }}
                        placeholder={isReject ? "Reason for rejecting the order" : "Additional notes for the vendor or team"}
                        disabled={isPending}
                    />
                </div>

                {error && (
                    <Alert variant="destructive" className="py-2">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="text-xs">{error}</AlertDescription>
                    </Alert>
                )}

                <Button
                    type="button"
                    className="w-full gap-1.5"
                    variant={isReject ? "destructive" : "default"}
                    disabled={!canSave || isPending}
                    onClick={handleSave}
                >
                    {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                    {isPending
                        ? "Saving..."
                        : isReject
                          ? "Reject & Save"
                          : approved
                            ? "Correct TDS & Save"
                            : "Approve & Save"}
                </Button>
            </CardContent>
        </Card>
    );
};
