import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { ColDef, GridOptions, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CalendarClock, FileX2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { paths } from "@/app/routes/paths";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { useDeleteHoItem, useHoItems } from "@/hooks/api/useHoItems";
import { ItemEntryModal } from "./components/ItemEntryModal";
import { HO_WAREHOUSE_LABELS, formatQtyWithUnit } from "./helpers/itemEntry.schema";
import type { HoItemListWarehouseFilter, HoItemRow } from "./helpers/itemEntry.types";

const PERMISSION_MODULE = "shared.item-entry";

type WarehouseFilterTab = "all" | HoItemListWarehouseFilter;

const ItemEntryPage = () => {
    const navigate = useNavigate();
    const { canCreate, canUpdate, canDelete } = useAuth();
    const deleteMutation = useDeleteHoItem();

    const {
        activeTab: warehouseTab,
        setActiveTab: setWarehouseTab,
        search,
        setSearch,
        debouncedSearch,
        pagination,
        setPagination,
        sortModel,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState<WarehouseFilterTab>({
        storageKey: "shared-ho-warehouse",
        defaultTab: "all",
        defaultPageSize: 50,
    });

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

    const [deleteState, setDeleteState] = useState<{ open: boolean; item: HoItemRow | null }>({
        open: false,
        item: null,
    });

    const rowActions = useMemo<ActionItem<HoItemRow>[]>(
        () => [
            {
                label: "Edit",
                icon: <Pencil className="h-4 w-4" />,
                visible: row => row.source !== "inventory" && canUpdate(PERMISSION_MODULE),
                onClick: row => setModalState({ open: true, item: row }),
            },
            {
                label: "Out",
                icon: <ArrowUpRight className="h-4 w-4" />,
                visible: row => row.source !== "inventory" && canCreate(PERMISSION_MODULE),
                onClick: row => navigate(`${paths.shared.itemEntryOut}?hoItemId=${row.id}`),
            },
            {
                label: "Delete",
                icon: <Trash2 className="h-4 w-4 text-red-500" />,
                className: "text-red-600",
                visible: row => row.source !== "inventory" && canDelete(PERMISSION_MODULE),
                onClick: row => setDeleteState({ open: true, item: row }),
            },
        ],
        [canCreate, canUpdate, canDelete, navigate],
    );

    const columnDefs = useMemo<ColDef<HoItemRow>[]>(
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
                valueGetter: params => params.data?.itemCodeLabel ?? "",
                cellRenderer: (params: CustomCellRendererProps<HoItemRow>) => (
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
                minWidth: 160,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                cellClass: "flex items-center",
                cellRenderer: (params: CustomCellRendererProps<HoItemRow>) => (
                    <div className="py-1.5 leading-snug break-words whitespace-normal">
                        <div>{params.data?.itemDescription ?? "—"}</div>
                        {params.data?.source === "inventory" && params.data?.warehouseName && (
                            <div className="text-[11px] text-muted-foreground mt-0.5">{params.data.warehouseName}</div>
                        )}
                    </div>
                ),
            },
            {
                field: "projectName",
                colId: "projectName",
                headerName: "Project Name",
                flex: 1.2,
                minWidth: 165,
                sortable: true,
                filter: true,
                wrapText: true,
                autoHeight: true,
                hide: warehouseTab !== "ho_sub",
                cellClass: "flex items-center",
                valueGetter: params => {
                    const row = params.data;
                    if (!row) return "";
                    if (row.source === "inventory") {
                        return row.projectName?.trim() || row.projectCode?.trim() || row.warehouseName?.trim() || "";
                    }
                    return row.projectName?.trim() || row.projectCode?.trim() || "";
                },
                cellRenderer: (params: CustomCellRendererProps<HoItemRow>) => {
                    const row = params.data;
                    const primary =
                        row?.source === "inventory"
                            ? row.projectName?.trim() || row.projectCode?.trim() || row.warehouseName?.trim()
                            : row?.projectName?.trim() || row?.projectCode?.trim();
                    const secondary =
                        row?.projectName?.trim() && row?.projectCode?.trim() && row.projectCode.trim() !== row.projectName.trim()
                            ? row.projectCode.trim()
                            : null;
                    if (!primary) return <span className="text-muted-foreground">-</span>;
                    return (
                        <div className="py-1.5 leading-snug break-words whitespace-normal">
                            <div>{primary}</div>
                            {secondary && <div className="text-[11px] font-mono text-muted-foreground mt-0.5">{secondary}</div>}
                        </div>
                    );
                },
            },
            {
                field: "createdAt",
                colId: "createdAt",
                headerName: "Date Added",
                width: 120,
                minWidth: 115,
                sortable: true,
                filter: false,
                cellClass: "flex items-center whitespace-nowrap",
                valueFormatter: (params: ValueFormatterParams<HoItemRow, string>) => formatDate(params.value),
            },
            {
                field: "qty",
                colId: "qty",
                headerName: "Quantity",
                width: 115,
                minWidth: 105,
                sortable: true,
                filter: false,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end font-medium whitespace-nowrap",
                valueFormatter: (params: ValueFormatterParams<HoItemRow, number>) =>
                    formatQtyWithUnit(params.value, params.data?.uom),
            },
            {
                field: "price",
                colId: "price",
                headerName: "Price",
                width: 120,
                minWidth: 105,
                sortable: true,
                filter: false,
                headerClass: "ag-right-aligned-header",
                cellClass: "flex items-center justify-end whitespace-nowrap",
                valueFormatter: (params: ValueFormatterParams<HoItemRow, number>) =>
                    formatINR(Number(params.value ?? 0)),
            },
            {
                headerName: "Actions",
                filter: false,
                sortable: false,
                resizable: false,
                pinned: "right",
                width: 72,
                minWidth: 68,
                maxWidth: 80,
                cellClass: "flex items-center justify-center",
                cellRenderer: createActionColumnRenderer(rowActions),
            },
        ],
        [rowActions, warehouseTab],
    );

    const gridOptions = useMemo<Partial<GridOptions<HoItemRow>>>(
        () => ({
            rowHeight: 44,
            getRowId: params => `${params.data.source ?? "ho_item"}-${params.data.id}`,
            defaultColDef: {
                editable: false,
                filter: true,
                sortable: true,
                resizable: true,
            },
            onSortChanged: handleSortChanged,
            overlayNoRowsTemplate: '<span style="padding: 10px; text-align: center;">No items found</span>',
        }),
        [handleSortChanged],
    );

    const isInitialLoading = isLoading && !apiResponse;

    return (
        <>
            <Card className="min-w-0 overflow-hidden">
                <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                    <div className="space-y-1.5 min-w-0">
                        <CardTitle className="flex flex-wrap items-center gap-2">
                            HO Warehouse
                            <Badge variant="secondary">
                                {totalRows} {totalRows === 1 ? "item" : "items"}
                            </Badge>
                        </CardTitle>
                        <CardDescription>
                            Manage stock items across {HO_WAREHOUSE_LABELS.HO}, {HO_WAREHOUSE_LABELS.Project}, and Project Location
                        </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" asChild>
                            <Link to={paths.shared.itemEntryToday}>
                                <CalendarClock className="mr-1.5 h-4 w-4" />
                                Packaging List
                            </Link>
                        </Button>
                        {canCreate(PERMISSION_MODULE) && (
                            <>
                                <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" asChild>
                                    <Link to={paths.shared.itemEntryIn}>
                                        <ArrowDownLeft className="mr-1.5 h-4 w-4" />
                                        IN
                                    </Link>
                                </Button>
                                <Button variant="outline" size="sm" className="sm:h-9 sm:px-4" asChild>
                                    <Link to={paths.shared.itemEntryOut}>
                                        <ArrowUpRight className="mr-1.5 h-4 w-4" />
                                        OUT
                                    </Link>
                                </Button>
                                <Button size="sm" className="sm:h-9 sm:px-4" onClick={() => setModalState({ open: true, item: null })}>
                                    <Plus className="mr-1.5 h-4 w-4" />
                                    Add Item
                                </Button>
                            </>
                        )}
                    </div>
                </CardHeader>

                <CardContent className="px-0 min-w-0">
                    {error && (
                        <div className="px-4 sm:px-6 pb-3">
                            <Alert variant="destructive">
                                <AlertCircle className="h-4 w-4" />
                                <AlertDescription className="flex items-center justify-between gap-4">
                                    <span>Unable to load items: {error.message}</span>
                                    <Button variant="outline" size="sm" onClick={() => void refetch()}>
                                        Retry
                                    </Button>
                                </AlertDescription>
                            </Alert>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 pb-4">
                        <Tabs
                            value={warehouseTab}
                            onValueChange={val => setWarehouseTab(val as WarehouseFilterTab)}
                            className="w-full sm:w-auto"
                        >
                            <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
                                <TabsTrigger value="all" className="text-xs sm:text-sm">
                                    All
                                </TabsTrigger>
                                <TabsTrigger value="ho_main" className="text-xs sm:text-sm">
                                    {HO_WAREHOUSE_LABELS.HO}
                                </TabsTrigger>
                                <TabsTrigger value="ho_sub" className="text-xs sm:text-sm">
                                    {HO_WAREHOUSE_LABELS.Project}
                                </TabsTrigger>
                                <TabsTrigger value="project_location" className="text-xs sm:text-sm">
                                    Project Location
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>

                        <div className="relative w-full sm:flex-1 sm:min-w-[240px] sm:max-w-sm">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Search code, description, project..."
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                className="pl-8"
                            />
                        </div>
                    </div>

                    {isInitialLoading ? (
                        <div className="px-4 sm:px-6 pb-6">
                            <Skeleton className="h-[440px] w-full" />
                        </div>
                    ) : rows.length === 0 ? (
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
                            gridOptions={gridOptions}
                        />
                    )}
                </CardContent>
            </Card>

            <ItemEntryModal
                open={modalState.open}
                onOpenChange={open => setModalState(prev => ({ ...prev, open }))}
                item={modalState.item}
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
