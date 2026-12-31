import { Badge } from "@/components/ui/badge";
import type { PurchaseInvoiceApprovalStatus } from "./purchaseInvoice.types";

export const PURCHASE_INVOICE_STATUS_LABELS: Record<PurchaseInvoiceApprovalStatus, string> = {
    pending: "Pending Approval",
    approved: "Approved",
    rejected: "Rejected",
};

export function isPurchaseInvoiceEditable(status?: string | null): boolean {
    return status === "approved";
}

export function PurchaseInvoiceStatusBadge({ status }: { status?: string | null }) {
    const value = (status ?? "pending") as PurchaseInvoiceApprovalStatus;
    const variant = value === "approved" ? "default" : value === "rejected" ? "destructive" : "secondary";
    return <Badge variant={variant}>{PURCHASE_INVOICE_STATUS_LABELS[value] ?? value}</Badge>;
}
