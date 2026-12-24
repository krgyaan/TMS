import { ItemCodeCombobox } from "@/components/inventory/ItemCodeCombobox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { useItemCodeReadiness, useSaveItemCodes } from "@/hooks/api/useSaleInvoices";
import { resolveFileUrl } from "@/modules/operations/helpers/resolveFileUrl";
import type { InventoryItemLookup } from "@/types/inventory-item.types";
import { AlertCircle, ArrowLeft, CheckCircle2, ExternalLink, Loader2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { formatCurrency } from "./helpers/saleInvoice.mapper";
import type { ItemCodeReadinessBoqItem, ItemCodeReadinessPoItem } from "./helpers/saleInvoice.types";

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
    const [boqUnits, setBoqUnits] = useState<Record<number, string>>({});
    const [openingError, setOpeningError] = useState<string | null>(null);

    useEffect(() => {
        if (!readiness) return;
        setBoqUnits((current) => {
            const next: Record<number, string> = {};
            for (const row of readiness.boqItems) {
                next[row.id] = current[row.id] ?? row.unit ?? "";
            }
            return next;
        });
    }, [readiness]);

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

        const missingCode = readiness.boqItems.filter(
            (row) => (!row.itemCode?.trim() || !row.hsnSac?.trim()) && !boqSelections[row.id],
        );
        const missingUnits = readiness.boqItems.filter(
            (row) => !(boqUnits[row.id] ?? row.unit ?? "").trim(),
        );
        const unmappedPo = readiness.missingPoItems.filter((row) => !poSelections[row.id]);
        if (missingCode.length > 0 || missingUnits.length > 0 || unmappedPo.length > 0) {
            if (missingCode.length > 0) {
                setOpeningError(`Map an item code with HSN/SAC for ${missingCode.length} item${missingCode.length > 1 ? "s" : ""}.`);
            } else if (missingUnits.length > 0) {
                setOpeningError(`Enter a unit for ${missingUnits.length} BOQ item${missingUnits.length > 1 ? "s" : ""}.`);
            } else {
                setOpeningError(`Map an item code with HSN/SAC for ${unmappedPo.length} PO item${unmappedPo.length > 1 ? "s" : ""}.`);
            }
            return;
        }

        try {
            await saveMutation.mutateAsync({
                projectId,
                boqItems: readiness.boqItems.map((row) => ({
                    id: row.id,
                    unit: (boqUnits[row.id] ?? row.unit ?? "").trim(),
                    ...(boqSelections[row.id] ? { inventoryItemId: boqSelections[row.id].id } : {}),
                })),
                poItems: readiness.missingPoItems.map((row) => ({
                    id: row.id,
                    inventoryItemId: poSelections[row.id].id,
                })),
            });
            toast.success("Item codes and units saved. You can now create the sale invoice.");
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
        <Card>
            <CardHeader className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-semibold">Map Item Codes &amp; Units before Sale Invoice</h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Every WO Billing BOQ row must have an item code, HSN/SAC and unit, and every approved PO item must have an item code and HSN/SAC before creating the sale invoice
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
            </CardHeader>

            {readiness.woDraft.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 px-6 pb-4">
                    {readiness.woDraft.map((file, index) => (
                        <a
                            key={`${file}-${index}`}
                            href={resolveFileUrl(file, "wo-draft")}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-sm text-primary underline underline-offset-4"
                        >
                            <ExternalLink className="h-3.5 w-3.5" />
                            View WO Document{readiness.woDraft.length > 1 ? ` ${index + 1}` : ""}
                        </a>
                    ))}
                </div>
            )}

            {readiness.ready ? (
                <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
                    <CheckCircle2 className="h-9 w-9 text-emerald-600" />
                    <p className="font-medium">All BOQ and PO items already have item codes, HSN/SAC and units.</p>
                    <Button onClick={() => navigate(createPath, { replace: true })}>Continue to Create Sale Invoice</Button>
                </CardContent>
            ) : (
                <>
                    {readiness.boqItems.length > 0 && (
                        <>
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
                                                <TableHead className="w-32">Unit</TableHead>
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
                                                    needsCode={!row.itemCode?.trim() || !row.hsnSac?.trim()}
                                                    unit={boqUnits[row.id] ?? row.unit ?? ""}
                                                    onUnitChange={(value) => setBoqUnits((current) => ({ ...current, [row.id]: value }))}
                                                    selected={boqSelections[row.id]}
                                                    onSelect={(item) => selectBoqItem(row.id, item)}
                                                />
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </>
                    )}

                    {readiness.poItems.length > 0 && (
                        <>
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
                        </>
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
        </Card>
    );
}

function BoqRow({
    row,
    isMissing,
    needsCode,
    unit,
    onUnitChange,
    selected,
    onSelect,
}: {
    row: ItemCodeReadinessBoqItem;
    isMissing: boolean;
    needsCode: boolean;
    unit: string;
    onUnitChange: (value: string) => void;
    selected?: InventoryItemLookup;
    onSelect: (item: InventoryItemLookup | null) => void;
}) {
    return (
        <TableRow className={isMissing ? "bg-amber-50/60 dark:bg-amber-950/10" : undefined}>
            <TableCell className="font-mono text-sm">{row.srNo}</TableCell>
            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">{row.itemDescription}</TableCell>
            <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
            <TableCell>
                <Input
                    value={unit}
                    onChange={(event) => onUnitChange(event.target.value)}
                    maxLength={20}
                    placeholder="e.g. NOS"
                    className={!unit.trim() ? "h-8 border-destructive text-xs" : "h-8 text-xs"}
                />
            </TableCell>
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
                {needsCode ? (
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
