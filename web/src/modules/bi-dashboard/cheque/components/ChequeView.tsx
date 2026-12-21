import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableRow, TableCell } from '@/components/ui/table';
import { Receipt, Eye } from 'lucide-react';
import { formatINR } from '@/hooks/useINRFormatter';
import { formatDate, formatDateTime } from '@/hooks/useFormatedDate';
import { fileUploadService } from '@/services/api/file-upload.service';
import { paymentRequestsService } from '@/services/api/payment-requests.service';

interface ChequeViewProps {
    data: any;
    isLoading?: boolean;
    className?: string;
}

const FileLink = ({ file, instrumentId }: { file?: string; instrumentId?: number }) => {
    if (!file) return <span className="text-muted-foreground">Not Uploaded</span>;

    if (instrumentId) {
        return (
            <div className="flex gap-3 items-center">
                <a
                    href={paymentRequestsService.getInstrumentPdfUrl(instrumentId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-primary hover:underline"
                >
                    <Eye className="h-4 w-4" />
                    {'View'}
                </a>
            </div>
        );
    }

    const values = file.split(',').map((value) => value.trim()).filter(Boolean);
    const filePaths = values.filter((value) => value.includes('/'));

    if (filePaths.length === 0) {
        return <span className="text-sm">{file}</span>;
    }

    return (
        <div className="flex flex-wrap gap-3 items-center">
            {filePaths.map((filePath, index) => (
                <a
                    key={filePath}
                    href={fileUploadService.getFileUrl(filePath)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-primary hover:underline"
                >
                    <Eye className="h-4 w-4" />
                    {filePaths.length > 1 ? `View ${index + 1}` : 'View'}
                </a>
            ))}
        </div>
    );
};

export function ChequeView({
    data,
    isLoading = false,
    className = '',
}: ChequeViewProps) {
    if (isLoading) {
        return (
            <Card className={className}>
                <CardHeader>
                    <Skeleton className="h-8 w-48" />
                </CardHeader>
                <CardContent>
                    <div className="space-y-4">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <Skeleton key={i} className="h-12 w-full" />
                        ))}
                    </div>
                </CardContent>
            </Card>
        );
    }

    if (!data) {
        return null;
    }

    const isDdCreated = (linkedDdStatus?: string | null): boolean =>
        !!linkedDdStatus && linkedDdStatus !== 'PENDING' && linkedDdStatus !== 'ACCOUNTS_FORM_REJECTED';

    const getExpiryStatus = (dueDate: string | null, chequeReason: string | null, linkedDdStatus?: string | null): string | null => {
        if (chequeReason === 'DD') return isDdCreated(linkedDdStatus) ? 'DD Created' : 'DD Requested';
        if (chequeReason === 'FDR') return 'FDR Created';
        if (!dueDate) return 'No date';
        const expiryDate = new Date(new Date(dueDate).getTime() + 3 * 30 * 24 * 60 * 60 * 1000);
        return expiryDate < new Date() ? 'Expired' : 'Valid';
    };

    const expiryStatus = getExpiryStatus(data.dueDate, data.chequeReason, data.linkedDdStatus);

    const isProjectCheque = Boolean(data.projectId) || data.requestType === 'Other Than Tender';
    const projectName = data.projectMasterName || data.projectName;
    const isVwoPayment = data.paymentAgainst === 'vwo' || (!data.poNumber && Boolean(data.woNumber));
    const paymentAgainstLabels: Record<string, string> = {
        po: 'Purchase Order (PO)',
        vwo: 'Vendor Work Order (VWO)',
    };
    const paymentAgainstLabel = data.paymentAgainst
        ? (paymentAgainstLabels[data.paymentAgainst] || data.paymentAgainst)
        : '—';
    const poOrWoNumber = isVwoPayment
        ? (data.woNumber || data.poNumber)
        : (data.poNumber || data.woNumber);
    const deliveryMethodLabel = data.deliveryMethod
        ? data.deliveryMethod.charAt(0).toUpperCase() + data.deliveryMethod.slice(1).toLowerCase()
        : null;

    const getChequeStatus = (status: string | null): string => {
        if (status === 'ACCOUNTS_FORM_ACCEPTED') {
            return 'Cheque Created';
        }
        const map: Record<string, string> = {
            PENDING: 'Pending',
            ACCOUNTS_FORM_REJECTED: 'Cheque Rejected',
            FOLLOWUP_INITIATED: 'Followup Initiated',
            STOP_REQUESTED: 'Cheque Stopped via Bank',
            DEPOSITED_IN_BANK: 'Deposited in Bank',
            PAID_VIA_BANK_TRANSFER: 'Paid via Bank Transfer',
            CANCELLED_TORN: 'Returned/Cancelled/Torn by Party',
        };
        return map[status as string] || status || 'Pending';
    };

    return (
        <Card className={className}>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Receipt className="h-5 w-5" />
                        Cheque Details
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableBody>
                            {/* Basic Information */}
                            <TableRow className="bg-muted/50">
                                <TableCell colSpan={4} className="font-semibold text-sm">
                                    Basic Information
                                </TableCell>
                            </TableRow>
                            {isProjectCheque ? (
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Project Name
                                    </TableCell>
                                    <TableCell className="text-sm font-semibold">
                                        {projectName || '—'}
                                    </TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Project Code
                                    </TableCell>
                                    <TableCell className="text-sm font-semibold">
                                        {data.projectCode || '—'}
                                    </TableCell>
                                </TableRow>
                            ) : (
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Tender Number
                                    </TableCell>
                                    <TableCell className="text-sm font-semibold">
                                        {data.tenderNo}
                                    </TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Tender Name
                                    </TableCell>
                                    <TableCell className="text-sm font-semibold">
                                        {data.tenderName}
                                    </TableCell>
                                </TableRow>
                            )}
                            <TableRow className="hover:bg-muted/30 transition-colors">
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Requested By
                                </TableCell>
                                <TableCell className="text-sm">
                                    {data.requestedByName || '—'}
                                </TableCell>
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Requested Date
                                </TableCell>
                                <TableCell className="text-sm">
                                    {formatDateTime(data.requestCreatedAt)}
                                </TableCell>
                            </TableRow>
                            <TableRow className="hover:bg-muted/30 transition-colors">
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Cheque in Favour of
                                </TableCell>
                                <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                    {data.payeeName || data.favouring || '—'}
                                </TableCell>
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Amount
                                </TableCell>
                                <TableCell className="text-sm font-semibold">
                                    {data.amount ? formatINR(Number(data.amount)) : '—'}
                                </TableCell>
                            </TableRow>
                            <TableRow className="hover:bg-muted/30 transition-colors">
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Status
                                </TableCell>
                                <TableCell className="text-sm">
                                    <Badge variant="outline">{getChequeStatus(data.status || data.chequeStatus)}</Badge>
                                </TableCell>
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Purpose
                                </TableCell>
                                <TableCell className="text-sm">
                                    {data.chequeReason || data.purpose || data.requestPurpose || '—'}
                                </TableCell>
                            </TableRow>

                            {/* Project Payment Details */}
                            {isProjectCheque && (
                                <>
                                    <TableRow className="bg-muted/50">
                                        <TableCell colSpan={4} className="font-semibold text-sm">
                                            Project Payment Details
                                        </TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">
                                            Payment Against
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            {paymentAgainstLabel}
                                        </TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">
                                            {isVwoPayment ? 'VWO No.' : 'PO No.'}
                                        </TableCell>
                                        <TableCell className="text-sm font-semibold">
                                            {poOrWoNumber || '—'}
                                        </TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">
                                            Handover To
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            {data.handoverTo || '—'}
                                        </TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">
                                            Delivery Method
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            {deliveryMethodLabel || '—'}
                                        </TableCell>
                                    </TableRow>
                                </>
                            )}

                            {/* Cheque Details */}
                            <TableRow className="bg-muted/50">
                                <TableCell colSpan={4} className="font-semibold text-sm">
                                    Cheque Details
                                </TableCell>
                            </TableRow>
                            <TableRow className="hover:bg-muted/30 transition-colors">
                                <TableCell className="text-sm font-medium text-muted-foreground w-1/4">
                                    Cheque No
                                </TableCell>
                                <TableCell className="text-sm font-semibold w-1/4">
                                    {data.chequeNo || '—'}
                                </TableCell>
                                <TableCell className="text-sm font-medium text-muted-foreground w-1/4">
                                    Cheque Date
                                </TableCell>
                                <TableCell className="text-sm w-1/4">
                                    {data.chequeDate ? formatDate(data.chequeDate) : '—'}
                                </TableCell>
                            </TableRow>
                            <TableRow className="hover:bg-muted/30 transition-colors">
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Account to be debited from
                                </TableCell>
                                <TableCell className="text-sm">
                                    {data.bankName || '—'}
                                </TableCell>
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Cheque Needed In
                                </TableCell>
                                <TableCell className="text-sm">
                                    {data.chequeNeeds ? `${data.chequeNeeds} Hours` : '—'}
                                </TableCell>
                            </TableRow>
                            <TableRow className="hover:bg-muted/30 transition-colors">
                                <TableCell className="text-sm font-medium text-muted-foreground">
                                    Expiry Status
                                </TableCell>
                                <TableCell className="text-sm">
                                    {expiryStatus === 'No date' ? (
                                        <Badge variant="secondary">No date</Badge>
                                    ) : expiryStatus === 'Expired' ? (
                                        <Badge variant="destructive">Expired</Badge>
                                    ) : expiryStatus ? (
                                        <Badge variant="default">{expiryStatus}</Badge>
                                    ) : '—'}
                                </TableCell>
                                <TableCell colSpan={2} />
                            </TableRow>
                            {(data.chequeRemarks || data.requestRemarks) && (
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Remarks
                                    </TableCell>
                                    <TableCell colSpan={3} className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                        {data.chequeRemarks || data.requestRemarks}
                                    </TableCell>
                                </TableRow>
                            )}
                            {data.rejectionReason && (
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Rejection Reason
                                    </TableCell>
                                    <TableCell colSpan={3} className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                        {data.rejectionReason}
                                    </TableCell>
                                </TableRow>
                            )}
                            {data.generatedPdf && (
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">
                                        Receiving PDF
                                    </TableCell>
                                    <TableCell className="text-sm">
                                        <FileLink file={data.generatedPdf} instrumentId={data.instrumentId ?? data.id} />
                                    </TableCell>
                                    <TableCell colSpan={2} />
                                </TableRow>
                            )}

                            {/* Handover/Confirmation Details */}
                            {(data.handover || data.confirmation || data.reference) && (
                                <>
                                    <TableRow className="bg-muted/50">
                                        <TableCell colSpan={4} className="font-semibold text-sm">
                                            Handover/Confirmation Details
                                        </TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">
                                            Receiving of the cheque handed over
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            <FileLink file={data.handover} />
                                        </TableCell>
                                        <TableCell className="text-sm font-medium text-muted-foreground">
                                            Positive pay confirmation copy
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            <FileLink file={data.confirmation} />
                                        </TableCell>
                                    </TableRow>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                        <TableCell className="text-sm font-medium text-muted-foreground">
                                            Soft copy of Cheque
                                        </TableCell>
                                        <TableCell className="text-sm">
                                            <FileLink file={data.chequeImagePath} />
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
