import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { Search, Plus, SlidersHorizontal } from "lucide-react";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import DataTable from "@/components/ui/data-table";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import type { ColDef } from "ag-grid-community";
import { useAuth } from "@/contexts/AuthContext";
import { useDeleteInventoryItem, useInventoryItems, useItemCatalog, useUpdateInventoryItem, type ItemMasterTeam } from "@/hooks/api/useInventoryItems";
import { useTeams } from "@/hooks/api/useTeams";
import type { CatalogCategory, InventoryItem } from "@/types/inventory-item.types";
import { formatKeySpecification, itemMasterColumnsForViewport, keySpecificationAttributes } from "./helpers/inventoryItem.display";
import { getItemMainCategory } from "./helpers/inventoryItem.config";
import { toast } from "sonner";
import { paths } from "@/app/routes/paths";

function KeySpecificationChips({ item, catalog, compact = false }: { item: InventoryItem; catalog?: CatalogCategory[]; compact?: boolean }) {
    const attributes = keySpecificationAttributes(item.category, item.itemName, item.specifications || {}, item.itemType, catalog);
    const tooltip = attributes.map(attribute => `${attribute.label}: ${attribute.value}`).join("\n");
    if (!attributes.length) return <span>—</span>;
    const displayed = compact ? attributes : attributes.slice(0, 6);
    const hiddenCount = attributes.length - displayed.length;
    return <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 py-1.5 text-xs leading-4" title={tooltip}>
        {displayed.map(attribute => <span key={attribute.key} className="inline-flex max-w-full flex-wrap items-baseline gap-x-1 rounded-md border bg-muted/40 px-2 py-0.5">
            <span className="shrink-0 whitespace-nowrap text-muted-foreground">{attribute.label}</span>
            <span className="min-w-0 whitespace-normal break-words [overflow-wrap:anywhere] text-foreground">{attribute.value}</span>
        </span>)}
        {hiddenCount > 0 && <span className="inline-flex shrink-0 whitespace-nowrap rounded-md border bg-muted px-2 py-0.5 text-muted-foreground">+{hiddenCount} more</span>}
    </div>;
}

export default function InventoryItemListPage({ team }: { team: ItemMasterTeam }) {
    const isSettings = team === "master";
    const permissionModule = isSettings ? "master.item-master" : `${team}.item-master`;
    const navigate = useNavigate();
    const { canCreate, canUpdate, canDelete, isAdmin, isSuperUser } = useAuth();
    const [gridWidth, setGridWidth] = useState(0);
    const layoutContainerRef = useRef<HTMLDivElement>(null);
    const visibility = itemMasterColumnsForViewport(gridWidth);
    const [searchInput, setSearchInput] = useState("");
    const [search, setSearch] = useState("");
    const [teamFilter, setTeamFilter] = useState<string>("");
    const [categoryFilter, setCategoryFilter] = useState<string>("");
    const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: 25 });
    const [selectedRows, setSelectedRows] = useState<InventoryItem[]>([]);
    useEffect(() => {
        const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
        return () => window.clearTimeout(timer);
    }, [searchInput]);
    const queryFilters = useMemo(() => ({
        search,
        teamId: teamFilter ? Number(teamFilter) : undefined,
        category: categoryFilter || undefined,
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
    }), [search, teamFilter, categoryFilter, pagination]);
    const { data, isLoading, isFetching, error, refetch } = useInventoryItems(team, queryFilters);
    const catalogQuery = useItemCatalog(team);
    const catalog = catalogQuery.data?.categories ?? [];
    const teamsQuery = useTeams();
    const acDcTeams = useMemo(
        () => (teamsQuery.data || []).filter(t => t.name === "AC" || t.name === "DC" || t.name === "Common"),
        [teamsQuery.data],
    );
    const deleteItem = useDeleteInventoryItem();
    const updateItem = useUpdateInventoryItem();

    useEffect(() => {
        const container = layoutContainerRef.current;
        if (!container || isLoading) return;
        const observer = new ResizeObserver(entries => {
            const width = Math.floor(entries[0]?.contentRect.width || 0);
            setGridWidth(current => current === width ? current : width);
        });
        observer.observe(container);
        return () => observer.disconnect();
    }, [isLoading]);

    const canManageSettings = isSettings && (canCreate(permissionModule) || canUpdate(permissionModule) || canDelete(permissionModule));
    const hasRowActions = !isSettings || canUpdate(permissionModule) || canDelete(permissionModule);

    const actions = useMemo<ActionItem<InventoryItem>[]>(() => isSettings ? [
        { label: "Edit", visible: () => canUpdate(permissionModule), onClick: row => navigate(paths.master.itemMasterEdit(row.id)) },
        { label: "Delete", className: "text-red-600", visible: () => canDelete(permissionModule), onClick: async row => {
            if (window.confirm(`Delete item "${row.itemName}"?`)) await deleteItem.mutateAsync(row.id);
        } },
    ] : [
        { label: "View", onClick: row => navigate(team === "accounts" ? paths.accounts.itemMasterView(row.id) : paths.operations.itemMasterView(row.id)) },
    ], [isSettings, canUpdate, permissionModule, canDelete, deleteItem, navigate, team]);

    const columns = useMemo<ColDef<InventoryItem>[]>(() => [
        { field: "itemCode", headerName: "Item Code", width: 140, minWidth: 120, maxWidth: 170, tooltipField: "itemCode", wrapText: true, autoHeight: true, cellRenderer: (p: { value?: string; data?: InventoryItem }) => <div className={`w-full whitespace-normal [overflow-wrap:anywhere] py-1.5 text-[12.5px] font-semibold leading-4 tracking-tight ${p.data?.isActive === false ? "text-muted-foreground" : "text-slate-950 dark:text-slate-50"}`}>{p.value}</div> },
        { field: "itemName", headerName: "Item Name", flex: 0.9, minWidth: 125, maxWidth: 195, tooltipField: "itemName", wrapText: true, autoHeight: true, cellRenderer: (p: { value?: string }) => <div className="w-full whitespace-normal break-words py-1.5 font-medium leading-4">{p.value}</div> },
        { headerName: "Team", field: "teamName", width: 64, minWidth: 56, maxWidth: 76, valueGetter: (p: { data?: InventoryItem }) => p.data?.teamName || "—", tooltipValueGetter: (p: { value?: string | null }) => p.value ?? "", wrapText: true, autoHeight: true, cellStyle: { display: "flex", alignItems: "center", paddingLeft: "6px", paddingRight: "6px" } as ColDef<InventoryItem>["cellStyle"], cellRenderer: (p: { value?: string }) => <div className="w-full whitespace-normal break-words py-1.5 font-medium leading-4">{p.value}</div> },
        ...(visibility.category ? [{ headerName: "Category", field: "category", flex: 0.75, minWidth: 110, maxWidth: 160, valueGetter: (p: { data?: InventoryItem }) => p.data ? p.data.category || "Legacy" : "", tooltipValueGetter: (p: { value?: string | null }) => p.value ?? "", wrapText: true, autoHeight: true, cellRenderer: (p: { value?: string }) => <div className="w-full whitespace-normal break-words py-1.5 leading-4">{p.value}</div> } as ColDef<InventoryItem>] : []),
        { headerName: "Key Specification", flex: 4.8, minWidth: 340, valueGetter: (p: { data?: InventoryItem }) => formatKeySpecification(p.data?.category, p.data?.itemName || "", p.data?.specifications || {}, p.data?.itemType, catalog), tooltipValueGetter: (p: { value?: string | null }) => p.value ?? "", wrapText: true, autoHeight: true, cellRenderer: (p: { data?: InventoryItem }) => p.data ? <KeySpecificationChips item={p.data} catalog={catalog} /> : <span>—</span> },
        ...(visibility.unit ? [{ field: "unit", headerName: "Unit", width: 56, minWidth: 50, maxWidth: 64, tooltipField: "unit", wrapText: true, autoHeight: true, cellStyle: { display: "flex", alignItems: "center", paddingLeft: "6px", paddingRight: "6px" } as ColDef<InventoryItem>["cellStyle"], cellRenderer: (p: { value?: string }) => <div className="w-full whitespace-normal break-words py-1.5 leading-4">{p.value}</div> } as ColDef<InventoryItem>] : []),
        { field: "hsnCode", headerName: "HSN Code", width: 74, minWidth: 66, maxWidth: 82, valueGetter: (p: { data?: InventoryItem }) => p.data?.hsnCode || "—", tooltipValueGetter: (p: { value?: string | null }) => p.value ?? "", wrapText: true, autoHeight: true, cellStyle: { display: "flex", alignItems: "center", paddingLeft: "6px", paddingRight: "6px" } as ColDef<InventoryItem>["cellStyle"], cellRenderer: (p: { value?: string }) => <div className="w-full whitespace-normal break-words py-1.5 leading-4">{p.value}</div> },
        ...(visibility.createdBy ? [{ headerName: "Created By", field: "createdByName", width: 120, minWidth: 105, maxWidth: 145, valueGetter: (p: { data?: InventoryItem }) => p.data?.createdByName || "—", tooltipValueGetter: (p: { value?: string | null }) => p.value ?? "", wrapText: true, autoHeight: true, cellRenderer: (p: { value?: string }) => <div className="w-full whitespace-normal break-words py-1.5 leading-4">{p.value}</div> } as ColDef<InventoryItem>] : []),
        ...(hasRowActions ? [{ headerName: "Actions", filter: false, sortable: false, width: 68, minWidth: 68, maxWidth: 72, headerComponent: () => <div className="w-full text-center">Actions</div>, cellRenderer: createActionColumnRenderer(actions), cellStyle: { display: "flex", alignItems: "center", justifyContent: "center" } as ColDef<InventoryItem>["cellStyle"] } as ColDef<InventoryItem>] : []),
    ], [visibility.category, visibility.unit, visibility.createdBy, hasRowActions, actions, catalog]);

    const setSearchValue = (value: string) => {
        setSearchInput(value);
        setPagination(current => ({ ...current, pageIndex: 0 }));
        setSelectedRows([]);
    };
    const updatePagination = (next: { pageIndex: number; pageSize: number }) => setPagination(next);
    const setBulkStatus = async (isActive: boolean) => {
        try {
            await Promise.all(selectedRows.map(row => updateItem.mutateAsync({ id: row.id, data: { isActive } })));
            setSelectedRows([]);
            toast.success(isActive ? "Selected items activated" : "Selected items deactivated");
        } catch (mutationError) { toast.error(mutationError instanceof Error ? mutationError.message : "Unable to update selected items"); }
    };
    const deleteSelected = async () => {
        if (!window.confirm(`Delete ${selectedRows.length} selected items?`)) return;
        try {
            await Promise.all(selectedRows.map(row => deleteItem.mutateAsync(row.id)));
            setSelectedRows([]);
        } catch (mutationError) { toast.error(mutationError instanceof Error ? mutationError.message : "Unable to delete selected items"); }
    };

    if (isLoading) return <Card><CardHeader><Skeleton className="h-8 w-48" /><Skeleton className="mt-2 h-4 w-80" /></CardHeader><CardContent><Skeleton className="h-96 w-full" /></CardContent></Card>;
    if (error && !data) return <Card><CardHeader><CardTitle>Item Master</CardTitle></CardHeader><CardContent><Alert variant="destructive"><AlertDescription>Unable to load items: {error.message} <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button></AlertDescription></Alert></CardContent></Card>;

    return <Card>
        <CardHeader>
            <CardTitle>{isSettings ? "Item Master" : `${team === "accounts" ? "Accounts" : "Operations"} Item Master`}</CardTitle>
            <CardDescription>{canManageSettings ? "Manage shared AC and DC items." : "View items shared across AC and DC. Items are added and edited in Settings by authorized users."}</CardDescription>
            {isSettings && (
                <CardAction>
                    <div className="flex flex-wrap items-center gap-2">
                        {(isSuperUser || isAdmin) && canUpdate(permissionModule) && (
                            <Button variant="outline" onClick={() => navigate(paths.master.itemMasterCatalog)} className="h-10">
                                <SlidersHorizontal className="mr-2 h-4 w-4" />Manage Catalog
                            </Button>
                        )}
                        {canCreate(permissionModule) && (
                            <Button onClick={() => navigate(paths.master.itemMasterNew)} className="h-10">
                                <Plus className="mr-2 h-4 w-4" />Add New Item
                            </Button>
                        )}
                    </div>
                </CardAction>
            )}
        </CardHeader>
        <CardContent>
            {error && <Alert variant="destructive" className="mb-3"><AlertDescription>Unable to refresh items: {error.message}</AlertDescription></Alert>}
            <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="h-10 w-full pl-9" placeholder="Search code, name, category, HSN..." value={searchInput} onChange={event => setSearchValue(event.target.value)} /></div>
                <select
                    aria-label="Filter by team"
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm sm:w-36"
                    value={teamFilter}
                    onChange={event => {
                        setTeamFilter(event.target.value);
                        setPagination(current => ({ ...current, pageIndex: 0 }));
                        setSelectedRows([]);
                    }}
                >
                    <option value="">All Teams</option>
                    {acDcTeams.map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
                </select>
                <select
                    aria-label="Filter by category"
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm sm:w-56"
                    value={categoryFilter}
                    onChange={event => {
                        setCategoryFilter(event.target.value);
                        setPagination(current => ({ ...current, pageIndex: 0 }));
                        setSelectedRows([]);
                    }}
                >
                    <option value="">All Categories</option>
                    {catalog.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
            </div>
            {isSettings && selectedRows.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2 text-sm">
                <span>{selectedRows.length} selected</span>
                {canUpdate(permissionModule) && <><Button variant="outline" size="sm" className="min-h-11" onClick={() => void setBulkStatus(true)}>Activate</Button><Button variant="outline" size="sm" className="min-h-11" onClick={() => void setBulkStatus(false)}>Deactivate</Button></>}
                {canDelete(permissionModule) && <Button variant="outline" size="sm" className="min-h-11 text-red-600" onClick={() => void deleteSelected()}>Delete</Button>}
            </div>}
            <div ref={layoutContainerRef} className="w-full min-w-0">
                {visibility.mobile ? <div className="space-y-3">
                    {(data?.data || []).map(item => <article key={item.id} className={`space-y-3 rounded-md border p-3 ${item.isActive ? "" : "text-muted-foreground"}`}>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                            <div><span className="text-muted-foreground">Item Code</span><div className={`break-words [overflow-wrap:anywhere] text-[15px] font-semibold tracking-tight ${item.isActive ? "text-slate-950 dark:text-slate-50" : "text-muted-foreground"}`}>{item.itemCode}</div></div>
                            <div><span className="text-muted-foreground">Item Name</span><div className="break-words font-medium">{item.itemName}</div></div>
                            <div><span className="text-muted-foreground">Category</span><div className="break-words">{getItemMainCategory(item.itemName, item.category, catalog)}</div></div>
                            <div><span className="text-muted-foreground">Team</span><div className="break-words">{item.teamName || "—"}</div></div>
                            <div className="col-span-2"><span className="text-muted-foreground">Key Specification</span><KeySpecificationChips item={item} catalog={catalog} compact /></div>
                            <div><span className="text-muted-foreground">HSN Code</span><div className="break-words">{item.hsnCode || "—"}</div></div>
                            <div><span className="text-muted-foreground">Created By</span><div className="break-words">{item.createdByName || "—"}</div></div>
                        </div>
                        {isSettings && (canUpdate(permissionModule) || canDelete(permissionModule)) && <input type="checkbox" className="h-5 w-5" aria-label={`Select ${item.itemName}`} checked={selectedRows.some(row => row.id === item.id)} onChange={event => setSelectedRows(current => event.target.checked ? [...current.filter(row => row.id !== item.id), item] : current.filter(row => row.id !== item.id))} />}
                        <div className="flex justify-end">{actions.filter(action => action.visible?.(item) ?? true).map(action => <Button key={action.label} className={`${action.className || ""} min-h-11 min-w-11`} size="sm" variant="ghost" onClick={() => void action.onClick(item)}>{action.label}</Button>)}</div>
                    </article>)}
                </div> : <div className="w-full min-w-0 overflow-hidden">
                    <div style={{ "--ag-cell-horizontal-padding": "12px" } as CSSProperties}>
                        <DataTable data={data?.data || []} columnDefs={columns} gridOptions={{ rowHeight: 52, headerHeight: 44, selectionColumnDef: { width: 48, minWidth: 48, maxWidth: 48, pinned: "left", cellStyle: { display: "flex", alignItems: "center", justifyContent: "center" } }, defaultColDef: { filter: false, sortable: true, resizable: true, wrapHeaderText: true, autoHeaderHeight: true, cellStyle: { display: "flex", alignItems: "center" } }, getRowStyle: params => params.data?.isActive ? undefined : ({ color: "var(--muted-foreground)" }), tooltipShowDelay: 350 }} loading={isFetching} manualPagination rowCount={data?.meta.total || 0} paginationState={pagination} onPaginationChange={updatePagination} onPageSizeChange={pageSize => setPagination({ pageIndex: 0, pageSize })} enableRowSelection={isSettings && (canUpdate(permissionModule) || canDelete(permissionModule))} selectionType="multiple" onSelectionChanged={isSettings ? setSelectedRows : undefined} />
                    </div>
                </div>}
            </div>
            {visibility.mobile && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{data?.meta.total ? `${pagination.pageIndex * pagination.pageSize + 1}–${Math.min((pagination.pageIndex + 1) * pagination.pageSize, data.meta.total)} of ${data.meta.total}` : "0 items"}</span>
                <div className="flex items-center gap-2"><select aria-label="Items per page" className="h-9 rounded-md border bg-background px-2" value={pagination.pageSize} onChange={event => setPagination({ pageIndex: 0, pageSize: Number(event.target.value) })}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option><option value={100}>100</option></select><Button size="sm" variant="outline" disabled={pagination.pageIndex === 0} onClick={() => setPagination(current => ({ ...current, pageIndex: current.pageIndex - 1 }))}>Previous</Button><Button size="sm" variant="outline" disabled={pagination.pageIndex + 1 >= (data?.meta.totalPages || 0)} onClick={() => setPagination(current => ({ ...current, pageIndex: current.pageIndex + 1 }))}>Next</Button></div>
            </div>}
        </CardContent>
    </Card>;
}
