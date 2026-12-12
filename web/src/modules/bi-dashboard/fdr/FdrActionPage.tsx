import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { FdrActionForm } from "./components/FdrActionForm";
import { useFDRActionFormData, useFDRFollowupData } from "@/hooks/api/useFdrs";
import { formatINR } from "@/hooks/useINRFormatter";

const STORAGE_KEY = "fdr_action_data";

interface StoredData {
    action: number;
    tenderNo: string | null;
    tenderName: string | null;
    amount: number | null;
    timestamp: number;
}

export default function FdrActionPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const instrumentId = id ? Number(id) : 0;

    const { data: actionFormData, isLoading: isLoadingActionForm } = useFDRActionFormData(instrumentId);
    const { data: followupData, isLoading: isLoadingFollowup } = useFDRFollowupData(instrumentId);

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
                tenderStatusName: actionFormData.tenderStatusName ?? undefined,
                fdrNo: actionFormData.fdrNo ?? undefined,
                fdrDate: actionFormData.fdrDate ?? undefined,
                fdrExpiryDate: actionFormData.fdrExpiryDate ?? undefined,
                fdrSource: actionFormData.fdrSource ?? undefined,
            };
        }
        const stored = getStoredData();
        if (stored) {
            return {
                tenderNo: stored.tenderNo ?? undefined,
                tenderName: stored.tenderName ?? undefined,
                amount: stored.amount ?? undefined,
            };
        }
        const locationData = location.state as { tenderNo?: string; tenderName?: string; amount?: number } | undefined;
        if (locationData) {
            return {
                tenderNo: locationData.tenderNo,
                tenderName: locationData.tenderName,
                amount: locationData.amount,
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
                        <CardTitle>FDR Action Form</CardTitle>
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
                <FdrActionForm
                    instrumentId={instrumentId}
                    action={currentAction}
                    tenderId={actionFormData?.tenderId ?? null}
                    instrumentData={instrumentData}
                    linkedCheque={actionFormData?.linkedCheque ?? null}
                    linkedBg={actionFormData?.linkedBg ?? null}
                    formHistory={{
                        accountsForm: actionFormData
                            ? {
                                  fdrReq: actionFormData.fdrReq ?? undefined,
                                  reasonReq: actionFormData.rejectionReason ?? undefined,
                                  fdrNo: actionFormData.fdrNo ?? undefined,
                                  fdrDate: actionFormData.fdrDate ? new Date(actionFormData.fdrDate).toISOString() : undefined,
                                  fdrValidity: actionFormData.fdrValidity ? new Date(actionFormData.fdrValidity).toISOString() : undefined,
                                  fdrRoi: actionFormData.fdrRoi != null ? Number(actionFormData.fdrRoi) : undefined,
                                  fdrCopy: (actionFormData as any).fdrCopy ?? undefined,
                                  reqNo: actionFormData.reqNo ?? undefined,
                                  remarks: actionFormData.fdrRemark ?? undefined,
                                  prefilledSignedFdr: (actionFormData as any).prefilledSignedFdr ?? undefined,
                                  uploadDocuments: (actionFormData as any).uploadDocuments ?? undefined,
                                  bankMailIds: (actionFormData as any).bankMailIds?.length ? (actionFormData as any).bankMailIds.map((email: string) => ({ email })) : undefined,
                                  bankMailIdsCc: (actionFormData as any).bankMailIdsCc?.length
                                      ? (actionFormData as any).bankMailIdsCc.map((email: string) => ({ email }))
                                      : undefined,
                                  courierOrg: actionFormData.courierDetails?.toOrg ?? actionFormData.courierAddressJson?.org ?? undefined,
                                  courierName: actionFormData.courierAddressJson?.name ?? undefined,
                                  courierPhone: actionFormData.courierAddressJson?.phone ?? undefined,
                                  courierAddrLine1: actionFormData.courierAddressJson?.line1 ?? undefined,
                                  courierAddrLine2: actionFormData.courierAddressJson?.line2 ?? undefined,
                                  courierCity: actionFormData.courierAddressJson?.city ?? undefined,
                                  courierState: actionFormData.courierAddressJson?.state ?? undefined,
                                  courierPincode: actionFormData.courierAddressJson?.pincode ?? undefined,
                                  empFrom: actionFormData.courierAddressJson?.empFrom ?? actionFormData.courierDetails?.empFrom ?? undefined,
                                  delDate:
                                      actionFormData.courierAddressJson?.delDate ??
                                      (actionFormData.courierDetails?.delDate ? new Date(actionFormData.courierDetails.delDate).toISOString() : undefined),
                                  urgency: actionFormData.courierAddressJson?.urgency ?? actionFormData.courierDetails?.urgency ?? undefined,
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
                        returnedCourier: actionFormData
                            ? {
                                  docketNo: actionFormData.docketNo ?? undefined,
                                  docketSlip: actionFormData.docketSlip ?? undefined,
                              }
                            : undefined,
                        returnedBankTransfer: actionFormData
                            ? {
                                  transferDate: undefined,
                                  utr: actionFormData.utr ?? undefined,
                              }
                            : undefined,
                        settled: actionFormData?.action !== undefined && actionFormData.action >= 5 ? {} : undefined,
                        requestCancellation: actionFormData?.action !== undefined && actionFormData.action >= 6 ? {} : undefined,
                        cancellationConfirmation: actionFormData
                            ? {
                                  cancellationDate: (actionFormData as any).creditDate ?? undefined,
                                  cancellationAmount: (actionFormData as any).creditAmount ?? undefined,
                                  cancellationReferenceNo: (actionFormData as any).referenceNo ?? undefined,
                              }
                            : undefined,
                    }}
                />
            </CardContent>
        </Card>
    );
}
