import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { RouteWrapper } from "../components/RouteWrapper";

const Basic_Details = lazy(() => import("@/modules/operations/wo-basic-details/BasicDetailListPage"));
const Basic_Details_Create = lazy(() => import("@/modules/operations/wo-basic-details/BasicDetailCreatePage"));
const Basic_Details_Edit = lazy(() => import("@/modules/operations/wo-basic-details/BasicDetailEditPage"));
const Basic_Details_Show = lazy(() => import("@/modules/operations/wo-basic-details/BasicDetailShowPage"));
const Assign_Oe = lazy(() => import("@/modules/operations/wo-basic-details/AssignOePage"));

const Wo_Details_Create = lazy(() => import("@/modules/operations/wo-details/WoDetailCreatePage"));
const Wo_Details_Edit = lazy(() => import("@/modules/operations/wo-details/WoDetailEditPage"));
const Wo_Details_Show = lazy(() => import("@/modules/operations/wo-details/WoDetailShowPage"));

const Wo_Details_Acceptance = lazy(() => import("@/modules/operations/wo-details/WoDetailListPage"));
const Wo_Details_Acceptance_Create = lazy(() => import("@/modules/operations/wo-details/WoAcceptancePage"));
const Wo_Details_Acceptance_Edit = lazy(() => import("@/modules/operations/wo-details/WoAcceptancePage"));
const Wo_Acceptance_RaiseQuery_Create = lazy(() => import("@/modules/operations/wo-details/WoRaiseQueryPage"));
const Wo_Acceptance_RaiseQuery_Edit = lazy(() => import("@/modules/operations/wo-details/WoRaiseQueryEditPage"));
const Wo_Upload = lazy(() => import("@/modules/operations/wo-details/WoUploadPage"));

const Operations_KickOff = lazy(() => import("@/modules/operations/kick-off/KickOffListPage"));
const Operations_KickOffCreate = lazy(() => import("@/modules/operations/kick-off/KickOffCreatePage"));
const Operations_KickOffShow = lazy(() => import("@/modules/operations/kick-off/KickOffShowPage"));

const Operations_ContractAgreement = lazy(() => import("@/modules/operations/contract-agreement/ContractAgreementListPage"));
const Operations_ContractAgreementShow = lazy(() => import("@/modules/operations/contract-agreement/ContractAgreementShowPage"));

const Operations_ProjectRfqList = lazy(() => import("@/modules/operations/project-rfqs/ProjectRfqListPage"));
const Operations_ProjectRfqCreate = lazy(() => import("@/modules/operations/project-rfqs/ProjectRfqCreatePage"));
const Operations_ProjectRfqEdit = lazy(() => import("@/modules/operations/project-rfqs/ProjectRfqEditPage"));
const Operations_ProjectRfqView = lazy(() => import("@/modules/operations/project-rfqs/ProjectRfqViewPage"));
const Operations_ProjectRfqResponse = lazy(() => import("@/modules/operations/project-rfqs/ProjectRfqResponseCreatePage"));

const Operations_ProjectDashboard = lazy(() => import("@/modules/operations/project-dashboard/ProjectDashboardPage"));
const Operations_ProjectListPage = lazy(() => import("@/modules/operations/project-dashboard/ProjectListPage"));
const Operations_ProjectShowPage = lazy(() => import("@/modules/operations/project-dashboard/ProjectShowPage"));
const Operations_RaisePoFormPage = lazy(() => import("@/modules/operations/purchase-orders/pages/CreatePurchaseOrderPage"));
const Operations_ViewPoPage = lazy(() => import("@/modules/operations/purchase-orders/pages/ViewPurchaseOrderPage"));
const Operations_EditPOPage = lazy(() => import("@/modules/operations/purchase-orders/pages/EditPurchaseOrderPage"));
const Operations_PoPdfVersions = lazy(() => import("@/modules/operations/purchase-orders/pages/PoPdfVersionsPage"));
const Operations_PurchaseOrderTabs = lazy(() => import("@/modules/operations/purchase-orders/pages/PurchaseOrderTabsPage"));
const Operations_RaiseSaleInvoiceFormPage = lazy(() => import("@/modules/operations/sale-invoices/CreateSaleInvoicePage"));
const Operations_SaleInvoiceTabs = lazy(() => import("@/modules/operations/sale-invoices/SaleInvoiceTabsPage"));
const Operations_ViewSaleInvoice = lazy(() => import("@/modules/operations/sale-invoices/ViewSaleInvoicePage"));

const Operations_RaiseVendorWoFormPage = lazy(() => import("@/modules/operations/vendor-work-orders/CreateVendorWorkOrderPage"));
const Operations_ViewVendorWoPage = lazy(() => import("@/modules/operations/vendor-work-orders/pages/ViewVendorWorkOrderPage"));
const Operations_OrderTlApprovalPage = lazy(() => import("@/modules/operations/order-view/OrderTlApprovalPage"));
const Operations_OrderApprovalsFeedPage = lazy(() => import("@/modules/operations/order-view/OrderApprovalsFeedPage"));
const Operations_EditVendorWoPage = lazy(() => import("@/modules/operations/vendor-work-orders/EditVendorWorkOrderPage"));
const Operations_VendorWorkOrderTabs = lazy(() => import("@/modules/operations/vendor-work-orders/VendorWorkOrderTabsPage"));
const Operations_VendorWoPdfVersions = lazy(() => import("@/modules/operations/vendor-work-orders/VendorWoPdfVersionsPage"));

const Operations_CreatePurchaseInvoice = lazy(() => import("@/modules/operations/purchase-invoices/CreatePurchaseInvoicePage"));
const Operations_EditPurchaseInvoice = lazy(() => import("@/modules/operations/purchase-invoices/EditPurchaseInvoicePage"));
const Operations_CreatePaymentRequest = lazy(() => import("@/modules/operations/payment-requests/CreatePaymentRequestPage"));
const Operations_EditPaymentRequest = lazy(() => import("@/modules/operations/payment-requests/EditPaymentRequestPage"));
const Operations_PaymentRequestTabs = lazy(() => import("@/modules/operations/payment-requests/PaymentRequestTabsPage"));
const Operations_CreateProjectInsurance = lazy(() => import("@/modules/operations/project-dashboard/pages/CreateProjectInsurancePage"));
const Operations_CreateBiBankGuarantee = lazy(() => import("@/modules/operations/project-dashboard/pages/CreateBiBankGuaranteePage"));
const Operations_CreateBiFdr = lazy(() => import("@/modules/operations/project-dashboard/pages/CreateBiFdrPage"));
const Operations_CreateBiDemandDraft = lazy(() => import("@/modules/operations/project-dashboard/pages/CreateBiDemandDraftPage"));
const Operations_BiRequestView = lazy(() => import("@/modules/operations/project-dashboard/pages/BiRequestViewPage"));
const Operations_BiRequestList = lazy(() => import("@/modules/operations/bi-requests/pages/BiRequestListPage"));
const Operations_ItemMaster = lazy(() => import("@/modules/accounts/inventory-items/InventoryItemListPage"));
const Operations_ItemMaster_Detail = lazy(() => import("@/modules/accounts/inventory-items/InventoryItemShowPage"));

export default function OperationsRoutes() {
    return (
        <Routes>
            <Route
                path="item-master"
                element={
                    <RouteWrapper permission={{ module: "operations.item-master", action: "read" }}>
                        <Operations_ItemMaster team="operations" />
                    </RouteWrapper>
                }
            />
            <Route
                path="item-master/:id"
                element={
                    <RouteWrapper permission={{ module: "operations.item-master", action: "read" }}>
                        <Operations_ItemMaster_Detail team="operations" />
                    </RouteWrapper>
                }
            />
            <Route path="item" element={<Navigate to="/operations/item-master" replace />} />
            <Route
                path="work-order/details/basic"
                element={
                    <RouteWrapper>
                        <Basic_Details />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/details/basic/create"
                element={
                    <RouteWrapper>
                        <Basic_Details_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/details/basic/:id/edit"
                element={
                    <RouteWrapper>
                        <Basic_Details_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/details/basic/:id"
                element={
                    <RouteWrapper>
                        <Basic_Details_Show />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/details/full/create/:woBasicDetailId"
                element={
                    <RouteWrapper>
                        <Wo_Details_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/details/full/:id/edit"
                element={
                    <RouteWrapper>
                        <Wo_Details_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/details/full/:id"
                element={
                    <RouteWrapper>
                        <Wo_Details_Show />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/details/assign-oe/:id"
                element={
                    <RouteWrapper>
                        <Assign_Oe />
                    </RouteWrapper>
                }
            />

            <Route
                path="work-order/acceptance"
                element={
                    <RouteWrapper>
                        <Wo_Details_Acceptance />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/acceptance/:id"
                element={
                    <RouteWrapper>
                        <Wo_Details_Acceptance_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/acceptance/raise-query/:id"
                element={
                    <RouteWrapper>
                        <Wo_Acceptance_RaiseQuery_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/acceptance/raise-query/:id/edit"
                element={
                    <RouteWrapper>
                        <Wo_Acceptance_RaiseQuery_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/acceptance/:id/edit"
                element={
                    <RouteWrapper>
                        <Wo_Details_Acceptance_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/acceptance/upload/:id"
                element={
                    <RouteWrapper>
                        <Wo_Upload />
                    </RouteWrapper>
                }
            />

            <Route
                path="work-order/kick-off"
                element={
                    <RouteWrapper>
                        <Operations_KickOff />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/kick-off/create/:id"
                element={
                    <RouteWrapper>
                        <Operations_KickOffCreate />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/kick-off/:id"
                element={
                    <RouteWrapper>
                        <Operations_KickOffShow />
                    </RouteWrapper>
                }
            />

            <Route
                path="work-order/contract-agreement"
                element={
                    <RouteWrapper>
                        <Operations_ContractAgreement />
                    </RouteWrapper>
                }
            />
            <Route
                path="work-order/contract-agreement/:id"
                element={
                    <RouteWrapper>
                        <Operations_ContractAgreementShow />
                    </RouteWrapper>
                }
            />

            <Route
                path="project-rfqs"
                element={
                    <RouteWrapper permission={{ module: "ops.rfqs", action: "read" }}>
                        <Operations_ProjectRfqList />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-rfqs/response/:rfqId"
                element={
                    <RouteWrapper permission={{ module: "ops.rfqs", action: "read" }}>
                        <Operations_ProjectRfqResponse />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-rfqs/project/:projectId/create"
                element={
                    <RouteWrapper permission={{ module: "ops.rfqs", action: "create" }}>
                        <Operations_ProjectRfqCreate />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-rfqs/project/:projectId"
                element={
                    <RouteWrapper permission={{ module: "ops.rfqs", action: "read" }}>
                        <Operations_ProjectRfqView />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-rfqs/:rfqId/edit"
                element={
                    <RouteWrapper permission={{ module: "ops.rfqs", action: "update" }}>
                        <Operations_ProjectRfqEdit />
                    </RouteWrapper>
                }
            />

            <Route
                path="project-dashboard"
                element={
                    <RouteWrapper>
                        <Operations_ProjectListPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="bi-requests"
                element={
                    <RouteWrapper permission={{ module: "ops.bi-requests", action: "read" }}>
                        <Operations_BiRequestList />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId"
                element={
                    <RouteWrapper>
                        <Operations_ProjectDashboard />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/show/:id"
                element={
                    <RouteWrapper>
                        <Operations_ProjectShowPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/purchase-order/create"
                element={
                    <RouteWrapper>
                        <Operations_RaisePoFormPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/purchase-order/:poId"
                element={
                    <RouteWrapper>
                        <Operations_ViewPoPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/purchase-order/:poId/edit"
                element={
                    <RouteWrapper>
                        <Operations_EditPOPage />
                    </RouteWrapper>
                }
            ></Route>
            <Route
                path="project-dashboard/:projectId/purchase-order/:poId/pdf-versions"
                element={
                    <RouteWrapper>
                        <Operations_PoPdfVersions />
                    </RouteWrapper>
                }
            />
            <Route
                path="purchase-orders"
                element={
                    <RouteWrapper>
                        <Operations_PurchaseOrderTabs />
                    </RouteWrapper>
                }
            />
            <Route
                path="purchase-orders/:poId"
                element={
                    <RouteWrapper>
                        <Operations_ViewPoPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-work-orders"
                element={
                    <RouteWrapper>
                        <Operations_VendorWorkOrderTabs />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-work-orders/:woId"
                element={
                    <RouteWrapper>
                        <Operations_ViewVendorWoPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="approvals"
                element={
                    <RouteWrapper>
                        <Operations_OrderApprovalsFeedPage />
                    </RouteWrapper>
                }
            />
            <Route
                path=":type/:id/approval"
                element={
                    <RouteWrapper>
                        <Operations_OrderTlApprovalPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/vendor-work-order/create"
                element={
                    <RouteWrapper>
                        <Operations_RaiseVendorWoFormPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/vendor-work-order/:woId"
                element={
                    <RouteWrapper>
                        <Operations_ViewVendorWoPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/vendor-work-order/:woId/edit"
                element={
                    <RouteWrapper>
                        <Operations_EditVendorWoPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/vendor-work-order/:woId/pdf-versions"
                element={
                    <RouteWrapper>
                        <Operations_VendorWoPdfVersions />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/sale-invoice/create"
                element={
                    <RouteWrapper>
                        <Operations_RaiseSaleInvoiceFormPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="sale-invoices"
                element={
                    <RouteWrapper>
                        <Operations_SaleInvoiceTabs />
                    </RouteWrapper>
                }
            />
            <Route
                path="sale-invoices/:siId"
                element={
                    <RouteWrapper>
                        <Operations_ViewSaleInvoice />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/project-purchase-invoice/create"
                element={
                    <RouteWrapper>
                        <Operations_CreatePurchaseInvoice />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/project-purchase-invoice/:piId/edit"
                element={
                    <RouteWrapper>
                        <Operations_EditPurchaseInvoice />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/project-payment-request/create"
                element={
                    <RouteWrapper>
                        <Operations_CreatePaymentRequest />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/project-payment-request/:prId/edit"
                element={
                    <RouteWrapper>
                        <Operations_EditPaymentRequest />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/insurance/create"
                element={
                    <RouteWrapper>
                        <Operations_CreateProjectInsurance />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/bi-request/bank-guarantee/create"
                element={
                    <RouteWrapper>
                        <Operations_CreateBiBankGuarantee />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/bi-request/fdr/create"
                element={
                    <RouteWrapper>
                        <Operations_CreateBiFdr />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/bi-request/demand-draft/create"
                element={
                    <RouteWrapper>
                        <Operations_CreateBiDemandDraft />
                    </RouteWrapper>
                }
            />
            <Route
                path="project-dashboard/:projectId/bi-request/:requestId"
                element={
                    <RouteWrapper>
                        <Operations_BiRequestView />
                    </RouteWrapper>
                }
            />
            <Route
                path="payment-requests"
                element={
                    <RouteWrapper>
                        <Operations_PaymentRequestTabs />
                    </RouteWrapper>
                }
            />
        </Routes>
    );
}
