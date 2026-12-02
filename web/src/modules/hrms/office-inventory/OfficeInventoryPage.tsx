import { useCallback, useMemo, useState, type ChangeEvent, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import type { ColDef, GetRowIdParams, GridOptions } from "ag-grid-community";
import { Download, Plus, Search } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardAction,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { currencyCol, dateOnlyCol } from "@/components/data-grid/columns";
import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import {
    useOfficeApplianceCleanings,
    useOfficeAppliances,
    useOfficeApplianceServices,
    useOfficeConsumptions,
    useOfficeEquipment,
    useOfficeEquipmentLogs,
    useOfficeInventoryMutations,
    useOfficeItems,
    useOfficePurchases,
} from "./useOfficeInventory";
import {
    computeItemCategoryCounts,
    filterInventoryItems,
    filterRowsByQuery,
} from "./helpers/officeInventory.mappers";
import { ReportsTab } from "./components/ReportsTab";
import { OfficeInventoryModals, type ModalState } from "./components/OfficeInventoryModals";
import type {
    CategoryFilter,
    OfficeAppliance,
    OfficeApplianceCleaning,
    OfficeApplianceService,
    OfficeEquipment,
    OfficeEquipmentLog,
    OfficeInventoryConsumption,
    OfficeInventoryItem,
    OfficeInventoryPurchase,
} from "./types";
import { downloadCsv, formatQty } from "./utils";

type InventoryTab =
    | "item-master"
    | "purchases"
    | "consumptions"
    | "equipment"
    | "equipment-logs"
    | "appliances"
    | "appliance-services"
    | "appliance-cleanings"
    | "reports";

const TABS_CONFIG: ReadonlyArray<{ key: InventoryTab; label: string }> = [
    { key: "item-master", label: "Item Master" },
    { key: "purchases", label: "Purchases" },
    { key: "consumptions", label: "Consumption" },
    { key: "equipment", label: "Equipment" },
    { key: "equipment-logs", label: "Equipment Log" },
    { key: "appliances", label: "Pantry Appliances" },
    { key: "appliance-services", label: "Service Visits" },
    { key: "appliance-cleanings", label: "Cleaning Log" },
    { key: "reports", label: "Tasks & Reports" },
];

// O(1) Set lookup for persisted tab validation instead of per-render Array.some()
const VALID_TAB_SET = new Set<string>(TABS_CONFIG.map(t => t.key));

const CLOSED_MODAL: ModalState = { type: "closed" };

// Hoisted static styles & AG Grid virtualization config (getRowId = keyExtractor, rowHeight = getItemLayout, rowBuffer = windowSize)
const GRID_STYLE: CSSProperties = { "--ag-cell-horizontal-padding": "8px" } as CSSProperties;

const getEntityRowId = <T extends { id: number }>(params: GetRowIdParams<T>): string =>
    String(params.data.id);

const BASE_GRID_OPTIONS: Partial<GridOptions> = {
    rowHeight: 44,
    headerHeight: 40,
    rowBuffer: 10,
    getRowId: getEntityRowId,
    defaultColDef: {
        filter: false,
        sortable: true,
        resizable: true,
        cellStyle: { display: "flex", alignItems: "center" },
    },
};

const APPLIANCE_GRID_OPTIONS: Partial<GridOptions> = {
    ...BASE_GRID_OPTIONS,
    rowHeight: 52,
};

// Hoisted static cell & header renderers to avoid component remounts inside virtualized cells
function ActionsHeader() {
    return <div className="w-full text-center">Actions</div>;
}

function StockStatusCell(p: { value?: string }) {
    if (!p.value) return "—";
    return (
        <Badge variant={p.value === "LOW STOCK" ? "destructive" : "secondary"}>{p.value}</Badge>
    );
}

function OutlineBadgeCell(p: { value?: string }) {
    return p.value ? <Badge variant="outline">{p.value}</Badge> : "—";
}

function EquipmentNameCell(p: { data?: OfficeEquipment }) {
    if (!p.data) return "—";
    return (
        <div className="truncate">
            <span className="font-medium">{p.data.itemName}</span>{" "}
            <span className="text-xs text-muted-foreground">({p.data.unit})</span>
        </div>
    );
}

function ConditionBadgeCell(p: { value?: string }) {
    if (!p.value) return "—";
    const variant =
        p.value === "Good" ? "secondary" : p.value === "Needs Repair" ? "outline" : "destructive";
    return <Badge variant={variant}>{p.value}</Badge>;
}

function MovementBadgeCell(p: { value?: string }) {
    if (!p.value) return "—";
    return (
        <Badge variant={p.value === "New Purchase" ? "secondary" : "destructive"}>{p.value}</Badge>
    );
}

function ApplianceInfoCell(p: { data?: OfficeAppliance }) {
    if (!p.data) return "—";
    return (
        <div className="leading-tight">
            <div className="font-medium">{p.data.applianceName}</div>
            <div className="text-xs text-muted-foreground">
                {[p.data.brandModel, p.data.location].filter(Boolean).join(" · ") || "—"}
            </div>
        </div>
    );
}

function ApplianceStatusCell(p: { value?: string }) {
    if (!p.value) return "—";
    const variant =
        p.value === "In Service"
            ? "secondary"
            : p.value === "Under Repair"
              ? "outline"
              : "destructive";
    return <Badge variant={variant}>{p.value}</Badge>;
}

function ApplianceServicesCell(p: { data?: OfficeAppliance }) {
    if (!p.data) return "—";
    return (
        <div className="leading-tight">
            <div className="font-medium">
                {p.data.serviceVisitsCount} visit{p.data.serviceVisitsCount === 1 ? "" : "s"}
            </div>
            <div className="text-xs text-muted-foreground">
                {formatINR(p.data.totalMaintenanceExpense)}
            </div>
        </div>
    );
}

function ApplianceCleaningsCell(p: { data?: OfficeAppliance }) {
    if (!p.data) return "—";
    return (
        <div className="leading-tight">
            <div className="font-medium">{p.data.cleaningsCount} done</div>
            <div className="text-xs text-muted-foreground">
                {p.data.lastCleanedDate ? formatDate(p.data.lastCleanedDate) : "Never"}
            </div>
        </div>
    );
}

function NextCleaningDueCell(p: { data?: OfficeAppliance }) {
    if (!p.data?.nextCleaningDue) return "—";
    return (
        <Badge variant={p.data.isCleaningOverdue ? "destructive" : "outline"}>
            {formatDate(p.data.nextCleaningDue)}
            {p.data.isCleaningOverdue ? " (Overdue)" : ""}
        </Badge>
    );
}

function createActionCol<T>(actions: ActionItem<T>[]): ColDef<T> {
    return {
        headerName: "Actions",
        filter: false,
        sortable: false,
        width: 72,
        minWidth: 68,
        maxWidth: 76,
        headerComponent: ActionsHeader,
        cellRenderer: createActionColumnRenderer(actions),
        cellStyle: {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
        } as ColDef<T>["cellStyle"],
    };
}

export default function OfficeInventoryPage() {
    const {
        activeTab: persistedTab,
        setActiveTab: setPersistedTab,
        search,
        setSearch,
        debouncedSearch,
    } = usePersistentTableState({
        storageKey: "hrms-office-inventory",
        defaultTab: "item-master" as InventoryTab,
    });

    const [searchParams, setSearchParams] = useSearchParams();
    const activeTab = (
        VALID_TAB_SET.has(persistedTab) ? persistedTab : "item-master"
    ) as InventoryTab;

    const rawReportSub = searchParams.get("report");
    const reportSubTab: "tasks" | "weekly" | "monthly" =
        rawReportSub === "weekly" || rawReportSub === "monthly" ? rawReportSub : "tasks";

    const setReportSubTab = useCallback(
        (next: "tasks" | "weekly" | "monthly") => {
            setSearchParams(
                prev => {
                    const copy = new URLSearchParams(prev);
                    copy.set("report", next);
                    return copy;
                },
                { replace: true }
            );
        },
        [setSearchParams]
    );

    const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("All");
    const [modal, setModal] = useState<ModalState>(CLOSED_MODAL);

    const handleCloseModal = useCallback(() => setModal(CLOSED_MODAL), []);
    const handleSearchInput = useCallback(
        (e: ChangeEvent<HTMLInputElement>) => setSearch(e.target.value),
        [setSearch]
    );

    // Only fetch queries needed for the active tab or open modal
    const needItems =
        activeTab === "item-master" || modal.type === "purchase" || modal.type === "consumption";
    const needPurchases = activeTab === "purchases" || modal.type === "purchase";
    const needConsumptions = activeTab === "consumptions";
    const needEquipment = activeTab === "equipment" || modal.type === "equipment-log";
    const needEqLogs = activeTab === "equipment-logs";
    const needAppliances =
        activeTab === "appliances" ||
        modal.type === "appliance-service" ||
        modal.type === "appliance-cleaning";
    const needServices = activeTab === "appliance-services";
    const needCleanings = activeTab === "appliance-cleanings";

    const {
        data: items = [],
        isLoading: itemsLoading,
        error: itemsError,
    } = useOfficeItems(needItems);
    const {
        data: purchases = [],
        isLoading: purchasesLoading,
        error: purchasesError,
    } = useOfficePurchases(needPurchases);
    const {
        data: consumptions = [],
        isLoading: consumptionsLoading,
        error: consumptionsError,
    } = useOfficeConsumptions(needConsumptions);
    const {
        data: equipment = [],
        isLoading: equipmentLoading,
        error: equipmentError,
    } = useOfficeEquipment(needEquipment);
    const {
        data: equipmentLogs = [],
        isLoading: eqLogsLoading,
        error: eqLogsError,
    } = useOfficeEquipmentLogs(needEqLogs);
    const {
        data: appliances = [],
        isLoading: appliancesLoading,
        error: appliancesError,
    } = useOfficeAppliances(needAppliances);
    const {
        data: applianceServices = [],
        isLoading: servicesLoading,
        error: servicesError,
    } = useOfficeApplianceServices(needServices);
    const {
        data: applianceCleanings = [],
        isLoading: cleaningsLoading,
        error: cleaningsError,
    } = useOfficeApplianceCleanings(needCleanings);

    const mutations = useOfficeInventoryMutations();

    // Extract referentially stable `.mutate` functions so columnDefs never rebuild during mutations
    const deleteItemMutate = mutations.deleteItem.mutate;
    const deletePurchaseMutate = mutations.deletePurchase.mutate;
    const deleteConsumptionMutate = mutations.deleteConsumption.mutate;
    const deleteEquipmentMutate = mutations.deleteEquipment.mutate;
    const deleteEquipmentLogMutate = mutations.deleteEquipmentLog.mutate;
    const deleteApplianceMutate = mutations.deleteAppliance.mutate;
    const deleteApplianceServiceMutate = mutations.deleteApplianceService.mutate;
    const deleteApplianceCleaningMutate = mutations.deleteApplianceCleaning.mutate;

    const q = debouncedSearch.trim().toLowerCase();

    // Single-pass O(n) badge counts (replaces 4 separate .filter() scans)
    const itemCounts = useMemo(() => computeItemCategoryCounts(items), [items]);

    const categoryFilters = useMemo<ReadonlyArray<{ key: CategoryFilter; label: string }>>(
        () => [
            { key: "All", label: `All (${itemCounts.All})` },
            { key: "Housekeeping", label: `Housekeeping (${itemCounts.Housekeeping})` },
            { key: "Pantry", label: `Pantry (${itemCounts.Pantry})` },
            { key: "Stationery", label: `Stationery (${itemCounts.Stationery})` },
            { key: "LOW", label: `Low Stock (${itemCounts.LOW})` },
        ],
        [itemCounts]
    );

    // Active-tab-gated O(n) filtering over pre-indexed `_search` strings
    const filteredItems = useMemo(
        () =>
            activeTab === "item-master"
                ? filterInventoryItems(items, categoryFilter, q)
                : items,
        [activeTab, items, categoryFilter, q]
    );

    const filteredPurchases = useMemo(
        () => (activeTab === "purchases" ? filterRowsByQuery(purchases, q) : purchases),
        [activeTab, purchases, q]
    );

    const filteredConsumptions = useMemo(
        () => (activeTab === "consumptions" ? filterRowsByQuery(consumptions, q) : consumptions),
        [activeTab, consumptions, q]
    );

    const filteredEquipment = useMemo(
        () => (activeTab === "equipment" ? filterRowsByQuery(equipment, q) : equipment),
        [activeTab, equipment, q]
    );

    const filteredEqLogs = useMemo(
        () =>
            activeTab === "equipment-logs" ? filterRowsByQuery(equipmentLogs, q) : equipmentLogs,
        [activeTab, equipmentLogs, q]
    );

    const filteredAppliances = useMemo(
        () => (activeTab === "appliances" ? filterRowsByQuery(appliances, q) : appliances),
        [activeTab, appliances, q]
    );

    const filteredServices = useMemo(
        () =>
            activeTab === "appliance-services"
                ? filterRowsByQuery(applianceServices, q)
                : applianceServices,
        [activeTab, applianceServices, q]
    );

    const filteredCleanings = useMemo(
        () =>
            activeTab === "appliance-cleanings"
                ? filterRowsByQuery(applianceCleanings, q)
                : applianceCleanings,
        [activeTab, applianceCleanings, q]
    );

    // Stable row action menus
    const itemActions = useMemo<ActionItem<OfficeInventoryItem>[]>(
        () => [
            { label: "Edit Item", onClick: item => setModal({ type: "item", editing: item }) },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: item => {
                    if (window.confirm(`Delete item "${item.itemName}" (${item.itemCode})?`)) {
                        deleteItemMutate(item.id);
                    }
                },
            },
        ],
        [deleteItemMutate]
    );

    const purchaseActions = useMemo<ActionItem<OfficeInventoryPurchase>[]>(
        () => [
            { label: "Edit", onClick: row => setModal({ type: "purchase", editing: row }) },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: row => {
                    if (
                        window.confirm(
                            `Delete purchase entry for ${row.itemCode} (${row.qtyPurchased} ${row.unit})?`
                        )
                    ) {
                        deletePurchaseMutate(row.id);
                    }
                },
            },
        ],
        [deletePurchaseMutate]
    );

    const consumptionActions = useMemo<ActionItem<OfficeInventoryConsumption>[]>(
        () => [
            { label: "Edit", onClick: row => setModal({ type: "consumption", editing: row }) },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: row => {
                    if (
                        window.confirm(
                            `Delete consumption entry for ${row.itemCode} (${row.qtyIssued} ${row.unit})?`
                        )
                    ) {
                        deleteConsumptionMutate(row.id);
                    }
                },
            },
        ],
        [deleteConsumptionMutate]
    );

    const equipmentActions = useMemo<ActionItem<OfficeEquipment>[]>(
        () => [
            { label: "Edit", onClick: row => setModal({ type: "equipment", editing: row }) },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: row => {
                    if (
                        window.confirm(
                            `Delete equipment "${row.itemName}" (${row.equipmentCode})?`
                        )
                    ) {
                        deleteEquipmentMutate(row.id);
                    }
                },
            },
        ],
        [deleteEquipmentMutate]
    );

    const eqLogActions = useMemo<ActionItem<OfficeEquipmentLog>[]>(
        () => [
            { label: "Edit", onClick: row => setModal({ type: "equipment-log", editing: row }) },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: row => {
                    if (window.confirm(`Delete equipment movement for ${row.equipmentCode}?`)) {
                        deleteEquipmentLogMutate(row.id);
                    }
                },
            },
        ],
        [deleteEquipmentLogMutate]
    );

    const applianceActions = useMemo<ActionItem<OfficeAppliance>[]>(
        () => [
            { label: "Edit", onClick: row => setModal({ type: "appliance", editing: row }) },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: row => {
                    if (
                        window.confirm(
                            `Delete appliance "${row.applianceName}" (${row.applianceCode})?`
                        )
                    ) {
                        deleteApplianceMutate(row.id);
                    }
                },
            },
        ],
        [deleteApplianceMutate]
    );

    const serviceActions = useMemo<ActionItem<OfficeApplianceService>[]>(
        () => [
            {
                label: "Edit",
                onClick: row => setModal({ type: "appliance-service", editing: row }),
            },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: row => {
                    if (window.confirm(`Delete service visit for ${row.applianceCode}?`)) {
                        deleteApplianceServiceMutate(row.id);
                    }
                },
            },
        ],
        [deleteApplianceServiceMutate]
    );

    const cleaningActions = useMemo<ActionItem<OfficeApplianceCleaning>[]>(
        () => [
            {
                label: "Edit",
                onClick: row => setModal({ type: "appliance-cleaning", editing: row }),
            },
            {
                label: "Delete",
                className: "text-destructive",
                onClick: row => {
                    if (window.confirm(`Delete cleaning log for ${row.applianceCode}?`)) {
                        deleteApplianceCleaningMutate(row.id);
                    }
                },
            },
        ],
        [deleteApplianceCleaningMutate]
    );

    const itemCols = useMemo<ColDef<OfficeInventoryItem>[]>(
        () => [
            {
                field: "itemCode",
                headerName: "Code",
                width: 95,
                minWidth: 85,
                cellClass: "font-mono text-xs",
            },
            {
                field: "itemName",
                headerName: "Item Name",
                flex: 1.5,
                minWidth: 150,
                cellStyle: { fontWeight: 500 } as ColDef<OfficeInventoryItem>["cellStyle"],
            },
            {
                field: "minStockLevel",
                headerName: "Min Stock",
                width: 90,
                minWidth: 80,
                valueFormatter: p => formatQty(p.value),
            },
            {
                field: "openingStock",
                headerName: "Opening",
                width: 85,
                minWidth: 75,
                valueFormatter: p => formatQty(p.value),
            },
            {
                field: "totalPurchased",
                headerName: "Purchased",
                width: 92,
                minWidth: 82,
                valueFormatter: p => formatQty(p.value),
            },
            {
                field: "totalConsumed",
                headerName: "Consumed",
                width: 92,
                minWidth: 82,
                valueFormatter: p => formatQty(p.value),
            },
            {
                field: "currentStock",
                headerName: "Current Stock",
                width: 105,
                minWidth: 95,
                cellStyle: { fontWeight: 600 } as ColDef<OfficeInventoryItem>["cellStyle"],
                valueGetter: p =>
                    p.data ? `${formatQty(p.data.currentStock)} ${p.data.unit}` : "",
            },
            {
                field: "status",
                headerName: "Status",
                width: 95,
                minWidth: 85,
                cellRenderer: StockStatusCell,
            },
            createActionCol(itemActions),
        ],
        [itemActions]
    );

    const purchaseCols = useMemo<ColDef<OfficeInventoryPurchase>[]>(
        () => [
            dateOnlyCol<OfficeInventoryPurchase>("purchaseDate", {
                headerName: "Date",
                width: 115,
            }),
            { field: "itemCode", headerName: "Code", width: 95, cellClass: "font-mono text-xs" },
            { field: "itemName", headerName: "Item Name", flex: 1.3, minWidth: 150 },
            {
                field: "category",
                headerName: "Category",
                width: 115,
                cellRenderer: OutlineBadgeCell,
            },
            {
                field: "qtyPurchased",
                headerName: "Qty",
                width: 95,
                valueGetter: p =>
                    p.data ? `${formatQty(p.data.qtyPurchased)} ${p.data.unit}` : "",
            },
            currencyCol<OfficeInventoryPurchase>("rate", { headerName: "Rate", width: 105 }),
            currencyCol<OfficeInventoryPurchase>("amount", {
                headerName: "Amount",
                width: 115,
                cellStyle: { fontWeight: 600 } as ColDef<OfficeInventoryPurchase>["cellStyle"],
            }),
            {
                field: "supplier",
                headerName: "Supplier",
                flex: 1,
                minWidth: 120,
                valueFormatter: p => p.value || "—",
            },
            {
                field: "notes",
                headerName: "Notes",
                flex: 1,
                minWidth: 110,
                valueFormatter: p => p.value || "—",
            },
            createActionCol(purchaseActions),
        ],
        [purchaseActions]
    );

    const consumptionCols = useMemo<ColDef<OfficeInventoryConsumption>[]>(
        () => [
            dateOnlyCol<OfficeInventoryConsumption>("consumptionDate", {
                headerName: "Date",
                width: 115,
            }),
            { field: "itemCode", headerName: "Code", width: 95, cellClass: "font-mono text-xs" },
            { field: "itemName", headerName: "Item Name", flex: 1.3, minWidth: 150 },
            {
                field: "category",
                headerName: "Category",
                width: 120,
                cellRenderer: OutlineBadgeCell,
            },
            {
                field: "qtyIssued",
                headerName: "Qty Issued",
                width: 115,
                cellStyle: { fontWeight: 600 } as ColDef<OfficeInventoryConsumption>["cellStyle"],
                valueGetter: p => (p.data ? `${formatQty(p.data.qtyIssued)} ${p.data.unit}` : ""),
            },
            {
                field: "issuedTo",
                headerName: "Issued To / Dept.",
                flex: 1,
                minWidth: 130,
                valueFormatter: p => p.value || "—",
            },
            {
                field: "notes",
                headerName: "Notes",
                flex: 1.2,
                minWidth: 130,
                valueFormatter: p => p.value || "—",
            },
            createActionCol(consumptionActions),
        ],
        [consumptionActions]
    );

    const equipmentCols = useMemo<ColDef<OfficeEquipment>[]>(
        () => [
            {
                field: "equipmentCode",
                headerName: "Code",
                width: 96,
                minWidth: 88,
                cellClass: "font-mono text-xs",
            },
            {
                field: "category",
                headerName: "Category",
                width: 105,
                minWidth: 95,
                cellRenderer: OutlineBadgeCell,
            },
            {
                field: "itemName",
                headerName: "Equipment",
                flex: 1.4,
                minWidth: 140,
                cellRenderer: EquipmentNameCell,
            },
            {
                field: "location",
                headerName: "Location",
                flex: 0.9,
                minWidth: 95,
                valueFormatter: p => p.value || "—",
            },
            {
                field: "openingQty",
                headerName: "Open",
                width: 68,
                minWidth: 62,
                valueFormatter: p => formatQty(p.value),
            },
            {
                field: "qtyAdded",
                headerName: "Added",
                width: 72,
                minWidth: 64,
                valueFormatter: p => `+${formatQty(p.value)}`,
            },
            {
                field: "qtyDiscarded",
                headerName: "Disc.",
                width: 68,
                minWidth: 62,
                valueFormatter: p => `-${formatQty(p.value)}`,
            },
            {
                field: "currentQty",
                headerName: "Curr. Qty",
                width: 82,
                minWidth: 74,
                cellStyle: { fontWeight: 600 } as ColDef<OfficeEquipment>["cellStyle"],
                valueFormatter: p => formatQty(p.value),
            },
            currencyCol<OfficeEquipment>("unitCost", {
                headerName: "Unit Cost",
                width: 95,
                minWidth: 85,
            }),
            {
                field: "condition",
                headerName: "Condition",
                width: 105,
                minWidth: 92,
                cellRenderer: ConditionBadgeCell,
            },
            createActionCol(equipmentActions),
        ],
        [equipmentActions]
    );

    const eqLogCols = useMemo<ColDef<OfficeEquipmentLog>[]>(
        () => [
            dateOnlyCol<OfficeEquipmentLog>("logDate", { headerName: "Date", width: 115 }),
            {
                field: "equipmentCode",
                headerName: "Code",
                width: 105,
                cellClass: "font-mono text-xs",
            },
            { field: "itemName", headerName: "Equipment", flex: 1.3, minWidth: 140 },
            {
                field: "movementType",
                headerName: "Movement Type",
                width: 170,
                cellRenderer: MovementBadgeCell,
            },
            {
                field: "qty",
                headerName: "Qty",
                width: 75,
                cellStyle: { fontWeight: 600 } as ColDef<OfficeEquipmentLog>["cellStyle"],
                valueFormatter: p => formatQty(p.value),
            },
            currencyCol<OfficeEquipmentLog>("cost", { headerName: "Cost", width: 105 }),
            {
                field: "reasonNotes",
                headerName: "Reason / Notes",
                flex: 1.2,
                minWidth: 140,
                valueFormatter: p => p.value || "—",
            },
            {
                field: "approvedBy",
                headerName: "Approved By",
                width: 120,
                valueFormatter: p => p.value || "—",
            },
            createActionCol(eqLogActions),
        ],
        [eqLogActions]
    );

    const applianceCols = useMemo<ColDef<OfficeAppliance>[]>(
        () => [
            {
                field: "applianceCode",
                headerName: "Code",
                width: 92,
                cellClass: "font-mono text-xs",
            },
            {
                field: "applianceName",
                headerName: "Appliance",
                flex: 1.5,
                minWidth: 180,
                cellRenderer: ApplianceInfoCell,
            },
            {
                field: "status",
                headerName: "Status",
                width: 110,
                cellRenderer: ApplianceStatusCell,
            },
            { field: "serviceFrequency", headerName: "Service Freq", width: 105 },
            { field: "cleaningFrequency", headerName: "Clean Freq", width: 105 },
            {
                field: "serviceVisitsCount",
                headerName: "Services / Expense",
                width: 140,
                cellRenderer: ApplianceServicesCell,
            },
            dateOnlyCol<OfficeAppliance>("lastServiceDate", {
                headerName: "Last Service",
                width: 115,
            }),
            {
                field: "cleaningsCount",
                headerName: "Cleanings / Last",
                width: 130,
                cellRenderer: ApplianceCleaningsCell,
            },
            {
                field: "nextCleaningDue",
                headerName: "Next Cleaning Due",
                width: 165,
                cellRenderer: NextCleaningDueCell,
            },
            createActionCol(applianceActions),
        ],
        [applianceActions]
    );

    const serviceCols = useMemo<ColDef<OfficeApplianceService>[]>(
        () => [
            dateOnlyCol<OfficeApplianceService>("serviceDate", {
                headerName: "Date",
                width: 115,
            }),
            {
                field: "applianceCode",
                headerName: "Code",
                width: 95,
                cellClass: "font-mono text-xs",
            },
            { field: "applianceName", headerName: "Appliance", flex: 1.2, minWidth: 150 },
            {
                field: "visitType",
                headerName: "Visit Type",
                width: 135,
                cellRenderer: OutlineBadgeCell,
            },
            {
                field: "vendorTechnician",
                headerName: "Vendor / Technician",
                flex: 1,
                minWidth: 140,
                valueFormatter: p => p.value || "—",
            },
            currencyCol<OfficeApplianceService>("expense", {
                headerName: "Expense",
                width: 115,
                cellStyle: { fontWeight: 600 } as ColDef<OfficeApplianceService>["cellStyle"],
            }),
            dateOnlyCol<OfficeApplianceService>("nextServiceDue", {
                headerName: "Next Service Due",
                width: 130,
            }),
            {
                field: "notes",
                headerName: "Notes",
                flex: 1,
                minWidth: 130,
                valueFormatter: p => p.value || "—",
            },
            createActionCol(serviceActions),
        ],
        [serviceActions]
    );

    const cleaningCols = useMemo<ColDef<OfficeApplianceCleaning>[]>(
        () => [
            dateOnlyCol<OfficeApplianceCleaning>("cleaningDate", {
                headerName: "Date",
                width: 115,
            }),
            {
                field: "applianceCode",
                headerName: "Code",
                width: 95,
                cellClass: "font-mono text-xs",
            },
            { field: "applianceName", headerName: "Appliance", flex: 1.2, minWidth: 150 },
            {
                field: "cleaningType",
                headerName: "Cleaning Type",
                width: 145,
                cellRenderer: OutlineBadgeCell,
            },
            {
                field: "doneBy",
                headerName: "Done By",
                width: 135,
                valueFormatter: p => p.value || "—",
            },
            currencyCol<OfficeApplianceCleaning>("cost", { headerName: "Cost", width: 105 }),
            {
                field: "notes",
                headerName: "Notes",
                flex: 1.2,
                minWidth: 140,
                valueFormatter: p => p.value || "—",
            },
            createActionCol(cleaningActions),
        ],
        [cleaningActions]
    );

    const primaryAction = useMemo(() => {
        const map: Partial<Record<InventoryTab, { label: string; onClick: () => void }>> = {
            "item-master": { label: "Add New Item", onClick: () => setModal({ type: "item" }) },
            purchases: { label: "Log Purchase", onClick: () => setModal({ type: "purchase" }) },
            consumptions: {
                label: "Log Consumption",
                onClick: () => setModal({ type: "consumption" }),
            },
            equipment: { label: "Add Equipment", onClick: () => setModal({ type: "equipment" }) },
            "equipment-logs": {
                label: "Log Movement",
                onClick: () => setModal({ type: "equipment-log" }),
            },
            appliances: { label: "Add Appliance", onClick: () => setModal({ type: "appliance" }) },
            "appliance-services": {
                label: "Log Service Visit",
                onClick: () => setModal({ type: "appliance-service" }),
            },
            "appliance-cleanings": {
                label: "Log Cleaning",
                onClick: () => setModal({ type: "appliance-cleaning" }),
            },
        };
        return map[activeTab] ?? null;
    }, [activeTab]);

    const activeError =
        (activeTab === "item-master" && itemsError) ||
        (activeTab === "purchases" && purchasesError) ||
        (activeTab === "consumptions" && consumptionsError) ||
        (activeTab === "equipment" && equipmentError) ||
        (activeTab === "equipment-logs" && eqLogsError) ||
        (activeTab === "appliances" && appliancesError) ||
        (activeTab === "appliance-services" && servicesError) ||
        (activeTab === "appliance-cleanings" && cleaningsError) ||
        null;

    const handleExportCsv = useCallback(() => {
        if (activeTab === "item-master") {
            downloadCsv(
                "office-inventory-item-master.csv",
                [
                    "Category",
                    "Item Code",
                    "Item Name",
                    "Unit",
                    "Min Stock",
                    "Opening",
                    "Purchased",
                    "Consumed",
                    "Current Stock",
                    "Status",
                ],
                filteredItems.map(i => [
                    i.category,
                    i.itemCode,
                    i.itemName,
                    i.unit,
                    i.minStockLevel,
                    i.openingStock,
                    i.totalPurchased,
                    i.totalConsumed,
                    i.currentStock,
                    i.status,
                ])
            );
        } else if (activeTab === "purchases") {
            downloadCsv(
                "office-inventory-purchases.csv",
                [
                    "Date",
                    "Item Code",
                    "Item Name",
                    "Category",
                    "Qty",
                    "Rate",
                    "Amount",
                    "Supplier",
                    "Notes",
                ],
                filteredPurchases.map(p => [
                    p.purchaseDate,
                    p.itemCode,
                    p.itemName,
                    p.category,
                    p.qtyPurchased,
                    p.rate,
                    p.amount,
                    p.supplier,
                    p.notes,
                ])
            );
        } else if (activeTab === "consumptions") {
            downloadCsv(
                "office-inventory-consumption.csv",
                ["Date", "Item Code", "Item Name", "Category", "Qty Issued", "Issued To", "Notes"],
                filteredConsumptions.map(c => [
                    c.consumptionDate,
                    c.itemCode,
                    c.itemName,
                    c.category,
                    c.qtyIssued,
                    c.issuedTo,
                    c.notes,
                ])
            );
        } else if (activeTab === "equipment") {
            downloadCsv(
                "office-equipment-register.csv",
                [
                    "Category",
                    "Code",
                    "Name",
                    "Unit",
                    "Location",
                    "Opening",
                    "Added",
                    "Discarded",
                    "Current Qty",
                    "Unit Cost",
                    "Condition",
                    "Remarks",
                ],
                filteredEquipment.map(e => [
                    e.category,
                    e.equipmentCode,
                    e.itemName,
                    e.unit,
                    e.location,
                    e.openingQty,
                    e.qtyAdded,
                    e.qtyDiscarded,
                    e.currentQty,
                    e.unitCost,
                    e.condition,
                    e.remarks,
                ])
            );
        } else if (activeTab === "equipment-logs") {
            downloadCsv(
                "office-equipment-log.csv",
                [
                    "Date",
                    "Code",
                    "Name",
                    "Movement Type",
                    "Qty",
                    "Cost",
                    "Reason",
                    "Approved By",
                ],
                filteredEqLogs.map(l => [
                    l.logDate,
                    l.equipmentCode,
                    l.itemName,
                    l.movementType,
                    l.qty,
                    l.cost,
                    l.reasonNotes,
                    l.approvedBy,
                ])
            );
        } else if (activeTab === "appliances") {
            downloadCsv(
                "office-pantry-appliances.csv",
                [
                    "Code",
                    "Name",
                    "Brand/Model",
                    "Location",
                    "Status",
                    "Service Freq",
                    "Clean Freq",
                    "Service Visits",
                    "Total Expense",
                    "Last Service",
                    "Cleanings",
                    "Last Cleaned",
                    "Next Cleaning Due",
                ],
                filteredAppliances.map(a => [
                    a.applianceCode,
                    a.applianceName,
                    a.brandModel,
                    a.location,
                    a.status,
                    a.serviceFrequency,
                    a.cleaningFrequency,
                    a.serviceVisitsCount,
                    a.totalMaintenanceExpense,
                    a.lastServiceDate,
                    a.cleaningsCount,
                    a.lastCleanedDate,
                    a.nextCleaningDue,
                ])
            );
        } else if (activeTab === "appliance-services") {
            downloadCsv(
                "office-appliance-services.csv",
                [
                    "Date",
                    "Code",
                    "Appliance",
                    "Visit Type",
                    "Vendor",
                    "Expense",
                    "Next Service Due",
                    "Notes",
                ],
                filteredServices.map(s => [
                    s.serviceDate,
                    s.applianceCode,
                    s.applianceName,
                    s.visitType,
                    s.vendorTechnician,
                    s.expense,
                    s.nextServiceDue,
                    s.notes,
                ])
            );
        } else if (activeTab === "appliance-cleanings") {
            downloadCsv(
                "office-appliance-cleanings.csv",
                ["Date", "Code", "Appliance", "Cleaning Type", "Done By", "Cost", "Notes"],
                filteredCleanings.map(c => [
                    c.cleaningDate,
                    c.applianceCode,
                    c.applianceName,
                    c.cleaningType,
                    c.doneBy,
                    c.cost,
                    c.notes,
                ])
            );
        }
    }, [
        activeTab,
        filteredItems,
        filteredPurchases,
        filteredConsumptions,
        filteredEquipment,
        filteredEqLogs,
        filteredAppliances,
        filteredServices,
        filteredCleanings,
    ]);

    return (
        <Card>
            <CardHeader>
                <CardTitle>Office Inventory Management</CardTitle>
                <CardDescription>
                    Manage Housekeeping, Pantry, and Stationery stock, equipment registers,
                    appliance maintenance, and weekly tasks.
                </CardDescription>
                <CardAction>
                    <div className="flex items-center gap-2">
                        {activeTab !== "reports" && (
                            <Button variant="outline" onClick={handleExportCsv}>
                                <Download className="mr-2 h-4 w-4" />
                                Export CSV
                            </Button>
                        )}
                        {primaryAction && (
                            <Button onClick={primaryAction.onClick}>
                                <Plus className="mr-2 h-4 w-4" />
                                {primaryAction.label}
                            </Button>
                        )}
                    </div>
                </CardAction>
            </CardHeader>

            <CardContent className="space-y-4">
                {activeError && (
                    <Alert variant="destructive">
                        <AlertDescription>
                            Unable to load office inventory data:{" "}
                            {activeError instanceof Error ? activeError.message : "Request failed"}
                        </AlertDescription>
                    </Alert>
                )}

                <Tabs value={activeTab} onValueChange={setPersistedTab} className="w-full">
                    <TabsList className="w-full justify-start overflow-x-auto">
                        {TABS_CONFIG.map(tab => (
                            <TabsTrigger
                                key={tab.key}
                                value={tab.key}
                                className="data-[state=active]:shadow-sm"
                            >
                                {tab.label}
                            </TabsTrigger>
                        ))}
                    </TabsList>

                    {activeTab !== "reports" && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                            {activeTab === "item-master" ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {categoryFilters.map(f => (
                                        <Button
                                            key={f.key}
                                            type="button"
                                            size="sm"
                                            variant={
                                                categoryFilter === f.key
                                                    ? f.key === "LOW"
                                                        ? "destructive"
                                                        : "default"
                                                    : "outline"
                                            }
                                            onClick={() => setCategoryFilter(f.key)}
                                        >
                                            {f.label}
                                        </Button>
                                    ))}
                                </div>
                            ) : (
                                <div />
                            )}
                            <div className="relative w-full sm:w-72">
                                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                                <Input
                                    className="pl-9"
                                    placeholder="Search..."
                                    value={search}
                                    onChange={handleSearchInput}
                                />
                            </div>
                        </div>
                    )}

                    <TabsContent value="item-master" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "item-master" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredItems}
                                    columnDefs={itemCols}
                                    loading={itemsLoading}
                                    pageSize={25}
                                    gridOptions={BASE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="purchases" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "purchases" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredPurchases}
                                    columnDefs={purchaseCols}
                                    loading={purchasesLoading}
                                    pageSize={25}
                                    gridOptions={BASE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="consumptions" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "consumptions" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredConsumptions}
                                    columnDefs={consumptionCols}
                                    loading={consumptionsLoading}
                                    pageSize={25}
                                    gridOptions={BASE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="equipment" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "equipment" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredEquipment}
                                    columnDefs={equipmentCols}
                                    loading={equipmentLoading}
                                    pageSize={25}
                                    gridOptions={BASE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="equipment-logs" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "equipment-logs" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredEqLogs}
                                    columnDefs={eqLogCols}
                                    loading={eqLogsLoading}
                                    pageSize={25}
                                    gridOptions={BASE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="appliances" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "appliances" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredAppliances}
                                    columnDefs={applianceCols}
                                    loading={appliancesLoading}
                                    pageSize={25}
                                    gridOptions={APPLIANCE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="appliance-services" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "appliance-services" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredServices}
                                    columnDefs={serviceCols}
                                    loading={servicesLoading}
                                    pageSize={25}
                                    gridOptions={BASE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="appliance-cleanings" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "appliance-cleanings" && (
                            <div style={GRID_STYLE}>
                                <DataTable
                                    data={filteredCleanings}
                                    columnDefs={cleaningCols}
                                    loading={cleaningsLoading}
                                    pageSize={25}
                                    gridOptions={BASE_GRID_OPTIONS}
                                />
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value="reports" className="mt-3 data-[state=inactive]:hidden">
                        {activeTab === "reports" && (
                            <ReportsTab subTab={reportSubTab} onSubTabChange={setReportSubTab} />
                        )}
                    </TabsContent>
                </Tabs>

                <OfficeInventoryModals
                    modal={modal}
                    onClose={handleCloseModal}
                    items={items}
                    purchases={purchases}
                    equipment={equipment}
                    appliances={appliances}
                    mutations={mutations}
                />
            </CardContent>
        </Card>
    );
}
