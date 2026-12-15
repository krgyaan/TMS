import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

export type InvoiceApprovalSubmission =
    | { stage: "tl"; tlStatus: 1 | 2 | 3; tlComment?: string }
    | { stage: "accounts"; approve: boolean; remark?: string };

interface InvoiceApprovalDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    stage: "tl" | "accounts";
    invoiceNumber: string;
    onSubmit: (data: InvoiceApprovalSubmission) => void;
    isLoading?: boolean;
}

export default function InvoiceApprovalDialog({ open, onOpenChange, stage, invoiceNumber, onSubmit, isLoading = false }: InvoiceApprovalDialogProps) {
    const [tlAction, setTlAction] = useState<"1" | "2" | "3">("1");
    const [accountsAction, setAccountsAction] = useState<"approve" | "reject">("approve");
    const [remark, setRemark] = useState("");

    useEffect(() => {
        if (open) {
            setTlAction("1");
            setAccountsAction("approve");
            setRemark("");
        }
    }, [open, stage]);

    const isTl = stage === "tl";
    const requiresRemark = isTl ? tlAction !== "1" : accountsAction === "reject";
    const canSubmit = !requiresRemark || remark.trim().length > 0;

    const handleSubmit = () => {
        if (!canSubmit) return;

        if (isTl) {
            onSubmit({
                stage: "tl",
                tlStatus: Number(tlAction) as 1 | 2 | 3,
                tlComment: remark.trim() || undefined,
            });
            return;
        }

        onSubmit({
            stage: "accounts",
            approve: accountsAction === "approve",
            remark: remark.trim() || undefined,
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{isTl ? "TL Approval" : "Accounts Approval"}</DialogTitle>
                    <DialogDescription>
                        Invoice {invoiceNumber}. {isTl ? "Stage 1: approve, request edits, or reject." : "Stage 2: final approval or rejection."}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    {isTl ? (
                        <RadioGroup value={tlAction} onValueChange={(value) => setTlAction(value as "1" | "2" | "3")} className="flex flex-wrap gap-5">
                            <div className="flex items-center gap-2">
                                <RadioGroupItem value="1" id="tl-approve" />
                                <Label htmlFor="tl-approve">Approve</Label>
                            </div>
                            <div className="flex items-center gap-2">
                                <RadioGroupItem value="3" id="tl-edit" />
                                <Label htmlFor="tl-edit">Edit Request</Label>
                            </div>
                            <div className="flex items-center gap-2">
                                <RadioGroupItem value="2" id="tl-reject" />
                                <Label htmlFor="tl-reject">Reject</Label>
                            </div>
                        </RadioGroup>
                    ) : (
                        <RadioGroup value={accountsAction} onValueChange={(value) => setAccountsAction(value as "approve" | "reject")} className="flex flex-wrap gap-5">
                            <div className="flex items-center gap-2">
                                <RadioGroupItem value="approve" id="accounts-approve" />
                                <Label htmlFor="accounts-approve">Approve</Label>
                            </div>
                            <div className="flex items-center gap-2">
                                <RadioGroupItem value="reject" id="accounts-reject" />
                                <Label htmlFor="accounts-reject">Reject</Label>
                            </div>
                        </RadioGroup>
                    )}

                    <div className="space-y-2">
                        <Label htmlFor="approval-remark">
                            Remark {requiresRemark ? <span className="text-destructive">*</span> : <span className="text-muted-foreground">(optional)</span>}
                        </Label>
                        <Textarea
                            id="approval-remark"
                            value={remark}
                            onChange={(event) => setRemark(event.target.value)}
                            placeholder={requiresRemark ? "Reason is required" : "Optional remarks"}
                            rows={3}
                        />
                    </div>
                </div>

                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        variant={isTl ? (tlAction === "1" ? "default" : "outline") : accountsAction === "approve" ? "default" : "destructive"}
                        onClick={handleSubmit}
                        disabled={!canSubmit || isLoading}
                    >
                        {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {isTl ? (tlAction === "1" ? "Approve" : tlAction === "3" ? "Request Edit" : "Reject") : accountsAction === "approve" ? "Approve" : "Reject"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
