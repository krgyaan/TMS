import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableRow, TableCell } from '@/components/ui/table';
import { FileText, Receipt, Users, Eye } from 'lucide-react';
import { formatINR } from '@/hooks/useINRFormatter';
import { formatDate, formatDateTime } from '@/hooks/useFormatedDate';
import { fileUploadService } from '@/services/api/file-upload.service';
import type { DDFollowupData } from '../helpers/demandDraft.types';

const docUrl = (doc: string): string =>
    doc.includes("/") ? fileUploadService.getFileUrl(doc) : `/uploads/courier/${doc}`;

function DocLinks({ value }: { value?: string | null }) {
    if (!value) return <span className="text-muted-foreground">Not Uploaded</span>;
    const files = value.split(',').map((v) => v.trim()).filter(Boolean);
    if (files.length === 0) return <span className="text-muted-foreground">Not Uploaded</span>;
    return (
        <div className="flex flex-wrap gap-3">
            {files.map((file, index) => (
                <a
                    key={`${file}-${index}`}
                    href={fileUploadService.getFileUrl(file)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                    <Eye className="h-3 w-3" /> {files.length > 1 ? `View ${index + 1}` : 'View'}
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
            <TableCell className="text-sm font-medium text-muted-foreground w-1/4">
                {label}
            </TableCell>
            <TableCell className={`text-sm ${fullWidth ? 'col-span-3' : 'w-3/4'} whitespace-normal [overflow-wrap:anywhere]`} colSpan={fullWidth ? undefined : 3}>
                {value || '—'}
            </TableCell>
        </TableRow>
    );
}

const formatDdNeeds = (value: string | number | null | undefined): string => {
    if (value === null || value === undefined || value === '') return '—';
    return String(value) === 'TENDER_DUE' ? 'Tender Due Date' : `${value} Hours`;
};

function EmptyState({ message }: { message: string }) {
    return (
        <TableRow className="hover:bg-muted/30 transition-colors">
            <TableCell colSpan={4} className="text-sm text-muted-foreground italic py-2">
                {message}
            </TableCell>
        </TableRow>
    );
}

function CourierAddressBlock({ addressJson, address }: { addressJson: Record<string, any> | null | undefined; address: string | null | undefined }) {
    if (addressJson) {
        return (
            <div className="space-y-0.5">
                <div><span className="font-medium">Name:</span> {addressJson.name || '—'}</div>
                {addressJson.phone && <div><span className="font-medium">Phone:</span> {addressJson.phone}</div>}
                <div><span className="font-medium">Address:</span> {[addressJson.line1, addressJson.line2].filter(Boolean).join(', ') || '—'}</div>
                <div>
                    {[addressJson.city, addressJson.state].filter(Boolean).join(', ')}
                    {addressJson.pincode ? ` - ${addressJson.pincode}` : ''}
                </div>
            </div>
        );
    }
    return <pre className="whitespace-pre-wrap">{address || '—'}</pre>;
}

function CourierDetailsBlock({ details }: { details: any }) {
    if (!details) return <span className="text-muted-foreground italic">Not available</span>;
    return (
        <div className="space-y-0.5">
            <div><span className="font-medium">Organisation:</span> {details.toOrg || '—'}</div>
            <div><span className="font-medium">Contact:</span> {details.toName || '—'} {details.toMobile ? `(${details.toMobile})` : ''}</div>
            <div><span className="font-medium">Address:</span> {details.toAddr || '—'} {details.toPin ? `- ${details.toPin}` : ''}</div>
            <div><span className="font-medium">Provider:</span> {details.courierProvider || '—'}</div>
            <div><span className="font-medium">Status:</span> {details.courierStatusName || details.status || '—'}</div>
            {details.trackingNumber && <div><span className="font-medium">Tracking:</span> {details.trackingNumber}</div>}
            {details.docketNo && <div><span className="font-medium">Docket No:</span> {details.docketNo}</div>}
            {details.docketSlip && (
                <div>
                    <span className="font-medium">Docket Slip:</span>{' '}
                    <a href={docUrl(details.docketSlip)} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" /> View
                    </a>
                </div>
            )}
            {details.deliveryPod && (
                <div>
                    <span className="font-medium">Proof of Delivery:</span>{' '}
                    <a href={docUrl(details.deliveryPod)} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" /> View
                    </a>
                </div>
            )}
            {details.pickupDate && <div><span className="font-medium">Pickup Date:</span> {formatDate(details.pickupDate)}</div>}
            {details.deliveryDate && <div><span className="font-medium">Delivery Date:</span> {formatDate(details.deliveryDate)}</div>}
            {details.courierDocs && details.courierDocs.length > 0 && (
                <div>
                    <span className="font-medium">Courier Docs:</span>
                    <div className="ml-4 space-y-1 mt-1">
                        {details.courierDocs.map((doc: string, i: number) => (
                            <div key={i} className="flex items-center gap-2">
                                <span className="text-sm text-muted-foreground">{doc}</span>
                                <a href={docUrl(doc)} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">
                                    <Eye className="h-3 w-3" /> View
                                </a>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

interface DemandDraftViewProps {
    data: any;
    followupData?: DDFollowupData | null;
    isLoading?: boolean;
    className?: string;
}

export function DemandDraftView({
    data,
    followupData,
    className = '',
}: DemandDraftViewProps) {
    console.log("Demand Draft: ", data);
    if (!data) {
        return null;
    }

    const deriveDdStatus = (s: string | null): string => {
        const map: Record<string, string> = {
            PENDING: 'Pending',
            ACCOUNTS_FORM_ACCEPTED: 'DD Created',
            ACCOUNTS_FORM_REJECTED: 'DD Rejected',
            FOLLOWUP_INITIATED: 'Followup Initiated',
            RETURN_VIA_COURIER: 'Returned via courier',
            RETURN_VIA_BANK_TRANSFER: 'Returned via Bank Transfer',
            SETTLED_WITH_PROJECT: 'Settled with Project Account',
            CANCELLATION_REQUESTED: 'DD Cancellation request sent to branch',
            CANCELLED: 'DD Cancelled at Branch',
        };
        return map[s as string] || s || 'Pending';
    };

    const deriveDdExpiryStatus = (ddDate: string | null): string => {
        if (!ddDate) return 'No date';
        const expiryDate = new Date(new Date(ddDate).getTime() + 3 * 30 * 24 * 60 * 60 * 1000);
        return expiryDate < new Date() ? 'Expired' : 'Valid';
    };

    const status = deriveDdStatus(data.ddStatus || data.status);
    const hasAccountsFormData = data.hasAccountsFormData === true;
    const isAccountsFormRejected = (data.ddStatus === 'ACCOUNTS_FORM_REJECTED' || data.status === 'ACCOUNTS_FORM_REJECTED');
    const expiryStatus = data.ddDate ? deriveDdExpiryStatus(data.ddDate) : null;

    return (
        <Card className={className}>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <FileText className="h-5 w-5" />
                    Demand Draft Details
                </CardTitle>
            </CardHeader>
            <CardContent>
                <Table>
                    <TableBody>
                        {/* Request Form Information */}
                        <SectionHeader title="Request Form" />
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground w-1/4">
                                Amount
                            </TableCell>
                            <TableCell className="text-sm font-semibold w-1/4">
                                {data.amount ? formatINR(Number(data.amount)) : '—'}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Status
                            </TableCell>
                            <TableCell className="text-sm">
                                <Badge variant="outline">{status}</Badge>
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
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                DD Purpose
                            </TableCell>
                            <TableCell className="text-sm">
                                {data.ddPurpose || '—'}
                                {data.ddPurposeReason && (
                                    <div className="text-xs text-muted-foreground mt-0.5">
                                        Reason: {data.ddPurposeReason}
                                    </div>
                                )}
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                DD Needed In
                            </TableCell>
                            <TableCell className="text-sm">
                                {formatDdNeeds(data.ddNeeds || data.courierDeadline)}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Favouring
                            </TableCell>
                            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                {data.favouring || '—'}
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Payable At
                            </TableCell>
                            <TableCell className="text-sm">
                                {data.payableAt || '—'}
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Issue Date
                            </TableCell>
                            <TableCell className="text-sm">
                                {data.issueDate ? formatDate(data.issueDate) : '—'}
                            </TableCell>
                        </TableRow>
                        <TableRow className="hover:bg-muted/30 transition-colors">
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Courier Address
                            </TableCell>
                            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]">
                                <CourierAddressBlock addressJson={data.courierAddressJson} address={data.courierAddress} />
                            </TableCell>
                            <TableCell className="text-sm font-medium text-muted-foreground">
                                Requested By
                            </TableCell>
                            <TableCell className="text-sm">
                                {data.requestedByName || '—'}
                            </TableCell>
                        </TableRow>
                        <FieldRow
                            label="Requested Date"
                            value={data.requestCreatedAt ? formatDateTime(data.requestCreatedAt) : '—'}
                            fullWidth
                        />
                        {data.requestRemarks && (
                            <FieldRow label="Request Remarks" value={data.requestRemarks} fullWidth />
                        )}

                        {/* Accounts Form */}
                        {hasAccountsFormData || data.ddNo ? (
                            <>
                                <SectionHeader title="Accounts Form" icon={FileText} />
                                {isAccountsFormRejected ? (
                                    <>
                                        <FieldRow
                                            label="Status"
                                            value={<Badge variant="destructive">DD Rejected</Badge>}
                                        />
                                        <FieldRow label="Rejection Reason" value={data.rejectionReason || data.ddRemarks} fullWidth />
                                    </>
                                ) : (
                                    <>
                                        <FieldRow
                                            label="Status"
                                            value={<Badge variant="default">DD Created</Badge>}
                                        />
                                        <TableRow className="hover:bg-muted/30 transition-colors">
                                            <TableCell className="text-sm font-medium text-muted-foreground">
                                                DD No
                                            </TableCell>
                                            <TableCell className="text-sm font-semibold">
                                                {data.ddNo || '—'}
                                            </TableCell>
                                            <TableCell className="text-sm font-medium text-muted-foreground">
                                                DD Date
                                            </TableCell>
                                            <TableCell className="text-sm">
                                                {data.ddDate ? formatDate(data.ddDate) : '—'}
                                            </TableCell>
                                        </TableRow>
                                        <FieldRow label="DD Soft Copy" value={<DocLinks value={data.ddCopyPath} />} />
                                        <FieldRow label="Courier Req No" value={data.reqNo} />
                                        <TableRow className="hover:bg-muted/30 transition-colors">
                                            <TableCell className="text-sm font-medium text-muted-foreground">
                                                Courier Details
                                            </TableCell>
                                            <TableCell className="text-sm whitespace-normal [overflow-wrap:anywhere]" colSpan={3}>
                                                <CourierDetailsBlock details={data.courierDetails} />
                                            </TableCell>
                                        </TableRow>
                                        <FieldRow label="Remarks" value={data.ddRemarks} fullWidth />
                                    </>
                                )}
                            </>
                        ) : null}

                        {/* Initiate Followup */}
                        {followupData ? (
                            <>
                                <SectionHeader title="Initiate Followup" icon={Users} />
                                <FieldRow label="Organisation Name" value={followupData.organisationName || '—'} />
                                {followupData.contacts && followupData.contacts.length > 0 ? (
                                    followupData.contacts.map((contact: any, index: number) => (
                                        <FieldRow
                                            key={index}
                                            label={`Contact ${index + 1}`}
                                            value={`${contact.name}${contact.phone ? ` - ${contact.phone}` : ''}${contact.email ? ` (${contact.email})` : ''}`}
                                        />
                                    ))
                                ) : (
                                    <EmptyState message="No contacts added" />
                                )}
                                <FieldRow label="Follow-up Start Date" value={followupData.followupStartDate ? formatDate(followupData.followupStartDate) : '—'} />
                                <FieldRow label="Frequency" value={followupData.frequency} />
                            </>
                        ) : null}
                    </TableBody>
                </Table>

                {/* Linked Cheque */}
                {data.linkedCheque && (
                    <div className="mt-6 border-t pt-4">
                        <h4 className="text-sm font-semibold mb-3 flex items-center gap-2">
                            <Receipt className="h-4 w-4" />
                            Linked Cheque
                        </h4>
                        <Table>
                            <TableBody>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Cheque No</TableCell>
                                    <TableCell className="text-sm font-semibold">{data.linkedCheque.chequeNo || '—'}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Cheque Date</TableCell>
                                    <TableCell className="text-sm">{data.linkedCheque.chequeDate ? formatDate(data.linkedCheque.chequeDate) : '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Bank Name</TableCell>
                                    <TableCell className="text-sm">{data.linkedCheque.bankName || '—'}</TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Amount</TableCell>
                                    <TableCell className="text-sm font-semibold">{data.linkedCheque.amount ? formatINR(Number(data.linkedCheque.amount)) : '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Status</TableCell>
                                    <TableCell><Badge variant="outline">{data.linkedCheque.status || '—'}</Badge></TableCell>
                                    <TableCell className="text-sm font-medium text-muted-foreground">Favouring</TableCell>
                                    <TableCell className="text-sm">{data.linkedCheque.favouring || '—'}</TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Soft Copy of Cheque</TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        <DocLinks value={data.linkedCheque.chequeImagePath} />
                                    </TableCell>
                                </TableRow>
                                <TableRow className="hover:bg-muted/30 transition-colors">
                                    <TableCell className="text-sm font-medium text-muted-foreground">Receiving of Cheque handed over</TableCell>
                                    <TableCell className="text-sm" colSpan={3}>
                                        <DocLinks value={data.linkedCheque.handover} />
                                    </TableCell>
                                </TableRow>
                            </TableBody>
                        </Table>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
