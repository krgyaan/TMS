import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableRow, TableCell } from '@/components/ui/table';
import { FileText, ExternalLink, Download, Plus } from 'lucide-react';
import type { Rfq } from '../helpers/rfq.types';
import { formatDateTime, formatDate } from '@/hooks/useFormatedDate';
import { useNavigate } from 'react-router-dom';
import { paths } from '@/app/routes/paths';

interface RfqViewProps {
    rfq: Rfq | null;
}

export function RfqView({ rfq }: RfqViewProps) {
    if (!rfq) return null;
    return (
        <Card>
            <CardContent className="p-2">
                <Table>
                    <TableBody>
                        {/* RFQ Information */}
                        <TableRow className="bg-muted/40 h-8">
                            <TableCell colSpan={4} className="font-bold text-[11px] uppercase tracking-wider py-1 px-3">
                                RFQ Information
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors h-8">
                            <TableCell className="text-xs font-medium text-muted-foreground w-1/4 py-1 px-3">
                                RFQ ID
                            </TableCell>
                            <TableCell className="text-xs font-semibold w-1/4 py-1 px-3">
                                #{rfq.id}
                            </TableCell>
                            <TableCell className="text-xs font-medium text-muted-foreground w-1/4 py-1 px-3">
                                Due Date & Time
                            </TableCell>
                            <TableCell className="text-xs w-1/4 py-1 px-3">
                                {rfq.dueDate ? formatDateTime(rfq.dueDate) : '—'}
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-xs font-medium text-muted-foreground align-top w-1/4 py-1 px-3">
                                Requested Details
                            </TableCell>
                            <TableCell className="text-sm" colSpan={3}>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {(rfq.vendorOrganizations || rfq.requestedGroups) && (rfq.vendorOrganizations || rfq.requestedGroups)!.length > 0 ? (
                                        (rfq.vendorOrganizations || rfq.requestedGroups)!.map((group) => (
                                            <div key={group.organizationId} className="border rounded-md p-3 bg-muted/20">
                                                <p className="font-semibold text-sm mb-2 border-b pb-1">{group.organizationName}</p>
                                                <div className="space-y-1.5">
                                                    {group.vendors?.map(v => (
                                                        <div key={v.id} className="flex flex-col">
                                                            <span className="text-sm font-medium">{v.name}</span>
                                                            <span className="text-xs text-muted-foreground">{v.email}</span>
                                                        </div>
                                                    ))}
                                                    {(!group.vendors || group.vendors.length === 0) && (
                                                        <span className="text-xs text-muted-foreground italic">No specific vendors requested</span>
                                                    )}
                                                </div>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="flex flex-col gap-2">
                                            <div>
                                                <p className="text-xs font-medium text-muted-foreground">Organisations</p>
                                                <p>{rfq.requestedOrganizationNames?.join(', ') || '—'}</p>
                                            </div>
                                            <div>
                                                <p className="text-xs font-medium text-muted-foreground">Vendors</p>
                                                <p>{rfq.requestedVendorNames?.join(', ') || '—'}</p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Created At
                            </TableCell>
                            <TableCell className="text-sm">
                                {formatDateTime(rfq.createdAt)}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Last Updated
                            </TableCell>
                            <TableCell className="text-sm">
                                {formatDateTime(rfq.updatedAt)}
                            </TableCell>
                        </TableRow>

                        {/* Requirements */}
                        {rfq.items && rfq.items.length > 0 && (
                            <>
                                <TableRow className="bg-muted/40 h-8">
                                    <TableCell colSpan={4} className="font-bold text-[11px] uppercase tracking-wider py-1 px-3">
                                        Requirements ({rfq.items.length} {rfq.items.length === 1 ? 'Item' : 'Items'})
                                    </TableCell>
                                </TableRow>
                                {rfq.items.map((item, index) => (
                                    <TableRow key={item.id} className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground align-top">
                                            <Badge variant="secondary" className="text-xs">
                                                Item {index + 1}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-sm" colSpan={2}>
                                            <div className="font-medium">{item.requirement}</div>
                                            {(item.itemCode || item.hsnSac) && (
                                                <div className="mt-0.5 flex flex-wrap gap-2 text-[10px] text-muted-foreground">
                                                    {item.itemCode && <span className="font-mono">{item.itemCode}</span>}
                                                    {item.hsnSac && <span>HSN/SAC: {item.hsnSac}</span>}
                                                </div>
                                            )}
                                        </TableCell>
                                        <TableCell className="text-right py-1 px-3">
                                            <span className="font-medium text-xs">{item.qty || '—'}</span>
                                            {item.unit && <span className="text-[10px] text-muted-foreground ml-1">{item.unit}</span>}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </>
                        )}

                        {/* Documents */}
                        {rfq.documents && rfq.documents.length > 0 && (
                            <>
                                <TableRow className="bg-muted/50">
                                    <TableCell colSpan={4} className="font-semibold text-sm">
                                        Documents ({rfq.documents.length})
                                    </TableCell>
                                </TableRow>
                                <TableRow>
                                    <TableCell colSpan={4} className="p-2">
                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                            {rfq.documents.map((doc) => (
                                                <div key={doc.id} className="flex items-center justify-between border rounded p-1.5 bg-card hover:bg-muted/50 transition-colors">
                                                    <div className="flex items-center gap-2 overflow-hidden mr-2">
                                                        <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                                                        <span className="text-xs font-medium truncate" title={doc.docType.replace(/_/g, ' ')}>
                                                            {doc.docType.replace(/_/g, ' ')}
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-6 w-6"
                                                            onClick={() => window.open("/uploads/tendering/" + doc.path, '_blank')}
                                                        >
                                                            <ExternalLink className="h-3 w-3" />
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-6 w-6"
                                                            onClick={() => {
                                                                const a = document.createElement('a');
                                                                a.href = "/uploads/tendering/" + doc.path;
                                                                a.download = doc.path.split("\\").pop() || doc.docType;
                                                                a.click();
                                                            }}
                                                        >
                                                            <Download className="h-3 w-3" />
                                                        </Button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </TableCell>
                                </TableRow>
                            </>
                        )}

                        {/* Additional Information */}
                        {rfq.docList && (
                            <>
                                <TableRow className="bg-muted/50">
                                    <TableCell colSpan={4} className="font-semibold text-sm">
                                        Additional Information
                                    </TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground align-top">
                                        Other Documents Needed
                                    </TableCell>
                                    <TableCell className="text-sm break-words" colSpan={3}>
                                        <p className="whitespace-pre-wrap">{rfq.docList}</p>
                                    </TableCell>
                                </TableRow>
                            </>
                        )}
                    </TableBody>
                </Table>
            </CardContent>
        </Card>
    );
}

import { useRfqByTenderId } from '@/hooks/api/useRfqs';
import { useRfqResponses } from '@/hooks/api/useRfqResponses';
import { RfqResponseDetailAccordion } from '@/modules/tendering/rfq-response/components/RfqResponseDetailAccordion';
import { useMemo } from 'react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { useTenderApproval } from '@/hooks/api/useTenderApprovals';
import { compareRfqBatchOrder } from '@/modules/tendering/rfqs/helpers/rfqBatch';

/** Local component for RFQ item with its responses (from RfqShowPage) */
function RfqItemWithResponses({
    rfq,
    index,
    responseHref,
}: {
    rfq: Rfq;
    index: number;
    responseHref?: (rfqId: number) => string;
}) {
    const navigate = useNavigate();
    const { data: rfqResponsesData, isLoading: rfqResponsesLoading } = useRfqResponses(rfq.id);
    if (!rfq) return null;

    const rfqResponses = rfqResponsesData?.currentRfqResponses ?? [];

    const groupedResponses = useMemo(() => {
        const groups: Record<string, typeof rfqResponses> = {};
        rfqResponses.forEach(res => {
            const org = res.organizationName || 'Other';
            if (!groups[org]) groups[org] = [];
            groups[org].push(res);
        });
        return groups;
    }, [rfqResponses]);

    return (
        <Accordion type="single" collapsible defaultValue="request" className="w-full border rounded-lg bg-card overflow-hidden shadow-sm">
            <AccordionItem value="request" className="border-b-0">
                <AccordionTrigger className="px-4 py-2 hover:no-underline hover:bg-muted/30 transition-colors">
                    <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="rounded-sm font-bold text-[10px]">
                            RFQ BATCH #{index}
                        </Badge>
                        <span className="text-xs font-semibold">
                           {rfq.itemName || 'RFQ Details'}
                        </span>
                        {rfq.createdAt && (
                            <span className="text-[10px] text-muted-foreground">
                                sent {formatDate(rfq.createdAt)}
                            </span>
                        )}
                        {rfq.dueDate && (
                            <span className="text-[10px] text-muted-foreground">
                                · due {formatDate(rfq.dueDate)}
                            </span>
                        )}
                        <span className="text-[10px] text-muted-foreground italic">
                            (ID: #{rfq.id})
                        </span>
                        {rfqResponses.length > 0 && (
                             <Badge variant="secondary" className="text-[10px] ml-2 px-1.5 h-4">
                                {rfqResponses.length} {rfqResponses.length === 1 ? 'Response' : 'Responses'}
                             </Badge>
                        )}
                    </div>
                </AccordionTrigger>
                <AccordionContent className="px-4 pb-4 pt-2 border-t">
                    <div className="space-y-4 mt-2">
                        <RfqView rfq={rfq} />
                        <div className="flex items-center justify-between mt-4">
                            <h3 className="text-[11px] font-bold uppercase tracking-tight text-muted-foreground">Responses</h3>
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() => navigate((responseHref ?? paths.tendering.rfqsResponseNew)(rfq.id))}
                            >
                                <Plus className="mr-1 h-3.5 w-3.5" />
                                Record Response
                            </Button>
                        </div>

                        <div className="space-y-2">
                            {rfqResponsesLoading ? (
                                <div className="flex items-center justify-center py-4 text-muted-foreground text-xs">
                                    Loading responses…
                                </div>
                            ) : rfqResponses.length === 0 ? (
                                <div className="flex flex-col items-center justify-center p-2 bg-muted/10 border border-dashed rounded-lg text-muted-foreground w-full">
                                    <p className="text-xs">No responses yet</p>
                                </div>
                            ) : (
                                Object.entries(groupedResponses).map(([orgName, responses]) => (
                                    <div key={orgName} className="space-y-1">
                                        <div className="flex items-center gap-2 px-1">
                                            <Badge variant="secondary" className="px-2 py-0.5 text-[10px] font-semibold">
                                                {orgName}
                                            </Badge>
                                            <div className="h-[1px] flex-1 bg-border/60" />
                                        </div>
                                        <div className="space-y-2">
                                            {responses.map((res) => (
                                                <RfqResponseDetailAccordion
                                                    key={res.id}
                                                    responseSummary={res}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </AccordionContent>
            </AccordionItem>
        </Accordion>
    );
}

/**
 * Renders an ordered list of RFQ batches with their responses.
 * Used by both the Tendering tender page and the Operations project dashboard.
 */
export function RfqList({
    rfqs,
    responseHref,
    emptyMessage = 'No RFQ available yet.',
}: {
    rfqs: Rfq[] | undefined | null;
    responseHref?: (rfqId: number) => string;
    emptyMessage?: string;
}) {
    // Keep batch numbering consistent with buildRfqBatches (earliest createdAt, then ID).
    const orderedRfqs = useMemo(() => [...(rfqs ?? [])].sort(compareRfqBatchOrder), [rfqs]);

    if (orderedRfqs.length === 0) {
        return (
            <Card>
                <CardContent className="pt-0">
                    <div className="flex flex-col items-center justify-center py-6 text-muted-foreground">
                        <FileText className="h-8 w-8 mb-2 opacity-50" />
                        <p className="text-sm">{emptyMessage}</p>
                    </div>
                </CardContent>
            </Card>
        );
    }

    return (
        <div className="space-y-4">
            {orderedRfqs.map((rfq, index) => (
                <RfqItemWithResponses
                    key={rfq.id}
                    rfq={rfq}
                    index={index + 1}
                    responseHref={responseHref}
                />
            ))}
        </div>
    );
}

/** Self-fetching section that renders multiple RFQs + Responses */
export function RfqSection({ tenderId }: { tenderId: number | null }) {
    const { data: approvalData } = useTenderApproval(tenderId);
    const { data: rfqData, isLoading } = useRfqByTenderId(tenderId);

    if (!approvalData?.rfqRequired) {
        return (
            <Card>
                <CardContent className="pt-0">
                    <div className="flex flex-col items-center justify-center py-6 text-muted-foreground">
                        <FileText className="h-8 w-8 mb-2 opacity-50" />
                        <p className="text-sm">RFQ not required for this tender.</p>
                    </div>
                </CardContent>
            </Card>
        );
    }

    if (isLoading) {
        return (
            <Card>
                <CardContent className="pt-0">
                    <div className="space-y-2">
                        {Array.from({ length: 4 }).map((_, i) => (
                            <Skeleton key={i} className="h-10 w-full" />
                        ))}
                    </div>
                </CardContent>
            </Card>
        );
    }

    return <RfqList rfqs={rfqData} emptyMessage="No RFQ available for this tender yet." />;
}
