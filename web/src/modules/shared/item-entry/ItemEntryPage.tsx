import { useCallback, useMemo, useState } from "react";
import type { ColDef, SortChangedEvent, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { AlertCircle, ArrowDownLeft, ArrowUpRight, FileX2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import DataTable from "@/components/ui/data-table";
import { ConfirmDeleteModal } from "@/components/ui/ConfirmDeleteModal";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import { useAuth } from "@/contexts/AuthContext";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatINR } from "@/hooks/useINRFormatter";
import { useDeleteHoItem, useHoItems } from "@/hooks/api/useHoItems";
import { ItemEntryModal } from "./components/ItemEntryModal";
import { HoInModal } from "./components/HoInModal";
import { HoOutModal } from "./components/HoOutModal";
import { HO_WAREHOUSE_LABELS, getHoWarehouseLabel } from "./helpers/itemEntry.schema";
import type { HoItemRow, HoWarehouse } from "./helpers/itemEntry.types";

const PERMISSION_MODULE = "shared.item-entry";

type WarehouseFilterTab = "all" | HoWarehouse;

const ItemEntryPage = () => {
    const { canCreate, canUpdate, canDelete } = useAuth();
    const deleteMutation = useDeleteHoItem();

    const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 50 });
    const [warehouseTab, setWarehouseTab] = useState<WarehouseFilterTab>("all");
    const [sortModel, setSortModel] = useState<{ colId: string; sort: "asc" | "desc" }[]>([]);
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);

    const handleWarehouseTabChange = useCallback((val: string) => {
        setWarehouseTab(val as WarehouseFilterTab);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, []);

    const handleSearchChange = useCallback((nextValue: string) => {
        setSearch(nextValue);
        setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
    }, []);

    const handleSortChanged = useCallback((event: SortChangedEvent<HoItemRow>) => {
        const next = event.api
            .getColumnState()
            .filter(col => Boolean(col.sort))
            .map(col => ({ colId: col.colId, sort: col.sort as "asc" | "desc" }));
        setSortModel(next);
        setPagination(prev => ({ ...prev, pageIndex: 0 }));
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
    } = useHoItems(
        {
            page: pagination.pageIndex + 1,
            limit: pagination.pageSize,
            search: debouncedSearch || undefined,
            warehouse: warehouseTab === "all" ? undefined : warehouseTab,
        },
        {
            sortBy: sortModel[0]?.colId,
            sortOrder: sortModel[0]?.sort,
        },
    );

    const rows = apiResponse?.data ?? [];
    const totalRows = apiResponse?.meta?.total ?? 0;

    const [modalState, setModalState] = useState<{ open: boolean; item: HoItemRow | null }>({
        open: false,
        item: null,
    });
    const [inModalOpen, setInModalOpen] = useState(false);
    const [outModalState, setOutModalState] = useState<{ open: boolean; hoItemId: number | null }>({
        open: false,
        hoItemId: null,
    });

    const [deleteState, setDeleteState] = useState<{ open: boolean; item: HoItemRow | null }>({
        open: false,
        item: null,
    });

    const rowActions = useMemo<ActionItem<HoItemRow>[]>(
        () => [
            {
                label: "Edit",
                icon: <Pencil className="h-4 w-4" />,
                visible: () => canUpdate(PERMISSION_MODULE),
                onClick: row => setModalState({ open: true, item: row }),
            },
            {
                label: "Out",
                icon: <ArrowUpRight className="h-4 w-4" />,
                visible: () => canCreate(PERMISSION_MODULE),
                onClick: row => setOutModalState({ open: true, hoItemId: row.id }),
            },
            {
                label: "Delete",
                icon: <Trash2 className="h-4 w-4 text-red-500" />,
                className: "text-red-600",
                visible: () => canDelete(PERMISSION_MODULE),
                onClick: row => setDeleteState({ open: true, item: row }),
            },
        ],
        [canCreate, canUpdate, canDelete],
    );

    const columnDefs = useMemo<ColDef<HoItemRow>[]>(
        () => [
            {
                field: "itemCodeLabel",
                colId: "itemCode",
                headerName: "Item Code",
                width: 170,
                minWidth: 140,
                sortable: true,
                filter: true,
                valueGetter: params => params.data?.itemCodeLabel ?? "",
                cellRenderer: (params: CustomCellRendererProps<HoItemRow>) => (
                    <TooltipProvider delayDuration={150}>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <span className="font-mono text-xs font-semibold truncate block">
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
                flex: 1.8,
                minWidth: 220,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellRenderer: (params: CustomCellRendererProps<HoItemRow>) => (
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
                minWidth: 170,
                sortable: true,
                filter: true,
                valueFormatter: params => (params.value ? getHoWarehouseLabel(params.value as HoWarehouse) : ""),
                cellRenderer: (params: CustomCellRendererProps<HoItemRow>) => {
                    const wh = params.data?.warehouse;
                    if (!wh) return <span className="text-muted-foreground">—</span>;
                    return (
                        <Badge variant={wh === "HO" ? "secondary" : "outline"}>
                            {getHoWarehouseLabel(wh)}
                        </Badge>
                    );
                },
            },
            {
                colId: "projectName",
                headerName: "Project (Name / Code)",
                flex: 1.6,
                minWidth: 220,
                sortable: true,
                filter: true,
                valueGetter: params => {
                    const row = params.data;
                    if (!row || row.warehouse !== "Project") return "";
                    return [row.projectName, row.projectCode].filter(Boolean).join(" / ");
                },
                cellRenderer: (params: CustomCellRendererProps<HoItemRow>) => {
                    const row = params.data;
                    if (!row || row.warehouse !== "Project" || (!row.projectName && !row.projectCode)) {
                        return <span className="text-muted-foreground">—</span>;
                    }
                    const fullLabel = [row.projectName, row.projectCode].filter(Boolean).join(" — ");
                    return (
                        <TooltipProvider delayDuration={150}>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <div className="min-w-0 py-1 leading-tight truncate">
                                        <span className="font-medium">{row.projectName ?? "—"}</span>
                                        {row.projectCode && (
                                            <span className="ml-1.5 font-mono text-xs text-muted-foreground">
                                                ({row.projectCode})
                                            </span>
                                        )}
                                    </div>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-sm break-words text-xs">
                                    {fullLabel}
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    );
                },
            },
            {
                field: "qty",
                colId: "qty",
                headerName: "Quantity",
                width: 120,
                minWidth: 105,
                sortable: true,
                filter: false,
                valueFormatter: (params: ValueFormatterParams<HoItemRow, number>) => {
                    const val = params.value;
                    if (val === null || val === undefined) return "—";
                    return Number(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
                },
            },
            {
                field: "price",
                colId: "price",
                headerName: "Price",
                width: 140,
                minWidth: 120,
                sortable: true,
                filter: false,
                valueFormatter: (params: ValueFormatterParams<HoItemRow, number>) =>
                    formatINR(Number(params.value ?? 0)),
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                pinned: "right",
                width: 90,
                minWidth: 85,
                cellRenderer: createActionColumnRenderer(rowActions),
            },
        ],
        [rowActions],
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
                    <CardTitle>HO Warehouse</CardTitle>
                    <CardDescription>
                        Manage {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project} item entries
                    </CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription className="flex items-center justify-between gap-4">
                            <span>Failed to load item entries: {error.message}</span>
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
            <Card>
                <CardHeader className="gap-3 px-4 sm:px-6">
                    <CardTitle className="flex flex-wrap items-center gap-2">
                        HO Warehouse
                        <Badge variant="secondary">
                            {totalRows} {totalRows === 1 ? "item" : "items"}
                        </Badge>
                    </CardTitle>
                    <CardDescription>
                        Add and manage stock items across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
                    </CardDescription>
                    {canCreate(PERMISSION_MODULE) && (
                        <CardAction className="col-span-full justify-self-start sm:col-span-1 sm:justify-self-end">
                            <div className="flex flex-wrap items-center gap-2">
                                <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" onClick={() => setInModalOpen(true)}>
                                    <ArrowDownLeft className="mr-1.5 h-4 w-4" />
                                    IN
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="sm:h-9 sm:px-4"
                                    onClick={() => setOutModalState({ open: true, hoItemId: null })}
                                >
                                    <ArrowUpRight className="mr-1.5 h-4 w-4" />
                                    OUT
                                </Button>
                                <Button size="sm" className="sm:h-9 sm:px-4" onClick={() => setModalState({ open: true, item: null })}>
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    Add Item
                                </Button>
                            </div>
                        </CardAction>
                    )}
                </CardHeader>

                <CardContent className="px-0">
                    {error && (
                        <div className="px-6 pb-3">
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription>
                                    Unable to refresh items: {error.message}
                                </AlertDescription>
                            </Alert>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 pb-4">
                        <Tabs
                            value={warehouseTab}
                            onValueChange={handleWarehouseTabChange}
                            className="w-full sm:w-auto"
                        >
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

                        <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-sm">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Search code, description, project..."
                                value={search}
                                onChange={e => handleSearchChange(e.target.value)}
                                className="pl-8"
                            />
                        </div>
                    </div>

                    {rows.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-64 text-muted-foreground px-6 text-center">
                            <FileX2 className="h-12 w-12 mb-4" />
                            <p className="text-lg font-medium">No item entries found</p>
                            <p className="text-sm mt-1">
                                {debouncedSearch || warehouseTab !== "all"
                                    ? "Try adjusting your search or warehouse filter."
                                    : "Click '+ Add Item' to create the first item entry."}
                            </p>
                        </div>
                    ) : (
                        <DataTable<HoItemRow>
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
                                getRowId: params => String(params.data.id),
                                defaultColDef: {
                                    editable: false,
                                    filter: true,
                                    sortable: true,
                                    resizable: true,
                                },
                                onSortChanged: handleSortChanged,
                                overlayNoRowsTemplate:
                                    '<span style="padding: 10px; text-align: center;">No items found</span>',
                            }}
                        />
                    )}
                </CardContent>
            </Card>

            <ItemEntryModal
                open={modalState.open}
                onOpenChange={open => setModalState(prev => ({ ...prev, open }))}
                item={modalState.item}
            />

            <HoInModal
                open={inModalOpen}
                onOpenChange={setInModalOpen}
            />

            <HoOutModal
                open={outModalState.open}
                onOpenChange={open => setOutModalState(prev => ({ ...prev, open }))}
                initialHoItemId={outModalState.hoItemId}
            />

            <ConfirmDeleteModal
                open={deleteState.open}
                onOpenChange={open => setDeleteState(prev => ({ ...prev, open }))}
                title="Delete Item Entry"
                description="This will permanently remove this item entry and its movement history."
                itemName={
                    deleteState.item
                        ? `${deleteState.item.itemCodeLabel} — ${deleteState.item.itemDescription}`
                        : undefined
                }
                onConfirm={async () => {
                    if (deleteState.item) {
                        await deleteMutation.mutateAsync(deleteState.item.id);
                    }
                }}
            />
        </>
    );
};

export default ItemEntryPage;
