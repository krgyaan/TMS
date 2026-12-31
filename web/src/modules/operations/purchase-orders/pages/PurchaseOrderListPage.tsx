import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import { ProjectNameCell } from "@/components/data-grid/renderers/ProjectNameCell";
import { OrderProgressCell } from "@/components/OrderProgressCell";
import { useAuth } from "@/contexts/AuthContext";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDate, formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { getShortId } from "@/lib/id-utils";
import type { PurchaseOrderRow } from "@/modules/operations/purchase-orders/helpers/purchaseOrder.types";
import type { ColDef, GridApi, GridReadyEvent, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Eye, FileText, FileUp, Lock, Plus, Search, ShieldCheck } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ProjectPickerDialog } from "@/modules/operations/components/ProjectPickerDialog";

interface PurchaseOrderListPageProps {
    purchaseOrders?: PurchaseOrderRow[];
    search?: string;
    onSearchChange?: (value: string) => void;
}

const PurchaseOrderListPage: React.FC<PurchaseOrderListPageProps> = ({
    purchaseOrders: propPurchaseOrders,
    search: propSearch,
    onSearchChange: propOnSearchChange,
}) => {
    const navigate = useNavigate();
    const location = useLocation();
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [internalSearch, setInternalSearch] = useState("");
    const search = propSearch !== undefined ? propSearch : internalSearch;
    const setSearch = propOnSearchChange ?? setInternalSearch;
    const debouncedSearch = useDebouncedSearch(search, 300);

    const isAccountsSection = location.pathname.includes("/accounts/");
    const { canApprove, canClose } = useAuth();
    // TL and Accounts open the same approval page, so one permission check covers both.
    const canViewApproval =
        canApprove("ops.purchase-orders") || canApprove("accounts.purchase-orders");
    const closureAllowed = isAccountsSection && canClose("accounts.purchase-orders");

    const purchaseOrders = propPurchaseOrders ?? [];

    const onGridReady = useCallback((event: GridReadyEvent<PurchaseOrderRow>) => {
        setGridApi(event.api);
    }, []);

    useEffect(() => {
        gridApi?.setGridOption("quickFilterText", debouncedSearch || undefined);
    }, [debouncedSearch, gridApi]);

    const poActions: ActionItem<PurchaseOrderRow>[] = useMemo(() => {
        const actions: ActionItem<PurchaseOrderRow>[] = [
            {
                label: "Upload Invoice",
                icon: <FileUp className="h-4 w-4" />,
                visible: (row) => Number(row.totalPiAmount || 0) < Number(row.grandTotal || 0),
                onClick: (row) => navigate(paths.operations.raiseProjectPurchaseInvoiceForm(row.projectId, row.id)),
            },
            {
                label: "View Details",
                icon: <Eye className="h-4 w-4" />,
                onClick: (row) => navigate(paths.operations.viewPoPage(row.id, row.projectId)),
            },
        ];

        if (canViewApproval) {
            actions.unshift({
                label: "Review & Approve",
                icon: <ShieldCheck className="h-4 w-4" />,
                onClick: (row) => navigate(`/operations/po/${row.id}/approval`),
            });
        }

        if (closureAllowed) {
            actions.push({
                label: "Closure",
                icon: <Lock className="h-4 w-4" />,
                visible: (row) => row.poApproved === true,
                onClick: (row) => navigate(paths.accounts.poClosure(row.id)),
            });
        }

        return actions;
    }, [navigate, canViewApproval, closureAllowed]);

    const poColumns = useMemo<ColDef<PurchaseOrderRow>[]>(() => [
        {
            field: "poNumber",
            headerName: "PO Number",
            sortable: true,
            filter: true,
            width: 150,
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <button
                                type="button"
                                className="font-medium text-primary hover:underline cursor-pointer text-left"
                                onClick={() => p.data?.id && navigate(`/operations/po/${p.data.id}/approval`)}
                            >
                                {getShortId(p.value)}
                            </button>
                        </TooltipTrigger>
                        <TooltipContent>{p.value} — Click to open PDF Approval</TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            field: "poDate",
            headerName: "PO Date",
            sortable: true,
            filter: true,
            valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatDate(p.value),
        },
        {
            field: "sellerName",
            headerName: "Party Name",
            sortable: true,
            filter: true,
            flex: 1,
            minWidth: 150,
            getQuickFilterText: (params) => {
                const d = params.data;
                return `${d.sellerName} ${d.sellerGstNo || ""} ${d.vendorContactPersonName || ""} ${d.vendorContactPersonPhone || ""} ${d.vendorContactPersonEmail || ""}`;
            },
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span className="truncate block max-w-[200px]">{p.value || "-"}</span>
                        </TooltipTrigger>
                        <TooltipContent side="top" align="start" className="max-w-xs">
                            <div className="space-y-1 text-xs">
                                <p><strong>GSTIN:</strong> {p.data?.sellerGstNo || "—"}</p>
                                <div className="border-t my-1.5" />
                                <p><strong>Contact Person:</strong> {p.data?.vendorContactPersonName || "—"}</p>
                                <p><strong>Phone:</strong> {p.data?.vendorContactPersonPhone || "—"}</p>
                                <p><strong>Email:</strong> {p.data?.vendorContactPersonEmail || "—"}</p>
                            </div>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            field: "projectName",
            headerName: "Project Details",
            sortable: true,
            filter: true,
            minWidth: 200,
            cellRenderer: ProjectNameCell<PurchaseOrderRow>,
        },
        {
            field: "grandTotal",
            headerName: "PO Amount",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatINR(p.value),
            getQuickFilterText: (params) => {
                const d = params.data;
                return `${d.grandTotal} ${d.totalAmount} ${d.totalGstAmt}`;
            },
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                const d = p.data;
                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block">{formatINR(p.value)}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    <p><strong>Pre GST:</strong> {formatINR(d?.totalAmount || 0)}</p>
                                    <p><strong>GST:</strong> {formatINR(d?.totalGstAmt || 0)}</p>
                                    <p><strong>Grand Total:</strong> {formatINR(d?.grandTotal || 0)}</p>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            field: "totalPaymentDone",
            headerName: "Payment Done",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatINR(p.value || 0),
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                const d = p.data;
                const payable = Number(d?.grandTotal || 0);
                const paymentDone = Number(d?.totalPaymentDone || 0);
                const remaining = payable - paymentDone;

                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block">{formatINR(p.value || 0)}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    <p><strong>Payable Amount:</strong> {formatINR(payable)}</p>
                                    <p><strong>Payment Done:</strong> {formatINR(paymentDone)}</p>
                                    <p><strong>Remaining:</strong> {formatINR(remaining)}</p>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            field: "totalPiAmount",
            headerName: "Invoiced",
            sortable: true,
            valueFormatter: (p: ValueFormatterParams<PurchaseOrderRow>) => formatINR(p.value || 0),
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                const d = p.data;
                const totalAmount = Number(d?.amountAfterTds) || 0;
                const invoiceTotal = Number(d?.totalPiAmount) || 0;
                const remainingInvoice = totalAmount - invoiceTotal;

                const invoiceItems = d?.purchaseInvoices || [];
                const invoiceList = invoiceItems.map((inv, index) => {
                    const ordinal = index === 0 ? '1st' : index === 1 ? '2nd' : index === 2 ? '3rd' : `${index + 1}th`;
                    return `${ordinal} invoice of ${formatINR(inv.totalAmount)}`;
                });

                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="truncate block">{formatINR(p.value || 0)}</span>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    {invoiceList.map((item, index) => (
                                        <p key={index}>{item}</p>
                                    ))}
                                    <p><strong>Total Invoiced:</strong> {formatINR(invoiceTotal)}</p>
                                    <p><strong>Remaining Invoice:</strong> {formatINR(remainingInvoice)}</p>
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            headerName: "Progress",
            filter: false,
            sortable: false,
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => (
                p.data ? (
                    <OrderProgressCell
                        paid={Number(p.data.totalPaymentDone || 0)}
                        invoiced={Number(p.data.totalPiAmount || 0)}
                        paymentBase={Number(p.data.grandTotal || 0)}
                    />
                ) : null
            ),
            width: 160,
        },
        {
            headerName: "PDF",
            filter: false,
            sortable: false,
            maxWidth: 80,
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                if (!p.data) return null;
                return (
                    <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        onClick={() => navigate(paths.operations.poPdfVersions(p.data!.id, p.data!.projectId))}
                    >
                        <FileText className="h-4 w-4" />
                        PDF
                    </button>
                );
            },
        },
        {
            field: "poApproved",
            headerName: "Status",
            sortable: true,
            filter: true,
            width: 145,
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>) => {
                const d = p.data;
                const isApproved = d?.poApproved === true;
                const isRejected = d?.poApproved === false;
                const tlStatus = d?.tlStatus ?? 0;
                const tdsPct = d?.tdsPercentage ? Number(d.tdsPercentage) : null;

                let label: string;
                let variant: "default" | "secondary" | "destructive" | "outline" = "secondary";

                if (isApproved) {
                    label = "Approved";
                    variant = "default";
                } else if (isRejected) {
                    label = tlStatus === 2 ? "Rejected (TL)" : "Rejected";
                    variant = "destructive";
                } else if (tlStatus === 3) {
                    label = "Edit Requested (TL)";
                    variant = "secondary";
                } else if (tlStatus === 1) {
                    label = "Pending Accounts";
                    variant = "secondary";
                } else {
                    label = "Pending TL";
                    variant = "outline";
                }

                const tlStatusLabel =
                    tlStatus === 1
                        ? "Approved"
                        : tlStatus === 2
                          ? "Rejected"
                          : tlStatus === 3
                            ? "Edit Requested"
                            : "Pending";
                const accountsStatusLabel =
                    isApproved ? "Approved" : isRejected && tlStatus !== 2 ? "Rejected" : "Pending";

                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Badge variant={variant} className="gap-1 cursor-pointer">
                                    {label}
                                </Badge>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                <div className="space-y-1 text-xs">
                                    <p><strong>TL Approval:</strong> {tlStatusLabel}</p>
                                    {d?.tlComment && (
                                        <p><strong>TL Comment:</strong> {d.tlComment}</p>
                                    )}
                                    <p><strong>Accounts Approval:</strong> {accountsStatusLabel}</p>
                                    {tdsPct !== null && isApproved && (
                                        <>
                                            <p><strong>TDS:</strong> {tdsPct}% (-{formatINR(d?.tdsAmount || 0)})</p>
                                            <p><strong>After TDS:</strong> {formatINR(d?.amountAfterTds || 0)}</p>
                                        </>
                                    )}
                                    {d?.poApprovalRemark && d?.poApprovalRemark !== d?.tlComment && (
                                        <p><strong>Remark:</strong> {d.poApprovalRemark}</p>
                                    )}
                                </div>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            },
        },
        {
            field: "poRaisedBy",
            headerName: "Raised By",
            sortable: true,
            filter: true,
            cellRenderer: (p: CustomCellRendererProps<PurchaseOrderRow>)=> {
                return (
                    <TooltipProvider>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Badge variant='outline' className="gap-1 cursor-pointer">
                                    {p.data?.poRaisedBy}
                                </Badge>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="start" className="max-w-xs dark:bg-accent">
                                At {formatDateTime(p.data?.createdAt)}
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                );
            }
        },
        {
            headerName: "Actions",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<PurchaseOrderRow>(poActions),
            width: 80,
            pinned: "right" as "right" | "left",
        },
    ], [navigate, poActions]);

    return (
        <>
        <Card>
            <CardHeader className="pb-4">
                <div className="flex justify-between items-center gap-2">
                    <CardTitle className="text-base font-semibold">
                        Purchase Orders
                    </CardTitle>
                    <Button size="sm" onClick={() => setPickerOpen(true)}>
                        <Plus className="h-4 w-4" />
                        Add PO
                    </Button>
                </div>
                <CardDescription>
                    {purchaseOrders.length} order{purchaseOrders.length !== 1 ? "s" : ""} found
                </CardDescription>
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
                <DataTable
                    data={purchaseOrders}
                    columnDefs={poColumns}
                    onGridReady={onGridReady}
                    gridOptions={{
                        pagination: true,
                        paginationPageSize: 100,
                        domLayout: "autoHeight",
                    }}
                />
            </CardContent>
        </Card>
        <ProjectPickerDialog
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            kind="po"
            onConfirm={(projectId) => {
                setPickerOpen(false);
                navigate(paths.operations.raisePoForm(projectId));
            }}
        />
        </>
    );
};

export default PurchaseOrderListPage;
