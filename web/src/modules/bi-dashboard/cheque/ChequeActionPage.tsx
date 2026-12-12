import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { ChequeActionForm } from "./components/ChequeActionForm";
import { useChequeActionFormData, useChequeFollowupData } from "@/hooks/api/useCheques";
import { formatINR } from "@/hooks/useINRFormatter";

const STORAGE_KEY = "cheque_action_data";

interface StoredData {
    action: number;
    tenderNo: string | null;
    tenderName: string | null;
    amount: number | null;
    timestamp: number;
}

export default function ChequeActionPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const instrumentId = id ? Number(id) : 0;

    const { data: actionFormData, isLoading: isLoadingActionForm } = useChequeActionFormData(instrumentId);
    const { data: followupData, isLoading: isLoadingFollowup } = useChequeFollowupData(instrumentId);

    const action = actionFormData?.action ?? null;

    useEffect(() => {
        if (actionFormData) {
            const storedData: StoredData = {
                action: actionFormData.action ?? 0,
                tenderNo: actionFormData.tenderNo,
                tenderName: actionFormData.tenderName,
                amount: actionFormData.amount,
                timestamp: Date.now(),
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(storedData));
        }
    }, [actionFormData]);

    const getStoredData = (): StoredData | null => {
        try {
            const stored = localStorage.getItem(STORAGE_KEY);
            if (stored) {
                const parsed: StoredData = JSON.parse(stored);
                if (Date.now() - parsed.timestamp < 3600000) return parsed;
            }
        } catch (e) {
            console.error("Error reading stored data:", e);
        }
        return null;
    };

    const getInstrumentData = () => {
        if (actionFormData) {
            return {
                tenderNo: actionFormData.tenderNo ?? undefined,
                tenderName: actionFormData.tenderName ?? undefined,
                amount: actionFormData.amount ?? undefined,
                tenderStatusName: actionFormData.chequeStatus ?? undefined,
                chequeNo: actionFormData.chequeNo ?? undefined,
                chequeDate: actionFormData.chequeDate ?? undefined,
            };
        }
        const stored = getStoredData();
        if (stored) {
            return {
                tenderNo: stored.tenderNo ?? undefined,
                tenderName: stored.tenderName ?? undefined,
                amount: stored.amount ?? undefined,
                tenderStatusName: undefined,
                chequeNo: undefined,
                chequeDate: undefined,
            };
        }
        const locationData = location.state as { tenderNo?: string; tenderName?: string; amount?: number } | undefined;
        if (locationData) {
            return {
                tenderNo: locationData.tenderNo,
                tenderName: locationData.tenderName,
                amount: locationData.amount,
                tenderStatusName: undefined,
                chequeNo: undefined,
                chequeDate: undefined,
            };
        }
        return undefined;
    };

    const currentAction = action ?? getStoredData()?.action ?? 0;
    const instrumentData = getInstrumentData();

    if (!id || !instrumentId) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>Invalid instrument ID</AlertDescription>
            </Alert>
        );
    }

    if (isLoadingActionForm || isLoadingFollowup) {
        return (
            <Card>
                <CardContent className="pt-6">
                    <div className="flex items-center justify-center py-12">
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                    </div>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>Cheque Action Form</CardTitle>
                        <CardDescription className="text-sm text-muted-foreground">
                            {[
                                instrumentData?.tenderNo && instrumentData?.tenderName
                                    ? `${instrumentData.tenderNo} - ${instrumentData.tenderName}`
                                    : `Instrument ID: ${instrumentId}`,
                                instrumentData?.amount && formatINR(instrumentData.amount),
                            ]
                                .filter(Boolean)
                                .join(" / ")}
                        </CardDescription>
                    </div>
                    <CardAction>
                        <Button variant="outline" onClick={() => navigate(-1)}>
                            <ArrowLeft className="mr-2 h-4 w-4" /> Back
                        </Button>
                    </CardAction>
                </div>
            </CardHeader>
            <CardContent>
                <ChequeActionForm
                    instrumentId={instrumentId}
                    action={currentAction}
                    instrumentData={instrumentData}
                    tenderId={actionFormData?.tenderId ?? null}
                    linkedDdId={actionFormData?.linkedDdId ?? null}
                    formHistory={{
                        accountsForm: actionFormData
                            ? {
                                  chequeReq:
                                      actionFormData.status === "ACCOUNTS_FORM_REJECTED"
                                          ? "Rejected"
                                          : actionFormData.status === "ACCOUNTS_FORM_ACCEPTED" || (actionFormData.action ?? 0) >= 1
                                            ? "Accepted"
                                            : undefined,
                                  reasonReq: actionFormData.status === "ACCOUNTS_FORM_REJECTED" ? (actionFormData.rejectionReason ?? undefined) : undefined,
                                  chequeNo: actionFormData.chequeNo ?? undefined,
                                  dueDate: actionFormData.chequeDate ? new Date(actionFormData.chequeDate).toISOString() : undefined,
                                  handover: actionFormData.handover ?? undefined,
                                  chequeImages: actionFormData.chequeImagePath ? actionFormData.chequeImagePath.split(",") : undefined,
                                  positivePayConfirmation: actionFormData.confirmation ?? undefined,
                                  remarks: actionFormData.chequeRemarks ?? undefined,
                                  chequeGivenFromAccount: actionFormData.chequeGivenFromAccount ?? undefined,
                              }
                            : undefined,
                        initiateFollowup: followupData
                            ? {
                                  organisationName: followupData.organisationName ?? undefined,
                                  contacts: followupData.contacts ?? [],
                                  followupStartDate: followupData.followupStartDate ? new Date(followupData.followupStartDate).toISOString() : undefined,
                                  frequency: followupData.frequency ?? undefined,
                              }
                            : undefined,
                        stopCheque: actionFormData
                            ? {
                                  stopReasonText: actionFormData.stopReasonText ?? undefined,
                              }
                            : undefined,
                        paidViaBankTransfer: actionFormData
                            ? {
                                  transferDate: actionFormData.btTransferDate ? new Date(actionFormData.btTransferDate).toISOString() : undefined,
                                  utr: actionFormData.utr ?? undefined,
                                  amount: actionFormData.amount ?? undefined,
                              }
                            : undefined,
                        depositedInBank: actionFormData
                            ? {
                                  transferDate: actionFormData.btTransferDate ? new Date(actionFormData.btTransferDate).toISOString() : undefined,
                                  reference: actionFormData.reference ?? undefined,
                              }
                            : undefined,
                        cancelledTorn: actionFormData
                            ? {
                                  cancelledImagePath: actionFormData.cancelledImagePath ?? undefined,
                              }
                            : undefined,
                    }}
                />
            </CardContent>
        </Card>
    );
}
