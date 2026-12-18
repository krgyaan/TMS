import { paths } from "@/app/routes/paths";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { useEmployeeImprestSummary, useReconcileTallyVouchers, useSyncTallyLedgers } from "@/hooks/api/imprest.hooks";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { formatINR } from "@/hooks/useINRFormatter";
import type { ColDef, GridApi } from "ag-grid-community";
import { ExternalLink, FileText, IndianRupee, LayoutDashboard, Loader2, Plus, Receipt, RefreshCw, Scale } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PayImprestDialog } from "./components/PayImprestDialog";
import type { EmployeeImprestSummary } from "./helpers/imprest-admin.types";
import { currencyCol } from "@/components/data-grid";

const ImprestAdminIndex: React.FC = () => {
    const [gridApi, setGridApi] = useState<GridApi | null>(null);

    const { search, setSearch, debouncedSearch } = usePersistentTableState({
        storageKey: "imprest-user-summaries",
        defaultTab: "" as const,
    });

    useEffect(() => {
        gridApi?.setGridOption("quickFilterText", debouncedSearch);
    }, [gridApi, debouncedSearch]);

    const [payImprestUser, setPayImprestUser] = useState<{
        userId: number;
        userName: string;
    } | null>(null);

    const { canRead, canUpdate } = useAuth();
    const navigate = useNavigate();
    const currentFinancialYear = useMemo(() => {
        const now = new Date();
        const month = now.getMonth();
        const startYear = month >= 3 ? now.getFullYear() : now.getFullYear() - 1;
        const endYear = (startYear + 1) % 100;
        return `${startYear}-${String(endYear).padStart(2, "0")}`;
    }, []);
    const { data = [], isLoading, error } = useEmployeeImprestSummary();
    const syncLedgersMutation = useSyncTallyLedgers();
    const reconcileMutation = useReconcileTallyVouchers();

    const canView = canRead("accounts.imprests");
    const canManageTally = canUpdate("accounts.imprests");
    const tallyBusy = syncLedgersMutation.isPending || reconcileMutation.isPending;

    useEffect(() => {
        if (!canView) {
            navigate(paths.shared.imprest);
        }
    }, [canView, navigate]);

    const imprestActions: ActionItem<EmployeeImprestSummary>[] = [
        {
            label: "Dashboard",
            icon: <LayoutDashboard className="h-4 w-4" />,
            onClick: row => navigate(paths.accounts.imprestsUserView(row.userId)),
        },
        {
            label: "Payment History",
            icon: <Receipt className="h-4 w-4" />,
            onClick: row => navigate(paths.accounts.imprestsPaymentHistoryByUser(row.userId)),
        },
        {
            label: "Vouchers",
            icon: <FileText className="h-4 w-4" />,
            onClick: row => navigate(paths.accounts.imprestsVoucherByUser(row.userId)),
        },
        {
            label: "Pay Imprest",
            icon: <IndianRupee className="h-4 w-4" />,
            onClick: row =>
                setPayImprestUser({
                    userId: row.userId,
                    userName: row.userName,
                }),
        },
    ];

    const totals = useMemo(() => {
        const current = {
            received: 0,
            spent: 0,
            approved: 0,
            left: 0,
            totalVouchers: 0,
            accountsApproved: 0,
            adminApproved: 0,
        };

        const previousMap: Record<number, {
            financialYear: string;
            fyStartYear: number;
            received: number;
            spent: number;
            approved: number;
            left: number;
            totalVouchers: number;
            accountsApproved: number;
            adminApproved: number;
        }> = {};

        data.forEach(e => {
            current.received += e.current.amountReceived;
            current.spent += e.current.amountSpent;
            current.approved += e.current.amountApproved;
            current.left += e.current.amountLeft;
            current.totalVouchers += e.current.voucherInfo?.totalVouchers || 0;
            current.accountsApproved += e.current.voucherInfo?.accountsApproved || 0;
            current.adminApproved += e.current.voucherInfo?.adminApproved || 0;

            e.previous?.forEach(prev => {
                if (!previousMap[prev.fyStartYear]) {
                    previousMap[prev.fyStartYear] = {
                        financialYear: prev.financialYear,
                        fyStartYear: prev.fyStartYear,
                        received: 0,
                        spent: 0,
                        approved: 0,
                        left: 0,
                        totalVouchers: 0,
                        accountsApproved: 0,
                        adminApproved: 0,
                    };
                }
                const entry = previousMap[prev.fyStartYear];
                entry.received += prev.amountReceived;
                entry.spent += prev.amountSpent;
                entry.approved += prev.amountApproved;
                entry.left += prev.amountLeft;
                entry.totalVouchers += prev.voucherInfo?.totalVouchers || 0;
                entry.accountsApproved += prev.voucherInfo?.accountsApproved || 0;
                entry.adminApproved += prev.voucherInfo?.adminApproved || 0;
            });
        });

        const previousList = Object.values(previousMap).sort((a, b) => b.fyStartYear - a.fyStartYear);

        return {
            current,
            previous: previousList,
        };
    }, [data]);

    const columns = useMemo<ColDef<EmployeeImprestSummary>[]>(
        () => [
            {
                field: "userName",
                headerName: "Employee Name",
                width: 250,
                maxWidth: 250,
                cellRenderer: (p: {data: EmployeeImprestSummary}) => {
                    const userId = p.data.userId;

                    return (
                        <a href={paths.accounts.imprestsUserView(userId)} className="text-sm inline-flex items-center gap-1">
                            <ExternalLink className="h-3 w-3 text-primary" />
                            {p.data.userName}
                        </a>
                    );
                },
            },
            currencyCol('amountReceived', {
                colId: "amountReceived",
                headerName: "Amount Received",
                cellClass: "text-xs",
                filter: true,
                sortable: true,
                cellRenderer: ({ data }: { data: EmployeeImprestSummary }) => {
                    const amount = data.amountReceived;
                    return (
                        <span
                            className={`text-xs ${
                                amount > 0 ? "text-emerald-500" : amount < 0 ? "text-red-500" : amount === 0 ? "text-gray-500" : ""
                            }`}
                        >
                            {formatINR(amount)}
                        </span>
                    );
                },
            }),
            currencyCol('amountSpent', {
                colId: "amountSpent",
                headerName: "Amount Spent",
                cellClass: "text-xs",
                filter: true,
                sortable: true,
                cellRenderer: ({ data }: { data: EmployeeImprestSummary }) => {
                    const amount = data.amountSpent;
                    return (
                        <span
                            className={`text-xs ${
                                amount > 0 ? "text-emerald-500" : amount < 0 ? "text-red-500" : amount === 0 ? "text-gray-500" : ""
                            }`}
                        >
                            {formatINR(amount)}
                        </span>
                    );
                },
            }),
            currencyCol('amountApproved', {
                colId: "amountApproved",
                headerName: "Amount Approved",
                cellClass: "text-xs",
                filter: true,
                sortable: true,
                cellRenderer: ({ data }: { data: EmployeeImprestSummary }) => {
                    const amount = data.amountApproved;
                    return (
                        <span
                            className={`text-xs ${
                                amount > 0 ? "text-emerald-500" : amount < 0 ? "text-red-500" : amount === 0 ? "text-gray-500" : ""
                            }`}
                        >
                            {formatINR(amount)}
                        </span>
                    );
                },
            }),
            currencyCol('amountLeft', {
                colId: "amountLeft",
                headerName: "Amount Left",
                cellClass: "text-xs",
                filter: true,
                sortable: true,
                cellRenderer: ({ data }: { data: EmployeeImprestSummary }) => {
                    const amount = data.amountLeft;
                    return (
                        <span
                            className={`text-xs ${
                                amount > 0 ? "text-emerald-500" : amount < 0 ? "text-red-500" : amount === 0 ? "text-gray-500" : ""
                            }`}
                        >
                            {formatINR(amount)}
                        </span>
                    );
                },
            }),
            {
                headerName: "Total Vouchers",
                field: "voucherInfo.totalVouchers",
                cellClass: "text-xs text-center",
                filter: "agNumberColumnFilter",
                width: 100,
            },
            {
                headerName: "Accounts Pending",
                wrapHeaderText: true,
                autoHeaderHeight: true,
                cellClass: "text-xs text-center",
                valueGetter: p => {
                    const total = p.data?.voucherInfo?.totalVouchers || 0;
                    const approved = p.data?.voucherInfo?.accountsApproved || 0;
                    return total - approved;
                },
                filter: "agNumberColumnFilter",
                width: 100,
            },
            {
                headerName: "Admin Pending",
                cellClass: "text-xs text-center",
                wrapHeaderText: true,
                autoHeaderHeight: true,
                valueGetter: p => {
                    const total = p.data?.voucherInfo?.totalVouchers || 0;
                    const approved = p.data?.voucherInfo?.adminApproved || 0;
                    return total - approved;
                },
                filter: "agNumberColumnFilter",
                width: 100,
            },

            {
                headerName: "",
                filter: false,
                sortable: false,
                cellRenderer: createActionColumnRenderer<EmployeeImprestSummary>(imprestActions),
                width: 60,
                pinned: "right",
            },
        ],
        [navigate]
    );

    if (isLoading) {
        return (
            <div className="flex justify-center items-center h-64">
                <Loader2 className="animate-spin mr-2" />
                Loading employee imprests…
            </div>
        );
    }

    if (error) {
        return <div className="text-red-600">Failed to load data</div>;
    }

    return (
        <div className="space-y-6">
            {/* SUMMARY */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <Card className="overflow-hidden border shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-0">
                        <div className="p-3 pb-2">
                            <div className="flex items-center justify-between mb-2">
                                <div className="p-2 bg-chart-3/10 rounded-lg text-chart-3 ring-1 ring-inset ring-chart-3/20">
                                    <IndianRupee className="h-4 w-4" />
                                </div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full border border-border/50">{currentFinancialYear}</span>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Amount Received</p>
                                <h3 className="text-2xl font-bold text-foreground tracking-tight">{formatINR(totals.current.received)}</h3>
                            </div>
                        </div>
                        {totals.previous.map(prev => (
                            <div key={prev.fyStartYear} className="bg-muted/30 border-t px-3 py-1.5 flex justify-between items-center">
                                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{prev.financialYear}</span>
                                <span className="text-[11px] font-bold text-foreground">{formatINR(prev.received)}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card className="overflow-hidden border shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-0">
                        <div className="p-3 pb-2">
                            <div className="flex items-center justify-between mb-2">
                                <div className="p-2 bg-primary/10 rounded-lg text-primary ring-1 ring-inset ring-primary/20">
                                    <Receipt className="h-4 w-4" />
                                </div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full border border-border/50">{currentFinancialYear}</span>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Amount Spent</p>
                                <h3 className="text-2xl font-bold text-foreground tracking-tight">{formatINR(totals.current.spent)}</h3>
                            </div>
                        </div>
                        {totals.previous.map(prev => (
                            <div key={prev.fyStartYear} className="bg-muted/30 border-t px-3 py-1.5 flex justify-between items-center">
                                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{prev.financialYear}</span>
                                <span className="text-[11px] font-bold text-foreground">{formatINR(prev.spent)}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card className="overflow-hidden border shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-0">
                        <div className="p-3 pb-2">
                            <div className="flex items-center justify-between mb-2">
                                <div className="p-2 bg-chart-2/10 rounded-lg text-chart-2 ring-1 ring-inset ring-chart-2/20">
                                    <FileText className="h-4 w-4" />
                                </div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full border border-border/50">{currentFinancialYear}</span>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Amount Approved</p>
                                <h3 className="text-2xl font-bold text-foreground tracking-tight">{formatINR(totals.current.approved)}</h3>
                            </div>
                        </div>
                        {totals.previous.map(prev => (
                            <div key={prev.fyStartYear} className="bg-muted/30 border-t px-3 py-1.5 flex justify-between items-center">
                                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{prev.financialYear}</span>
                                <span className="text-[11px] font-bold text-foreground">{formatINR(prev.approved)}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card className="overflow-hidden border shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-0">
                        <div className="p-3 pb-2">
                            <div className="flex items-center justify-between mb-2">
                                <div className="p-2 bg-chart-5/10 rounded-lg text-chart-5 ring-1 ring-inset ring-chart-5/20">
                                    <LayoutDashboard className="h-4 w-4" />
                                </div>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full border border-border/50">{currentFinancialYear}</span>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Amount Left</p>
                                <h3 className="text-2xl font-bold text-foreground tracking-tight">{formatINR(totals.current.left)}</h3>
                            </div>
                        </div>
                        {totals.previous.map(prev => (
                            <div key={prev.fyStartYear} className="bg-muted/30 border-t px-3 py-1.5 flex justify-between items-center">
                                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{prev.financialYear}</span>
                                <span className="text-[11px] font-bold text-foreground">{formatINR(prev.left)}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>
            </div>

            {/* VOUCHER SUMMARY */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="overflow-hidden border shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-0">
                        <div className="p-3 pb-2 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-muted rounded-lg text-muted-foreground ring-1 ring-inset ring-border/50">
                                    <FileText className="h-4 w-4" />
                                </div>
                                <div>
                                    <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Total Vouchers</p>
                                    <p className="text-2xl font-bold text-foreground tracking-tight leading-none mt-1">{totals.current.totalVouchers}</p>
                                </div>
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/40 px-2 py-0.5 rounded-full">{currentFinancialYear}</span>
                        </div>
                        {totals.previous.map(prev => (
                            <div key={prev.fyStartYear} className="bg-muted/30 border-t px-3 py-1.5 flex justify-between items-center">
                                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{prev.financialYear}</span>
                                <span className="text-[11px] font-bold text-foreground">{prev.totalVouchers}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card className="overflow-hidden border shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-0">
                        <div className="p-3 pb-2 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-primary/10 rounded-lg text-primary ring-1 ring-inset ring-primary/20">
                                    <FileText className="h-4 w-4" />
                                </div>
                                <div>
                                    <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Accounts Approved</p>
                                    <p className="text-2xl font-bold text-foreground tracking-tight leading-none mt-1">{totals.current.accountsApproved}</p>
                                </div>
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/40 px-2 py-0.5 rounded-full">{currentFinancialYear}</span>
                        </div>
                        {totals.previous.map(prev => (
                            <div key={prev.fyStartYear} className="bg-muted/30 border-t px-3 py-1.5 flex justify-between items-center">
                                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{prev.financialYear}</span>
                                <span className="text-[11px] font-bold text-foreground">{prev.accountsApproved}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>

                <Card className="overflow-hidden border shadow-sm transition-all hover:shadow-md">
                    <CardContent className="p-0">
                        <div className="p-3 pb-2 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-chart-2/10 rounded-lg text-chart-2 ring-1 ring-inset ring-chart-2/20">
                                    <FileText className="h-4 w-4" />
                                </div>
                                <div>
                                    <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Admin Approved</p>
                                    <p className="text-2xl font-bold text-foreground tracking-tight leading-none mt-1">{totals.current.adminApproved}</p>
                                </div>
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/40 px-2 py-0.5 rounded-full">{currentFinancialYear}</span>
                        </div>
                        {totals.previous.map(prev => (
                            <div key={prev.fyStartYear} className="bg-muted/30 border-t px-3 py-1.5 flex justify-between items-center">
                                <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">{prev.financialYear}</span>
                                <span className="text-[11px] font-bold text-foreground">{prev.adminApproved}</span>
                            </div>
                        ))}
                    </CardContent>
                </Card>
            </div>

            {/* TABLE */}
            <Card>
                <CardHeader className="flex items-center justify-between space-y-1 pb-0">
                    <div className="space-y-1">
                        <CardTitle>All Employee Imprest Details</CardTitle>
                        <CardDescription>{data.length} employees found</CardDescription>
                    </div>
                    <div className="flex items-center space-x-2">
                        <Input
                            type="text"
                            placeholder="Search employee..."
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            className="w-64"
                        />

                        {canManageTally && (
                            <>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    title="Refresh the Tally ledger master"
                                    onClick={() => syncLedgersMutation.mutate()}
                                    disabled={tallyBusy}
                                >
                                    {syncLedgersMutation.isPending ? (
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    ) : (
                                        <RefreshCw className="h-4 w-4 mr-2" />
                                    )}
                                    Sync Ledgers
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    title="Resolve unknown Tally voucher outcomes and refresh optional vouchers"
                                    onClick={() => reconcileMutation.mutate()}
                                    disabled={tallyBusy}
                                >
                                    {reconcileMutation.isPending ? (
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    ) : (
                                        <Scale className="h-4 w-4 mr-2" />
                                    )}
                                    Reconcile Tally
                                </Button>
                            </>
                        )}
                        <Button size="sm" onClick={() => navigate(paths.accounts.imprestsPaymentHistory)}>
                            <Plus className="h-4 w-4 mr-2" />
                            All Payment History
                        </Button>
                        <Button size="sm" onClick={() => navigate(paths.accounts.imprestsVoucher)}>
                            <Plus className="h-4 w-4 mr-2" />
                            All Vouchers
                        </Button>
                    </div>
                </CardHeader>

                <CardContent>
                    <DataTable
                        data={data}
                        columnDefs={columns}
                        onGridReady={params => {
                            setGridApi(params.api);
                        }}
                        gridOptions={{ pagination: true }}
                    />
                </CardContent>
            </Card>

            {payImprestUser && (
                <PayImprestDialog open={!!payImprestUser} onOpenChange={() => setPayImprestUser(null)} userId={payImprestUser.userId} userName={payImprestUser.userName} />
            )}
        </div>
    );
};

export default ImprestAdminIndex;
