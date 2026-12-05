import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { DemandDraftView as BiDemandDraftView } from "@/modules/bi-dashboard/demand-draft/components/DemandDraftView";
import { FdrView as BiFdrView } from "@/modules/bi-dashboard/fdr/components/FdrView";
import { BankGuaranteeView as BiBankGuaranteeView } from "@/modules/bi-dashboard/bank-guarantee/components/BankGuaranteeView";
import { ChequeView as BiChequeView } from "@/modules/bi-dashboard/cheque/components/ChequeView";
import { BankTransferView as BiBankTransferView } from "@/modules/bi-dashboard/bank-tranfer/components/BantTransferView";
import { PayOnPortalView as BiPayOnPortalView } from "@/modules/bi-dashboard/pay-on-portal/components/PayOnPortalView";
import { useDDActionFormData } from "@/hooks/api/useDemandDrafts";
import { useFDRActionFormData } from "@/hooks/api/useFdrs";
import { useBGActionFormData } from "@/hooks/api/useBankGuarantees";
import { useChequeActionFormData } from "@/hooks/api/useCheques";
import { useBankTransferActionFormData } from "@/hooks/api/useBankTransfers";
import { usePayOnPortalActionFormData } from "@/hooks/api/usePayOnPortals";

interface InstrumentBiViewProps {
    instrumentId: number;
    instrumentType: string;
    details?: Record<string, any> | null;
}

const DDView = ({ instrumentId }: { instrumentId: number }) => {
    const { data, isLoading: isDataLoading } = useDDActionFormData(instrumentId);
    if (isDataLoading) return <Skeleton className="h-48 w-full" />;
    if (!data) return null;
    return <BiDemandDraftView data={data} />;
};

const FDRView = ({ instrumentId }: { instrumentId: number }) => {
    const { data, isLoading: isDataLoading } = useFDRActionFormData(instrumentId);
    if (isDataLoading) return <Skeleton className="h-48 w-full" />;
    if (!data) return null;
    return <BiFdrView data={data} />;
};

const BGView = ({ instrumentId }: { instrumentId: number }) => {
    const { data, isLoading: isDataLoading } = useBGActionFormData(instrumentId);
    if (isDataLoading) return <Skeleton className="h-48 w-full" />;
    if (!data) return null;
    return <BiBankGuaranteeView data={data} />;
};

const ChequeView = ({ instrumentId }: { instrumentId: number }) => {
    const { data, isLoading: isDataLoading } = useChequeActionFormData(instrumentId);
    if (isDataLoading) return <Skeleton className="h-48 w-full" />;
    if (!data) return null;
    return <BiChequeView data={data} />;
};

const BTView = ({ instrumentId }: { instrumentId: number }) => {
    const { data, isLoading: isDataLoading } = useBankTransferActionFormData(instrumentId);
    if (isDataLoading) return <Skeleton className="h-48 w-full" />;
    if (!data) return null;
    return <BiBankTransferView data={data} />;
};

const PortalView = ({ instrumentId }: { instrumentId: number }) => {
    const { data, isLoading: isDataLoading } = usePayOnPortalActionFormData(instrumentId);
    if (isDataLoading) return <Skeleton className="h-48 w-full" />;
    if (!data) return null;
    return <BiPayOnPortalView data={data} />;
};

const SB_DOCUMENT_FIELDS: Array<[string, string]> = [
    ['nbiDocument', 'NBI Document'],
    ['indemnityAgreement', 'Indemnity Agreement'],
    ['suretyAuthorizationLetter', 'Surety Authorization Letter'],
    ['suretyProposal', 'Surety Proposal'],
    ['suretyBond', 'Surety Bond'],
];

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

const SuretyBondView = ({ details }: { details?: Record<string, any> | null }) => (
    <Card>
        <CardContent className="pt-4">
            <div className="grid grid-cols-1 gap-2 text-sm md:grid-cols-2 lg:grid-cols-3">
                <div><span className="text-muted-foreground">Application No.: </span>{details?.applicationNo || '—'}</div>
                <div><span className="text-muted-foreground">Bond No.: </span>{details?.bondNo || '—'}</div>
                <div><span className="text-muted-foreground">Bond Type: </span>{details?.bondType || '—'}</div>
                {details?.bondType === 'ONLINE' && (
                    <div>
                        <span className="text-muted-foreground">Payment Link: </span>
                        {details?.paymentLink ? (
                            <a
                                href={details.paymentLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-primary underline break-all"
                            >
                                {details.paymentLink}
                            </a>
                        ) : '—'}
                    </div>
                )}
                <div><span className="text-muted-foreground">Bond Date: </span>{details?.bondDate || '—'}</div>
                <div><span className="text-muted-foreground">Bond Start Date: </span>{details?.bondStartDate || '—'}</div>
                <div><span className="text-muted-foreground">Bond End Date: </span>{details?.bondEndDate || '—'}</div>
                <div><span className="text-muted-foreground">Total Charges: </span>{details?.totalCharges ?? '—'}</div>
                <div><span className="text-muted-foreground">Stamp Charges: </span>{details?.stampCharges ?? '—'}</div>
                <div><span className="text-muted-foreground">Premium Charges: </span>{details?.premiumCharges ?? '—'}</div>
                <div><span className="text-muted-foreground">Processing Charges: </span>{details?.processingCharges ?? '—'}</div>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2 text-sm md:grid-cols-2 lg:grid-cols-3">
                {SB_DOCUMENT_FIELDS.map(([key, label]) => {
                    const files: string[] = Array.isArray(details?.[key]) ? details[key] : [];
                    return (
                        <div key={key}>
                            <span className="text-muted-foreground">{label}: </span>
                            {files.length === 0 ? '—' : files.map(fileName).join(', ')}
                        </div>
                    );
                })}
            </div>
        </CardContent>
    </Card>
);

export const InstrumentBiView = ({ instrumentId, instrumentType, details }: InstrumentBiViewProps) => {
    switch (instrumentType) {
        case 'DD':
            return <DDView instrumentId={instrumentId} />;
        case 'FDR':
            return <FDRView instrumentId={instrumentId} />;
        case 'BG':
            return <BGView instrumentId={instrumentId} />;
        case 'Cheque':
            return <ChequeView instrumentId={instrumentId} />;
        case 'Bank Transfer':
            return <BTView instrumentId={instrumentId} />;
        case 'Portal Payment':
            return <PortalView instrumentId={instrumentId} />;
        case 'Surety Bond':
            return <SuretyBondView details={details} />;
        default:
            return (
                <Card>
                    <CardContent className="pt-4">
                        <p className="text-sm text-muted-foreground">
                            Unknown instrument type: {instrumentType}
                        </p>
                    </CardContent>
                </Card>
            );
    }
};
