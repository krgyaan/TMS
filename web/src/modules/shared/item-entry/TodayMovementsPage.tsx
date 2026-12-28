import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, ArrowDownLeft, ArrowLeft, ArrowUpRight, Clock, Eye, FileX2, Package, RefreshCw, Search, User } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { paths } from "@/app/routes/paths";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { useHoTodayMovements } from "@/hooks/api/useHoItems";
import { HO_WAREHOUSE_LABELS, getHoWarehouseLabel } from "./helpers/itemEntry.schema";
import type { HoMovementType, HoTodayItemGroupRow, HoWarehouse } from "./helpers/itemEntry.types";

type TypeFilterTab = "all" | HoMovementType;
type WarehouseFilterTab = "all" | HoWarehouse;

const formatQty = (val: number | null | undefined) => {
    if (val === null || val === undefined) return "0";
    return Number(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
};

const TodayMovementsPage = () => {
    const [typeTab, setTypeTab] = useState<TypeFilterTab>("all");
    const [warehouseTab, setWarehouseTab] = useState<WarehouseFilterTab>("all");
    const [search, setSearch] = useState("");
    const [detailItem, setDetailItem] = useState<HoTodayItemGroupRow | null>(null);
    const debouncedSearch = useDebouncedSearch(search, 300);

    const handleTypeTabChange = useCallback((val: string) => {
        setTypeTab(val as TypeFilterTab);
    }, []);

    const handleWarehouseTabChange = useCallback((val: string) => {
        setWarehouseTab(val as WarehouseFilterTab);
    }, []);

    const handleSearchChange = useCallback((nextValue: string) => {
        setSearch(nextValue);
    }, []);

    const {
        data: apiResponse,
        isLoading,
        isFetching,
        error,
        refetch,
    } = useHoTodayMovements({
        page: 1,
        limit: 200,
        groupBy: "item",
        type: typeTab === "all" ? undefined : typeTab,
        warehouse: warehouseTab === "all" ? undefined : warehouseTab,
        search: debouncedSearch || undefined,
    });

    const items = apiResponse?.groupedData ?? [];
    const summary = apiResponse?.summary ?? { totalInQty: 0, totalOutQty: 0, totalMovements: 0, totalItems: 0 };
    const totalItems = summary.totalItems ?? items.length;

    if (isLoading && !apiResponse) {
        return (
            <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-64" />
                    <Skeleton className="h-4 w-80 mt-2" />
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <Skeleton className="h-20 w-full rounded-xl" />
                        <Skeleton className="h-20 w-full rounded-xl" />
                        <Skeleton className="h-20 w-full rounded-xl" />
                    </div>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                        <Skeleton className="h-44 w-full rounded-xl" />
                        <Skeleton className="h-44 w-full rounded-xl" />
                        <Skeleton className="h-44 w-full rounded-xl" />
                    </div>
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
                        Daily stock activity across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
                    </CardDescription>
                </CardHeader>
                <CardContent>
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
            <Card>
                <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                    <div className="space-y-1.5 min-w-0">
                        <CardTitle className="flex flex-wrap items-center gap-2">
                            Today's IN / OUT
                        </CardTitle>
                        <CardDescription>
                            Item-wise stock IN and OUT summary for today (IST) across {HO_WAREHOUSE_LABELS.HO} and {HO_WAREHOUSE_LABELS.Project}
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

                <CardContent className="space-y-5 px-4 sm:px-6">
                    {error && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>Unable to refresh data: {error.message}</AlertDescription>
                        </Alert>
                    )}

                    {/* Top Summary Tiles */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border bg-muted/20 p-4 flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Items Today</p>
                                <p className="mt-1 text-2xl font-bold">{totalItems}</p>
                            </div>
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                                <Package className="h-5 w-5" />
                            </div>
                        </div>

                        <div className="rounded-xl border border-emerald-600/25 bg-emerald-600/5 p-4 flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">Total IN</p>
                                <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                                    {formatQty(summary.totalInQty)}
                                </p>
                            </div>
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-600 dark:text-emerald-400">
                                <ArrowDownLeft className="h-5 w-5" />
                            </div>
                        </div>

                        <div className="rounded-xl border border-amber-600/25 bg-amber-600/5 p-4 flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-amber-600 dark:text-amber-400">Total OUT</p>
                                <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
                                    {formatQty(summary.totalOutQty)}
                                </p>
                            </div>
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-600/15 text-amber-600 dark:text-amber-400">
                                <ArrowUpRight className="h-5 w-5" />
                            </div>
                        </div>
                    </div>

                    {/* Filters */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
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

                    {/* Item Tiles */}
                    {items.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-64 rounded-xl border border-dashed text-muted-foreground px-6 text-center">
                            <FileX2 className="h-12 w-12 mb-4" />
                            <p className="text-lg font-medium">No stock activity recorded today</p>
                            <p className="text-sm mt-1">
                                {debouncedSearch || typeTab !== "all" || warehouseTab !== "all"
                                    ? "Try adjusting your search or filter selections."
                                    : "IN and OUT entries created today will appear here as tiles automatically."}
                            </p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {items.map(item => (
                                <div
                                    key={item.hoItemId}
                                    className="rounded-xl border bg-card p-4 flex flex-col justify-between gap-4 transition-colors hover:border-primary/40"
                                >
                                    {/* Tile Header */}
                                    <div className="space-y-2">
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="font-mono text-xs font-semibold text-muted-foreground break-words">
                                                {item.itemCodeLabel}
                                            </span>
                                            <Badge variant={item.warehouse === "HO" ? "secondary" : "outline"} className="shrink-0 whitespace-nowrap">
                                                {getHoWarehouseLabel(item.warehouse)}
                                            </Badge>
                                        </div>
                                        <h3 className="text-base font-semibold leading-snug break-words">
                                            {item.itemDescription}
                                        </h3>
                                    </div>

                                    {/* IN / OUT / Net Metrics */}
                                    <div className="grid grid-cols-3 gap-2">
                                        <div className="rounded-lg bg-emerald-600/10 border border-emerald-600/20 px-2.5 py-2 text-center">
                                            <div className="text-[11px] font-medium uppercase text-emerald-600 dark:text-emerald-400">IN</div>
                                            <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                                                {formatQty(item.totalInQty)}
                                            </div>
                                        </div>

                                        <div className="rounded-lg bg-amber-600/10 border border-amber-600/20 px-2.5 py-2 text-center">
                                            <div className="text-[11px] font-medium uppercase text-amber-600 dark:text-amber-400">OUT</div>
                                            <div className="text-sm font-bold text-amber-600 dark:text-amber-400">
                                                {formatQty(item.totalOutQty)}
                                            </div>
                                        </div>

                                        <div className="rounded-lg bg-muted/50 border px-2.5 py-2 text-center">
                                            <div className="text-[11px] font-medium uppercase text-muted-foreground">Net</div>
                                            <div className="text-sm font-bold">
                                                {item.netQty > 0 ? `+${formatQty(item.netQty)}` : formatQty(item.netQty)}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Meta + Action */}
                                    <div className="space-y-2 pt-2 border-t text-xs text-muted-foreground">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="inline-flex items-center gap-1">
                                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                                {formatDateTime(item.lastMovementAt)}
                                            </span>
                                            {item.addedByNames.length > 0 && (
                                                <span className="inline-flex items-center gap-1 break-words">
                                                    <User className="h-3.5 w-3.5 shrink-0" />
                                                    {item.addedByNames.join(", ")}
                                                </span>
                                            )}
                                        </div>

                                        {(item.makeModels.length > 0 || item.remarks.length > 0) && (
                                            <p className="break-words leading-snug line-clamp-2">
                                                {item.makeModels.length > 0 && (
                                                    <span className="mr-2">{item.makeModels.join(", ")}</span>
                                                )}
                                                {item.remarks.length > 0 && (
                                                    <span>• {item.remarks.join(", ")}</span>
                                                )}
                                            </p>
                                        )}

                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="w-full mt-1"
                                            onClick={() => setDetailItem(item)}
                                        >
                                            <Eye className="mr-1.5 h-3.5 w-3.5" />
                                            View Entries
                                        </Button>
                                    </div>
                                </div>
                            ))}
                        </div>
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
                                Total IN: {formatQty(detailItem?.totalInQty)}
                            </span>
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                                Total OUT: {formatQty(detailItem?.totalOutQty)}
                            </span>
                            <span className="font-medium">
                                Net: {detailItem && detailItem.netQty > 0 ? `+${formatQty(detailItem.netQty)}` : formatQty(detailItem?.netQty)}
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
