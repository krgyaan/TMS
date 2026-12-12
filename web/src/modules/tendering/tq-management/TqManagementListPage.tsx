import { paths } from "@/app/routes/paths";
import { dateCol, tenderNameCol } from "@/components/data-grid/columns";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import { TenderTimerDisplay } from "@/components/TenderTimerDisplay";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMarkAsNoTq, useTqManagement, useTqManagementDashboardCounts, useTqQualified } from "@/hooks/api/useTqManagement";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import type { ColDef } from "ag-grid-community";
import { AlertCircle, CheckCircle, Edit, Eye, FileCheck, FileX2, Plus, Search, Send, XCircle } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTenderingPermissions } from "../hooks/useTenderingPermissions";
import { ChangeStatusModal } from "../tenders/components/ChangeStatusModal";
import QualificationDialog from "./components/QualificationDialog";
import type { TabKey, TqManagementDashboardRowWithTimer } from "./helpers/tqManagement.types";

const TqManagementListPage = () => {
    const { activeTab, setActiveTab, search, setSearch, debouncedSearch, pagination, setPagination, sortModel, handleSortChanged, handlePageSizeChange } = usePersistentTableState({
        storageKey: "tq-management",
        defaultTab: "awaited" as TabKey,
    });
    const [noTqDialogOpen, setNoTqDialogOpen] = useState(false);
    const [tqQualifiedDialogOpen, setTqQualifiedDialogOpen] = useState(false);
    const [pendingTenderId, setPendingTenderId] = useState<number | null>(null);
    const [pendingTqId, setPendingTqId] = useState<number | null>(null);
    const [changeStatusModal, setChangeStatusModal] = useState<{ open: boolean; tenderId: number | null; currentStatus?: number | null }>({
        open: false,
        tenderId: null,
    });
    const navigate = useNavigate();

    // Fetch paginated data for active tab using tabKey
    const {
        data: apiResponse,
        isLoading: loading,
        isFetching,
        error,
    } = useTqManagement(activeTab, {
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        sortBy: sortModel[0]?.colId,
        sortOrder: sortModel[0]?.sort,
        search: debouncedSearch || undefined,
    });

    const { data: counts } = useTqManagementDashboardCounts();

    const tqManagementData = apiResponse?.data || [];
    const totalRows = apiResponse?.meta?.total || 0;
    const markNoTqMutation = useMarkAsNoTq();
    const tqQualifiedMutation = useTqQualified();

    const { hasTenderingPermission } = useTenderingPermissions();

    const getStatusVariant = (status: string) => {
        switch (status) {
            case "TQ awaited":
                return "secondary";
            case "TQ received":
                return "default";
            case "TQ replied":
                return "success";
            case "Disqualified, TQ missed":
                return "destructive";
            case "TQ replied, Qualified":
                return "success";
            case "Qualified, No TQ received":
                return "outline";
            case "Disqualified, No TQ received":
                return "destructive";
            default:
                return "secondary";
        }
    };

    const handleMarkAsNoTq = (tenderId: number) => {
        setPendingTenderId(tenderId);
        setNoTqDialogOpen(true);
    };

    const handleNoTqConfirm = async (qualified: boolean, disqualificationReason?: string) => {
        if (pendingTenderId !== null) {
            await markNoTqMutation.mutateAsync({ tenderId: pendingTenderId, qualified, disqualificationReason });
            setPendingTenderId(null);
        }
    };

    const handleTqQualified = (tqId: number) => {
        setPendingTqId(tqId);
        setTqQualifiedDialogOpen(true);
    };

    const handleTqQualifiedConfirm = async (qualified: boolean, disqualificationReason?: string) => {
        if (pendingTqId !== null) {
            await tqQualifiedMutation.mutateAsync({ tqId: pendingTqId, qualified, disqualificationReason });
            setPendingTqId(null);
        }
    };

    const tqManagementActions: ActionItem<TqManagementDashboardRowWithTimer>[] = useMemo(
        () => [
            {
                label: "TQ Received",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    navigate(paths.tendering.tqReceived(row.tenderId));
                },
                icon: <Plus className="h-4 w-4" />,
            },
            {
                label: "Mark as No TQ",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    handleMarkAsNoTq(row.tenderId);
                },
                icon: <CheckCircle className="h-4 w-4" />,
                visible: row => row.tqStatus === "TQ awaited",
            },
            {
                label: "Reply TQ",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    navigate(paths.tendering.tqReplied(row.tenderId));
                },
                icon: <Send className="h-4 w-4" />,
                visible: row => row.tqTooltipData?.some(tq => tq.status === "TQ received") ?? false,
            },
            {
                label: "TQ Missed",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    navigate(paths.tendering.tqMissed(row.tenderId));
                },
                icon: <XCircle className="h-4 w-4" />,
                visible: row => row.tqTooltipData?.some(tq => tq.status === "TQ received") ?? false,
            },
            {
                label: "Edit TQ Received",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    navigate(paths.tendering.tqEditReceived(row.tenderId));
                },
                icon: <Edit className="h-4 w-4" />,
                visible: row => hasTenderingPermission && (row.tqTooltipData?.some(tq => tq.status === "TQ received") ?? false),
            },
            {
                label: "Edit Submit TQ",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    navigate(paths.tendering.tqEditReplied(row.tenderId));
                },
                icon: <Edit className="h-4 w-4" />,
                visible: row => hasTenderingPermission && (row.tqTooltipData?.some(tq => tq.status === "TQ replied") ?? false),
            },
            {
                label: "Edit TQ Missed",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    navigate(paths.tendering.tqEditMissed(row.tenderId));
                },
                icon: <Edit className="h-4 w-4" />,
                visible: row => hasTenderingPermission && (row.tqTooltipData?.some(tq => tq.status === "Disqualified, TQ missed") ?? false),
            },
            {
                label: "TQ Qualified",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    handleTqQualified(row.tqId!);
                },
                icon: <FileCheck className="h-4 w-4" />,
                visible: row => row.tqTooltipData?.some(tq => tq.status === "TQ replied") ?? false,
            },
            {
                label: "View Details",
                onClick: (row: TqManagementDashboardRowWithTimer) => {
                    navigate(paths.tendering.tqView(row.tenderId));
                },
                icon: <Eye className="h-4 w-4" />,
            },
        ],
        [navigate, markNoTqMutation, handleTqQualified, hasTenderingPermission]
    );

    const tabsConfig = useMemo(() => {
        return [
            {
                key: "awaited" as TabKey,
                name: "TQ Awaited",
                count: counts?.awaited ?? 0,
            },
            {
                key: "received" as TabKey,
                name: "TQ Received",
                count: counts?.received ?? 0,
            },
            {
                key: "replied" as TabKey,
                name: "TQ Submitted",
                count: counts?.replied ?? 0,
            },
            {
                key: "qualified" as TabKey,
                name: "Qualified",
                count: counts?.qualified ?? 0,
            },
            {
                key: "disqualified" as TabKey,
                name: "Disqualified",
                count: counts?.disqualified ?? 0,
            },
        ];
    }, [counts]);

    const colDefs = useMemo<ColDef<TqManagementDashboardRowWithTimer>[]>(
        () => [
            tenderNameCol<TqManagementDashboardRowWithTimer>("tenderName", {
                field: "tenderName",
                colId: "tenderName",
                headerName: "Tender",
                filter: true,
                width: 200,
                sortable: true,
            }),
            {
                field: "teamMemberName",
                headerName: "Team Member",
                width: 150,
                colId: "teamMemberName",
                valueGetter: (params: any) => params.data?.teamMemberName || "—",
                sortable: true,
                filter: true,
            },
            dateCol<TqManagementDashboardRowWithTimer>(
                "bidSubmissionDate",
                { includeTime: true },
                {
                    field: "bidSubmissionDate",
                    colId: "bidSubmissionDate",
                    headerName: "Bid Submission",
                    width: 150,
                    sortable: true,
                    filter: true,
                }
            ),
            {
                field: "statusName",
                headerName: "Tender Status",
                width: 150,
                colId: "statusName",
                valueGetter: (params: any) => params.data?.statusName || "—",
                sortable: true,
                filter: true,
            },
            dateCol<TqManagementDashboardRowWithTimer>(
                "tqSubmissionDeadline",
                { includeTime: true },
                {
                    field: "tqSubmissionDeadline",
                    colId: "tqSubmissionDeadline",
                    headerName: "TQ Deadline",
                    width: 150,
                    sortable: true,
                    filter: true,
                }
            ),
            {
                field: "tqStatus",
                headerName: "TQ Status",
                width: 130,
                colId: "tqStatus",
                sortable: true,
                filter: true,
                cellRenderer: (params: any) => {
                    const status = params.value;
                    if (!status) return "—";
                    return <Badge variant={getStatusVariant(status) as "default" | "secondary" | "destructive" | "outline"}>{status}</Badge>;
                },
            },
            {
                field: "tqCount",
                headerName: "TQ Count",
                width: 110,
                colId: "tqCount",
                valueGetter: (params: any) => params.data?.tqCount || 0,
                sortable: true,
                cellRenderer: (params: any) => {
                    const count = params.value;
                    const tqData = params.data?.tqTooltipData;
                    if (count > 0 && tqData?.length > 0) {
                        return (
                            <TooltipProvider>
                                <Tooltip>
                                    <TooltipTrigger>
                                        <Badge variant="outline" className="cursor-pointer">
                                            {count}
                                        </Badge>
                                    </TooltipTrigger>
                                    <TooltipContent className="w-50 bg-accent" side="right" align="start">
                                        <div className="space-y-2">
                                            {tqData.map((tq: any) => (
                                                <div key={tq.seqNo} className="border-b last:border-0 pb-2 last:pb-0">
                                                    <div className="flex items-center gap-2 mb-1">
                                                        <Badge variant="outline" className="text-[10px]">
                                                            TQ #{tq.seqNo}
                                                        </Badge>
                                                        <Badge variant="secondary" className="text-[10px]">
                                                            {tq.status}
                                                        </Badge>
                                                    </div>
                                                    <div className="text-xs text-muted-foreground mb-0.5">{tq.receivedAt ? formatDateTime(tq.receivedAt) : "—"}</div>
                                                    <div className="text-xs font-medium">{tq.typeNames?.join(", ") || "—"}</div>
                                                </div>
                                            ))}
                                        </div>
                                    </TooltipContent>
                                </Tooltip>
                            </TooltipProvider>
                        );
                    }
                    return count;
                },
            },
            {
                field: "timer",
                headerName: "Timer",
                width: 120,
                cellRenderer: (params: any) => {
                    const { data } = params;
                    const timer = data?.timer;

                    if (!timer) {
                        return <TenderTimerDisplay remainingSeconds={0} status="NOT_STARTED" />;
                    }

                    return <TenderTimerDisplay remainingSeconds={timer.remainingSeconds} status={timer.status} deadline={timer.deadline} />;
                },
            },
            {
                headerName: "",
                filter: false,
                cellRenderer: createActionColumnRenderer(tqManagementActions),
                sortable: false,
                pinned: "right",
                width: 57,
            },
        ],
        [tqManagementActions]
    );

    // Loading state (initial load only; keep the page mounted on subsequent searches)
    if (loading && !apiResponse) {
        return (
            <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-64" />
                    <Skeleton className="h-4 w-48 mt-2" />
                </CardHeader>
                <CardContent className="p-6">
                    <div className="space-y-4">
                        <div className="flex gap-2">
                            {Array.from({ length: 5 }).map((_, i) => (
                                <Skeleton key={i} className="h-10 w-24" />
                            ))}
                        </div>
                        <Skeleton className="h-[500px] w-full" />
                    </div>
                </CardContent>
            </Card>
        );
    }

    if (error) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>TQ Management</CardTitle>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>Failed to load TQ management data. Please try again later.</AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>TQ Management</CardTitle>
                        <CardDescription className="mt-2">Manage technical queries for submitted bids.</CardDescription>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="px-0">
                <Tabs value={activeTab} onValueChange={value => setActiveTab(value as TabKey)}>
                    <TabsList className="m-auto mb-4">
                        {tabsConfig.map(tab => (
                            <TabsTrigger key={tab.key} value={tab.key} className="data-[state=active]:shadow-md flex items-center gap-1">
                                <span className="font-semibold text-sm">{tab.name}</span>
                                {tab.count > 0 && (
                                    <Badge variant="secondary" className="text-xs">
                                        {tab.count}
                                    </Badge>
                                )}
                            </TabsTrigger>
                        ))}
                    </TabsList>

                    {/* Search Row: Quick Filters, Search Bar, Sort Filter */}
                    <div className="flex items-center gap-4 px-6 pb-4">
                        {/* Quick Filters (Left) */}
                        <QuickFilter
                            options={[
                                { label: "This Week", value: "this-week" },
                                { label: "This Month", value: "this-month" },
                                { label: "This Year", value: "this-year" },
                            ]}
                            value={search}
                            onChange={value => setSearch(value)}
                        />

                        {/* Search Bar (Center) - Flex grow */}
                        <div className="flex-1 flex justify-end">
                            <div className="relative">
                                <Search className="absolute left-2 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input type="text" placeholder="Search..." value={search} onChange={e => setSearch(e.target.value)} className="pl-8 w-64" />
                            </div>
                        </div>
                    </div>

                    {tabsConfig.map(tab => (
                        <TabsContent key={tab.key} value={tab.key} className="px-0 m-0 data-[state=inactive]:hidden">
                            {activeTab === tab.key && (
                                <>
                                    {!tqManagementData || tqManagementData.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
                                            <FileX2 className="h-12 w-12 mb-4" />
                                            <p className="text-lg font-medium">No {tab.name.toLowerCase()} TQs</p>
                                            <p className="text-sm mt-2">
                                                {tab.key === "awaited" && "Submitted bids awaiting TQ will appear here"}
                                                {tab.key === "received" && "Received TQs will be shown here"}
                                                {tab.key === "replied" && "Replied TQs will appear here"}
                                                {tab.key === "qualified" && "Qualified tenders (with or without TQ) will appear here"}
                                                {tab.key === "disqualified" && "Disqualified tenders (with or without TQ) will appear here"}
                                            </p>
                                        </div>
                                    ) : (
                                        <DataTable
                                            data={tqManagementData}
                                            columnDefs={colDefs as ColDef<any>[]}
                                            loading={isFetching}
                                            manualPagination={true}
                                            rowCount={totalRows}
                                            paginationState={pagination}
                                            onPaginationChange={setPagination}
                                            onPageSizeChange={handlePageSizeChange}
                                            showTotalCount={true}
                                            showLengthChange={true}
                                            gridOptions={{
                                                defaultColDef: {
                                                    editable: false,
                                                    filter: true,
                                                    sortable: true,
                                                    resizable: true,
                                                },
                                                onSortChanged: handleSortChanged,
                                                overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No TQs found</span>',
                                            }}
                                        />
                                    )}
                                </>
                            )}
                        </TabsContent>
                    ))}
                </Tabs>
            </CardContent>
            <QualificationDialog
                open={noTqDialogOpen}
                onOpenChange={setNoTqDialogOpen}
                onConfirm={handleNoTqConfirm}
                title="Mark as No TQ"
                description="This tender did not receive any technical queries. Please select whether it is Qualified or Disqualified."
            />
            <QualificationDialog
                open={tqQualifiedDialogOpen}
                onOpenChange={setTqQualifiedDialogOpen}
                onConfirm={handleTqQualifiedConfirm}
                title="Mark TQ as Qualified"
                description="This technical query has been replied. Please select whether the tender is Qualified or Disqualified."
            />
            <ChangeStatusModal
                open={changeStatusModal.open}
                onOpenChange={open => setChangeStatusModal({ ...changeStatusModal, open })}
                tenderId={changeStatusModal.tenderId}
                currentStatus={changeStatusModal.currentStatus}
                onSuccess={() => {
                    setChangeStatusModal({ open: false, tenderId: null });
                }}
            />
        </Card>
    );
};

export default TqManagementListPage;
