import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import { ProjectNameCell } from "@/components/data-grid/renderers/ProjectNameCell";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDate, formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import type { ColDef, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { FileText } from "lucide-react";
import type { NavigateFunction } from "react-router-dom";

const STATUS_CONFIG: Record<string, { label: string; variant: "secondary" | "default" | "outline" | "success" | "destructive" }> = {
    draft: { label: "Draft", variant: "outline" },
    tl_pending: { label: "Pending TL", variant: "outline" },
    changes_requested: { label: "Changes Requested", variant: "default" },
    accounts_pending: { label: "Account Pending", variant: "secondary" },
    approved: { label: "Approved", variant: "secondary" },
    e_invoiced: { label: "E-Invoiced", variant: "success" },
    cancelled: { label: "Cancelled", variant: "destructive" },
    credit_note: { label: "Credit Note", variant: "default" },
    payment_received: { label: "Payment Received", variant: "success" },
    completed: { label: "Completed", variant: "success" },
    rejected: { label: "Rejected", variant: "destructive" },
};

export interface SaleInvoiceColumnRow {
    id: number;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    billingCustomerName: string | null;
    billingGst?: string | null;
    billingContactPerson?: string | null;
    billingPhone?: string | null;
    billingEmail?: string | null;
    projectName?: string | null;
    projectCode?: string | null;
    totalPreGst?: string | number | null;
    totalGst?: string | number | null;
    grandTotal?: string | number | null;
    status: string;
    tlStatus?: number | null;
    tlComment?: string | null;
    accountsApprovalRemark?: string | null;
    raisedByName?: string | null;
    createdAt?: string | null;
}

export function buildSaleInvoiceColumns({
    actions,
    navigate,
    includeProject = true,
}: {
    actions: ActionItem<any>[];
    navigate: NavigateFunction;
    includeProject?: boolean;
}): ColDef<any>[] {
    const columns: ColDef<any>[] = [
        {
            field: "invoiceNumber",
            headerName: "Invoice Number",
            sortable: true,
            filter: true,
            width: 150,
        },
        {
            field: "invoiceDate",
            headerName: "Date",
            sortable: true,
            filter: true,
            valueFormatter: (p: ValueFormatterParams) => formatDate(p.value),
        },
        {
            field: "billingCustomerName",
            headerName: "Customer",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 150,
            getQuickFilterText: (params) => {
                const d = params.data;
                return `${d.billingCustomerName} ${d.billingGst || ""} ${d.billingContactPerson || ""} ${d.billingPhone || ""} ${d.billingEmail || ""}`;
            },
            cellRenderer: (p: CustomCellRendererProps) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span className="truncate block max-w-[200px]">{p.value || "-"}</span>
                        </TooltipTrigger>
                        <TooltipContent side="top" align="start" className="max-w-xs">
                            <div className="space-y-1 text-xs">
                                <p><strong>GSTIN:</strong> {p.data?.billingGst || "—"}</p>
                                <div className="border-t my-1.5" />
                                <p><strong>Contact Person:</strong> {p.data?.billingContactPerson || "—"}</p>
                                <p><strong>Phone:</strong> {p.data?.billingPhone || "—"}</p>
                                <p><strong>Email:</strong> {p.data?.billingEmail || "—"}</p>
                            </div>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
    ];

    if (includeProject) {
        columns.push({
            field: "projectName",
            headerName: "Project Details",
            sortable: true,
            filter: true,
            minWidth: 200,
            cellRenderer: ProjectNameCell<any>,
        });
    }

    columns.push(
        {
            field: "grandTotal",
            headerName: "Invoice Amount",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams) => formatINR(Number(p.value || 0)),
            getQuickFilterText: (params) => {
                const d = params.data;
                return `${d.grandTotal} ${d.totalPreGst} ${d.totalGst}`;
            },
            cellRenderer: (p: CustomCellRendererProps) => {
                const d = p.data;
                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block">{formatINR(Number(p.value || 0))}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    <p><strong>Pre GST:</strong> {formatINR(Number(d?.totalPreGst || 0))}</p>
                                    <p><strong>GST:</strong> {formatINR(Number(d?.totalGst || 0))}</p>
                                    <p><strong>Grand Total:</strong> {formatINR(Number(d?.grandTotal || 0))}</p>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            headerName: "PDF",
            filter: false,
            sortable: false,
            maxWidth: 80,
            cellRenderer: (p: CustomCellRendererProps) => {
                if (!p.data) return null;
                return (
                    <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
                        onClick={() => navigate(paths.operations.siPdfVersions(p.data!.id))}
                    >
                        <FileText className="h-4 w-4" />
                        PDF
                    </button>
                );
            },
        },
        {
            field: "status",
            headerName: "Status",
            sortable: true,
            filter: true,
            width: 145,
            cellRenderer: (p: CustomCellRendererProps) => {
                const d = p.data;
                const status = p.value as string;
                const cfg = STATUS_CONFIG[status] || { label: status, variant: "outline" as const };
                const tlStatus = d?.tlStatus ?? 0;
                const tlStatusLabel =
                    tlStatus === 1
                        ? "Approved"
                        : tlStatus === 2
                          ? "Rejected"
                          : tlStatus === 3
                            ? "Edit Requested"
                            : "Pending";
                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Badge variant={cfg.variant} className="gap-1 cursor-pointer">
                                    {cfg.label}
                                </Badge>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    <p><strong>TL Approval:</strong> {tlStatusLabel}</p>
                                    {d?.tlComment && <p><strong>TL Comment:</strong> {d.tlComment}</p>}
                                    {d?.accountsApprovalRemark && (
                                        <p><strong>Accounts Remark:</strong> {d.accountsApprovalRemark}</p>
                                    )}
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            field: "raisedByName",
            headerName: "Raised By",
            sortable: true,
            filter: true,
            cellRenderer: (p: CustomCellRendererProps) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <Badge variant="outline" className="gap-1 cursor-pointer">
                                {p.data?.raisedByName || "—"}
                            </Badge>
                        </TooltipTrigger>
                        <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                            At {formatDateTime(p.data?.createdAt)}
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            headerName: "Actions",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<any>(actions),
            width: 80,
            pinned: "right" as const,
        },
    );

    return columns;
}
