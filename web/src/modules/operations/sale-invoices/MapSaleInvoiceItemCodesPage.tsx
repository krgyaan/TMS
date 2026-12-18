import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useItemCodeReadiness, useSaveItemCodes } from "@/hooks/api/useSaleInvoices";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { formatCurrency } from "./helpers/saleInvoice.mapper";
import type { ItemCodeReadinessBoqItem, ItemCodeReadinessPoItem } from "./helpers/saleInvoice.types";
import type { InventoryItemLookup } from "@/types/inventory-item.types";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Save } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

type SelectionMap = Record<number, InventoryItemLookup>;

export default function MapSaleInvoiceItemCodesPage() {
    const { projectId: projectIdParam } = useParams<{ projectId: string }>();
    const projectId = Number(projectIdParam);
    const navigate = useNavigate();
    const { data: overview } = useProjectOverview(projectId);
    const { data: readiness, isLoading, error } = useItemCodeReadiness(projectId);
    const saveMutation = useSaveItemCodes();
    const [boqSelections, setBoqSelections] = useState<SelectionMap>({});
    const [poSelections, setPoSelections] = useState<SelectionMap>({});
    const [openingError, setOpeningError] = useState<string | null>(null);

    const createPath = `/operations/project-dashboard/${projectId}/sale-invoice/create`;

    const missingBoqIds = new Set((readiness?.missingBoqItems ?? []).map((row) => row.id));
    const missingPoIds = new Set((readiness?.missingPoItems ?? []).map((row) => row.id));

    const selectBoqItem = (id: number, item: InventoryItemLookup | null) => {
        if (!item) return;
        if (!item.hsnCode?.trim()) {
            toast.error(`Item ${item.itemCode} has no HSN/SAC. Update Item Master before mapping it.`);
            return;
        }
        setBoqSelections((current) => ({ ...current, [id]: item }));
    };

    const selectPoItem = (id: number, item: InventoryItemLookup | null) => {
        if (!item) return;
        if (!item.hsnCode?.trim()) {
            toast.error(`Item ${item.itemCode} has no HSN/SAC. Update Item Master before mapping it.`);
            return;
        }
        setPoSelections((current) => ({ ...current, [id]: item }));
    };

    const handleSave = async () => {
        if (!readiness) return;
        setOpeningError(null);

        const unmappedBoq = readiness.missingBoqItems.filter((row) => !boqSelections[row.id]);
        const unmappedPo = readiness.missingPoItems.filter((row) => !poSelections[row.id]);
        if (unmappedBoq.length > 0 || unmappedPo.length > 0) {
            const count = unmappedBoq.length + unmappedPo.length;
            setOpeningError(`Map an item code with HSN/SAC for all ${count} remaining item${count > 1 ? "s" : ""}.`);
            return;
        }

        try {
            await saveMutation.mutateAsync({
                projectId,
                boqItems: readiness.missingBoqItems.map((row) => ({
                    id: row.id,
                    inventoryItemId: boqSelections[row.id].id,
                })),
                poItems: readiness.missingPoItems.map((row) => ({
                    id: row.id,
                    inventoryItemId: poSelections[row.id].id,
                })),
            });
            toast.success("Item codes saved. You can now create the sale invoice.");
            navigate(createPath, { replace: true });
        } catch (err) {
            setOpeningError(err instanceof Error ? err.message : "Failed to save item codes");
        }
    };

    if (isLoading) {
        return (
            <div className="container mx-auto max-w-6xl space-y-4 py-6">
                <Skeleton className="h-10 w-72" />
                <Skeleton className="h-64 w-full" />
            </div>
        );
    }

    if (error || !readiness) {
        return (
            <div className="container mx-auto max-w-6xl py-6">
                <Card>
                    <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                        <AlertCircle className="h-8 w-8 text-destructive" />
                        <p className="text-sm text-destructive">
                            {error instanceof Error ? error.message : "Unable to load item code readiness."}
                        </p>
                        <Button variant="outline" onClick={() => navigate(-1)}>
                            Go Back
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    const projectLabel = overview?.project?.projectName ? ` — ${overview.project.projectName}` : "";

    return (
        <div className="container mx-auto max-w-6xl space-y-6 py-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-semibold">Map Item Codes before Sale Invoice</h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Every WO Billing BOQ row and approved PO item must have an item code and HSN/SAC before creating the sale invoice
                        {projectLabel}.
                    </p>
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(`/operations/project-dashboard/${projectId}`)}
                >
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Back to Project
                </Button>
            </div>

            {readiness.ready ? (
                <Card>
                    <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                        <CheckCircle2 className="h-9 w-9 text-emerald-600" />
                        <p className="font-medium">All BOQ and PO items already have item codes and HSN/SAC.</p>
                        <Button onClick={() => navigate(createPath, { replace: true })}>Continue to Create Sale Invoice</Button>
                    </CardContent>
                </Card>
            ) : (
                <>
                    {readiness.boqItems.length > 0 && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2 text-base">
                                    WO Billing BOQ Items
                                    {readiness.missingBoqItems.length > 0 && (
                                        <Badge variant="destructive">{readiness.missingBoqItems.length} missing</Badge>
                                    )}
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="overflow-x-auto rounded-md border">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>SR</TableHead>
                                                <TableHead>Description</TableHead>
                                                <TableHead className="text-right">Qty</TableHead>
                                                <TableHead className="text-right">Rate</TableHead>
                                                <TableHead>Current Code / HSN</TableHead>
                                                <TableHead className="min-w-64">Map Item Code</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {readiness.boqItems.map((row) => (
                                                <BoqRow
                                                    key={row.id}
                                                    row={row}
                                                    isMissing={missingBoqIds.has(row.id)}
                                                    selected={boqSelections[row.id]}
                                                    onSelect={(item) => selectBoqItem(row.id, item)}
                                                />
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {readiness.poItems.length > 0 && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2 text-base">
                                    Approved PO Items
                                    {readiness.missingPoItems.length > 0 && (
                                        <Badge variant="destructive">{readiness.missingPoItems.length} missing</Badge>
                                    )}
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="overflow-x-auto rounded-md border">
                                    <Table>
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>PO Number</TableHead>
                                                <TableHead>Description</TableHead>
                                                <TableHead className="text-right">Remaining Qty</TableHead>
                                                <TableHead>Current Code / HSN</TableHead>
                                                <TableHead className="min-w-64">Map Item Code</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {readiness.poItems.map((row) => (
                                                <PoRow
                                                    key={row.id}
                                                    row={row}
                                                    isMissing={missingPoIds.has(row.id)}
                                                    selected={poSelections[row.id]}
                                                    onSelect={(item) => selectPoItem(row.id, item)}
                                                />
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {openingError && (
                        <p className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                            {openingError}
                        </p>
                    )}

                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => navigate(`/operations/project-dashboard/${projectId}`)}>
                            Cancel
                        </Button>
                        <Button onClick={handleSave} disabled={saveMutation.isPending}>
                            {saveMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                            Save &amp; Continue
                        </Button>
                    </div>
                </>
            )}
        </div>
    );
}

function BoqRow({
    row,
    isMissing,
    selected,
    onSelect,
}: {
    row: ItemCodeReadinessBoqItem;
    isMissing: boolean;
    selected?: InventoryItemLookup;
    onSelect: (item: InventoryItemLookup | null) => void;
}) {
    return (
        <TableRow className={isMissing ? "bg-amber-50/60 dark:bg-amber-950/10" : undefined}>
            <TableCell className="font-mono text-sm">{row.srNo}</TableCell>
            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">{row.itemDescription}</TableCell>
            <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
            <TableCell className="text-right tabular-nums">{formatCurrency(Number(row.rate || 0))}</TableCell>
            <TableCell>
                {row.itemCode?.trim() && row.hsnSac?.trim() ? (
                    <div className="flex flex-wrap gap-1">
                        <Badge variant="outline" className="font-mono text-[10px]">
                            {row.itemCode}
                        </Badge>
                        <Badge variant="outline" className="font-mono text-[10px]">
                            HSN: {row.hsnSac}
                        </Badge>
                    </div>
                ) : (
                    <span className="text-xs font-medium text-destructive">
                        {row.itemCode?.trim() ? `Missing HSN/SAC${row.itemCode?.trim() ? ` (${row.itemCode})` : ""}` : "Missing item code"}
                    </span>
                )}
            </TableCell>
            <TableCell>
                {isMissing ? (
                    <ItemCodeCombobox
                        value={selected?.itemCode ?? row.itemCode ?? ""}
                        onSelect={onSelect}
                        allowClear={false}
                        placeholder="Select item code..."
                    />
                ) : (
                    <span className="text-xs text-muted-foreground">Already mapped</span>
                )}
            </TableCell>
        </TableRow>
    );
}

function PoRow({
    row,
    isMissing,
    selected,
    onSelect,
}: {
    row: ItemCodeReadinessPoItem;
    isMissing: boolean;
    selected?: InventoryItemLookup;
    onSelect: (item: InventoryItemLookup | null) => void;
}) {
    return (
        <TableRow className={isMissing ? "bg-amber-50/60 dark:bg-amber-950/10" : undefined}>
            <TableCell className="font-mono text-xs">{row.poNumber}</TableCell>
            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">{row.description || "—"}</TableCell>
            <TableCell className="text-right tabular-nums">
                {row.remainingQty} {row.unit || "NOS"}
            </TableCell>
            <TableCell>
                {row.itemCode?.trim() && row.hsnSac?.trim() ? (
                    <div className="flex flex-wrap gap-1">
                        <Badge variant="outline" className="font-mono text-[10px]">
                            {row.itemCode}
                        </Badge>
                        <Badge variant="outline" className="font-mono text-[10px]">
                            HSN: {row.hsnSac}
                        </Badge>
                    </div>
                ) : (
                    <span className="text-xs font-medium text-destructive">
                        {row.itemCode?.trim() ? `Missing HSN/SAC${row.itemCode?.trim() ? ` (${row.itemCode})` : ""}` : "Missing item code"}
                    </span>
                )}
            </TableCell>
            <TableCell>
                {isMissing ? (
                    <ItemCodeCombobox
                        value={selected?.itemCode ?? row.itemCode ?? ""}
                        onSelect={onSelect}
                        allowClear={false}
                        placeholder="Select item code..."
                    />
                ) : (
                    <span className="text-xs text-muted-foreground">Already mapped</span>
                )}
            </TableCell>
        </TableRow>
    );
}
