import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useAccountsApproval, useDeliveryChallan, useSubmitTlApproval } from "@/hooks/api/useDeliveryChallans";
import { AlertCircle, ArrowLeft, CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

export default function DeliveryChallanApprovalPage() {
    const { dcId } = useParams<{ dcId: string }>();
    const navigate = useNavigate();
    const id = Number(dcId);
    const { data: challan, isLoading, isError, error } = useDeliveryChallan(Number.isFinite(id) ? id : null);
    const submitTlApproval = useSubmitTlApproval();
    const accountsApproval = useAccountsApproval();
    const [remark, setRemark] = useState("");

    if (isLoading) {
        return (
            <div className="space-y-4 p-6">
                <Skeleton className="h-10 w-64" />
                <Skeleton className="h-64 w-full" />
            </div>
        );
    }

    if (isError || !challan) {
        return (
            <div className="p-6">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>
                        {(error as Error)?.message || "Delivery challan not found."}
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    const status = String(challan.status ?? "tl_pending");
    const canTlAct = ["tl_pending", "changes_requested", "rejected"].includes(status) && challan.tlStatus !== 1;
    const canAccountsAct = status === "accounts_pending";
    const pending = submitTlApproval.isPending || accountsApproval.isPending;

    const submitTl = async (tlStatus: number) => {
        if (tlStatus !== 1 && !remark.trim()) {
            toast.error("A remark is required.");
            return;
        }
        try {
            await submitTlApproval.mutateAsync({
                id,
                data: { tlStatus, tlComment: remark.trim() || undefined },
            });
            toast.success(tlStatus === 1 ? "Delivery challan approved." : tlStatus === 2 ? "Delivery challan rejected." : "Edit requested.");
            setRemark("");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to update TL approval.");
        }
    };

    const submitAccounts = async (approve: boolean) => {
        if (!approve && !remark.trim()) {
            toast.error("A rejection remark is required.");
            return;
        }
        try {
            await accountsApproval.mutateAsync({
                id,
                data: { approve, remark: remark.trim() || undefined },
            });
            toast.success(approve ? "Delivery challan approved." : "Delivery challan rejected.");
            setRemark("");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to update Accounts approval.");
        }
    };

    return (
        <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <Button variant="ghost" size="icon" aria-label="Go back" onClick={() => navigate(-1)}>
                        <ArrowLeft className="h-5 w-5" />
                    </Button>
                    <div>
                        <CardTitle>Delivery Challan Approval — {challan.invoiceNumber || `DC #${id}`}</CardTitle>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Customer: {challan.billingCustomerName || "—"} · Total: ₹{Number(challan.grandTotal || 0).toFixed(2)}
                        </p>
                    </div>
                </div>
                <Badge variant="outline">{status.replace(/_/g, " ")}</Badge>
            </CardHeader>
            <CardContent className="space-y-5">
                <div className="rounded-lg border p-4">
                    <h3 className="mb-2 text-sm font-semibold">Items</h3>
                    <div className="space-y-2">
                        {(challan.items ?? []).map((item: any) => (
                            <div key={item.id} className="flex items-center justify-between gap-4 text-sm">
                                <span>
                                    {item.itemDescription || "Item"}
                                    {item.isBillable === false ? " (component)" : ""}
                                </span>
                                <span className="tabular-nums">
                                    {Number(item.quantity || 0)} × ₹{Number(item.rate || 0).toFixed(2)}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>

                {(canTlAct || canAccountsAct) && (
                    <div className="space-y-3">
                        <Textarea
                            value={remark}
                            onChange={(event) => setRemark(event.target.value)}
                            placeholder={canAccountsAct ? "Accounts approval or rejection remark" : "TL approval, rejection or edit remark"}
                            rows={3}
                        />
                        <div className="flex flex-wrap gap-2">
                            {canTlAct && (
                                <>
                                    <Button type="button" disabled={pending} onClick={() => void submitTl(1)}>
                                        <CheckCircle2 className="mr-2 h-4 w-4" /> Approve
                                    </Button>
                                    <Button type="button" variant="outline" disabled={pending} onClick={() => void submitTl(3)}>
                                        Request Edit
                                    </Button>
                                    <Button type="button" variant="destructive" disabled={pending} onClick={() => void submitTl(2)}>
                                        <XCircle className="mr-2 h-4 w-4" /> Reject
                                    </Button>
                                </>
                            )}
                            {canAccountsAct && (
                                <>
                                    <Button type="button" disabled={pending} onClick={() => void submitAccounts(true)}>
                                        <CheckCircle2 className="mr-2 h-4 w-4" /> Approve
                                    </Button>
                                    <Button type="button" variant="destructive" disabled={pending} onClick={() => void submitAccounts(false)}>
                                        <XCircle className="mr-2 h-4 w-4" /> Reject
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
