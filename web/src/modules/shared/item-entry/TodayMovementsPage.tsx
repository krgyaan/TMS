import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import html2pdf from "html2pdf.js";
import { toast } from "sonner";
import type { ColDef, GridOptions, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { AlertCircle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Check, Download, ExternalLink, Eye, FileX2, Loader2, Pencil, RefreshCw, Search, Trash2, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import DataTable from "@/components/ui/data-table";
import { paths } from "@/app/routes/paths";
import { handleQueryError } from "@/lib/react-query";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { useDeletePackagingListItem, useHoPackagingLists, useUpdatePackagingListItem } from "@/hooks/api/useHoItems";
import { fileUploadService } from "@/services/api/file-upload.service";
import { cn } from "@/lib/utils";
import { HO_WAREHOUSE_LABELS, formatQtyWithUnit, getHoWarehouseLabel } from "./helpers/itemEntry.schema";
import type { HoMovementType, HoPackagingListBatchRow, HoPackagingListLineItem } from "./helpers/itemEntry.types";

type DirectionTab = "all" | HoMovementType;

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

const formatPartyTypeLabel = (partyType: HoPackagingListBatchRow["partyType"]): string => {
    if (partyType === "OLD_STOCK") return "Old Stock";
    if (partyType === "VENDOR") return "Vendor";
    return "Project";
};

const formatBatchItemLabel = (item: { itemName?: string | null; itemDescription: string; make?: string | null; model?: string | null }): string => {
    const base = item.itemName?.trim() || (item.itemDescription && item.itemDescription !== "—" ? item.itemDescription.trim() : "") || "—";
    const meta = [item.make?.trim(), item.model?.trim()].filter(Boolean).join(" / ");
    return meta ? `${base} (${meta})` : base;
};

const buildPackagingListPdfHtml = (batches: HoPackagingListBatchRow[], dateLabel: string): string => {
    const sections = batches
        .map(batch => {
            const whLabel = batch.destinationWarehouse ? getHoWarehouseLabel(batch.destinationWarehouse) : "—";
            const partyTitle = batch.direction === "IN" ? "From" : "To";
            const partyText =
                batch.partyType === "OLD_STOCK"
                    ? "Old Stock"
                    : `${escapeHtml(batch.partyLabel)} (${escapeHtml(formatPartyTypeLabel(batch.partyType))})`;
            const rowsHtml = (batch.items ?? [])
                .map(
                    (item, idx) => `
                    <tr>
                        <td style="padding:6px;border:1px solid #d4d4d8;">${idx + 1}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;font-family:monospace;">${escapeHtml(item.itemCodeLabel || "—")}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;">${escapeHtml(formatBatchItemLabel(item))}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatQtyWithUnit(item.qty, item.unit))}</td>
                        <td style="padding:6px;border:1px solid #d4d4d8;text-align:right;">${escapeHtml(formatINR(item.rate))}</td>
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
                    <strong>${partyTitle}:</strong> ${partyText}
                    ${batch.createdByName ? `<br/><strong>Recorded By:</strong> ${escapeHtml(batch.createdByName)}` : ""}
                </div>
                <table style="width:100%;border-collapse:collapse;font-size:10px;">
                    <thead>
                        <tr style="background:#f4f4f5;">
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:left;">#</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:left;">Item Code</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:left;">Item</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Qty</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Rate (₹)</th>
                            <th style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Total</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                    <tfoot>
                        <tr style="background:#fafafa;font-weight:700;">
                            <td colspan="5" style="padding:6px;border:1px solid #d4d4d8;text-align:right;">Grand Total</td>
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
    const {
        activeTab: directionTab,
        setActiveTab: setDirectionTab,
        search,
        setSearch,
        debouncedSearch,
        pagination,
        setPagination,
        handlePageSizeChange,
    } = usePersistentTableState<DirectionTab>({
        storageKey: "shared-ho-packaging-lists",
        defaultTab: "all",
        defaultPageSize: 50,
    });
    const [selectedDate, setSelectedDate] = useState("");
    const [detailBatch, setDetailBatch] = useState<HoPackagingListBatchRow | null>(null);
    const [exportingPdf, setExportingPdf] = useState(false);

    const updateItemMutation = useUpdatePackagingListItem();
    const deleteItemMutation = useDeletePackagingListItem();

    const [editingItemId, setEditingItemId] = useState<number | null>(null);
    const [editDraft, setEditDraft] = useState<{
        qty: string;
        rate: string;
        unit: string;
        make: string;
        model: string;
    }>({ qty: "", rate: "", unit: "", make: "", model: "" });
    const [editError, setEditError] = useState<string | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<HoPackagingListLineItem | null>(null);

    const resetEditState = useCallback(() => {
        setEditingItemId(null);
        setEditError(null);
    }, []);

    const startEditingItem = useCallback((item: HoPackagingListLineItem) => {
        setEditingItemId(item.id);
        setEditDraft({
            qty: String(item.qty),
            rate: String(item.rate),
            unit: item.unit ?? "",
            make: item.make ?? "",
            model: item.model ?? "",
        });
        setEditError(null);
    }, []);

    const handleSaveEdit = async (item: HoPackagingListLineItem) => {
        if (!detailBatch) return;
        const parsedQty = Number(editDraft.qty);
        const parsedRate = editDraft.rate.trim() === "" ? 0 : Number(editDraft.rate);
        if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
            setEditError("Quantity must be greater than 0.");
            return;
        }
        if (!Number.isFinite(parsedRate) || parsedRate < 0) {
            setEditError("Rate cannot be negative.");
            return;
        }
        const availableUnits = item.availableUnits ?? [];
        if (availableUnits.length > 1 && !editDraft.unit.trim()) {
            setEditError("Please select a unit.");
            return;
        }

        setEditError(null);
        try {
            const updated = await updateItemMutation.mutateAsync({
                plId: detailBatch.id,
                movementId: item.id,
                data: {
                    qty: parsedQty,
                    rate: parsedRate,
                    unit: editDraft.unit.trim() || null,
                    make: editDraft.make.trim() || null,
                    model: editDraft.model.trim() || null,
                },
            });
            setDetailBatch(prev => {
                if (!prev) return null;
                const nextItems = prev.items.map(row =>
                    row.id === updated.id
                        ? {
                              ...row,
                              qty: updated.qty,
                              unit: updated.unit,
                              rate: updated.rate,
                              taxableAmount: updated.taxableAmount,
                              gstAmount: updated.gstAmount,
                              totalAmount: updated.totalAmount,
                              make: updated.make,
                              model: updated.model,
                          }
                        : row,
                );
                return {
                    ...prev,
                    items: nextItems,
                    subtotalTaxable: updated.batchTotals.subtotalTaxable,
                    totalGst: updated.batchTotals.totalGst,
                    grandTotal: updated.batchTotals.grandTotal,
                    totalQty: nextItems.reduce((sum, row) => sum + row.qty, 0),
                };
            });
            resetEditState();
        } catch (err) {
            setEditError(handleQueryError(err));
        }
    };

    const handleConfirmDelete = async () => {
        if (!detailBatch || !deleteTarget) return;
        try {
            const res = await deleteItemMutation.mutateAsync({
                plId: detailBatch.id,
                movementId: deleteTarget.id,
            });
            if (res.batchDeleted) {
                setDetailBatch(null);
                resetEditState();
            } else {
                setDetailBatch(prev => {
                    if (!prev) return null;
                    const nextItems = prev.items.filter(row => row.id !== deleteTarget.id);
                    return {
                        ...prev,
                        items: nextItems,
                        itemCount: nextItems.length,
                        totalQty: nextItems.reduce((sum, row) => sum + row.qty, 0),
                        subtotalTaxable: res.subtotalTaxable,
                        totalGst: res.totalGst,
                        grandTotal: res.grandTotal,
                    };
                });
                if (editingItemId === deleteTarget.id) {
                    resetEditState();
                }
            }
            setDeleteTarget(null);
        } catch {
            // Error toast is handled by the mutation hook
            setDeleteTarget(null);
        }
    };

    const handleDateChange = useCallback((nextDate: string) => {
        setSelectedDate(nextDate);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, [setPagination]);

    const handleDirectionChange = useCallback((val: string) => {
        setDirectionTab(val as DirectionTab);
    }, [setDirectionTab]);

    const handleSearchChange = useCallback((nextValue: string) => {
        setSearch(nextValue);
    }, [setSearch]);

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
        } catch {
            toast.error("Failed to generate Packaging List PDF. Please try again.");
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
                    (params.data?.items ?? []).map(i => formatBatchItemLabel(i)).join(", "),
                cellRenderer: (params: CustomCellRendererProps<HoPackagingListBatchRow>) => {
                    const row = params.data;
                    const batchItems = row?.items ?? [];
                    if (!row || batchItems.length === 0) return <span className="text-muted-foreground">—</span>;
                    const names = batchItems.map(i => formatBatchItemLabel(i)).join(", ");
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
                            <span className="font-medium">{row.partyType === "OLD_STOCK" ? "Old Stock" : row.partyLabel}</span>
                            <span className="block text-[11px] text-muted-foreground">
                                {row.partyType === "OLD_STOCK"
                                    ? "From Old Stock"
                                    : `${row.direction === "IN" ? "From" : "To"} ${formatPartyTypeLabel(row.partyType)}`}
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

    const isInitialLoading = isLoading && !apiResponse;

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
                                <AlertDescription className="flex items-center justify-between gap-4">
                                    <span>Unable to load packaging lists: {error.message}</span>
                                    <Button variant="outline" size="sm" onClick={() => void refetch()}>
                                        Retry
                                    </Button>
                                </AlertDescription>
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

                    {isInitialLoading ? (
                        <div className="px-4 sm:px-6 pb-6">
                            <Skeleton className="h-[440px] w-full" />
                        </div>
                    ) : rows.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground px-6 text-center">
                            <FileX2 className="h-12 w-12 mb-4" />
                            <p className="text-lg font-medium">No packaging lists found</p>
                            <p className="text-sm mt-1">
                                {debouncedSearch || directionTab !== "all" || selectedDate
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

            <Dialog
                open={detailBatch !== null}
                onOpenChange={open => {
                    if (!open) {
                        setDetailBatch(null);
                        resetEditState();
                        setDeleteTarget(null);
                    }
                }}
            >
                <DialogContent className="w-[95vw] sm:max-w-[920px] max-h-[85vh] overflow-y-auto p-4 sm:p-6">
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
                        <DialogDescription asChild>
                            <div className="space-y-1 pt-1 text-sm text-muted-foreground">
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
                            </div>
                        </DialogDescription>
                    </DialogHeader>

                    {editError && (
                        <Alert variant="destructive" className="mt-2">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{editError}</AlertDescription>
                        </Alert>
                    )}

                    <div className="rounded-md border overflow-x-auto mt-2">
                        <Table className="min-w-[660px]">
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-[44px]">#</TableHead>
                                    <TableHead>Item Code</TableHead>
                                    <TableHead>Item</TableHead>
                                    <TableHead className="text-right">Qty</TableHead>
                                    <TableHead className="text-right">Rate (₹)</TableHead>
                                    <TableHead className="text-right">Total</TableHead>
                                    <TableHead className="w-[96px] text-center">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {(detailBatch?.items ?? []).map((item, idx) => {
                                    const isEditing = editingItemId === item.id;
                                    const availableUnits = item.availableUnits ?? [];
                                    const hasMultipleUnits = availableUnits.length > 1;
                                    const draftQty = Number(editDraft.qty);
                                    const draftRate = editDraft.rate.trim() === "" ? 0 : Number(editDraft.rate);
                                    const previewTotal =
                                        Number.isFinite(draftQty) && Number.isFinite(draftRate) && draftQty > 0 && draftRate >= 0
                                            ? Math.round(draftQty * draftRate * 100) / 100
                                            : 0;
                                    const isBusy = updateItemMutation.isPending || deleteItemMutation.isPending;

                                    if (isEditing) {
                                        return (
                                            <TableRow key={item.id} className="bg-muted/20">
                                                <TableCell className="align-top pt-3">{idx + 1}</TableCell>
                                                <TableCell className="font-mono text-xs whitespace-nowrap align-top pt-3">
                                                    {item.itemCodeLabel || "—"}
                                                </TableCell>
                                                <TableCell className="align-top space-y-2 min-w-[180px]">
                                                    <div className="text-sm font-medium">
                                                        {item.itemName?.trim() || (item.itemDescription && item.itemDescription !== "—" ? item.itemDescription : "—")}
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                                        <Input
                                                            type="text"
                                                            placeholder="Make"
                                                            value={editDraft.make}
                                                            onChange={e => setEditDraft(prev => ({ ...prev, make: e.target.value }))}
                                                            className="h-9 text-xs"
                                                            disabled={isBusy}
                                                        />
                                                        <Input
                                                            type="text"
                                                            placeholder="Model"
                                                            value={editDraft.model}
                                                            onChange={e => setEditDraft(prev => ({ ...prev, model: e.target.value }))}
                                                            className="h-9 text-xs"
                                                            disabled={isBusy}
                                                        />
                                                    </div>
                                                </TableCell>
                                                <TableCell className="align-top space-y-1.5 min-w-[120px]">
                                                    <Input
                                                        type="text"
                                                        inputMode="decimal"
                                                        aria-label="Quantity"
                                                        value={editDraft.qty}
                                                        onChange={e => setEditDraft(prev => ({ ...prev, qty: e.target.value }))}
                                                        className="h-9 text-right text-xs"
                                                        disabled={isBusy}
                                                    />
                                                    {hasMultipleUnits ? (
                                                        <Select
                                                            value={editDraft.unit}
                                                            onValueChange={val => setEditDraft(prev => ({ ...prev, unit: val }))}
                                                            disabled={isBusy}
                                                        >
                                                            <SelectTrigger className="h-9 text-xs w-full">
                                                                <SelectValue placeholder="Unit" />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                {availableUnits.map(unitOpt => (
                                                                    <SelectItem key={unitOpt} value={unitOpt}>
                                                                        {unitOpt}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                    ) : (
                                                        editDraft.unit && (
                                                            <div className="text-[11px] text-muted-foreground text-right">{editDraft.unit}</div>
                                                        )
                                                    )}
                                                </TableCell>
                                                <TableCell className="align-top min-w-[100px]">
                                                    <Input
                                                        type="text"
                                                        inputMode="decimal"
                                                        aria-label="Rate"
                                                        value={editDraft.rate}
                                                        onChange={e => setEditDraft(prev => ({ ...prev, rate: e.target.value }))}
                                                        className="h-9 text-right text-xs"
                                                        disabled={isBusy}
                                                    />
                                                </TableCell>
                                                <TableCell className="text-right font-semibold whitespace-nowrap align-top pt-3">
                                                    {formatINR(previewTotal)}
                                                </TableCell>
                                                <TableCell className="align-top pt-2">
                                                    <div className="flex items-center justify-center gap-1">
                                                        <Button
                                                            type="button"
                                                            size="icon"
                                                            className="h-8 w-8"
                                                            aria-label="Save changes"
                                                            onClick={() => void handleSaveEdit(item)}
                                                            disabled={isBusy}
                                                        >
                                                            {updateItemMutation.isPending ? (
                                                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                                            ) : (
                                                                <Check className="h-3.5 w-3.5" />
                                                            )}
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8"
                                                            aria-label="Cancel edit"
                                                            onClick={resetEditState}
                                                            disabled={isBusy}
                                                        >
                                                            <X className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    }

                                    return (
                                        <TableRow key={item.id}>
                                            <TableCell>{idx + 1}</TableCell>
                                            <TableCell className="font-mono text-xs whitespace-nowrap">
                                                {item.itemCodeLabel || "—"}
                                            </TableCell>
                                            <TableCell>
                                                <div>{item.itemName?.trim() || (item.itemDescription && item.itemDescription !== "—" ? item.itemDescription : "—")}</div>
                                                {(item.make || item.model) && (
                                                    <div className="text-[11px] text-muted-foreground">
                                                        {[item.make, item.model].filter(Boolean).join(" / ")}
                                                    </div>
                                                )}
                                            </TableCell>
                                            <TableCell className="text-right whitespace-nowrap">
                                                {formatQtyWithUnit(item.qty, item.unit)}
                                            </TableCell>
                                            <TableCell className="text-right whitespace-nowrap">{formatINR(item.rate)}</TableCell>
                                            <TableCell className="text-right font-semibold whitespace-nowrap">{formatINR(item.totalAmount)}</TableCell>
                                            <TableCell>
                                                <div className="flex items-center justify-center gap-1">
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                                        aria-label="Edit item"
                                                        onClick={() => startEditingItem(item)}
                                                        disabled={isBusy}
                                                    >
                                                        <Pencil className="h-3.5 w-3.5" />
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                                        aria-label="Delete item"
                                                        onClick={() => setDeleteTarget(item)}
                                                        disabled={isBusy}
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                            {detailBatch && (
                                <TableFooter>
                                    <TableRow>
                                        <TableCell colSpan={5} className="text-right font-semibold">
                                            Grand Total
                                        </TableCell>
                                        <TableCell className="text-right font-bold whitespace-nowrap">
                                            {formatINR(detailBatch.grandTotal)}
                                        </TableCell>
                                        <TableCell />
                                    </TableRow>
                                </TableFooter>
                            )}
                        </Table>
                    </div>
                </DialogContent>
            </Dialog>

            <AlertDialog open={deleteTarget !== null} onOpenChange={open => !open && !deleteItemMutation.isPending && setDeleteTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove item from {detailBatch?.plNumber}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Remove{" "}
                            <span className="font-medium text-foreground">
                                {deleteTarget?.itemCodeLabel || deleteTarget?.itemName || "this item"}
                            </span>{" "}
                            from {detailBatch?.plNumber}? Stock balance will be updated.
                            {detailBatch?.items.length === 1 && " Since this is the last item, the empty batch will also be removed."}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleteItemMutation.isPending}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            disabled={deleteItemMutation.isPending}
                            onClick={e => {
                                e.preventDefault();
                                void handleConfirmDelete();
                            }}
                        >
                            {deleteItemMutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            Remove
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};

export default TodayMovementsPage;
