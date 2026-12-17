import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableRow, TableCell } from '@/components/ui/table';
import { Shield, Eye } from 'lucide-react';
import { formatINR } from '@/hooks/useINRFormatter';
import { formatDate, formatDateTime } from '@/hooks/useFormatedDate';
import { fileUploadService } from '@/services/api/file-upload.service';

const parseFilePaths = (file?: string | string[] | null): string[] => {
    if (!file) return [];
    if (Array.isArray(file)) {
        return file.filter((p): p is string => typeof p === 'string');
    }
    try {
        const parsed: unknown = JSON.parse(file);
        if (Array.isArray(parsed)) {
            return parsed.filter((p): p is string => typeof p === 'string');
        }
    } catch {
        return [file];
    }
    return [file];
};

const parseAuthorizationPersons = (value: unknown): Array<{ name?: string; aadharNo?: string }> => {
    let parsed: unknown = value;
    if (typeof value === 'string') {
        try {
            parsed = JSON.parse(value);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(parsed)) return [];
    return parsed
        .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
        .map((p) => ({
            name: typeof p.name === 'string' ? p.name : undefined,
            aadharNo: typeof p.aadharNo === 'string'
                ? p.aadharNo
                : typeof p.aadhar_no === 'string'
                    ? p.aadhar_no
                    : undefined,
        }));
};

const hasText = (value: unknown): boolean => {
    if (value === null || value === undefined) return false;
    const text = String(value).trim();
    return text !== '' && text !== '—' && text !== 'Not Uploaded';
};

const hasNumber = (value: unknown): boolean =>
    value !== null && value !== undefined && value !== '' && !Number.isNaN(Number(value));

const hasDate = (value?: string | Date | null): boolean => !!value && formatDate(value) !== '—';

const formatDbDateTime = (value?: string | Date | null): string => {
    if (!value) return '—';
    if (value instanceof Date) return formatDateTime(value);
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
    if (!match || /(?:Z|[+-]\d{2}:?\d{2})$/.test(String(value).trim())) {
        return formatDateTime(value);
    }
    const [, year, month, day, hours, minutes] = match;
    const hour24 = Number(hours);
    const period = hour24 >= 12 ? 'pm' : 'am';
    const hour12 = String(hour24 % 12 || 12).padStart(2, '0');
    return `${day}-${month}-${year} ${hour12}:${minutes} ${period}`;
};

const FileLink = ({ file }: { file?: string | string[] | null }) => {
    const paths = parseFilePaths(file);
    if (paths.length === 0) return <span className="text-muted-foreground">Not Uploaded</span>;

    const getFileUrl = (filePath: string) => {
        const fileName = filePath.split('/').pop() || '';
        const isLegacyPath = !filePath.startsWith('bi-dashboard/');

        if (isLegacyPath && filePath.endsWith('_soft_copy.pdf')) {
            return `/uploads/courier/${fileName}`;
        }

        const nameParts = fileName.split('.');
        const nameWithoutExt = nameParts.length > 1 ? nameParts.slice(0, -1).join('.') : fileName;
        if (isLegacyPath && nameWithoutExt.endsWith('_te_')) {
            return `/uploads/bi-dashboard/bg-po-files/${fileName}`;
        }

        return fileUploadService.getFileUrl(filePath);
    };

    return (
        <div className="flex gap-3 items-center flex-wrap">
            {paths.map((filePath) => (
                <a
                    key={filePath}
                    href={getFileUrl(filePath)}
                    target="_blank"
                    className="flex items-center gap-1 text-blue-600 hover:underline"
                >
                    <Eye className="h-4 w-4" />
                    {filePath.split('/').pop()}
                </a>
            ))}
        </div>
    );
};

const DataRow = ({ label1, value1, label2, value2 }: {
    label1: string;
    value1: React.ReactNode;
    label2?: string;
    value2?: React.ReactNode;
}) => (
    <TableRow className="hover:bg-muted/30 transition-colors">
        <TableCell className="text-sm font-medium text-muted-foreground w-1/4">
            {label1}
        </TableCell>
        <TableCell className="text-sm w-1/4 whitespace-normal [overflow-wrap:anywhere]">
            {value1}
        </TableCell>
        {label2 ? (
            <>
                <TableCell className="text-sm font-medium text-muted-foreground w-1/4">
                    {label2}
                </TableCell>
                <TableCell className="text-sm w-1/4 whitespace-normal [overflow-wrap:anywhere]">
                    {value2}
                </TableCell>
            </>
        ) : (
            <TableCell colSpan={2} />
        )}
    </TableRow>
);

interface ViewField {
    label: string;
    value: React.ReactNode;
    filled: boolean;
}

const field = (label: string, value: React.ReactNode, filled: boolean): ViewField => ({
    label,
    value,
    filled,
});

const InfoRows = ({ fields }: { fields: ViewField[] }) => {
    const pairs: ViewField[][] = [];
    for (let i = 0; i < fields.length; i += 2) {
        pairs.push(fields.slice(i, i + 2));
    }
    return (
        <>
            {pairs.map((pair, index) => (
                <DataRow
                    key={index}
                    label1={pair[0].label}
                    value1={pair[0].filled ? pair[0].value : '—'}
                    label2={pair[1]?.label}
                    value2={pair[1] ? (pair[1].filled ? pair[1].value : '—') : undefined}
                />
            ))}
        </>
    );
};

const StepSection = ({
    step,
    title,
    fields,
    isLast = false,
}: {
    step: number;
    title: string;
    fields: ViewField[];
    isLast?: boolean;
}) => {
    return (
        <div className="flex gap-4">
            <div className="flex w-8 shrink-0 flex-col items-center">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                    {step}
                </div>
                {!isLast && <div className="mt-2 w-px flex-1 bg-border" />}
            </div>
            <div className={`flex-1 ${isLast ? '' : 'pb-8'}`}>
                <div className="overflow-hidden rounded-lg border">
                    <div className="border-b bg-muted/50 px-4 py-2">
                        <h3 className="text-sm font-semibold">{title}</h3>
                    </div>
                    <Table>
                        <TableBody>
                            <InfoRows fields={fields} />
                        </TableBody>
                    </Table>
                </div>
            </div>
        </div>
    );
};

interface BankGuaranteeViewProps {
    data: any;
    isLoading?: boolean;
    className?: string;
}

export function BankGuaranteeView({
    data,
    isLoading = false,
    className = '',
}: BankGuaranteeViewProps) {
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

    const bgExpiry = data.bgExpiryDate ?? data.expiryDate ?? null;
    const claimExpiry = data.claimExpiryDateBg ?? data.claimExpiryDate ?? null;

    const courierJson = (data.courierAddressJson ?? null) as {
        org?: string | null;
        name?: string | null;
        phone?: string | null;
        line1?: string | null;
        line2?: string | null;
        city?: string | null;
        state?: string | null;
        pincode?: string | null;
        empFrom?: number | null;
        empFromName?: string | null;
        delDate?: string | null;
        urgency?: number | null;
        docs?: string[];
    } | null;
    const courierDetails = data.courierDetails ?? null;
    const courierDocs: string[] = parseFilePaths(
        data.courierDocs ?? courierJson?.docs ?? courierDetails?.courierDocs ?? null
    );

    const currentAction = Number(data.action ?? 0);
    const hasCharges = !!(data.bgChargeDeducted || data.stampChargesDeducted
        || data.sfmsChargesDeducted || data.otherChargesDeducted || data.sfmsConf);
    const hasCancellationInfo =
        !!(data.cancelRemark ||
        data.bgFdrCancelRefNo ||
        data.bgFdrCancelDate ||
        data.bgFdrCancelAmount ||
        data.hasRequestCancellationData ||
        data.hasBgCancellationData ||
        data.hasFdrCancellationData ||
        parseFilePaths(data.cancellationLetterPath).length > 0 ||
        parseFilePaths(data.stampCoveringLetter).length > 0 ||
        parseFilePaths(data.cancellConfirm).length > 0);
    const hasExtensionDetails = !!(data.extendedAmount || data.extendedValidityDate
        || data.extendedClaimExpiryDate || data.extendedBankName || data.newStampChargeDeducted
        || parseFilePaths(data.extensionLetterPath).length > 0);

    const courierSender = courierJson?.empFromName || courierDetails?.empFromName || courierJson?.empFrom || courierDetails?.empFrom;
    const isProjectRequest = Number(data.projectId) > 0;
    const supportingDocs: string[] = Array.isArray(data.supportingDocuments)
        ? data.supportingDocuments.filter((p: unknown): p is string => typeof p === 'string' && p.trim() !== '')
        : [];
    const poDocument = parseFilePaths(data.bgPo).length > 0
        ? data.bgPo
        : (supportingDocs.length > 0 ? supportingDocs : null);
    const courierOrg = courierJson?.org || courierDetails?.toOrg || data.courierAddress;
    const courierRecipient = [courierJson?.name || courierDetails?.toName, (courierJson?.phone || courierDetails?.toMobile) ? `(${courierJson?.phone || courierDetails?.toMobile})` : ''].filter(Boolean).join(' ');
    const courierAddrLine = [courierJson?.line1, courierJson?.line2].filter(Boolean).join(', ') || courierDetails?.toAddr;
    const courierCityLine = [courierJson?.city, courierJson?.state].filter(Boolean).join(', ');
    const courierPin = courierJson?.pincode || courierDetails?.toPin;
    const courierDelDate = courierJson?.delDate || courierDetails?.delDate;
    const courierUrgency = courierJson?.urgency || courierDetails?.urgency;

    const clientEmails = [data.bgClientUser, data.bgClientCp, data.bgClientFin].filter(Boolean).join(', ');
    const authorizationPersons = parseAuthorizationPersons(data.authorizationPersons);
    const approvalRemarks = data.tlApprovalRemarks || data.tlRejectedRemarks || data.tlIncompleteRemarks || null;
    const tlStatus = String(data.tlApprovalStatus || '').toUpperCase();
    const tlApprovedByLabel = tlStatus === 'REJECTED' ? 'Rejected By' : tlStatus === 'INCOMPLETE' ? 'Marked Incomplete By' : tlStatus === 'APPROVED' ? 'Approved By' : 'Reviewed By';
    const tlApprovedAtLabel = tlStatus === 'REJECTED' ? 'Rejected At' : tlStatus === 'INCOMPLETE' ? 'Marked Incomplete At' : tlStatus === 'APPROVED' ? 'Approved At' : 'Reviewed At';
    const tlRemarksLabel = tlStatus === 'REJECTED' ? 'Rejection Remarks' : tlStatus === 'INCOMPLETE' ? 'Incomplete Remarks' : tlStatus === 'APPROVED' ? 'Approval Remarks' : 'Remarks';

    // Progressive step visibility gates.
    // Fall back to action/status/stage1 so previously-progressed BGs still
    // reveal their completed steps even when tlApprovalStatus is null.
    const tlApproved = tlStatus === 'APPROVED';
    const advancedStatuses = new Set([
        'ACCOUNTS_FORM_ACCEPTED',
        'BG_CREATED',
        'FDR_DETAILS_CAPTURED',
        'FOLLOWUP_INITIATED',
        'EXTENSION_REQUESTED',
        'RETURN_VIA_COURIER',
        'CANCELLATION_REQUESTED',
        'BG_CANCELLATION_CONFIRMED',
        'FDR_CANCELLED_CONFIRMED',
    ]);
    const form1Accepted =
        data.approveBg === 'Accepted'
        || data.stage1?.status === 'ACCEPTED'
        || advancedStatuses.has(String(data.status || '').toUpperCase());

    const requestFields: ViewField[] = [
        field('Request ID', data.requestId ?? '—', true),
        field('Request Type', data.requestType || '—', true),
        field('Requested By', data.requestedByName || '—', true),
        field('Requested Date', formatDbDateTime(data.requestCreatedAt), true),
        field(
            isProjectRequest ? 'Work Order No.' : 'Tender No',
            data.tenderNo || data.projectNo || '—',
            true
        ),
        field(
            isProjectRequest ? 'Project Name' : 'Tender Name',
            data.projectName || data.tenderName || '—',
            true
        ),
        field(
            'Bid Validity',
            data.tenderDueDate
                ? formatDate(data.tenderDueDate)
                : data.requestDueDate
                    ? formatDate(data.requestDueDate)
                    : '—',
            true
        ),
        field('Tender Status', data.tenderStatusName || '—', !isProjectRequest),
        field('Purpose', data.bgPurpose || data.purpose || '—', true),
        field(
            'Amount',
            hasNumber(data.amount) ? (
                <span className="font-semibold">{formatINR(Number(data.amount))}</span>
            ) : '—',
            true
        ),
        field('BG Needed In (Hours)', data.bgNeeds || '—', true),
        field(
            'Stamp Paper Value',
            hasNumber(data.stampCharges) ? formatINR(Number(data.stampCharges)) : '—',
            true
        ),
        field('Beneficiary Name', data.beneficiaryName || '—', true),
        field('Beneficiary Address', data.beneficiaryAddress || '—', true),
        field('BG Expiry Date', bgExpiry ? formatDate(bgExpiry) : '—', true),
        field('BG Claim Period', data.bgClaim ? formatDate(data.bgClaim) : '—', true),
        field('Bank', data.bankName || '—', true),
        field('Client Bank Account Name', data.bgBankAccName || '—', true),
        field('Client Account No', data.bgBankAcc || '—', true),
        field('Client Bank IFSC', data.bgBankIfsc || '—', true),
        field('Client Emails', clientEmails || '—', true),
        field('Unique Code', data.uniqueCode || '—', true),
        field('Unique Advice Message', data.uniqueAdviceMessage || '—', true),
        field('BG Format', <FileLink file={data.bgSoftCopy} />, true),
        field(
            isProjectRequest ? 'PO Document' : 'Tender Document',
            <FileLink file={poDocument} />,
            true
        ),
        field('Courier Organization', courierOrg || '—', true),
        field('Courier Recipient', courierRecipient || '—', true),
        field(
            'Courier Address',
            [courierAddrLine, courierCityLine, courierPin ? `- ${courierPin}` : ''].filter(Boolean).join(', ') || '—',
            true
        ),
        field('Courier Request No', data.reqNo || '—', true),
        field('Sent By', courierSender || '—', true),
        field('Delivery Date', courierDelDate ? formatDate(courierDelDate) : '—', true),
        field(
            'Dispatch Urgency',
            courierUrgency ? (Number(courierUrgency) === 1 ? 'Same Day (Urgent)' : 'Next Day') : '—',
            true
        ),
        field('Docket No', courierDetails?.docketNo || data.docketNo || '—', true),
        field('Courier Documents', <FileLink file={courierDocs} />, true),
        field(
            'TL Status',
            hasText(data.tlApprovalStatus) ? <Badge variant="outline">{data.tlApprovalStatus}</Badge> : '—',
            true
        ),
        field(tlApprovedByLabel, data.tlApprovedByName || data.tlApprovedBy || '—', true),
        field(tlApprovedAtLabel, data.tlApprovedAt ? formatDbDateTime(data.tlApprovedAt) : '—', true),
        field(tlRemarksLabel, approvalRemarks || '—', true),
    ];

    const form1Fields: ViewField[] = [
        field('Approved BG Format', data.approveBg, hasText(data.approveBg)),
        field('Rejection Reasons', data.reasonReq, hasText(data.reasonReq)),
        field('FDR %', data.fdrPer != null ? `${Number(data.fdrPer)}%` : null, hasNumber(data.fdrPer)),
        field(
            'FDR Value',
            <span className="font-semibold">{formatINR(Number(data.fdrAmt))}</span>,
            hasNumber(data.fdrAmt)
        ),
        field('FDR No', data.fdrNo, hasText(data.fdrNo)),
        field('FDR Validity', data.fdrValidity ? formatDate(data.fdrValidity) : null, hasDate(data.fdrValidity)),
        field('FDR ROI', data.fdrRoi ? `${Number(data.fdrRoi)}%` : null, hasNumber(data.fdrRoi)),
        field('FDR Copy', <FileLink file={data.fdrCopy} />, true),
        field('BG Format (Uploaded by Imran)', <FileLink file={data.bgFormatTe} />, true),
        field('BG Format by Accounts', <FileLink file={data.bgFormatTl} />, true),
        field('Prefilled Forms (Signed)', <FileLink file={data.prefilledSignedBg} />, true),
        field('Prefilled BG Application (Generated)', <FileLink file={data.prefilledAppDocx} />, true),
        field('Authorization Letter (Generated)', <FileLink file={data.authorizationLetterDocx} />, true),
        field(
            'Authorization Persons',
            authorizationPersons
                .map((p) => [p.name, p.aadharNo].filter(Boolean).join(' - '))
                .filter(Boolean)
                .join(', '),
            authorizationPersons.length > 0
        ),
        field(
            'Bank Mail Ids',
            data.bankMailIds?.length ? data.bankMailIds.join(', ') : null,
            Array.isArray(data.bankMailIds) && data.bankMailIds.length > 0
        ),
        field(
            'Bank Mail Ids CC',
            data.bankMailIdsCc?.length ? data.bankMailIdsCc.join(', ') : null,
            Array.isArray(data.bankMailIdsCc) && data.bankMailIdsCc.length > 0
        ),
    ];

    const form2Fields: ViewField[] = [
        field('BG No', <span className="font-semibold">{data.bgNo}</span>, hasText(data.bgNo)),
        field('BG Date', data.bgDate ? formatDate(data.bgDate) : null, hasDate(data.bgDate)),
        field('Validity Date', data.validityDate ? formatDate(data.validityDate) : null, hasDate(data.validityDate)),
        field('Claim Expiry Date', claimExpiry ? formatDate(claimExpiry) : null, hasDate(claimExpiry)),
        field('BG Upload', <FileLink file={data.bgUpload} />, true),
        field('Signed Covering Letter', <FileLink file={data.bgSignedCoveringLetter} />, true),
        field('Cover Letter (Generated)', <FileLink file={data.coverLetterDocx} />, true),
        field('Envelope Slip (Generated)', <FileLink file={data.envelopeSlip} />, true),
        field('Accounts Form 2 Remarks', data.bg2Remark, hasText(data.bg2Remark)),
    ];

    const form3Fields: ViewField[] = [
        field('SFMS Confirmation', <FileLink file={data.sfmsConf} />, true),
        field(
            'BG Charges Paid',
            <span className="font-semibold">{formatINR(Number(data.bgChargeDeducted))}</span>,
            hasNumber(data.bgChargeDeducted)
        ),
        field(
            'Stamp Charges',
            formatINR(Number(data.stampChargesDeducted)),
            hasNumber(data.stampChargesDeducted)
        ),
        field(
            'SFMS Charges',
            formatINR(Number(data.sfmsChargesDeducted)),
            hasNumber(data.sfmsChargesDeducted)
        ),
        field(
            'Other Charges',
            formatINR(Number(data.otherChargesDeducted)),
            hasNumber(data.otherChargesDeducted)
        ),
    ];

    const extensionFields: ViewField[] = [
        field(
            'Extended Amount',
            <span className="font-semibold">{formatINR(Number(data.extendedAmount))}</span>,
            hasNumber(data.extendedAmount)
        ),
        field('Extended Validity Date', data.extendedValidityDate ? formatDate(data.extendedValidityDate) : null, hasDate(data.extendedValidityDate)),
        field('Extended Claim Expiry Date', data.extendedClaimExpiryDate ? formatDate(data.extendedClaimExpiryDate) : null, hasDate(data.extendedClaimExpiryDate)),
        field('Extended Bank Name', data.extendedBankName, hasText(data.extendedBankName)),
        field('Extension Letter', <FileLink file={data.extensionLetterPath} />, true),
    ];

    const cancellationFields: ViewField[] = [
        field('Return Courier Docket No', data.courierNo, hasText(data.courierNo)),
        field('Return Courier Slip', <FileLink file={data.docketSlip} />, true),
        field(
            'Cancellation Request Letter',
            <FileLink file={data.stampCoveringLetter || data.cancellationLetterPath} />,
            true
        ),
        field('BG Cancellation Confirmation', <FileLink file={data.cancellConfirm} />, true),
        field('FDR Cancellation Date', data.bgFdrCancelDate ? formatDate(data.bgFdrCancelDate) : null, hasDate(data.bgFdrCancelDate)),
        field('Cancelled FDR Amount', data.bgFdrCancelAmount ? formatINR(Number(data.bgFdrCancelAmount)) : null, hasNumber(data.bgFdrCancelAmount)),
        field('Bank Reference No', data.bgFdrCancelRefNo, hasText(data.bgFdrCancelRefNo)),
    ];

    const steps: Array<{ title: string; fields: ViewField[]; show: boolean }> = [
        { title: 'Request Details', fields: requestFields, show: true },
        { title: 'Accounts Form (BG) 1 - Request to Bank', fields: form1Fields, show: tlApproved || currentAction >= 1 },
        { title: 'Accounts Form (BG) 2 - After BG Creation', fields: form2Fields, show: form1Accepted || currentAction >= 2 },
        {
            title: 'Accounts Form (BG) 3 - Charges & SFMS Confirmation',
            fields: form3Fields,
            show: currentAction >= 2 || !!hasCharges,
        },
        { title: 'Extension Details', fields: extensionFields, show: !!hasExtensionDetails },
        { title: 'Return & Cancellation', fields: cancellationFields, show: !!hasCancellationInfo },
    ];

    const visibleSteps = steps.filter((step) => step.show);

    return (
        <Card className={className}>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Shield className="h-5 w-5" />
                    Bank Guarantee Details
                    {hasText(data.bgStatus || data.status) && (
                        <Badge variant="outline" className="ml-auto">
                            {data.bgStatus || data.status}
                        </Badge>
                    )}
                </CardTitle>
            </CardHeader>
            <CardContent>
                <div>
                    {visibleSteps.map((step, index) => (
                        <StepSection
                            key={step.title}
                            step={index + 1}
                            title={step.title}
                            fields={step.fields}
                            isLast={index === visibleSteps.length - 1}
                        />
                    ))}
                </div>
            </CardContent>
        </Card>
    );
}
