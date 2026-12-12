import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import { RouteWrapper } from "../components/RouteWrapper";

const BI_DemandDraft = lazy(() => import("@/modules/bi-dashboard/demand-draft/DemandDraftListPage"));
const BI_FDR = lazy(() => import("@/modules/bi-dashboard/fdr/FdrListPage"));
const BI_FDRCreate = lazy(() => import("@/modules/bi-dashboard/fdr/FdrCreatePage"));
const BI_Cheque = lazy(() => import("@/modules/bi-dashboard/cheque/ChequeListPage"));
const BI_BankGuarantee = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeListPage"));
const BI_BankGuaranteeCreate = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeCreatePage"));
const BI_BankGuaranteeOldEntry = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeOldEntryPage"));
const BI_BankTransfer = lazy(() => import("@/modules/bi-dashboard/bank-tranfer/BankTransferListPage"));
const BI_PayOnPortal = lazy(() => import("@/modules/bi-dashboard/pay-on-portal/PayOnPortalListPage"));
const BI_SuretyBond = lazy(() => import("@/modules/bi-dashboard/surety-bond/SuretyBondListPage"));
const BI_SuretyBondOldEntry = lazy(() => import("@/modules/bi-dashboard/surety-bond/SuretyBondOldEntryPage"));
const BI_SuretyBondAction = lazy(() => import("@/modules/bi-dashboard/surety-bond/SuretyBondActionPage"));
const BI_SuretyBondDetails = lazy(() => import("@/modules/bi-dashboard/surety-bond/SuretyBondDetailsPage"));
const BI_TenderFeeAction = lazy(() => import("@/modules/bi-dashboard/tender-fee/TenderFeeActionPage"));
const BI_TenderFeeDetails = lazy(() => import("@/modules/bi-dashboard/tender-fee/TenderFeeDetailsPage"));
const BI_TenderFee = lazy(() => import("@/modules/bi-dashboard/tender-fee/TenderFeeListPage"));
const BI_BankGuaranteeAction = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeActionPage"));
const BI_FdrAction = lazy(() => import("@/modules/bi-dashboard/fdr/FdrActionPage"));
const BI_DemandDraftAction = lazy(() => import("@/modules/bi-dashboard/demand-draft/DemandDraftActionPage"));
const BI_ChequeAction = lazy(() => import("@/modules/bi-dashboard/cheque/ChequeActionPage"));
const BI_PayOnPortalAction = lazy(() => import("@/modules/bi-dashboard/pay-on-portal/PayOnPortalActionPage"));
const BI_BankTransferAction = lazy(() => import("@/modules/bi-dashboard/bank-tranfer/BankTransferActionPage"));
const BI_DemandDraftDetails = lazy(() => import("@/modules/bi-dashboard/demand-draft/DemandDraftDetailsPage"));
const BI_FDRDetails = lazy(() => import("@/modules/bi-dashboard/fdr/FdrDetailsPage"));
const BI_ChequeDetails = lazy(() => import("@/modules/bi-dashboard/cheque/ChequeDetailsPage"));
const BI_BankGuaranteeDetails = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeDetailsPage"));
const BI_BankTransferDetails = lazy(() => import("@/modules/bi-dashboard/bank-tranfer/BankTransferDetailsPage"));
const BI_PayOnPortalDetails = lazy(() => import("@/modules/bi-dashboard/pay-on-portal/PayOnPortalDetailsPage"));
const BI_BankGuaranteeEdit = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeEditPage"));
const BI_BankTransferMeetingRemarks = lazy(() => import("@/modules/bi-dashboard/bank-tranfer/BankTransferMeetingRemarksPage"));
const BI_PayOnPortalMeetingRemarks = lazy(() => import("@/modules/bi-dashboard/pay-on-portal/PayOnPortalMeetingRemarksPage"));
const BI_DDMeetingRemarks = lazy(() => import("@/modules/bi-dashboard/demand-draft/DemandDraftMeetingRemarksPage"));
const BI_FDRMeetingRemarks = lazy(() => import("@/modules/bi-dashboard/fdr/FdrMeetingRemarksPage"));
const BI_ChequeMeetingRemarks = lazy(() => import("@/modules/bi-dashboard/cheque/ChequeMeetingRemarksPage"));
const BI_TenderFeeMeetingRemarks = lazy(() => import("@/modules/bi-dashboard/tender-fee/TenderFeeMeetingRemarksPage"));
const BI_BankGuaranteeMeetingRemarks = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeMeetingRemarksPage"));
const BI_BankGuaranteeApproval = lazy(() => import("@/modules/bi-dashboard/bank-guarantee/BankGuaranteeApprovalPage"));

export default function BIDashboardRoutes() {
    return (
        <Routes>
            <Route
                path="demand-draft"
                element={
                    <RouteWrapper>
                        <BI_DemandDraft />
                    </RouteWrapper>
                }
            />
            <Route
                path="fdr"
                element={
                    <RouteWrapper>
                        <BI_FDR />
                    </RouteWrapper>
                }
            />
            <Route
                path="fdr/create"
                element={
                    <RouteWrapper>
                        <BI_FDRCreate />
                    </RouteWrapper>
                }
            />
            <Route
                path="cheque"
                element={
                    <RouteWrapper>
                        <BI_Cheque />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee"
                element={
                    <RouteWrapper>
                        <BI_BankGuarantee />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee/create"
                element={
                    <RouteWrapper>
                        <BI_BankGuaranteeCreate />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee/old-entry"
                element={
                    <RouteWrapper>
                        <BI_BankGuaranteeOldEntry />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-transfer"
                element={
                    <RouteWrapper>
                        <BI_BankTransfer />
                    </RouteWrapper>
                }
            />
            <Route
                path="pay-on-portal"
                element={
                    <RouteWrapper>
                        <BI_PayOnPortal />
                    </RouteWrapper>
                }
            />
            <Route
                path="surety-bond"
                element={
                    <RouteWrapper permission={{ module: "bi.surety-bond", action: "read" }}>
                        <BI_SuretyBond />
                    </RouteWrapper>
                }
            />
            <Route
                path="surety-bond/old-entry"
                element={
                    <RouteWrapper permission={{ module: "bi.surety-bond", action: "read" }}>
                        <BI_SuretyBondOldEntry />
                    </RouteWrapper>
                }
            />
            <Route
                path="surety-bond/action/:id"
                element={
                    <RouteWrapper permission={{ module: "bi.surety-bond", action: "read" }}>
                        <BI_SuretyBondAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="surety-bond/details/:id"
                element={
                    <RouteWrapper permission={{ module: "bi.surety-bond", action: "read" }}>
                        <BI_SuretyBondDetails />
                    </RouteWrapper>
                }
            />
            <Route
                path="tender-fee"
                element={
                    <RouteWrapper>
                        <BI_TenderFee />
                    </RouteWrapper>
                }
            />
            <Route
                path="tender-fee/action/:type/:id"
                element={
                    <RouteWrapper>
                        <BI_TenderFeeAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="tender-fee/details/:type/:id"
                element={
                    <RouteWrapper>
                        <BI_TenderFeeDetails />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee/action/:id"
                element={
                    <RouteWrapper>
                        <BI_BankGuaranteeAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="fdr/action/:id"
                element={
                    <RouteWrapper>
                        <BI_FdrAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="demand-draft/action/:id"
                element={
                    <RouteWrapper>
                        <BI_DemandDraftAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="cheque/action/:id"
                element={
                    <RouteWrapper>
                        <BI_ChequeAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="pay-on-portal/action/:id"
                element={
                    <RouteWrapper>
                        <BI_PayOnPortalAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-transfer/action/:id"
                element={
                    <RouteWrapper>
                        <BI_BankTransferAction />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-transfer/meeting-remarks/:id"
                element={
                    <RouteWrapper>
                        <BI_BankTransferMeetingRemarks />
                    </RouteWrapper>
                }
            />
            <Route
                path="pay-on-portal/meeting-remarks/:id"
                element={
                    <RouteWrapper>
                        <BI_PayOnPortalMeetingRemarks />
                    </RouteWrapper>
                }
            />
            <Route
                path="demand-draft/details/:id"
                element={
                    <RouteWrapper>
                        <BI_DemandDraftDetails />
                    </RouteWrapper>
                }
            />
            <Route
                path="demand-draft/meeting-remarks/:id"
                element={
                    <RouteWrapper>
                        <BI_DDMeetingRemarks />
                    </RouteWrapper>
                }
            />
            <Route
                path="fdr/meeting-remarks/:id"
                element={
                    <RouteWrapper>
                        <BI_FDRMeetingRemarks />
                    </RouteWrapper>
                }
            />
            <Route
                path="cheque/meeting-remarks/:id"
                element={
                    <RouteWrapper>
                        <BI_ChequeMeetingRemarks />
                    </RouteWrapper>
                }
            />
            <Route
                path="tender-fee/meeting-remarks/:id"
                element={
                    <RouteWrapper>
                        <BI_TenderFeeMeetingRemarks />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee/approval/:instrumentId"
                element={
                    <RouteWrapper>
                        <BI_BankGuaranteeApproval />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee/meeting-remarks/:id"
                element={
                    <RouteWrapper>
                        <BI_BankGuaranteeMeetingRemarks />
                    </RouteWrapper>
                }
            />
            <Route
                path="fdr/details/:id"
                element={
                    <RouteWrapper>
                        <BI_FDRDetails />
                    </RouteWrapper>
                }
            />
            <Route
                path="cheque/details/:id"
                element={
                    <RouteWrapper>
                        <BI_ChequeDetails />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee/details/:id"
                element={
                    <RouteWrapper>
                        <BI_BankGuaranteeDetails />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-guarantee/edit/:id"
                element={
                    <RouteWrapper>
                        <BI_BankGuaranteeEdit />
                    </RouteWrapper>
                }
            />
            <Route
                path="bank-transfer/details/:id"
                element={
                    <RouteWrapper>
                        <BI_BankTransferDetails />
                    </RouteWrapper>
                }
            />
            <Route
                path="pay-on-portal/details/:id"
                element={
                    <RouteWrapper>
                        <BI_PayOnPortalDetails />
                    </RouteWrapper>
                }
            />
        </Routes>
    );
}
