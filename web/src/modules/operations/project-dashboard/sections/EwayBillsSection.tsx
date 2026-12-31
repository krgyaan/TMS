import React from "react";
import { Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { paths } from "@/app/routes/paths";
import { useNavigate } from "react-router-dom";
import { useProjectEwayBills } from "@/hooks/api/useSandbox";
import type { EwayBillState } from "@/services/api/sandbox.service";
import { isBlockingOverviewError } from "@/modules/operations/project-dashboard/helpers/overviewDisplay";
import {
    WorkspaceSectionEmpty,
    WorkspaceSectionHeader,
    WorkspaceSectionLoading,
    WorkspaceSectionQueryFallback,
    WorkspaceStaleAlert,
} from "@/modules/operations/project-dashboard/workspace/WorkspaceSectionState";

interface EwayBillsSectionProps {
    projectId: number | null;
}

const STATUS_META: Record<EwayBillState, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
    not_generated: { label: "Not generated", variant: "outline" },
    pending: { label: "Pending", variant: "secondary" },
    generated: { label: "Generated", variant: "default" },
    cancelled: { label: "Cancelled", variant: "destructive" },
    failed: { label: "Failed", variant: "destructive" },
};

const formatDateTime = (value: string | null) => (value ? new Date(value).toLocaleString() : "—");

export const EwayBillsSection: React.FC<EwayBillsSectionProps> = ({ projectId }) => {
    const navigate = useNavigate();
    const { data, isLoading, isError, error, refetch } = useProjectEwayBills(projectId);

    const ewayBills = data?.ewayBills ?? [];

    if (!projectId) return null;

    if (isLoading) {
        return <WorkspaceSectionLoading rows={4} />;
    }

    if (isError && (!data || isBlockingOverviewError(error))) {
        return (
            <WorkspaceSectionQueryFallback
                title="E-Way Bills"
                description="e-Way Bills linked to this project's sale invoices and delivery challans"
                error={error}
                onRetry={() => void refetch()}
            />
        );
    }

    return (
        <Card>
            <CardHeader className="pb-4">
                <WorkspaceSectionHeader
                    title="E-Way Bills"
                    description={`${ewayBills.length} e-Way Bill${ewayBills.length !== 1 ? "s" : ""} found`}
                />
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
                {isError && <WorkspaceStaleAlert onRetry={() => void refetch()} />}
                {ewayBills.length > 0 ? (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Document</TableHead>
                                <TableHead>Type</TableHead>
                                <TableHead>EWB No.</TableHead>
                                <TableHead>EWB Date</TableHead>
                                <TableHead>Valid Until</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {ewayBills.map((bill) => {
                                const meta = STATUS_META[bill.status] ?? STATUS_META.not_generated;
                                const openSource = () =>
                                    navigate(
                                        bill.sourceType === "sale_invoice"
                                            ? paths.operations.viewSaleInvoice(bill.sourceId)
                                            : paths.operations.viewDeliveryChallan(bill.sourceId)
                                    );

                                return (
                                    <TableRow key={bill.id}>
                                        <TableCell className="text-sm font-medium">{bill.docNumber}</TableCell>
                                        <TableCell className="text-sm">
                                            {bill.sourceType === "sale_invoice" ? "Sale Invoice" : "Delivery Challan"}
                                        </TableCell>
                                        <TableCell className="font-mono text-xs">{bill.ewayBillNo ?? "—"}</TableCell>
                                        <TableCell className="text-xs">{formatDateTime(bill.ewayBillDate)}</TableCell>
                                        <TableCell className="text-xs">{formatDateTime(bill.validUntil)}</TableCell>
                                        <TableCell>
                                            <Badge variant={meta.variant}>{meta.label}</Badge>
                                        </TableCell>
                                        <TableCell className="text-right">
                                            <Button size="sm" variant="ghost" onClick={openSource}>
                                                <Eye className="mr-1.5 h-3.5 w-3.5" />
                                                Open
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                ) : (
                    <WorkspaceSectionEmpty
                        title="No e-Way Bills"
                        description="Generate an e-Way Bill from an approved sale invoice or delivery challan."
                    />
                )}
            </CardContent>
        </Card>
    );
};
