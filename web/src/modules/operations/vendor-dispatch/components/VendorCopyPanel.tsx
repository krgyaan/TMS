import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { useSendVendorCopy, useVendorDispatchStatus } from "@/hooks/api/useVendorDispatch";
import type { VendorDispatchStatus, VendorDocType, VendorSendPayload, VendorSendResult } from "@/services/api/vendor-dispatch.api";
import { formatWhatsappNumber } from "../vendorContacts";
import { VendorSendPicker } from "./VendorSendPicker";

interface VendorCopyPanelProps {
    docType: VendorDocType;
    id: number;
    emailOptions: Array<string | null | undefined>;
    numberOptions: Array<string | null | undefined>;
}

const EVENT_LABELS: Record<string, string> = {
    copy_sent: "Document copy",
    payment_sent: "Payment details",
};

function eventLabel(eventType: string | null) {
    const key = eventType?.split(".").at(-1) ?? "";
    return EVENT_LABELS[key] ?? eventType ?? "-";
}

/** Addresses that already received the document copy, taken from the trail. */
function copyRecipients(status: VendorDispatchStatus | undefined) {
    const emails = new Set<string>();
    const numbers = new Set<string>();
    // Matches the API's send-once check: simulated outcomes stay pending/retryable.
    const delivered = (value: string | null) => value === "sent" || value === "delivery_unknown";
    for (const entry of status?.trail ?? []) {
        if (!delivered(entry.status) || !entry.eventType?.endsWith(".copy_sent")) continue;
        for (const recipient of entry.recipients) {
            if (entry.channel === "email") emails.add(recipient.toLowerCase());
            else numbers.add(recipient);
        }
    }
    return { emails, numbers };
}

function summarize(result: VendorSendResult): string {
    if (result.status === "nothing_to_send") return "No recipients are saved for this document.";
    if (result.status === "already_sent") return "The copy has already been sent to every saved recipient.";
    const parts = [
        `Sent to ${result.emailSent} email(s) and ${result.whatsappSent} WhatsApp number(s).`,
        ...(result.emailQueued > 0 ? [`${result.emailQueued} email(s) queued for delivery.`] : []),
    ];
    if (result.failures.length > 0) parts.push(`${result.failures.length} failed: ${result.failures.join("; ")}`);
    return parts.join(" ");
}

const errorText = (err: unknown) => {
    const e = err as { response?: { data?: { message?: string | string[] } }; message?: string } | null;
    const msg = e?.response?.data?.message || e?.message || "Vendor send failed.";
    return Array.isArray(msg) ? msg.join(", ") : String(msg);
};

export const VendorCopyPanel: React.FC<VendorCopyPanelProps> = ({ docType, id, emailOptions, numberOptions }) => {
    const { data: status, isLoading, isError, refetch } = useVendorDispatchStatus(docType, id);
    const sendCopy = useSendVendorCopy();
    const [manualOpen, setManualOpen] = useState(false);
    const [manual, setManual] = useState<VendorSendPayload>({ sendCopy: true, emails: [], numbers: [] });
    const docLabel = docType === "vwo" ? "Work Order" : docType === "si" ? "Sale Invoice" : "Purchase Order";
    const partyLabel = docType === "si" ? "customer" : "vendor";

    const sent = useMemo(() => copyRecipients(status), [status]);

    if (isError && !status) {
        return (
            <Card>
                <CardContent className="flex items-center justify-between gap-3 py-4 text-sm">
                    <span className="text-destructive">Could not load the dispatch status.</span>
                    <Button size="sm" variant="outline" onClick={() => refetch()}>
                        Retry
                    </Button>
                </CardContent>
            </Card>
        );
    }
    if (isLoading || !status) {
        return (
            <Card>
                <CardContent className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking the dispatch status…
                </CardContent>
            </Card>
        );
    }

    const savedEmails = status.savedEmails;
    const savedNumbers = status.savedNumbers;
    const hasSaved = savedEmails.length + savedNumbers.length > 0;
    const copySent = !!status.copySentAt;
    const pending =
        savedEmails.filter(email => !sent.emails.has(email)).length +
        savedNumbers.filter(number => !sent.numbers.has(number)).length;

    const runSend = async (body?: { emails?: string[]; numbers?: string[] }) => {
        try {
            const result = await sendCopy.mutateAsync({ docType, id, body });
            toast.success(summarize(result));
            if (body) setManualOpen(false);
        } catch (err) {
            toast.error(errorText(err));
        }
    };

    return (
        <Card>
            <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between gap-2 text-base">
                    <span>{partyLabel === "customer" ? "Customer Copy" : "Vendor Copy"}</span>
                    {copySent ? (
                        <Badge variant="default">Sent {formatDateTime(status.copySentAt ?? "")}</Badge>
                    ) : (
                        <Badge variant="outline">Not sent</Badge>
                    )}
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
                {hasSaved ? (
                    <div className="space-y-1">
                        {savedEmails.map(email => (
                            <div key={email} className="flex items-center justify-between gap-2 text-xs">
                                <span>{email}</span>
                                <Badge variant={sent.emails.has(email) ? "default" : "outline"}>
                                    {sent.emails.has(email) ? "Sent" : "Pending"}
                                </Badge>
                            </div>
                        ))}
                        {savedNumbers.map(number => (
                            <div key={number} className="flex items-center justify-between gap-2 text-xs">
                                <span>{formatWhatsappNumber(number)}</span>
                                <Badge variant={sent.numbers.has(number) ? "default" : "outline"}>
                                    {sent.numbers.has(number) ? "Sent" : "Pending"}
                                </Badge>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="text-xs text-muted-foreground">The Team Leader did not choose any {partyLabel} recipients.</p>
                )}

                {!copySent && hasSaved && status.pendingReason && (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                        {status.pendingReason === "no_pdf"
                            ? `Not sent: the ${docLabel} PDF has not been generated, so the copy cannot go out. Ask an admin to regenerate the PDF, then press Send now.`
                            : "Not sent yet. Press Send now to retry."}
                    </p>
                )}

                <div className="flex flex-wrap gap-2">
                    {!copySent && hasSaved && (
                        <Button size="sm" onClick={() => runSend()} disabled={sendCopy.isPending} className="gap-1.5">
                            {sendCopy.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                            Send {docLabel} copy now
                        </Button>
                    )}
                    {!copySent && !hasSaved && (
                        <Button size="sm" variant="outline" onClick={() => setManualOpen(true)}>
                            Choose recipients and send
                        </Button>
                    )}
                    {copySent && pending > 0 && (
                        <Button size="sm" variant="outline" onClick={() => runSend()} disabled={sendCopy.isPending} className="gap-1.5">
                            {sendCopy.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                            Resend to {pending} pending
                        </Button>
                    )}
                </div>

                {status.trail.length > 0 && (
                    <div className="space-y-1.5 border-t pt-3">
                        <p className="text-xs font-medium text-muted-foreground">Sending trail</p>
                        {status.trail.map((entry, index) => (
                            <div key={`${entry.channel}-${entry.createdAt}-${index}`} className="text-xs">
                                <span className="text-muted-foreground">{formatDateTime(entry.createdAt ?? "")}</span>
                                {" · "}
                                <span className="font-medium">{entry.channel === "email" ? "Email" : "WhatsApp"}</span>
                                {" · "}
                                {eventLabel(entry.eventType)}
                                {" → "}
                                {entry.recipients.join(", ")}
                                {" · "}
                                <span className={entry.status === "sent" ? "text-emerald-700" : "text-destructive"}>
                                    {entry.status ?? "-"}
                                </span>
                                {entry.error && <p className="text-destructive">{entry.error}</p>}
                            </div>
                        ))}
                    </div>
                )}
            </CardContent>

            <Dialog open={manualOpen} onOpenChange={open => !open && setManualOpen(false)}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Send {docLabel} copy to {partyLabel}</DialogTitle>
                        <DialogDescription>Choose the emails and WhatsApp numbers to send the copy to. The choice is saved for later payment details.</DialogDescription>
                    </DialogHeader>
                    <VendorSendPicker
                        value={manual}
                        onChange={setManual}
                        emailOptions={emailOptions}
                        numberOptions={numberOptions}
                        docLabel={docLabel}
                        partyLabel={partyLabel}
                        disabled={sendCopy.isPending}
                        showToggle={false}
                    />
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setManualOpen(false)}>
                            Cancel
                        </Button>
                        <Button
                            onClick={() => runSend({ emails: manual.emails, numbers: manual.numbers })}
                            disabled={sendCopy.isPending || manual.emails.length + manual.numbers.length === 0}
                        >
                            {sendCopy.isPending ? "Sending..." : "Send copy"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </Card>
    );
};
