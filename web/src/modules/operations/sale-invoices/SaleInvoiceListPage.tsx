import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { useAccountsApproval, useAllSaleInvoices, useSubmitTlApproval } from "@/hooks/api/useSaleInvoices";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import type { SaleInvoiceListRow } from "@/modules/operations/sale-invoices/helpers/saleInvoice.types";
import type { ColDef, GridApi, GridReadyEvent, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Banknote, CheckCircle2, Eye, HandCoins, LampCeiling, Lock, Search, ShieldCheck, Upload, XCircle } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation, useNavigate } from "react-router-dom";
import { paths } from "@/app/routes/paths";
import CreditNoteDialog from "./components/CreditNoteDialog";
import HoldAmountDialog from "./components/HoldAmountDialog";
import HoldReleasedDialog from "./components/HoldReleasedDialog";
import PaymentReceivedDialog from "./components/PaymentReceivedDialog";
import RejectDialog from "./components/RejectDialog";
import InvoiceApprovalDialog, { type InvoiceApprovalSubmission } from "./components/InvoiceApprovalDialog";
import UploadInvoiceDialog from "./components/UploadInvoiceDialog";

const STATUS_CONFIG: Record<string, { label: string; variant: "secondary" | "default" | "outline" | "success" | "destructive" }> = {
    oe_request: { label: "OE Request", variant: "outline" },
    draft: { label: "Draft", variant: "secondary" },
    changes_requested: { label: "Changes Requested", variant: "default" },
    approved: { label: "Approved", variant: "success" },
    invoiced: { label: "Invoiced", variant: "secondary" },
    credit_note: { label: "Credit Note", variant: "default" },
    payment_received: { label: "Payment Received", variant: "success" },
    completed: { label: "Completed", variant: "success" },
    rejected: { label: "Rejected", variant: "destructive" },
};

const SUBTABS = [
    { key: "oe_request", label: "OE Request" },
    { key: "draft", label: "Draft" },
    { key: "changes_requested", label: "Changes Requested" },
    { key: "approved", label: "Approved" },
    { key: "invoiced", label: "Invoiced" },
    { key: "payment_received", label: "Payment Received" },
    { key: "completed", label: "Completed" },
    { key: "credit_note", label: "Credit Note" },
    { key: "rejected", label: "Rejected" },
] as const;

type SubTabKey = (typeof SUBTABS)[number]["key"];

const SaleInvoiceListPage: React.FC = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { data, isLoading } = useAllSaleInvoices();
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);

    const isAccountsSection = location.pathname.includes("/accounts/");
    const { hasPermission } = useAuth();
    const canAccountsApprove =
        hasPermission("accounts.sale-invoices", "approve") || hasPermission("ops.sale-invoices", "approve");

    // Dialog states
    const [uploadRow, setUploadRow] = useState<SaleInvoiceListRow | null>(null);
    const [creditNoteRow, setCreditNoteRow] = useState<SaleInvoiceListRow | null>(null);
    const [paymentReceivedRow, setPaymentReceivedRow] = useState<SaleInvoiceListRow | null>(null);
    const [holdAmountRow, setHoldAmountRow] = useState<SaleInvoiceListRow | null>(null);
    const [holdReleasedRow, setHoldReleasedRow] = useState<SaleInvoiceListRow | null>(null);
    const [approvalRow, setApprovalRow] = useState<SaleInvoiceListRow | null>(null);
    const [approvalStage, setApprovalStage] = useState<"tl" | "accounts">("tl");
    const [rejectRow, setRejectRow] = useState<SaleInvoiceListRow | null>(null);

    const saleInvoices = useMemo(() => (data?.saleInvoices ?? []) as SaleInvoiceListRow[], [data]);

    const { activeTab: activeSubTab, setActiveTab: setActiveSubTab } = usePersistentTableState<SubTabKey>({
        storageKey: "sale-invoices-subtab",
        defaultTab: "oe_request",
        tabParam: "subtab",
    });

    const filteredInvoices = useMemo(() => {
        return saleInvoices.filter((r) => r.status === activeSubTab);
    }, [saleInvoices, activeSubTab]);

    const subtabCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        for (const tab of SUBTABS) {
            counts[tab.key] = saleInvoices.filter((r) => r.status === tab.key).length;
        }
        return counts;
    }, [saleInvoices]);

    const onGridReady = useCallback((event: GridReadyEvent<SaleInvoiceListRow>) => {
        setGridApi(event.api);
    }, []);

    useEffect(() => {
        gridApi?.setGridOption("quickFilterText", debouncedSearch || undefined);
    }, [debouncedSearch, gridApi]);

    const handleView = useCallback((row: SaleInvoiceListRow) => {
        navigate(paths.operations.viewSaleInvoice(row.id));
    }, [navigate]);

    const closeAll = useCallback(() => {
        setUploadRow(null);
        setCreditNoteRow(null);
        setPaymentReceivedRow(null);
        setHoldAmountRow(null);
        setHoldReleasedRow(null);
        setApprovalRow(null);
        setRejectRow(null);
    }, []);

    const tlApprovalMutation = useSubmitTlApproval();
    const accountsApprovalMutation = useAccountsApproval();

    const openApproval = useCallback((row: SaleInvoiceListRow, stage: "tl" | "accounts") => {
        setApprovalStage(stage);
        setApprovalRow(row);
    }, []);

    const handleApprovalSubmit = useCallback(
        async (data: InvoiceApprovalSubmission) => {
            if (!approvalRow) return;

            try {
                if (data.stage === "tl") {
                    await tlApprovalMutation.mutateAsync({
                        id: approvalRow.id,
                        tlStatus: data.tlStatus,
                        tlComment: data.tlComment,
                    });
                    toast.success(
                        data.tlStatus === 1 ? `TL approved ${approvalRow.invoiceNumber}` : data.tlStatus === 3 ? `Edit requested for ${approvalRow.invoiceNumber}` : `Rejected ${approvalRow.invoiceNumber}`,
                    );
                } else {
                    await accountsApprovalMutation.mutateAsync({
                        id: approvalRow.id,
                        approve: data.approve,
                        remark: data.remark,
                    });
                    toast.success(data.approve ? `Accounts approved ${approvalRow.invoiceNumber}` : `Rejected ${approvalRow.invoiceNumber}`);
                }
                setApprovalRow(null);
            } catch (error) {
                toast.error(error instanceof Error ? error.message : "Failed to submit approval");
            }
        },
        [approvalRow, tlApprovalMutation, accountsApprovalMutation],
    );

    const siActions: ActionItem<SaleInvoiceListRow>[] = useMemo(() => {
        const base: ActionItem<SaleInvoiceListRow>[] = [
            {
                label: "View Details",
                icon: <Eye className="h-4 w-4" />,
                onClick: (row) => handleView(row),
            },
            {
                label: "Approval Page",
                icon: <ShieldCheck className="h-4 w-4" />,
                onClick: (row) => navigate(paths.operations.saleInvoiceApproval(row.id)),
            },
        ];

        if (isAccountsSection) {
            return [
                {
                    label: "Create Draft",
                    icon: <Upload className="h-4 w-4" />,
                    onClick: (row) => setUploadRow(row),
                    visible: (row) => row.status === "oe_request",
                },
                {
                    label: "Reject Request",
                    icon: <XCircle className="h-4 w-4" />,
                    onClick: (row) => setRejectRow(row),
                    visible: (row) => row.status === "oe_request",
                },
                {
                    label: "Correct Draft",
                    icon: <Upload className="h-4 w-4" />,
                    onClick: (row) => setUploadRow(row),
                    visible: (row) => row.status === "changes_requested",
                },
                {
                    label: "Accounts Approval",
                    icon: <CheckCircle2 className="h-4 w-4" />,
                    onClick: (row) => openApproval(row, "accounts"),
                    visible: (row) => canAccountsApprove && row.status === "draft" && Number(row.tlStatus ?? 0) === 1,
                },
                {
                    label: "Credit Note",
                    icon: <LampCeiling className="h-4 w-4" />,
                    onClick: (row) => setCreditNoteRow(row),
                    visible: (row) => row.status === "invoiced",
                },
                {
                    label: "Payment Received",
                    icon: <Banknote className="h-4 w-4" />,
                    onClick: (row) => setPaymentReceivedRow(row),
                    visible: (row) => row.status === "invoiced" || row.status === "credit_note",
                },
                {
                    label: "Hold Amount",
                    icon: <Lock className="h-4 w-4" />,
                    onClick: (row) => setHoldAmountRow(row),
                },
                {
                    label: "Release Hold",
                    icon: <HandCoins className="h-4 w-4" />,
                    onClick: (row) => setHoldReleasedRow(row),
                },
                ...base,
            ];
        }

        return [
            {
                label: "TL Approval",
                icon: <CheckCircle2 className="h-4 w-4" />,
                onClick: (row) => openApproval(row, "tl"),
                visible: (row) => row.canTlApprove === true && row.status === "draft" && Number(row.tlStatus ?? 0) === 0,
            },
            ...base,
        ];
    }, [isAccountsSection, handleView, openApproval, canAccountsApprove]);

    const statusBadge = (status: string) => {
        const cfg = STATUS_CONFIG[status] || { label: status, variant: "outline" as const };
        return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
    };

    const siColumns = useMemo<ColDef<SaleInvoiceListRow>[]>(() => [
        {
            field: "invoiceNumber",
            headerName: "Invoice Number",
            sortable: true,
            filter: true,
            width: 300,
            flex: 1,
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span>{getShortId(p.value)}</span>
                        </TooltipTrigger>
                        <TooltipContent>{p.value}</TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            field: "invoiceDate",
            headerName: "Date",
            sortable: true,
            filter: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatDate(p.value),
        },
        {
            field: "projectName",
            headerName: "Project",
            sortable: true,
            filter: true,
            flex: 1,
        },
        {
            field: "billingCustomerName",
            headerName: "Customer",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 150,
        },
        {
            field: "totalPreGst",
            headerName: "Pre-GST",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatINR(Number(p.value || 0)),
        },
        {
            field: "totalGst",
            headerName: "GST",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatINR(Number(p.value || 0)),
        },
        {
            field: "grandTotal",
            headerName: "Total",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<SaleInvoiceListRow>) => formatINR(Number(p.value || 0)),
        },
        {
            field: "status",
            headerName: "Status",
            sortable: true,
            filter: true,
            cellRenderer: (p: CustomCellRendererProps<SaleInvoiceListRow>) => statusBadge(p.value),
        },
        {
            field: "raisedByName",
            headerName: "Raised By",
            sortable: true,
            filter: true,
        },
        {
            headerName: "Actions",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<SaleInvoiceListRow>(siActions),
            width: 80,
            pinned: "right" as const,
        },
    ], [siActions]);

    return (
        <>
            <Card>
                <CardHeader className="pb-4">
                    <CardTitle className="text-base font-semibold">Sale Invoices</CardTitle>
                    <CardDescription>{filteredInvoices.length} invoice{filteredInvoices.length !== 1 ? "s" : ""} found</CardDescription>
                    <Tabs value={activeSubTab} onValueChange={(v) => setActiveSubTab(v as SubTabKey)}>
                        <TabsList className="m-auto mb-0">
                            {SUBTABS.map((tab) => (
                                <TabsTrigger key={tab.key} value={tab.key} className="data-[state=active]:shadow-md flex items-center gap-1">
                                    {tab.label}
                                    <Badge variant="secondary" className="text-xs">{subtabCounts[tab.key]}</Badge>
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>
                </CardHeader>
                <CardContent className="pt-0">
                    <div className="flex justify-end">
                        <div className="relative mb-4">
                            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Search ..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="pl-8"
                            />
                        </div>
                    </div>
                    {isLoading ? (
                        <Skeleton className="h-64 w-full rounded-lg" />
                    ) : (
                        <DataTable
                            data={filteredInvoices}
                            columnDefs={siColumns}
                            onGridReady={onGridReady}
                            gridOptions={{
                                pagination: true,
                                paginationPageSize: 100,
                                domLayout: "autoHeight",
                            }}
                        />
                    )}
                </CardContent>
            </Card>

            <UploadInvoiceDialog row={uploadRow} open={uploadRow !== null} onClose={closeAll} />
            <CreditNoteDialog row={creditNoteRow} open={creditNoteRow !== null} onClose={closeAll} />
            <PaymentReceivedDialog row={paymentReceivedRow} open={paymentReceivedRow !== null} onClose={closeAll} />
            <HoldAmountDialog row={holdAmountRow} open={holdAmountRow !== null} onClose={closeAll} />
            <HoldReleasedDialog row={holdReleasedRow} open={holdReleasedRow !== null} onClose={closeAll} />
            <InvoiceApprovalDialog
                open={approvalRow !== null}
                onOpenChange={(open) => {
                    if (!open) setApprovalRow(null);
                }}
                stage={approvalStage}
                invoiceNumber={approvalRow?.invoiceNumber || ""}
                onSubmit={(data) => void handleApprovalSubmit(data)}
                isLoading={tlApprovalMutation.isPending || accountsApprovalMutation.isPending}
            />
            <RejectDialog row={rejectRow} open={rejectRow !== null} onClose={closeAll} />
        </>
    );
};

export default SaleInvoiceListPage;
