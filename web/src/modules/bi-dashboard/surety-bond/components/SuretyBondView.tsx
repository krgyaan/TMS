import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table';
import { formatDate, formatDateTime } from '@/hooks/useFormatedDate';
import { formatINR } from '@/hooks/useINRFormatter';
import { Shield } from 'lucide-react';
import type { SuretyBondViewData } from '../helpers/suretyBond.types';

function SectionHeader({ title }: { title: string }) {
    return (
        <TableRow className="bg-muted/50">
            <TableCell colSpan={4} className="font-semibold text-sm py-2">
                {title}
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
                {value ?? '—'}
            </TableCell>
        </TableRow>
    );
}

const DOCUMENT_FIELDS: Array<[keyof SuretyBondViewData, string]> = [
    ['nbiDocument', 'NBI Document'],
    ['indemnityAgreement', 'Indemnity Agreement'],
    ['suretyAuthorizationLetter', 'Surety Authorization Letter'],
    ['suretyProposal', 'Surety Proposal'],
    ['suretyBond', 'Surety Bond'],
];

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

export function SuretyBondView({ data }: { data?: SuretyBondViewData | null }) {
    if (!data) return null;

    const isOnline = data.bondType === 'ONLINE';
    const documents = DOCUMENT_FIELDS.map(([key, label]) => ({
        label,
        files: Array.isArray(data[key]) ? (data[key] as string[]) : [],
    })).filter((doc) => doc.files.length > 0);

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Shield className="h-5 w-5" />
                    Surety Bond Details
                </CardTitle>
            </CardHeader>
            <CardContent>
                <Table>
                    <TableBody>
                        <SectionHeader title="Basic Information" />
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground w-1/4">Amount</TableCell>
                            <TableCell className="text-sm font-semibold w-1/4">
                                {data.amount ? formatINR(Number(data.amount)) : '—'}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Bond Type</TableCell>
                            <TableCell className="text-sm">
                                {data.bondType ? (
                                    <Badge variant={isOnline ? 'default' : 'secondary'}>{data.bondType}</Badge>
                                ) : '—'}
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">Status</TableCell>
                            <TableCell className="text-sm">
                                <Badge variant="outline">{data.status || '—'}</Badge>
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Purpose</TableCell>
                            <TableCell className="text-sm">{data.requestPurpose || '—'}</TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">Tender Name</TableCell>
                            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                {data.tenderName || '—'}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Tender No</TableCell>
                            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                {data.tenderNo || '—'}
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">Requested By</TableCell>
                            <TableCell className="text-sm">{data.requestedByName || '—'}</TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Requested Date</TableCell>
                            <TableCell className="text-sm">
                                {data.requestCreatedAt ? formatDateTime(data.requestCreatedAt) : '—'}
                            </TableCell>
                        </TableRow>
                        {isOnline && (
                            <TableRow className="hover:bg-muted/30 transition-colors">
                                <TableCell className="text-sm font-medium text-muted-foreground">Payment Link</TableCell>
                                <TableCell colSpan={3} className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                    {data.paymentLink ? (
                                        <a
                                            href={data.paymentLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-primary underline break-all"
                                        >
                                            {data.paymentLink}
                                        </a>
                                    ) : '—'}
                                </TableCell>
                            </TableRow>
                        )}

                        <SectionHeader title="Bond Details" />
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">Application No.</TableCell>
                            <TableCell className="text-sm">{data.applicationNo || '—'}</TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Bond No.</TableCell>
                            <TableCell className="text-sm">{data.bondNo || '—'}</TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">Bond Start Date</TableCell>
                            <TableCell className="text-sm">{data.bondStartDate ? formatDate(data.bondStartDate) : '—'}</TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Bond End Date</TableCell>
                            <TableCell className="text-sm">{data.bondEndDate ? formatDate(data.bondEndDate) : '—'}</TableCell>
                        </TableRow>

                        <SectionHeader title="Charges" />
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">Total Charges</TableCell>
                            <TableCell className="text-sm">
                                {data.totalCharges != null ? formatINR(Number(data.totalCharges)) : '—'}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Stamp Charges</TableCell>
                            <TableCell className="text-sm">
                                {data.stampCharges != null ? formatINR(Number(data.stampCharges)) : '—'}
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">Premium Charges</TableCell>
                            <TableCell className="text-sm">
                                {data.premiumCharges != null ? formatINR(Number(data.premiumCharges)) : '—'}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">Processing Charges</TableCell>
                            <TableCell className="text-sm">
                                {data.processingCharges != null ? formatINR(Number(data.processingCharges)) : '—'}
                            </TableCell>
                        </TableRow>

                        {documents.length > 0 && (
                            <>
                                <SectionHeader title="Documents" />
                                {documents.map((doc) => (
                                    <FieldRow
                                        key={doc.label}
                                        label={doc.label}
                                        value={doc.files.map(fileName).join(', ')}
                                        fullWidth
                                    />
                                ))}
                            </>
                        )}
                    </TableBody>
                </Table>
            </CardContent>
        </Card>
    );
}
