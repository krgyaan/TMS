import type { ReactNode } from "react";
import { AlertCircle, MapPin, Package, Receipt, Truck, Warehouse } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { formatINR } from "@/hooks/useINRFormatter";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import {
    useWoDetailByBasicDetail,
    useWoDetailWithRelations,
} from "@/hooks/api/useWoDetails";
import { useProjectInventory } from "@/hooks/api/usePurchaseOrders";
import type { ProjectInventoryItem } from "@/modules/operations/sale-invoices/helpers/saleInvoice.types";
import { isBlockingOverviewError } from "../helpers/overviewDisplay";
import { WorkspaceStaleAlert } from "../workspace/WorkspaceSectionState";

interface ProjectSummarySheetContentProps {
    projectId: number | null;
}

interface SummarySheetBoqItem {
    srNo: number;
    itemCode?: string | null;
    itemDescription: string;
    quantity: string;
    rate: string;
    amount?: string | null;
    gstRate?: string | null;
    gstAmount?: string | null;
    totalAmount?: string | null;
}

interface SummarySheetAddress {
    id?: number | null;
    customerName: string;
    address: string;
    gst: string | null;
    srNos: number[] | "all";
}

interface SummarySheetWoDetail {
    billingBoq?: SummarySheetBoqItem[];
    buybackBoq?: SummarySheetBoqItem[];
    billingAddresses?: SummarySheetAddress[];
    shippingAddresses?: SummarySheetAddress[];
}

type SummarySheetInventoryQuery = ReturnType<typeof useProjectInventory>;

function BoqTable({
    title,
    icon,
    items,
}: {
    title: string;
    icon: ReactNode;
    items: SummarySheetBoqItem[];
}) {
    const getRowValues = (item: SummarySheetBoqItem) => {
        const quantity = parseFloat(item.quantity) || 0;
        const rate = parseFloat(item.rate) || 0;
        const basicAmount = item.amount
            ? parseFloat(item.amount)
            : quantity * rate;
        const gstRate = item.gstRate ? parseFloat(item.gstRate) : 0;
        const gstAmount = item.gstAmount
            ? parseFloat(item.gstAmount)
            : (basicAmount * gstRate) / 100;
        const totalAmount = item.totalAmount
            ? parseFloat(item.totalAmount)
            : basicAmount + gstAmount;
        return { basicAmount, gstRate, gstAmount, totalAmount };
    };
    const total = items.reduce(
        (sum, item) => sum + getRowValues(item).totalAmount,
        0,
    );

    return (
        <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                {icon} {title}
            </h3>
            <Table>
                <TableHeader>
                    <TableRow className="bg-muted/50">
                        <TableHead className="w-16">Sr. No.</TableHead>
                        <TableHead>Item Code</TableHead>
                        <TableHead>Item Description</TableHead>
                        <TableHead className="text-right">Quantity</TableHead>
                        <TableHead className="text-right">Rate</TableHead>
                        <TableHead className="text-right">
                            Basic Amount
                        </TableHead>
                        <TableHead className="text-right">GST %</TableHead>
                        <TableHead className="text-right">GST Amount</TableHead>
                        <TableHead className="text-right">
                            Total Amount
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {items.map((item, idx) => {
                        const row = getRowValues(item);
                        return (
                            <TableRow
                                key={idx}
                                className="transition-colors hover:bg-muted/30"
                            >
                                <TableCell>{idx + 1}</TableCell>
                                <TableCell className="font-mono text-xs">
                                    {item.itemCode || "—"}
                                </TableCell>
                                <TableCell>{item.itemDescription}</TableCell>
                                <TableCell className="text-right">
                                    {item.quantity}
                                </TableCell>
                                <TableCell className="text-right">
                                    {formatINR(parseFloat(item.rate))}
                                </TableCell>
                                <TableCell className="text-right">
                                    {formatINR(row.basicAmount)}
                                </TableCell>
                                <TableCell className="text-right">
                                    {row.gstRate}%
                                </TableCell>
                                <TableCell className="text-right">
                                    {formatINR(row.gstAmount)}
                                </TableCell>
                                <TableCell className="text-right font-semibold">
                                    {formatINR(row.totalAmount)}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                    {items.length === 0 && (
                        <TableRow>
                            <TableCell
                                colSpan={9}
                                className="py-6 text-center italic text-muted-foreground"
                            >
                                No items
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
                {items.length > 0 && (
                    <TableRow className="bg-muted/30 font-semibold">
                        <TableCell colSpan={8} className="text-right">
                            Total
                        </TableCell>
                        <TableCell className="text-right">
                            {formatINR(total)}
                        </TableCell>
                    </TableRow>
                )}
            </Table>
        </section>
    );
}

function AddressCard({ address }: { address: SummarySheetAddress }) {
    return (
        <div className="space-y-2">
            <Table className="rounded border">
                <TableRow>
                    <TableCell>Customer Name</TableCell>
                    <TableCell>{address.customerName || "—"}</TableCell>
                </TableRow>
                <TableRow>
                    <TableCell>Address</TableCell>
                    <TableCell>{address.address || "—"}</TableCell>
                </TableRow>
                <TableRow>
                    <TableCell>GST</TableCell>
                    <TableCell>{address.gst || "N/A"}</TableCell>
                </TableRow>
            </Table>
            <div className="flex items-center justify-between text-xs">
                <span className="italic text-muted-foreground">
                    For Item Sr. Nos:{" "}
                    {Array.isArray(address.srNos)
                        ? address.srNos.join(", ")
                        : address.srNos}
                </span>
            </div>
        </div>
    );
}

function InventoryTable({ items }: { items: ProjectInventoryItem[] }) {
    return (
        <section className="space-y-3">
            <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Warehouse className="h-4 w-4 text-emerald-500" />
                    Project Inventory (from Approved POs)
                </h3>
                <p className="text-sm text-muted-foreground">
                    Items purchased through approved POs. Invoiced qty is
                    tracked from sale invoices.
                </p>
            </div>
            <Table>
                <TableHeader>
                    <TableRow className="bg-muted/50">
                        <TableHead className="w-16">Sr. No.</TableHead>
                        <TableHead>Item Description</TableHead>
                        <TableHead>PO Number</TableHead>
                        <TableHead>Unit</TableHead>
                        <TableHead className="text-right">PO Qty</TableHead>
                        <TableHead className="text-right">Rate</TableHead>
                        <TableHead className="text-right">Invoiced Qty</TableHead>
                        <TableHead className="text-right">Remaining Qty</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {items.map((item, idx) => (
                        <TableRow
                            key={item.id}
                            className="transition-colors hover:bg-muted/30"
                        >
                            <TableCell>{idx + 1}</TableCell>
                            <TableCell>{item.description}</TableCell>
                            <TableCell>
                                <Badge
                                    variant="outline"
                                    className="font-mono text-xs"
                                >
                                    {item.poNumber}
                                </Badge>
                            </TableCell>
                            <TableCell>{item.unit || "NOS"}</TableCell>
                            <TableCell className="text-right">
                                {item.qty}
                            </TableCell>
                            <TableCell className="text-right">
                                {formatINR(item.rate)}
                            </TableCell>
                            <TableCell className="text-right">
                                {item.invoicedQty}
                            </TableCell>
                            <TableCell
                                className={`text-right font-semibold ${
                                    item.remainingQty <= 0
                                        ? "text-destructive"
                                        : item.remainingQty < item.qty
                                          ? "text-amber-600"
                                          : ""
                                }`}
                            >
                                {item.remainingQty}
                            </TableCell>
                        </TableRow>
                    ))}
                    {items.length === 0 && (
                        <TableRow>
                            <TableCell
                                colSpan={8}
                                className="py-6 text-center italic text-muted-foreground"
                            >
                                No items from approved POs yet
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
        </section>
    );
}

function SummarySheetDetails({
    woDetail,
    inventoryQuery,
    staleRetry,
}: {
    woDetail: SummarySheetWoDetail;
    inventoryQuery: SummarySheetInventoryQuery;
    staleRetry?: () => void;
}) {
    const billingBoq = woDetail.billingBoq ?? [];
    const buybackBoq = woDetail.buybackBoq ?? [];
    const billingAddresses = woDetail.billingAddresses ?? [];
    const shippingAddresses = woDetail.shippingAddresses ?? [];
    const buybackApplicable = buybackBoq.length > 0;

    return (
        <CardContent className="space-y-6 pt-0">
            {staleRetry && (
                <WorkspaceStaleAlert onRetry={staleRetry} />
            )}
            {inventoryQuery.isLoading ? (
                <Skeleton className="h-40 w-full rounded-lg" />
            ) : inventoryQuery.isError &&
              (inventoryQuery.data === undefined ||
                  isBlockingOverviewError(inventoryQuery.error)) ? (
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                            Approved PO material could not be loaded.
                        </span>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void inventoryQuery.refetch()}
                        >
                            Try again
                        </Button>
                    </AlertDescription>
                </Alert>
            ) : (
                <div className="space-y-4">
                    {inventoryQuery.isError && (
                        <WorkspaceStaleAlert
                            onRetry={() => void inventoryQuery.refetch()}
                        />
                    )}
                    <InventoryTable items={inventoryQuery.data?.items ?? []} />
                </div>
            )}

            <BoqTable
                title="Billing BOQ"
                icon={<Package className="h-4 w-4 text-orange-500" />}
                items={billingBoq}
            />

            {buybackApplicable ? (
                <BoqTable
                    title="Buyback BOQ"
                    icon={<Package className="h-4 w-4 text-blue-500" />}
                    items={buybackBoq}
                />
            ) : (
                <section>
                    <p className="text-sm italic text-muted-foreground">
                        Buyback BOQ is not applicable for this work order.
                    </p>
                </section>
            )}

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <section className="space-y-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <MapPin className="h-4 w-4 text-orange-500" />
                        Billing Addresses
                    </h3>
                    {billingAddresses.length > 0 ? (
                        billingAddresses.map((addr, idx) => (
                            <AddressCard
                                key={addr.id ?? idx}
                                address={addr}
                            />
                        ))
                    ) : (
                        <p className="py-4 text-center text-sm italic text-muted-foreground">
                            No billing addresses
                        </p>
                    )}
                </section>

                <section className="space-y-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <Truck className="h-4 w-4 text-orange-500" />
                        Shipping Addresses
                    </h3>
                    {shippingAddresses.length > 0 ? (
                        shippingAddresses.map((addr, idx) => (
                            <AddressCard
                                key={addr.id ?? idx}
                                address={addr}
                            />
                        ))
                    ) : (
                        <p className="py-4 text-center text-sm italic text-muted-foreground">
                            No shipping addresses
                        </p>
                    )}
                </section>
            </div>
        </CardContent>
    );
}

export function ProjectSummarySheetContent({
    projectId,
}: ProjectSummarySheetContentProps) {
    const overviewQuery = useProjectOverview(projectId ?? 0);
    const woBasicDetailId = overviewQuery.data?.woBasicDetail?.id ?? null;
    // The approved-PO inventory is only rendered once a WO detail exists, so it
    // is requested as soon as the overview exposes a WO basic detail. That keeps
    // it parallel with the WO lookup/detail chain while avoiding a request for
    // projects without a work order. The key stays project-scoped and numeric.
    const inventoryQuery = useProjectInventory(
        woBasicDetailId ? projectId : 0,
    );

    const lookupQuery = useWoDetailByBasicDetail(woBasicDetailId ?? 0);
    const woDetailId = lookupQuery.data?.id ?? null;

    const detailQuery = useWoDetailWithRelations(woDetailId ?? 0);

    if (!projectId) return null;

    const isLoading =
        overviewQuery.isLoading ||
        lookupQuery.isLoading ||
        detailQuery.isLoading;

    if (isLoading) {
        return (
            <CardContent className="space-y-4 pt-0">
                <Skeleton className="h-40 w-full rounded-lg" />
                <Skeleton className="h-40 w-full rounded-lg" />
            </CardContent>
        );
    }

    const hasUsableData = (data: unknown) =>
        data !== undefined && data !== null;

    const overviewBlocking =
        overviewQuery.isError &&
        (isBlockingOverviewError(overviewQuery.error) ||
            !hasUsableData(overviewQuery.data));
    const lookupBlocking =
        lookupQuery.isError &&
        (isBlockingOverviewError(lookupQuery.error) ||
            !hasUsableData(lookupQuery.data));
    const detailBlocking =
        detailQuery.isError &&
        (isBlockingOverviewError(detailQuery.error) ||
            !hasUsableData(detailQuery.data));

    const blockingRetry = overviewBlocking
        ? () => void overviewQuery.refetch()
        : lookupBlocking
          ? () => void lookupQuery.refetch()
          : detailBlocking
            ? () => void detailQuery.refetch()
            : null;

    if (blockingRetry) {
        return (
            <CardContent className="pt-0">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                        <span>Project summary data could not be loaded.</span>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={blockingRetry}
                        >
                            Try again
                        </Button>
                    </AlertDescription>
                </Alert>
            </CardContent>
        );
    }

    // Non-blocking lookup/detail failures with usable cached data: keep the
    // summary visible and offer a refetch instead of replacing it with an error.
    const staleRetry = lookupQuery.isError
        ? () => void lookupQuery.refetch()
        : detailQuery.isError
          ? () => void detailQuery.refetch()
          : null;

    const woDetail = detailQuery.data as SummarySheetWoDetail | undefined;

    if (!woDetail) {
        return (
            <CardContent className="pt-0">
                <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                    <Receipt className="mb-3 h-10 w-10 opacity-30" />
                    <p className="text-sm">
                        No WO details found. Complete the WO Details wizard to
                        populate this summary.
                    </p>
                </div>
            </CardContent>
        );
    }

    return (
        <SummarySheetDetails
            woDetail={woDetail}
            inventoryQuery={inventoryQuery}
            staleRetry={staleRetry ?? undefined}
        />
    );
}
