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
import { cn } from "@/lib/utils";
import { HO_WAREHOUSE_LABELS, formatQtyWithUnit, getHoWarehouseLabel } from "./helpers/itemEntry.schema";
import type { HoMovementType, HoTodayItemGroupRow, HoWarehouse } from "./helpers/itemEntry.types";

type TypeFilterTab = "all" | HoMovementType;
type WarehouseFilterTab = "all" | HoWarehouse;

const getTodayIstDate = (): string => {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find(p => p.type === "year")?.value ?? "2026";
    const month = parts.find(p => p.type === "month")?.value ?? "01";
    const day = parts.find(p => p.type === "day")?.value ?? "01";
    return `${year}-${month}-${day}`;
};

const formatQty = (val: number | null | undefined) => {
    if (val === null || val === undefined) return "0";
    return Number(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
};

const TodayMovementsPage = () => {
    const todayIst = useMemo(() => getTodayIstDate(), []);
    const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 50 });
    const [selectedDate, setSelectedDate] = useState(todayIst);
    const [typeTab, setTypeTab] = useState<TypeFilterTab>("all");
    const [warehouseTab, setWarehouseTab] = useState<WarehouseFilterTab>("all");
    const [search, setSearch] = useState("");
    const [detailItem, setDetailItem] = useState<HoTodayItemGroupRow | null>(null);
    const debouncedSearch = useDebouncedSearch(search, 300);

    const handleDateChange = useCallback((nextDate: string) => {
        setSelectedDate(nextDate || todayIst);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, [todayIst]);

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
        groupBy: "item",
        date: selectedDate,
        type: typeTab === "all" ? undefined : typeTab,
        warehouse: warehouseTab === "all" ? undefined : warehouseTab,
        search: debouncedSearch || undefined,
    });

    const rows = apiResponse?.groupedData ?? [];
    const totalRows = apiResponse?.meta?.total ?? 0;
    const summary = apiResponse?.summary ?? { totalInQty: 0, totalOutQty: 0, totalMovements: 0, totalItems: 0 };
    const totalItems = summary.totalItems ?? totalRows;

    const columnDefs = useMemo<ColDef<HoTodayItemGroupRow>[]>(
        () => [
            {
                field: "itemCodeLabel",
                colId: "itemCode",
                headerName: "Item Code",
                flex: 1.1,
                minWidth: 145,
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
                flex: 1.5,
                minWidth: 155,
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
                width: 185,
                minWidth: 175,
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
                field: "totalInQty",
                colId: "totalInQty",
                headerName: "Total IN",
                width: 110,
                minWidth: 100,
                sortable: true,
                filter: false,
                cellClass: "flex items-center font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, number>) =>
                    formatQtyWithUnit(params.value, params.data?.uom),
            },
            {
                field: "totalOutQty",
                colId: "totalOutQty",
                headerName: "Total OUT",
                width: 110,
                minWidth: 100,
                sortable: true,
                filter: false,
                cellClass: "flex items-center font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, number>) =>
                    formatQtyWithUnit(params.value, params.data?.uom),
            },
            {
                field: "netQty",
                colId: "netQty",
                headerName: "Net",
                width: 110,
                minWidth: 100,
                sortable: true,
                filter: false,
                cellClass: "flex items-center font-medium whitespace-nowrap",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, number>) => {
                    const val = params.value ?? 0;
                    const text = formatQtyWithUnit(val, params.data?.uom);
                    return val > 0 ? `+${text}` : text;
                },
            },
            {
                field: "lastMovementAt",
                colId: "lastMovementAt",
                headerName: "Last Time",
                width: 130,
                minWidth: 120,
                sortable: true,
                filter: false,
                cellClass: "flex items-center",
                valueFormatter: (params: ValueFormatterParams<HoTodayItemGroupRow, string>) => formatDateTime(params.value),
            },
            {
                colId: "makeModels",
                headerName: "Make / Model",
                flex: 1,
                minWidth: 135,
                sortable: false,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                valueGetter: params => params.data?.makeModels.join(", ") ?? "",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => {
                    const text = params.data?.makeModels.join(", ");
                    return text ? (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">{text}</div>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    );
                },
            },
            {
                colId: "remarks",
                headerName: "Remarks",
                flex: 1,
                minWidth: 140,
                sortable: false,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                valueGetter: params => params.data?.remarks.join(", ") ?? "",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => {
                    const text = params.data?.remarks.join(", ");
                    return text ? (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">{text}</div>
                    ) : (
                        <span className="text-muted-foreground">—</span>
                    );
                },
            },
            {
                colId: "addedByNames",
                headerName: "Added By",
                flex: 1,
                minWidth: 120,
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
                headerName: "View",
                width: 72,
                minWidth: 68,
                maxWidth: 80,
                sortable: false,
                filter: false,
                resizable: false,
                pinned: "right",
                cellClass: "flex items-center justify-center",
                cellRenderer: (params: CustomCellRendererProps<HoTodayItemGroupRow>) => {
                    const row = params.data;
                    if (!row) return null;
                    return (
                        <TooltipProvider delayDuration={100}>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <button
                                        type="button"
                                        aria-label="View Entries"
                                        onClick={e => {
                                            e.stopPropagation();
                                            setDetailItem(row);
                                        }}
                                        className={cn(
                                            "inline-flex items-center justify-center h-9 w-9 sm:h-7 sm:w-7 rounded transition-colors",
                                            "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                                            "text-muted-foreground hover:bg-muted hover:text-foreground",
                                        )}
                                    >
                                        <Eye className="h-4 w-4" />
                                    </button>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="text-xs font-medium">
                                    View Entries
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    );
                },
            },
        ],
        [],
    );

    if (isLoading && !apiResponse) {
        return (
            <Card className="min-w-0 overflow-hidden">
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
            <Card className="min-w-0 overflow-hidden">
                <CardHeader>
                    <CardTitle>Today's IN / OUT</CardTitle>
                    <CardDescription>
                        Item-wise stock IN and OUT summary for today (IST) across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
                    </CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex items-center justify-between gap-4">
                            <span>Failed to load today's IN / OUT: {error.message}</span>
                            <Button variant="outline" size="sm" onClick={() => void refetch()}>
                                Retry
                            </Button>
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <>
            <Card className="min-w-0 overflow-hidden">
                <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                    <div className="space-y-1.5 min-w-0">
                        <CardTitle className="flex flex-wrap items-center gap-2">
                            Today's IN / OUT
                            <Badge variant="secondary">
                                {totalItems} {totalItems === 1 ? "item" : "items"}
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
                            Item-wise stock IN and OUT summary for {selectedDate === todayIst ? "today" : selectedDate} (IST) across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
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

                <CardContent className="px-0 min-w-0">
                    {error && (
                        <div className="px-4 sm:px-6 pb-3">
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>Unable to refresh data: {error.message}</AlertDescription>
                            </Alert>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 pb-4">
                        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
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

                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:flex-1 sm:justify-end">
                            <Input
                                type="date"
                                aria-label="Filter by date"
                                value={selectedDate}
                                max={todayIst}
                                onChange={e => handleDateChange(e.target.value)}
                                className="w-[155px] shrink-0"
                            />
                            <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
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
                    </div>

                    {rows.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground px-6 text-center">
                            <FileX2 className="h-12 w-12 mb-4" />
                            <p className="text-lg font-medium">No stock activity recorded today</p>
                            <p className="text-sm mt-1">
                                {debouncedSearch || typeTab !== "all" || warehouseTab !== "all"
                                    ? "Try adjusting your search or filter selections."
                                    : "IN and OUT entries created today will appear here automatically."}
                            </p>
                        </div>
                    ) : (
                        <DataTable<HoTodayItemGroupRow>
                            data={rows}
                            columnDefs={columnDefs}
                            loading={isFetching}
                            manualPagination
                            rowCount={totalRows}
                            paginationState={pagination}
                            onPaginationChange={setPagination}
                            onPageSizeChange={handlePageSizeChange}
                            showTotalCount
                            showLengthChange
                            gridOptions={{
                                rowHeight: 44,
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
                    )}
                </CardContent>
            </Card>

            <Dialog open={detailItem !== null} onOpenChange={open => !open && setDetailItem(null)}>
                <DialogContent className="sm:max-w-[720px] max-h-[85vh] overflow-y-auto">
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
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Total IN: {formatQtyWithUnit(detailItem?.totalInQty, detailItem?.uom)}
                            </span>
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                                Total OUT: {formatQtyWithUnit(detailItem?.totalOutQty, detailItem?.uom)}
                            </span>
                            <span className="font-medium">
                                Net:{" "}
                                {detailItem && detailItem.netQty > 0
                                    ? `+${formatQtyWithUnit(detailItem.netQty, detailItem.uom)}`
                                    : formatQtyWithUnit(detailItem?.netQty, detailItem?.uom)}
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
                                    <div className="text-sm font-semibold">{formatQtyWithUnit(m.qty, m.uom ?? detailItem?.uom)}</div>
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
