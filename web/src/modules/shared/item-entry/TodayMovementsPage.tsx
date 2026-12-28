import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import html2pdf from "html2pdf.js";
import type { ColDef, GridOptions, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { AlertCircle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Download, ExternalLink, Eye, FileX2, Loader2, RefreshCw, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import DataTable from "@/components/ui/data-table";
import { paths } from "@/app/routes/paths";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { useHoPackagingLists } from "@/hooks/api/useHoItems";
import { fileUploadService } from "@/services/api/file-upload.service";
import { cn } from "@/lib/utils";
import { HO_WAREHOUSE_LABELS, formatQtyWithUnit, getHoWarehouseLabel } from "./helpers/itemEntry.schema";
import type { HoMovementType, HoPackagingListBatchRow, HoWarehouse } from "./helpers/itemEntry.types";

type DirectionTab = "all" | HoMovementType;
type WarehouseFilterTab = "all" | HoWarehouse;

const formatQty = (val: number | null | undefined) => {
    if (val === null || val === undefined) return "0";
    return Number(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
};

const escapeHtml = (input: string | null | undefined): string =>
    String(input ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

const buildPackagingListPdfHtml = (batches: HoPackagingListBatchRow[], dateLabel: string): string => {
    const sections = batches
        .map(batch => {
            const whLabel = batch.destinationWarehouse ? getHoWarehouseLabel(batch.destinationWarehouse) : "—";
            const partyTitle = batch.direction === "IN" ? "From" : "To";
            const rowsHtml = batch.items
                .map(
                    (item, idx) => `
                    <tr>
                        <td style="padding:6px;border:1px solid #d4d4d8;">${idx + 1}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;font-family:monospace;">${escapeHtml(item.itemCodeLabel)}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;">${escapeHtml(item.itemDescription)}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;">${escapeHtml(item.hsnSac || "—")}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatQtyWithUnit(item.qty, item.unit))}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatINR(item.rate))}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${item.gstPercent}%</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatINR(item.taxableAmount))}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatINR(item.gstAmount))}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;font-weight:600;">${escapeHtml(formatINR(item.totalAmount))}</td>
                    </tr>`,
                )
                .join("");

            return `
            <div style="margin-bottom:20px;page-break-inside:avoid;border:1px solid #d4d4d8;border-radius:6px;padding:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <div style="font-size:14px;font-weight:700;">${escapeHtml(batch.plNumber)} (${batch.direction})</div>
                    <div style="font-size:11px;color:#52525b;">${escapeHtml(formatDateTime(batch.createdAt))} | ${escapeHtml(whLabel)}</div>
                </div>
                <div style="font-size:11px;margin-bottom:8px;color:#27272a;">
                    <strong>${partyTitle} (${batch.partyType}):</strong> ${escapeHtml(batch.partyLabel)}
                    ${batch.partyAddress ? `<br/><strong>Address:</strong> ${escapeHtml(batch.partyAddress)}` : ""}
                    ${batch.createdByName ? `<br/><strong>Recorded By:</strong> ${escapeHtml(batch.createdByName)}` : ""}
                </div>
                <table style="width:100%;border-collapse:collapse;font-size:10px;">
                    <thead>
                        <tr style="background:#f4f4f5;">
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:left;">#</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:left;">Item Code</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:left;">Description</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:left;">HSN</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Qty</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Rate</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">GST %</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Taxable</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">GST</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Total</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                    <tfoot>
                        <tr style="background:#fafafa;font-weight:700;">
                            <td colspan="7" style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Subtotal</td>
                            <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatINR(batch.subtotalTaxable))}</td>
                            <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatINR(batch.totalGst))}</td>
                            <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatINR(batch.grandTotal))}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>`;
        })
        .join("");

    return `
        <div style="font-family:Arial,sans-serif;color:#18181b;padding:8px;">
            <h2 style="margin:0 0 4px 0;font-size:18px;">HO Warehouse — Packaging List</h2>
            <p style="margin:0 0 16px 0;font-size:11px;color:#52525b;">Filter Date: ${escapeHtml(dateLabel)} | Batches: ${batches.length}</p>
            ${sections}
        </div>
    `;
};

const TodayMovementsPage = () => {
    const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 50 });
    const [selectedDate, setSelectedDate] = useState("");
    const [directionTab, setDirectionTab] = useState<DirectionTab>("all");
    const [warehouseTab, setWarehouseTab] = useState<WarehouseFilterTab>("all");
    const [search, setSearch] = useState("");
    const [detailBatch, setDetailBatch] = useState<HoPackagingListBatchRow | null>(null);
    const [exportingPdf, setExportingPdf] = useState(false);
    const debouncedSearch = useDebouncedSearch(search, 300);

    const handleDateChange = useCallback((nextDate: string) => {
        setSelectedDate(nextDate);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, []);

    const handleDirectionChange = useCallback((val: string) => {
        setDirectionTab(val as DirectionTab);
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
    } = useHoPackagingLists({
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        date: selectedDate || undefined,
        direction: directionTab === "all" ? undefined : directionTab,
        warehouse: warehouseTab === "all" ? undefined : warehouseTab,
        search: debouncedSearch || undefined,
    });

    const rows = apiResponse?.data ?? [];
    const totalRows = apiResponse?.meta?.total ?? 0;
    const summary = apiResponse?.summary ?? { totalBatches: 0, totalInQty: 0, totalOutQty: 0, grandTotal: 0 };

    const handleDownloadPdf = async () => {
        if (rows.length === 0) return;
        setExportingPdf(true);
        try {
            const container = document.createElement("div");
            container.innerHTML = buildPackagingListPdfHtml(rows, selectedDate || "All Dates");
            await html2pdf()
                .set({
                    margin: [8, 8, 8, 8] as const,
                    filename: `HO-Packaging-List-${selectedDate || "all"}.pdf`,
                    image: { type: "jpeg", quality: 0.98 },
                    html2canvas: { scale: 2, useCORS: true },
                    jsPDF: { unit: "mm", format: "a4", orientation: "landscape" },
                })
                .from(container)
                .save();
        } finally {
            setExportingPdf(false);
        }
    };

    const columnDefs = useMemo<ColDef<HoPackagingListBatchRow>[]>(
        () => [
            {
                field: "plNumber",
                colId: "plNumber",
                headerName: "PL No",
                width: 115,
                minWidth: 105,
                sortable: true,
                filter: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => (
                    <Badge variant="outline" className="font-mono text-xs font-semibold whitespace-nowrap">
                        {params.data?.plNumber ?? "—"}
                    </Badge>
                ),
            },
            {
                field: "direction",
                colId: "direction",
                headerName: "Type",
                width: 90,
                minWidth: 85,
                sortable: true,
                filter: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => {
                    const dir = params.data?.direction;
                    if (!dir) return <span className="text-muted-foreground">—</span>;
                    return dir === "IN" ? (
                        <Badge className="bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-600/30 whitespace-nowrap">
                            <ArrowDownLeft className="mr-1 h-3 w-3" />
                            IN
                        </Badge>
                    ) : (
                        <Badge className="bg-amber-600/15 text-amber-600 dark:text-amber-400 border border-amber-600/30 whitespace-nowrap">
                            <ArrowUpRight className="mr-1 h-3 w-3" />
                            OUT
                        </Badge>
                    );
                },
            },
            {
                colId: "itemsSummary",
                headerName: "Items",
                flex: 1.6,
                minWidth: 190,
                sortable: false,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                valueGetter: params =>
                    params.data?.items.map(i => i.itemDescription).join(", ") ?? "",
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => {
                    const row = params.data;
                    if (!row || row.items.length === 0) return <span className="text-muted-foreground">—</span>;
                    const names = row.items.map(i => i.itemDescription).join(", ");
                    return (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">
                            <span>{names}</span>
                            <Badge variant="secondary" className="ml-2 text-[11px]">
                                {row.itemCount} {row.itemCount === 1 ? "item" : "items"}
                            </Badge>
                        </div>
                    );
                },
            },
            {
                field: "partyLabel",
                colId: "partyLabel",
                headerName: "From / To",
                flex: 1.3,
                minWidth: 165,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => {
                    const row = params.data;
                    if (!row) return <span className="text-muted-foreground">—</span>;
                    return (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">
                            <span className="font-medium">{row.partyLabel}</span>
                            <span className="block text-[11px] text-muted-foreground">
                                {row.direction === "IN" ? "From" : "To"} {row.partyType === "VENDOR" ? "Vendor" : "Project"}
                            </span>
                        </div>
                    );
                },
            },
            {
                field: "destinationWarehouse",
                colId: "destinationWarehouse",
                headerName: "Warehouse",
                width: 155,
                minWidth: 145,
                sortable: true,
                filter: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => {
                    const wh = params.data?.destinationWarehouse;
                    if (!wh) return <span className="text-muted-foreground">—</span>;
                    return (
                        <Badge variant={wh === "HO" ? "secondary" : "outline"} className="whitespace-nowrap">
                            {getHoWarehouseLabel(wh)}
                        </Badge>
                    );
                },
            },
            {
                field: "totalQty",
                colId: "totalQty",
                headerName: "Total Qty",
                width: 105,
                minWidth: 95,
                sortable: true,
                filter: false,
                cellClass: "flex items-center justify-end font-medium whitespace-nowrap",
                headerClass: "ag-right-aligned-header",
                valueFormatter: (params: ValueFormatterParams<HoPackagingListBatchRow, number>) => formatQty(params.value),
            },
            {
                field: "grandTotal",
                colId: "grandTotal",
                headerName: "Grand Total",
                width: 130,
                minWidth: 115,
                sortable: true,
                filter: false,
                cellClass: "flex items-center justify-end font-semibold whitespace-nowrap",
                headerClass: "ag-right-aligned-header",
                valueFormatter: (params: ValueFormatterParams<HoPackagingListBatchRow, number>) =>
                    formatINR(Number(params.value ?? 0)),
            },
            {
                field: "createdAt",
                colId: "createdAt",
                headerName: "Date / Time",
                width: 145,
                minWidth: 135,
                sortable: true,
                filter: false,
                cellClass: "flex items-center",
                valueFormatter: (params: ValueFormatterParams<HoPackagingListBatchRow, string>) => formatDateTime(params.value),
            },
            {
                field: "createdByName",
                colId: "createdByName",
                headerName: "Added By",
                flex: 0.9,
                minWidth: 120,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        {params.data?.createdByName ?? "—"}
                    </div>
                ),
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
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => {
                    const row = params.data;
                    if (!row) return null;
                    return (
                        <TooltipProvider delayDuration={100}>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <button
                                        type="button"
                                        aria-label="View Packaging List"
                                        onClick={e => {
                                            e.stopPropagation();
                                            setDetailBatch(row);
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
                                    View Packaging List
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    );
                },
            },
        ],
        [],
    );

    const gridOptions = useMemo<Partial<GridOptions<HoPackagingListBatchRow>>>(
        () => ({
            rowHeight: 44,
            getRowId: params => String(params.data.id),
            defaultColDef: {
                editable: false,
                filter: true,
                sortable: true,
                resizable: true,
            },
            overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No packaging lists found</span>',
        }),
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
                    <CardTitle>Packaging List</CardTitle>
                    <CardDescription>
                        PLI / PLO stock batches across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
                    </CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex items-center justify-between gap-4">
                            <span>Failed to load packaging lists: {error.message}</span>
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
                            Packaging List
                            <Badge variant="secondary">
                                {summary.totalBatches} {summary.totalBatches === 1 ? "batch" : "batches"}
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
                            Grouped PLI / PLO stock batches across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
                        </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                            variant="outline"
                            size="sm"
                            className="sm:h-9 sm:px-4"
                            onClick={() => void handleDownloadPdf()}
                            disabled={exportingPdf || rows.length === 0}
                        >
                            {exportingPdf ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
                            Download PDF
                        </Button>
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
                                <AlertDescription>Unable to refresh packaging lists: {error.message}</AlertDescription>
                            </Alert>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 pb-4">
                        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                            <Tabs value={directionTab} onValueChange={handleDirectionChange}>
                                <TabsList className="h-auto flex-wrap justify-start gap-1">
                                    <TabsTrigger value="all" className="text-xs sm:text-sm">
                                        All
                                    </TabsTrigger>
                                    <TabsTrigger value="IN" className="text-xs sm:text-sm">
                                        IN (PLI)
                                    </TabsTrigger>
                                    <TabsTrigger value="OUT" className="text-xs sm:text-sm">
                                        OUT (PLO)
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
                                onChange={e => handleDateChange(e.target.value)}
                                className="w-[155px] shrink-0"
                            />
                            <div className="relative flex-1 min-w-[200px] sm:max-w-xs">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                <Input
                                    type="text"
                                    placeholder="Search PL no, party, item..."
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
                            <p className="text-lg font-medium">No packaging lists found</p>
                            <p className="text-sm mt-1">
                                {debouncedSearch || directionTab !== "all" || warehouseTab !== "all" || selectedDate
                                    ? "Try adjusting your date, search, or filter selections."
                                    : "Record a Stock IN (PLI) or Stock OUT (PLO) batch to see it listed here."}
                            </p>
                        </div>
                    ) : (
                        <DataTable<HoPackagingListBatchRow>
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
                            gridOptions={gridOptions}
                        />
                    )}
                </CardContent>
            </Card>

            <Dialog open={detailBatch !== null} onOpenChange={open => !open && setDetailBatch(null)}>
                <DialogContent className="sm:max-w-[920px] max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex flex-wrap items-center gap-2">
                            <span className="font-mono">{detailBatch?.plNumber}</span>
                            {detailBatch && (
                                <Badge
                                    className={
                                        detailBatch.direction === "IN"
                                            ? "bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border border-emerald-600/30"
                                            : "bg-amber-600/15 text-amber-600 dark:text-amber-400 border border-amber-600/30"
                                    }
                                >
                                    {detailBatch.direction}
                                </Badge>
                            )}
                            {detailBatch?.destinationWarehouse && (
                                <Badge variant="secondary">{getHoWarehouseLabel(detailBatch.destinationWarehouse)}</Badge>
                            )}
                        </DialogTitle>
                        <DialogDescription className="space-y-1 pt-1">
                            <div>
                                <strong>{detailBatch?.direction === "IN" ? "From" : "To"}:</strong> {detailBatch?.partyLabel}
                                {detailBatch?.createdAt ? ` · ${formatDateTime(detailBatch.createdAt)}` : ""}
                                {detailBatch?.createdByName ? ` · By ${detailBatch.createdByName}` : ""}
                            </div>
                            {detailBatch?.partyAddress && (
                                <div>
                                    <strong>Address:</strong> {detailBatch.partyAddress}
                                </div>
                            )}
                            {detailBatch?.proofFileUrl && (
                                <div>
                                    <a
                                        href={fileUploadService.getFileUrl(detailBatch.proofFileUrl)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 text-primary underline text-xs"
                                    >
                                        <ExternalLink className="h-3.5 w-3.5" />
                                        View Attached Invoice / Proof
                                    </a>
                                </div>
                            )}
                        </DialogDescription>
                    </DialogHeader>

                    <div className="rounded-md border overflow-x-auto mt-2">
                        <Table className="min-w-[720px]">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>#</TableHead>
                                    <TableHead>Item Code</TableHead>
                                    <TableHead>Description</TableHead>
                                    <TableHead>HSN/SAC</TableHead>
                                    <TableHead className="text-right">Qty</TableHead>
                                    <TableHead className="text-right">Rate</TableHead>
                                    <TableHead className="text-right">GST %</TableHead>
                                    <TableHead className="text-right">Taxable</TableHead>
                                    <TableHead className="text-right">GST</TableHead>
                                    <TableHead className="text-right">Total</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {detailBatch?.items.map((item, idx) => (
                                    <TableRow key={item.id}>
                                        <TableCell>{idx + 1}</TableCell>
                                        <TableCell className="font-mono text-xs">{item.itemCodeLabel}</TableCell>
                                        <TableCell>{item.itemDescription}</TableCell>
                                        <TableCell className="font-mono text-xs">{item.hsnSac || "—"}</TableCell>
                                        <TableCell className="text-right whitespace-nowrap">
                                            {formatQtyWithUnit(item.qty, item.unit)}
                                        </TableCell>
                                        <TableCell className="text-right">{formatINR(item.rate)}</TableCell>
                                        <TableCell className="text-right">{item.gstPercent}%</TableCell>
                                        <TableCell className="text-right">{formatINR(item.taxableAmount)}</TableCell>
                                        <TableCell className="text-right text-blue-500">{formatINR(item.gstAmount)}</TableCell>
                                        <TableCell className="text-right font-semibold">{formatINR(item.totalAmount)}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                            {detailBatch && (
                                <TableFooter>
                                    <TableRow>
                                        <TableCell colSpan={7} className="text-right font-medium">
                                            Subtotal
                                        </TableCell>
                                        <TableCell className="text-right font-medium">{formatINR(detailBatch.subtotalTaxable)}</TableCell>
                                        <TableCell className="text-right font-medium text-blue-500">{formatINR(detailBatch.totalGst)}</TableCell>
                                        <TableCell className="text-right font-bold">{formatINR(detailBatch.grandTotal)}</TableCell>
                                    </TableRow>
                                </TableFooter>
                            )}
                        </Table>
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
};

export default TodayMovementsPage;
