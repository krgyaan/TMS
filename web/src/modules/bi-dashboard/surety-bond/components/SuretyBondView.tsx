import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { Eye, FileText, Receipt, Shield } from 'lucide-react';
import { formatDate, formatDateTime } from '@/hooks/useFormatedDate';
import { formatINR } from '@/hooks/useINRFormatter';
import { fileUploadService } from '@/services/api/file-upload.service';
import type { SuretyBondViewData } from '../helpers/suretyBond.types';

type SuretyBondViewDataLike = Partial<SuretyBondViewData>;

const STATUS_LABELS: Record<string, string> = {
    PENDING: 'Pending',
    ACCOUNTS_FORM_ACCEPTED: 'Accepted',
    ACCOUNTS_FORM_REJECTED: 'Rejected',
    PAYMENT_DONE: 'Payment Done',
    'Payment Done': 'Payment Done',
    CANCELLED: 'Cancelled',
};

const formatStatus = (status: string | null | undefined): string => {
    if (!status) return '—';
    return STATUS_LABELS[status] ?? status.replaceAll('_', ' ');
};

const DOCUMENT_FIELDS: Array<[keyof SuretyBondViewData, string]> = [
    ['nbiDocument', 'NBI Document'],
    ['indemnityAgreement', 'Indemnity Agreement'],
    ['suretyAuthorizationLetter', 'Surety Authorization Letter'],
    ['suretyProposal', 'Surety Proposal'],
    ['suretyBond', 'Surety Bond'],
];

const toDocList = (value: unknown): string[] => {
    if (!value) return [];
    if (Array.isArray(value)) {
        return value.filter((entry): entry is string => typeof entry === 'string');
    }
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            if (Array.isArray(parsed)) {
                return parsed.filter((entry): entry is string => typeof entry === 'string');
            }
        } catch {
            // Not JSON — treat as a single path.
        }
        return [value];
    }
    return [];
};

const fileNameFromPath = (path: string): string => {
    const name = path.split('/').pop() || path;
    try {
        return decodeURIComponent(name);
    } catch {
        return name;
    }
};

function DocumentLinks({ paths }: { paths: string[] }) {
    if (paths.length === 0) return <span className="text-muted-foreground">Not Uploaded</span>;
    return (
        <div className="space-y-1">
            {paths.map((path, index) => (
                <a
                    key={`${path}-${index}`}
                    href={fileUploadService.getFileUrl(path)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                    <Eye className="h-3 w-3" /> {fileNameFromPath(path)}
                </a>
            ))}
        </div>
    );
}

function SectionHeader({ title, icon: Icon }: { title: string; icon?: React.ComponentType<{ className?: string }> }) {
    return (
        <TableRow className="bg-muted/50">
            <TableCell colSpan={4} className="font-semibold text-sm py-2">
                <div className="flex items-center gap-2">
                    {Icon && <Icon className="h-4 w-4" />}
                    {title}
                </div>
            </TableCell>
        </TableRow>
    );
}

function FieldRow({ label, value, fullWidth = false }: { label: string; value: React.ReactNode; fullWidth?: boolean }) {
    return (
        <TableRow className="hover:bg-muted/30 transition-colors">
            <TableCell className="text-sm font-medium text-muted-foreground w-1/4">{label}</TableCell>
            <TableCell
                className={`text-sm ${fullWidth ? 'col-span-3' : 'w-3/4'} whitespace-normal [overflow-wrap:anywhere]`}
                colSpan={fullWidth ? undefined : 3}
            >
                {value || '—'}
            </TableCell>
        </TableRow>
    );
}

function DataRow({ label1, value1, label2, value2 }: {
    label1: string;
    value1: React.ReactNode;
    label2?: string;
    value2?: React.ReactNode;
}) {
    return (
        <TableRow className="hover:bg-muted/30 transition-colors">
            <TableCell className="text-sm font-medium text-muted-foreground w-1/4">{label1}</TableCell>
            <TableCell className={`text-sm ${label2 ? 'w-1/4' : 'col-span-3'} whitespace-normal [overflow-wrap:anywhere]`} colSpan={label2 ? undefined : 3}>
                {value1 || '—'}
            </TableCell>
            {label2 ? (
                <>
                    <TableCell className="text-sm font-medium text-muted-foreground w-1/4">{label2}</TableCell>
                    <TableCell className="text-sm w-1/4 whitespace-normal [overflow-wrap:anywhere]">{value2 || '—'}</TableCell>
                </>
            ) : null}
        </TableRow>
    );
}

const formatMoney = (value: number | null | undefined): React.ReactNode =>
    value != null ? formatINR(Number(value)) : '—';

interface SuretyBondViewProps {
    data?: SuretyBondViewDataLike | null;
    isLoading?: boolean;
    className?: string;
}

export function SuretyBondView({ data, className = '' }: SuretyBondViewProps) {
    if (!data) return null;

    const isOnline = data.bondType === 'ONLINE';
    const documents = DOCUMENT_FIELDS.map(([key, label]) => ({
        label,
        files: toDocList(data[key]),
    }));

    return (
        <Card className={className}>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Shield className="h-5 w-5" />
                    Surety Bond Details
                </CardTitle>
            </CardHeader>
            <CardContent>
                <Table>
                    <TableBody>
                        <SectionHeader title="Request Form" icon={FileText} />
                        <DataRow
                            label1="Amount"
                            value1={<span className="font-semibold">{formatMoney(data.amount)}</span>}
                            label2="Status"
                            value2={<Badge variant="outline">{formatStatus(data.status)}</Badge>}
                        />
                        <DataRow
                            label1="Bond Type"
                            value1={
                                data.bondType
                                    ? <Badge variant={isOnline ? 'default' : 'secondary'}>{data.bondType}</Badge>
                                    : '—'
                            }
                            label2="Purpose"
                            value2={data.requestPurpose || '—'}
                        />
                        <DataRow
                            label1="Tender Name"
                            value1={data.tenderName || '—'}
                            label2="Tender No"
                            value2={data.tenderNo || '—'}
                        />
                        <DataRow
                            label1="Requested By"
                            value1={data.requestedByName || '—'}
                            label2="Requested Date"
                            value2={data.requestCreatedAt ? formatDateTime(data.requestCreatedAt) : '—'}
                        />
                        {isOnline && (
                            <FieldRow
                                label="Payment Link"
                                fullWidth
                                value={
                                    data.paymentLink ? (
                                        <a
                                            href={data.paymentLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-600 hover:underline break-all"
                                        >
                                            {data.paymentLink}
                                        </a>
                                    ) : '—'
                                }
                            />
                        )}

                        <SectionHeader title="Bond Details" icon={Shield} />
                        <DataRow
                            label1="Application No."
                            value1={data.applicationNo || '—'}
                            label2="Bond No."
                            value2={data.bondNo || '—'}
                        />
                        <DataRow
                            label1="Bond Start Date"
                            value1={data.bondStartDate ? formatDate(data.bondStartDate) : '—'}
                            label2="Bond End Date"
                            value2={data.bondEndDate ? formatDate(data.bondEndDate) : '—'}
                        />
                        <DataRow
                            label1="Bond Validity (Days)"
                            value1={data.bondValidity != null ? `${data.bondValidity} days` : '—'}
                        />

                        {(data.utr || data.paymentDateTime || data.processedByName) && (
                            <>
                                <SectionHeader title="Accounts Action" icon={Receipt} />
                                <DataRow
                                    label1="Payment Date & Time"
                                    value1={data.paymentDateTime ? formatDateTime(data.paymentDateTime) : '—'}
                                    label2="UTR"
                                    value2={data.utr || '—'}
                                />
                                <DataRow
                                    label1="Processed By"
                                    value1={data.processedByName || '—'}
                                    label2="Processed At"
                                    value2={data.processedAt ? formatDateTime(data.processedAt) : '—'}
                                />
                            </>
                        )}

                        <SectionHeader title="Charges" icon={Receipt} />
                        <DataRow
                            label1="Net Premium Amount"
                            value1={formatMoney(data.totalCharges)}
                            label2="Stamp Charges"
                            value2={formatMoney(data.stampCharges)}
                        />
                        <DataRow
                            label1="Premium Charges"
                            value1={formatMoney(data.premiumCharges)}
                            label2="Processing Charges"
                            value2={formatMoney(data.processingCharges)}
                        />

                        <SectionHeader title="Documents" icon={FileText} />
                        {documents.map((doc) => (
                            <FieldRow
                                key={doc.label}
                                label={doc.label}
                                value={<DocumentLinks paths={doc.files} />}
                                fullWidth
                            />
                        ))}
                    </TableBody>
                </Table>
            </CardContent>
        </Card>
    );
}
