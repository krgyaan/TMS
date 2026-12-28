import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { ColDef, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { AlertCircle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Eye, FileX2, RefreshCw, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import DataTable from "@/components/ui/data-table";
import { paths } from "@/app/routes/paths";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { useHoTodayMovements } from "@/hooks/api/useHoItems";
import { HO_WAREHOUSE_LABELS, getHoWarehouseLabel } from "./helpers/itemEntry.schema";
import type { HoMovementType, HoTodayGroupBy, HoTodayItemGroupRow, HoTodayMovementRow, HoWarehouse } from "./helpers/itemEntry.types";

type TypeFilterTab = "all" | HoMovementType;
type WarehouseFilterTab = "all" | HoWarehouse;

const formatQty = (val: number | null | undefined) => {
    if (val === null || val === undefined) return "—";
    return Number(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
};

const TodayMovementsPage = () => {
    const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 50 });
    const [viewMode, setViewMode] = useState<HoTodayGroupBy>("item");
    const [typeTab, setTypeTab] = useState<TypeFilterTab>("all");
    const [warehouseTab, setWarehouseTab] = useState<WarehouseFilterTab>("all");
    const [search, setSearch] = useState("");
    const [detailItem, setDetailItem] = useState<HoTodayItemGroupRow | null>(null);
    const debouncedSearch = useDebouncedSearch(search, 300);

    const handleViewModeChange = useCallback((val: string) => {
        setViewMode(val as HoTodayGroupBy);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, []);

    const handleTypeTabChange = useCallback((val: string) => {
        setTypeTab(val as TypeFilterTab);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, []);

    const handleWarehouseTabChange = useCallback((val: string) => {
        setWarehouseTab(val as WarehouseFilterTab);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, []);

    const handleSearchChange = useCallback((nextValue: string) => {
        setSearch(nextValue);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, []);

    const handlePageSizeChange = useCallback((newPageSize: number) => {
        setPagination({ pageIndex: 0, pageSize: newPageSize });
    }, []);

    const {
        data: apiResponse,
        isLoading,
        isFetching,
        error,
        refetch,
    } = useHoTodayMovements({
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        groupBy: viewMode,
        type: typeTab === "all" ? undefined : typeTab,
        warehouse: warehouseTab === "all" ? undefined : warehouseTab,
        search: debouncedSearch || undefined,
    });

    const groupedRows = apiResponse?.groupedData ?? [];
    const movementRows = apiResponse?.data ?? [];
    const totalRows = apiResponse?.meta?.total ?? 0;
    const summary = apiResponse?.summary ?? { totalInQty: 0, totalOutQty: 0, totalMovements: 0, totalItems: 0 };

    const itemColumnDefs = useMemo<ColDef<HoTodayItemGroupRow>[]>(
        () => [
            {
                field: "itemCodeLabel",
                colId: "itemCode",
                headerName: "Item Code",
                flex: 1.1,
                minWidth: 155,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => (
                    <TooltipProvider delayDuration={150}>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="font-mono text-xs font-semibold leading-snug break-words whitespace-normal py-1.5 block">
                                    {params.data?.itemCodeLabel ?? "—"}
                                </span>
                            </TooltipTrigger>
                            {params.data?.itemName && (
                                <TooltipContent side="top" className="text-xs">
                                    {params.data.itemName}
                                </TooltipContent>
                            )}
                        </Tooltip>
                    </TooltipProvider>
                ),
            },
            {
                field: "itemDescription",
                colId: "itemDescription",
                headerName: "Item Description",
                flex: 1.6,
                minWidth: 185,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        {params.data?.itemDescription ?? "—"}
                    </div>
                ),
            },
            {
                field: "warehouse",
                colId: "warehouse",
                headerName: "Warehouse",
                width: 195,
                minWidth: 185,
                sortable: true,
                filter: true,
                cellClass: "flex items-center",
                valueFormatter: params => (params.value ? getHoWarehouseLabel(params.value as HoWarehouse) : ""),
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => {
                    const wh = params.data?.warehouse;
                    if (!wh) return <span className="text-muted-foreground">—</span>;
                    return (
                        <Badge variant={wh === "HO" ? "secondary" : "outline"} className="whitespace-nowrap">
                            {getHoWarehouseLabel(wh)}
                        </Badge>
                    );
                },
            },
            {
                field: "movementCount",
                colId: "movementCount",
                headerName: "Movements",
                width: 110,
                minWidth: 95,
                sortable: true,
                filter: false,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => {
                    const count = params.data?.movementCount ?? 0;
                    return (
                        <Badge variant="secondary" className="whitespace-nowrap">
                            {count} {count === 1 ? "txn" : "txns"}
                        </Badge>
                    );
                },
            },
            {
                field: "totalInQty",
                colId: "totalInQty",
                headerName: "Total IN",
                width: 100,
                minWidth: 85,
                sortable: true,
                filter: false,
                cellClass: "flex items-center font-semibold text-emerald-600 dark:text-emerald-400",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, number>) => formatQty(params.value),
            },
            {
                field: "totalOutQty",
                colId: "totalOutQty",
                headerName: "Total OUT",
                width: 100,
                minWidth: 85,
                sortable: true,
                filter: false,
                cellClass: "flex items-center font-semibold text-amber-600 dark:text-amber-400",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, number>) => formatQty(params.value),
            },
            {
                field: "netQty",
                colId: "netQty",
                headerName: "Net",
                width: 90,
                minWidth: 80,
                sortable: true,
                filter: false,
                cellClass: "flex items-center font-medium",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, number>) => formatQty(params.value),
            },
            {
                field: "lastMovementAt",
                colId: "lastMovementAt",
                headerName: "Last Time",
                width: 160,
                minWidth: 145,
                sortable: true,
                filter: false,
                cellClass: "flex items-center",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, string>) => formatDateTime(params.value),
            },
            {
                colId: "addedByNames",
                headerName: "Added By",
                flex: 1,
                minWidth: 130,
                sortable: false,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                valueGetter: params => params.data?.addedByNames.join(", ") ?? "",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => {
                    const text = params.data?.addedByNames.join(", ");
                    return text ? (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">{text}</div>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    );
                },
            },
            {
                colId: "details",
                headerName: "Details",
                width: 95,
                minWidth: 85,
                sortable: false,
                filter: false,
                pinned: "right",
                cellClass: "flex items-center justify-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => {
                    const row = params.data;
                    if (!row) return null;
                    return (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setDetailItem(row)}
                        >
                            <Eye className="mr-1 h-3.5 w-3.5" />
                            View
                        </Button>
                    );
                },
            },
        ],
        [],
    );

    const movementColumnDefs = useMemo<ColDef<HoTodayMovementRow>[]>(
        () => [
            {
                field: "createdAt",
                colId: "createdAt",
                headerName: "Time",
                width: 155,
                minWidth: 145,
                sortable: true,
                filter: false,
                cellClass: "flex items-center",
                valueFormatter: (params: ValueFormatterParams<HoTodayMovementRow, string>) => formatDateTime(params.value),
            },
            {
                field: "type",
                colId: "type",
                headerName: "Type",
                width: 95,
                minWidth: 85,
                sortable: true,
                filter: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayMovementRow>) => {
                    const movementType = params.data?.type;
                    if (!movementType) return <span className="text-muted-foreground">—</span>;
                    return movementType === "IN" ? (
                        <Badge className="bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-600/30 hover:bg-emerald-600/20 whitespace-nowrap">
                            <ArrowDownLeft className="mr-1 h-3 w-3" />
                            IN
                        </Badge>
                    ) : (
                        <Badge className="bg-amber-600/15 text-amber-600 dark:text-amber-400 border border-amber-600/30 hover:bg-amber-600/20 whitespace-nowrap">
                            <ArrowUpRight className="mr-1 h-3 w-3" />
                            OUT
                        </Badge>
                    );
                },
            },
            {
                field: "itemCodeLabel",
                colId: "itemCode",
                headerName: "Item Code",
                flex: 1.05,
                minWidth: 150,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayMovementRow>) => (
                    <TooltipProvider delayDuration={150}>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="font-mono text-xs font-semibold leading-snug break-words whitespace-normal py-1.5 block">
                                    {params.data?.itemCodeLabel ?? "—"}
                                </span>
                            </TooltipTrigger>
                            {params.data?.itemName && (
                                <TooltipContent side="top" className="text-xs">
                                    {params.data.itemName}
                                </TooltipContent>
                            )}
                        </Tooltip>
                    </TooltipProvider>
                ),
            },
            {
                field: "itemDescription",
                colId: "itemDescription",
                headerName: "Item Description",
                flex: 1.5,
                minWidth: 180,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayMovementRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        {params.data?.itemDescription ?? "—"}
                    </div>
                ),
            },
            {
                field: "warehouse",
                colId: "warehouse",
                headerName: "Warehouse",
                width: 195,
                minWidth: 185,
                sortable: true,
                filter: true,
                cellClass: "flex items-center",
                valueFormatter: params => (params.value ? getHoWarehouseLabel(params.value as HoWarehouse) : ""),
                cellRenderer: (params: CustomCellRendererProps<HoTodayMovementRow>) => {
                    const wh = params.data?.warehouse;
                    if (!wh) return <span className="text-muted-foreground">—</span>;
                    return (
                        <Badge variant={wh === "HO" ? "secondary" : "outline"} className="whitespace-nowrap">
                            {getHoWarehouseLabel(wh)}
                        </Badge>
                    );
                },
            },
            {
                field: "qty",
                colId: "qty",
                headerName: "Quantity",
                width: 95,
                minWidth: 85,
                sortable: true,
                filter: false,
                cellClass: "flex items-center",
                valueFormatter: (params: ValueFormatterParams<HoTodayMovementRow, number>) => formatQty(params.value),
            },
            {
                field: "price",
                colId: "price",
                headerName: "Amount",
                width: 125,
                minWidth: 110,
                sortable: true,
                filter: false,
                cellClass: "flex items-center",
                valueFormatter: (params: ValueFormatterParams<HoTodayMovementRow, number>) =>
                    formatINR(Number(params.value ?? 0)),
            },
            {
                colId: "makeModel",
                headerName: "Make / Model",
                flex: 1,
                minWidth: 140,
                sortable: false,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                valueGetter: params => {
                    const row = params.data;
                    if (!row) return "";
                    return [row.make, row.model].filter(Boolean).join(" / ");
                },
                cellRenderer: (params: CustomCellRendererProps<HoTodayMovementRow>) => {
                    const text = [params.data?.make, params.data?.model].filter(Boolean).join(" / ");
                    return text ? (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">{text}</div>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    );
                },
            },
            {
                field: "remark",
                colId: "remark",
                headerName: "Remarks",
                flex: 1.15,
                minWidth: 145,
                sortable: false,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayMovementRow>) => {
                    const text = params.data?.remark;
                    return text ? (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">{text}</div>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    );
                },
            },
            {
                field: "createdByName",
                colId: "createdByName",
                headerName: "Added By",
                flex: 0.9,
                minWidth: 125,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayMovementRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        {params.data?.createdByName ?? "—"}
                    </div>
                ),
            },
        ],
        [],
    );

    if (isLoading && !apiResponse) {
        return (
            <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-64" />
                    <Skeleton className="h-4 w-80 mt-2" />
                </CardHeader>
                <CardContent className="p-6">
                    <Skeleton className="h-[440px] w-full" />
                </CardContent>
            </Card>
        );
    }

    if (error && !apiResponse) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Today's IN / OUT</CardTitle>
                    <CardDescription>
                        Daily stock movements across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
                    </CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex items-center justify-between gap-4">
                            <span>Failed to load today's movements: {error.message}</span>
                            <Button variant="outline" size="sm" onClick={() => void refetch()}>
                                Retry
                            </Button>
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    const isEmpty = viewMode === "item" ? groupedRows.length === 0 : movementRows.length === 0;

    return (
        <>
            <Card>
                <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                    <div className="space-y-1.5 min-w-0">
                        <CardTitle className="flex flex-wrap items-center gap-2">
                            Today's IN / OUT
                            <Badge variant="secondary">
                                {summary.totalMovements} {summary.totalMovements === 1 ? "movement" : "movements"}
                            </Badge>
                            <Badge className="bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-600/30">
                                <ArrowDownLeft className="mr-1 h-3 w-3" />
                                Total IN: {formatQty(summary.totalInQty)}
                            </Badge>
                            <Badge className="bg-amber-600/15 text-amber-600 dark:text-amber-400 border border-amber-600/30">
                                <ArrowUpRight className="mr-1 h-3 w-3" />
                                Total OUT: {formatQty(summary.totalOutQty)}
                            </Badge>
                        </CardTitle>
                        <CardDescription>
                            All stock IN and OUT ledger movements recorded today (IST) across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
                        </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" onClick={() => void refetch()} disabled={isFetching}>
                            <RefreshCw className={`mr-1.5 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
                            Refresh
                        </Button>
                        <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" asChild>
                            <Link to={paths.shared.itemEntry}>
                                <ArrowLeft className="mr-1.5 h-4 w-4" />
                                HO Warehouse
                            </Link>
                        </Button>
                    </div>
                </CardHeader>

                <CardContent className="px-0">
                    {error && (
                        <div className="px-4 sm:px-6 pb-3">
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>Unable to refresh movements: {error.message}</AlertDescription>
                            </Alert>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 pb-4">
                        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                            <Tabs value={viewMode} onValueChange={handleViewModeChange}>
                                <TabsList className="h-auto flex-wrap justify-start gap-1">
                                    <TabsTrigger value="item" className="text-xs sm:text-sm">
                                        Item-Wise
                                    </TabsTrigger>
                                    <TabsTrigger value="movement" className="text-xs sm:text-sm">
                                        All Movements
                                    </TabsTrigger>
                                </TabsList>
                            </Tabs>

                            <Tabs value={typeTab} onValueChange={handleTypeTabChange}>
                                <TabsList className="h-auto flex-wrap justify-start gap-1">
                                    <TabsTrigger value="all" className="text-xs sm:text-sm">
                                        All
                                    </TabsTrigger>
                                    <TabsTrigger value="IN" className="text-xs sm:text-sm">
                                        IN
                                    </TabsTrigger>
                                    <TabsTrigger value="OUT" className="text-xs sm:text-sm">
                                        OUT
                                    </TabsTrigger>
                                </TabsList>
                            </Tabs>

                            <Tabs value={warehouseTab} onValueChange={handleWarehouseTabChange} className="w-full sm:w-auto">
                                <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
                                    <TabsTrigger value="all" className="text-xs sm:text-sm">
                                        All Warehouses
                                    </TabsTrigger>
                                    <TabsTrigger value="HO" className="text-xs sm:text-sm">
                                        {HO_WAREHOUSE_LABELS.HO}
                                    </TabsTrigger>
                                    <TabsTrigger value="Project" className="text-xs sm:text-sm">
                                        {HO_WAREHOUSE_LABELS.Project}
                                    </TabsTrigger>
                                </TabsList>
                            </Tabs>
                        </div>

                        <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-sm">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Search code, description, remark, user..."
                                value={search}
                                onChange={e => handleSearchChange(e.target.value)}
                                className="pl-8"
                            />
                        </div>
                    </div>

                    {isEmpty ? (
                        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground px-6 text-center">
                            <FileX2 className="h-12 w-12 mb-4" />
                            <p className="text-lg font-medium">No movements recorded today</p>
                            <p className="text-sm mt-1">
                                {debouncedSearch || typeTab !== "all" || warehouseTab !== "all"
                                    ? "Try adjusting your search or filter selections."
                                    : "IN and OUT entries created today will appear here automatically."}
                            </p>
                        </div>
                    ) : viewMode === "item" ? (
                        <DataTable<HoTodayItemGroupRow>
                            key="today-item-wise"
                            data={groupedRows}
                            columnDefs={itemColumnDefs}
                            loading={isFetching}
                            manualPagination
                            rowCount={totalRows}
                            paginationState={pagination}
                            onPaginationChange={setPagination}
                            onPageSizeChange={handlePageSizeChange}
                            showTotalCount
                            showLengthChange
                            gridOptions={{
                                getRowId: params => String(params.data.hoItemId),
                                defaultColDef: {
                                    editable: false,
                                    filter: true,
                                    sortable: true,
                                    resizable: true,
                                },
                                overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No items found</span>',
                            }}
                        />
                    ) : (
                        <DataTable<HoTodayMovementRow>
                            key="today-all-movements"
                            data={movementRows}
                            columnDefs={movementColumnDefs}
                            loading={isFetching}
                            manualPagination
                            rowCount={totalRows}
                            paginationState={pagination}
                            onPaginationChange={setPagination}
                            onPageSizeChange={handlePageSizeChange}
                            showTotalCount
                            showLengthChange
                            gridOptions={{
                                getRowId: params => String(params.data.id),
                                defaultColDef: {
                                    editable: false,
                                    filter: true,
                                    sortable: true,
                                    resizable: true,
                                },
                                overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No movements found</span>',
                            }}
                        />
                    )}
                </CardContent>
            </Card>

            <Dialog open={detailItem !== null} onOpenChange={open => !open && setDetailItem(null)}>
                <DialogContent className="sm:max-w-[780px] max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm">{detailItem?.itemCodeLabel}</span>
                            <span>— {detailItem?.itemDescription}</span>
                            {detailItem && (
                                <Badge variant={detailItem.warehouse === "HO" ? "secondary" : "outline"} className="whitespace-nowrap">
                                    {getHoWarehouseLabel(detailItem.warehouse)}
                                </Badge>
                            )}
                        </DialogTitle>
                        <DialogDescription className="flex flex-wrap items-center gap-3 pt-1">
                            <span>
                                {detailItem?.movementCount ?? 0} {(detailItem?.movementCount ?? 0) === 1 ? "movement" : "movements"} today
                            </span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Total IN: {formatQty(detailItem?.totalInQty)}
                            </span>
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                                Total OUT: {formatQty(detailItem?.totalOutQty)}
                            </span>
                            <span className="font-medium">
                                Net: {formatQty(detailItem?.netQty)}
                            </span>
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-2.5 pt-2">
                        {detailItem?.movements.map(m => (
                            <div key={m.id} className="rounded-lg border bg-muted/20 p-3 flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-1 min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        {m.type === "IN" ? (
                                            <Badge className="bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-600/30">
                                                <ArrowDownLeft className="mr-1 h-3 w-3" />
                                                IN
                                            </Badge>
                                        ) : (
                                            <Badge className="bg-amber-600/15 text-amber-600 dark:text-amber-400 border border-amber-600/30">
                                                <ArrowUpRight className="mr-1 h-3 w-3" />
                                                OUT
                                            </Badge>
                                        )}
                                        <span className="text-xs text-muted-foreground">{formatDateTime(m.createdAt)}</span>
                                        {m.createdByName && (
                                            <span className="text-xs text-muted-foreground">• By {m.createdByName}</span>
                                        )}
                                    </div>
                                    {(m.make || m.model || m.remark) && (
                                        <div className="text-xs text-muted-foreground break-words">
                                            {[m.make, m.model].filter(Boolean).length > 0 && (
                                                <span className="mr-3">
                                                    <strong>Make/Model:</strong> {[m.make, m.model].filter(Boolean).join(" / ")}
                                                </span>
                                            )}
                                            {m.remark && (
                                                <span>
                                                    <strong>Remark:</strong> {m.remark}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                                <div className="text-right shrink-0">
                                    <div className="text-sm font-semibold">{formatQty(m.qty)}</div>
                                    <div className="text-xs text-muted-foreground">{formatINR(Number(m.price ?? 0))}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
};

export default TodayMovementsPage;
