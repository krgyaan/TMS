import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { formatINR } from "@/hooks/useINRFormatter";
import { useSendVendorPayment, useVendorDispatchStatus } from "@/hooks/api/useVendorDispatch";
import type { PaymentRequestRow } from "@/modules/operations/payment-requests/helpers/paymentRequest.types";
import type { VendorDocType } from "@/services/api/vendor-dispatch.api";
import { formatWhatsappNumber } from "../vendorContacts";

interface VendorPaymentDetailsDialogProps {
    payment: PaymentRequestRow | null;
    onClose: () => void;
}

const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter(x => x !== item) : [...list, item]);

const errorText = (err: unknown) => {
    const e = err as { response?: { data?: { message?: string | string[] } }; message?: string } | null;
    const msg = e?.response?.data?.message || e?.message || "Failed to send payment details.";
    return Array.isArray(msg) ? msg.join(", ") : String(msg);
};

/**
 * Shown after a payment is marked done for a PO/VWO whose copy was sent. Accounts pick
 * which saved vendor emails and numbers receive the payment details. Nothing is sent otherwise.
 */
export const VendorPaymentDetailsDialog: React.FC<VendorPaymentDetailsDialogProps> = ({ payment, onClose }) => {
    const docType: VendorDocType | null = payment?.purchaseOrderId ? "po" : payment?.vendorWorkOrderId ? "vwo" : null;
    const docId = (docType === "po" ? payment?.purchaseOrderId : payment?.vendorWorkOrderId) ?? 0;
    const { data: status, isLoading, isError, refetch } = useVendorDispatchStatus(docType ?? "po", docId, !!payment && !!docType);
    const sendPayment = useSendVendorPayment();

    const [emails, setEmails] = useState<string[]>([]);
    const [numbers, setNumbers] = useState<string[]>([]);

    useEffect(() => {
        setEmails([]);
        setNumbers([]);
    }, [payment?.id]);

    const copySent = !!status?.copySentAt;
    const open = !!payment && !!docType;
    const docLabel = docType === "vwo" ? "work order" : "purchase order";

    const gross = Number(payment?.amount ?? 0);
    const tds = Number(payment?.actualTdsDeducted ?? 0);
    const net = gross - tds;

    const handleSend = async () => {
        if (!payment || !docType) return;
        try {
            const result = await sendPayment.mutateAsync({
                docType,
                id: docId,
                body: { paymentRequestId: payment.id, emails, numbers },
            });
            if (result.failures.length > 0) {
                toast.error(`Payment details: ${result.failures.join("; ")}`);
            } else {
                const queued = result.emailQueued > 0 ? ` ${result.emailQueued} email(s) queued for delivery.` : "";
                toast.success(
                    `Payment details sent to ${result.emailSent} email(s) and ${result.whatsappSent} WhatsApp number(s).${queued}`
                );
            }
            onClose();
        } catch (err) {
            toast.error(errorText(err));
        }
    };

    return (
        <Dialog open={open} onOpenChange={next => !next && onClose()}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Send payment details to vendor?</DialogTitle>
                    <DialogDescription>Select who should receive the payment details. Choose none to skip.</DialogDescription>
                </DialogHeader>

                {payment && (
                    <div className="space-y-1 rounded-md border border-border p-3 text-sm">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Payment request</span>
                            <span>{payment.requestNo}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Payment amount</span>
                            <span>{formatINR(gross)}</span>
                        </div>
                        <div className="flex justify-between text-destructive">
                            <span>TDS deducted</span>
                            <span>- {formatINR(tds)}</span>
                        </div>
                        <div className="flex justify-between font-semibold">
                            <span>Net paid</span>
                            <span>{formatINR(net)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">UTR</span>
                            <span className="font-mono text-xs">{payment.utrNumber || "-"}</span>
                        </div>
                    </div>
                )}

                <div className="space-y-3">
                    {isError && !status ? (
                        <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 p-3 text-xs">
                            <span className="text-destructive">Could not load the vendor dispatch status.</span>
                            <Button size="sm" variant="outline" onClick={() => refetch()}>
                                Retry
                            </Button>
                        </div>
                    ) : isLoading || !status ? (
                        <p className="text-xs text-muted-foreground">Checking the vendor copy…</p>
                    ) : !copySent ? (
                        <p className="text-xs text-muted-foreground">
                            The vendor copy was not sent for this {docLabel}, so payment details cannot be sent to the vendor.
                        </p>
                    ) : (
                        <>
                            <div className="space-y-1.5">
                                <p className="text-xs font-medium">Emails</p>
                                {(status.savedEmails ?? []).length === 0 && <p className="text-xs text-muted-foreground">No saved emails.</p>}
                                {(status.savedEmails ?? []).map(email => (
                                    <label key={email} className="flex cursor-pointer items-center gap-2 text-xs">
                                        <Checkbox checked={emails.includes(email)} onCheckedChange={() => setEmails(prev => toggle(prev, email))} />
                                        <span>{email}</span>
                                    </label>
                                ))}
                            </div>
                            <div className="space-y-1.5">
                                <p className="text-xs font-medium">WhatsApp numbers</p>
                                {(status.savedNumbers ?? []).length === 0 && <p className="text-xs text-muted-foreground">No saved numbers.</p>}
                                {(status.savedNumbers ?? []).map(number => (
                                    <label key={number} className="flex cursor-pointer items-center gap-2 text-xs">
                                        <Checkbox checked={numbers.includes(number)} onCheckedChange={() => setNumbers(prev => toggle(prev, number))} />
                                        <span>{formatWhatsappNumber(number)}</span>
                                    </label>
                                ))}
                            </div>
                        </>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={onClose}>
                        {copySent ? "Skip" : "Close"}
                    </Button>
                    {copySent && (
                        <Button onClick={handleSend} disabled={sendPayment.isPending || emails.length + numbers.length === 0}>
                            {sendPayment.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                            {sendPayment.isPending ? "Sending..." : "Send payment details"}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};
