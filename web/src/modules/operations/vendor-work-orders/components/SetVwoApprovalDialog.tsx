import React, { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { formatINR } from "@/hooks/useINRFormatter";
import { useSetVwoApproval } from "@/hooks/api/useVendorWorkOrders";
import { Loader2 } from "lucide-react";
import type { VendorWorkOrderRow } from "@/modules/operations/vendor-work-orders/helpers/vwoForm.types";
import SelectField from "@/components/form/SelectField";
import { Form } from "@/components/ui/form";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VendorCopyPreview } from "@/modules/operations/vendor-dispatch/components/VendorCopyPreview";

function parsePercentage(rateValue: string): number {
    if (rateValue === "NA") return 0;
    const parts = rateValue.split("_");
    return Number(parts.at(-1)) || 0;
}
import { TDS_SECTIONS, findSectionEntry } from "@/modules/operations/helpers/tds-sections";

interface SetVwoApprovalDialogProps {
    vwo: VendorWorkOrderRow;
    open: boolean;
    onClose: () => void;
}

interface TdsFormValues {
    tdsSection: string;
}

export const SetVwoApprovalDialog: React.FC<SetVwoApprovalDialogProps> = ({ vwo, open, onClose }) => {
    // Find the matching section from stored tdsSection, or default to NA
    const storedSection = vwo.tdsSection ?? "NA";
    const matchingEntry = TDS_SECTIONS.find(s => s.value === storedSection) ?? TDS_SECTIONS.find(s => s.value === "NA")!;

    const [action, setAction] = useState<"approve" | "reject">("approve");
    const [remark, setRemark] = useState("");

    const form = useForm<TdsFormValues>({
        defaultValues: { tdsSection: matchingEntry.value },
    });

    const selectedSection = form.watch("tdsSection");
    const isReject = action === "reject";

    // Derive percentage from the selected section code
    const tdsPercentage = findSectionEntry(selectedSection)?.percentage ?? 0;
    const totalAmount = Number(vwo.totalAmount) || 0;
    const extraChargesTaxable = Number(vwo.extraChargesTaxable) || 0;
    const extraChargesGst = Number(vwo.extraChargesGst) || 0;
    const itemSubtotal = totalAmount - extraChargesTaxable;
    const itemGst = (Number(vwo.totalGstAmt) || 0) - extraChargesGst;
    const grandTotal = Number(vwo.grandTotal) || 0;
    const tdsAmount = (itemSubtotal * tdsPercentage) / 100;
    const amountAfterTds = grandTotal - tdsAmount;

    const { mutate: saveApproval, isPending } = useSetVwoApproval();

    const handleSave = () => {
        if (isReject) {
            saveApproval({ id: vwo.id, data: { approve: false, remark } }, { onSuccess: () => onClose() });
        } else {
            if (!selectedSection) return;
            saveApproval({ id: vwo.id, data: { approve: true, tdsPercentage, tdsSection: selectedSection, remark } }, { onSuccess: () => onClose() });
        }
    };

    const isTlApproved = vwo.tlStatus === 1;
    // Allow save if rejecting, or if TL approved and a valid section is selected
    const canSave = isReject || (isTlApproved && findSectionEntry(selectedSection) !== undefined && tdsPercentage >= 0);
    const selectedEntry = findSectionEntry(selectedSection) ?? matchingEntry;
    const selectedLabel = selectedEntry?.label ?? "";

    const selectOptions = useMemo(() => TDS_SECTIONS.map(r => ({ value: r.value, label: r.label })), []);

    return (
        <Dialog open={open} onOpenChange={open => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Approve / Reject VWO {vwo.woNumber}</DialogTitle>
                    <DialogDescription>Select whether to approve TDS deduction or reject it with a remark.</DialogDescription>
                </DialogHeader>
                <Form {...form}>
                    <div className="space-y-4 py-2">
                        <RadioGroup value={action} onValueChange={v => setAction(v as "approve" | "reject")} className="flex gap-6">
                            <div className="flex items-center gap-2">
                                <RadioGroupItem value="approve" id="approve" />
                                <Label htmlFor="approve">Approve</Label>
                            </div>
                            <div className="flex items-center gap-2">
                                <RadioGroupItem value="reject" id="reject" />
                                <Label htmlFor="reject">Reject</Label>
                            </div>
                        </RadioGroup>

                        {!isReject && !isTlApproved && (
                            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                                Stage 1 TL approval is required before Accounts can approve this Work Order.
                            </div>
                        )}

                        {!isReject && (
                            <>
                                <SelectField control={form.control} name="tdsSection" label="TDS Section" options={selectOptions} placeholder="Select TDS section" />

                                <Separator />

                                <div className="space-y-2 text-sm">
                                    <h4 className="font-medium text-base">Summary</h4>
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">Items Total (Pre-GST)</span>
                                        <span>{formatINR(itemSubtotal)}</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">Other Charges (Pre-GST)</span>
                                        <span>{formatINR(extraChargesTaxable)}</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">GST Amount</span>
                                        <span>{formatINR(itemGst)}</span>
                                    </div>
                                    <div className="flex justify-between">
                                        <span className="text-muted-foreground">Other Charges GST</span>
                                        <span>{formatINR(extraChargesGst)}</span>
                                    </div>
                                    <div className="flex justify-between font-medium">
                                        <span>Grand Total</span>
                                        <span>{formatINR(vwo.grandTotal)}</span>
                                    </div>

                                    <Separator />

                                    <div className="flex justify-between text-destructive">
                                        <span>TDS {selectedLabel}</span>
                                        <span>- {formatINR(tdsAmount)}</span>
                                    </div>
                                    <div className="flex justify-between font-semibold text-base">
                                        <span>Amount After TDS</span>
                                        <span>{formatINR(amountAfterTds)}</span>
                                    </div>
                                    <p className="text-xs text-muted-foreground mt-1">This amount will be the maximum limit for raising payment requests against this VWO.</p>
                                </div>
                            </>
                        )}

                        {!isReject && <VendorCopyPreview docType="vwo" id={vwo.id} />}

                        <div>
                            <Label htmlFor="remark">Remark (optional)</Label>
                            <Textarea
                                id="remark"
                                value={remark}
                                onChange={e => setRemark(e.target.value)}
                                placeholder={isReject ? "Reason for rejection" : "Additional notes"}
                                rows={3}
                                className="mt-1"
                            />
                        </div>
                    </div>
                </Form>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={handleSave} disabled={!canSave || isPending}>
                        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {isReject ? "Reject & Save" : "Approve & Save"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
