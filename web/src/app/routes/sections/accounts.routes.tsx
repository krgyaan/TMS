import { lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { RouteWrapper } from "../components/RouteWrapper";

const Accounts_Imprests = lazy(() => import("@/modules/imprest/UsersImpresstListPage"));
const Accounts_Imprests_Create = lazy(() => import("@/modules/imprest/CreateImprestPage"));
const Accounts_Imprests_Edit = lazy(() => import("@/modules/imprest/EditImprestPage"));
const Accounts_Imprests_PaymentHistory = lazy(() => import("@/modules/imprest/PaymentHistoryPage"));
const Accounts_Imprests_Voucher = lazy(() => import("@/modules/imprest/VoucherListPage"));
const Accounts_Imprests_VoucherLedgerReview = lazy(() => import("@/modules/imprest/VoucherLedgerReviewPage"));
const Accounts_Imprests_VoucherJournalPreview = lazy(() => import("@/modules/imprest/JournalPreviewPage"));
const Accounts_FinancialDocs = lazy(() => import("@/modules/accounts/financial-docs"));
const Accounts_LoanAdvances = lazy(() => import("@/modules/accounts/loan-advances/LoanAdvanceListPage"));
const Accounts_LoanAdvances_Create = lazy(() => import("@/modules/accounts/loan-advances/LoanAdvanceCreatePage"));
const Accounts_LoanAdvances_Edit = lazy(() => import("@/modules/accounts/loan-advances/LoanAdvanceEditPage"));
const Accounts_LoanAdvances_View = lazy(() => import("@/modules/accounts/loan-advances/LoanAdvanceShowPage"));
const Accounts_LoanAdvances_Emi = lazy(() => import("@/modules/accounts/loan-advances/LoanEmiPage"));
const Accounts_LoanAdvances_Tds = lazy(() => import("@/modules/accounts/loan-advances/LoanTdsPage"));
const Accounts_LoanAdvances_Closure = lazy(() => import("@/modules/accounts/loan-advances/LoanClosurePage"));
const Accounts_Insurance = lazy(() => import("@/modules/insurance/pages/InsuranceDashboardPage"));
const Accounts_Insurance_Create = lazy(() => import("@/modules/insurance/pages/InsuranceCreatePage"));
const Accounts_Insurance_Edit = lazy(() => import("@/modules/insurance/pages/InsuranceEditPage"));
const Accounts_Insurance_View = lazy(() => import("@/modules/insurance/pages/InsuranceViewPage"));
const Accounts_GSTChecklists = lazy(() => import("@/modules/accounts/gst-checklists/GstChecklistListPage"));
const Accounts_TDSReturns = lazy(() => import("@/modules/accounts/tds-returns/TdsReturnListPage"));
const Accounts_FixedExpenses = lazy(() => import("@/modules/accounts/fixed-expenses/FixedExpenseListPage"));
const Accounts_FixedExpenses_Create = lazy(() => import("@/modules/accounts/fixed-expenses/FixedExpenseCreatePage"));
const Accounts_FixedExpenses_Edit = lazy(() => import("@/modules/accounts/fixed-expenses/FixedExpenseEditPage"));
const Accounts_FixedExpenses_View = lazy(() => import("@/modules/accounts/fixed-expenses/FixedExpenseShowPage"));

const TaskChecklistDashboard = lazy(() => import("@/modules/accounts/task-checklist/ChecklistDashboard"));
const TaskChecklistCreate = lazy(() => import("@/modules/accounts/task-checklist/ChecklistCreate"));
const TaskChecklistEdit = lazy(() => import("@/modules/accounts/task-checklist/ChecklistEdit"));
const TaskChecklistView = lazy(() => import("@/modules/accounts/task-checklist/ChecklistView"));
const TaskChecklistReport = lazy(() => import("@/modules/accounts/task-checklist/ChecklistReport"));
const Imprest_Admin_UserView = lazy(() => import("@/modules/imprest/UserImprestsPage"));

const TaskDashboard = lazy(() => import("@/modules/accounts/delegation/TaskDashboard"));
const AddTask = lazy(() => import("@/modules/accounts/delegation/AddTask"));
const TaskDetail = lazy(() => import("@/modules/accounts/delegation/TaskDetail"));
const TaskStatusUpdate = lazy(() => import("@/modules/accounts/delegation/TaskStatusUpdate"));

const Accounts_PurchaseOrderTabs = lazy(() => import("@/modules/operations/purchase-orders/pages/PurchaseOrderTabsPage"));
const Accounts_PoClosure = lazy(() => import("@/modules/operations/purchase-orders/pages/PoClosurePage"));
const Accounts_PaymentRequestTabs = lazy(() => import("@/modules/operations/payment-requests/PaymentRequestTabsPage"));
const Accounts_SaleInvoiceTabs = lazy(() => import("@/modules/operations/sale-invoices/SaleInvoiceTabsPage"));
const Accounts_VendorWorkOrderTabs = lazy(() => import("@/modules/operations/vendor-work-orders/VendorWorkOrderTabsPage"));
const Accounts_VwoClosure = lazy(() => import("@/modules/operations/vendor-work-orders/pages/VwoClosurePage"));
const Accounts_VendorMaster = lazy(() => import("@/modules/master/vendor-master/VendorListPage"));
const Accounts_VendorMaster_Create = lazy(() => import("@/modules/master/vendor-master/VendorCreatePage"));
const Accounts_VendorMaster_Edit = lazy(() => import("@/modules/master/vendor-master/VendorEditPage"));
const Accounts_VendorMaster_View = lazy(() => import("@/modules/master/vendor-master/VendorViewPage"));
const Accounts_Parties = lazy(() => import("@/modules/master/vendor-master/PartyListPage"));
const Accounts_InventoryPage = lazy(() => import("@/modules/operations/inventory/pages/InventoryPage"));
const Accounts_ItemMaster = lazy(() => import("@/modules/accounts/inventory-items/InventoryItemListPage"));
const Accounts_ItemMaster_Detail = lazy(() => import("@/modules/accounts/inventory-items/InventoryItemShowPage"));

export default function AccountsRoutes() {
    return (
        <Routes>
            <Route
                path="imprests"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/create"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/user/:id"
                element={
                    <RouteWrapper>
                        <Imprest_Admin_UserView />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/payment-history"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests_PaymentHistory />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/voucher"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests_Voucher />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/voucher/:userId"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests_Voucher />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/voucher/:voucherId/ledger-review"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests_VoucherLedgerReview />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/voucher/:voucherId/journal-preview"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests_VoucherJournalPreview />
                    </RouteWrapper>
                }
            />
            <Route
                path="imprests/:id/edit"
                element={
                    <RouteWrapper>
                        <Accounts_Imprests_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="financial-docs"
                element={
                    <RouteWrapper>
                        <Accounts_FinancialDocs />
                    </RouteWrapper>
                }
            />
            <Route
                path="loan-advances"
                element={
                    <RouteWrapper>
                        <Accounts_LoanAdvances />
                    </RouteWrapper>
                }
            />
            <Route
                path="loan-advances/create"
                element={
                    <RouteWrapper>
                        <Accounts_LoanAdvances_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="loan-advances/:id/edit"
                element={
                    <RouteWrapper>
                        <Accounts_LoanAdvances_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="loan-advances/:id"
                element={
                    <RouteWrapper>
                        <Accounts_LoanAdvances_View />
                    </RouteWrapper>
                }
            />
            <Route
                path="loan-advances/emis/:id"
                element={
                    <RouteWrapper>
                        <Accounts_LoanAdvances_Emi />
                    </RouteWrapper>
                }
            />
            <Route
                path="loan-advances/tds/:id"
                element={
                    <RouteWrapper>
                        <Accounts_LoanAdvances_Tds />
                    </RouteWrapper>
                }
            />
            <Route
                path="loan-advances/closure/:id"
                element={
                    <RouteWrapper>
                        <Accounts_LoanAdvances_Closure />
                    </RouteWrapper>
                }
            />
            <Route
                path="insurance"
                element={
                    <RouteWrapper>
                        <Accounts_Insurance />
                    </RouteWrapper>
                }
            />
            <Route
                path="insurance/create"
                element={
                    <RouteWrapper>
                        <Accounts_Insurance_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="insurance/:id/edit"
                element={
                    <RouteWrapper>
                        <Accounts_Insurance_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="insurance/:id"
                element={
                    <RouteWrapper>
                        <Accounts_Insurance_View />
                    </RouteWrapper>
                }
            />
            <Route
                path="account-checklists"
                element={
                    <RouteWrapper>
                        <TaskChecklistDashboard />
                    </RouteWrapper>
                }
            />
            <Route
                path="gst-checklists"
                element={
                    <RouteWrapper>
                        <Accounts_GSTChecklists />
                    </RouteWrapper>
                }
            />
            <Route
                path="tds-returns"
                element={
                    <RouteWrapper>
                        <Accounts_TDSReturns />
                    </RouteWrapper>
                }
            />
            <Route path="tds-checklists" element={<Navigate to="/accounts/tds-returns" replace />} />
            <Route
                path="fixed-expenses"
                element={
                    <RouteWrapper>
                        <Accounts_FixedExpenses />
                    </RouteWrapper>
                }
            />
            <Route
                path="fixed-expenses/create"
                element={
                    <RouteWrapper>
                        <Accounts_FixedExpenses_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="fixed-expenses/:id/edit"
                element={
                    <RouteWrapper>
                        <Accounts_FixedExpenses_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="fixed-expenses/:id"
                element={
                    <RouteWrapper>
                        <Accounts_FixedExpenses_View />
                    </RouteWrapper>
                }
            />

            <Route
                path="task-checklists"
                element={
                    <RouteWrapper>
                        <TaskChecklistDashboard />
                    </RouteWrapper>
                }
            />
            <Route
                path="task-checklists/create"
                element={
                    <RouteWrapper>
                        <TaskChecklistCreate />
                    </RouteWrapper>
                }
            />
            <Route
                path="task-checklists/:id/edit"
                element={
                    <RouteWrapper>
                        <TaskChecklistEdit />
                    </RouteWrapper>
                }
            />
            <Route
                path="task-checklists/:id/view"
                element={
                    <RouteWrapper>
                        <TaskChecklistView />
                    </RouteWrapper>
                }
            />
            <Route
                path="task-checklists/:id/report"
                element={
                    <RouteWrapper>
                        <TaskChecklistReport />
                    </RouteWrapper>
                }
            />

            <Route
                path="delegation"
                element={
                    <RouteWrapper>
                        <TaskDashboard />
                    </RouteWrapper>
                }
            />
            <Route
                path="purchase-orders"
                element={
                    <RouteWrapper>
                        <Accounts_PurchaseOrderTabs />
                    </RouteWrapper>
                }
            />
            <Route
                path="purchase-orders/:poId/closure"
                element={
                    <RouteWrapper>
                        <Accounts_PoClosure />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-master"
                element={
                    <RouteWrapper>
                        <Accounts_VendorMaster />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-master/create"
                element={
                    <RouteWrapper>
                        <Accounts_VendorMaster_Create />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-master/:id/edit"
                element={
                    <RouteWrapper>
                        <Accounts_VendorMaster_Edit />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-master/:id"
                element={
                    <RouteWrapper permission={{ module: "accounts.vendor-master", action: "read" }}>
                        <Accounts_VendorMaster_View />
                    </RouteWrapper>
                }
            />
            <Route
                path="parties"
                element={
                    <RouteWrapper>
                        <Accounts_Parties />
                    </RouteWrapper>
                }
            />
            <Route
                path="sale-invoices"
                element={
                    <RouteWrapper>
                        <Accounts_SaleInvoiceTabs />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-work-orders"
                element={
                    <RouteWrapper>
                        <Accounts_VendorWorkOrderTabs />
                    </RouteWrapper>
                }
            />
            <Route
                path="vendor-work-orders/:id/closure"
                element={
                    <RouteWrapper>
                        <Accounts_VwoClosure />
                    </RouteWrapper>
                }
            />
            <Route
                path="payment-requests"
                element={
                    <RouteWrapper>
                        <Accounts_PaymentRequestTabs />
                    </RouteWrapper>
                }
            />
            <Route
                path="inventory"
                element={
                    <RouteWrapper>
                        <Accounts_InventoryPage />
                    </RouteWrapper>
                }
            />
            <Route
                path="item-master"
                element={
                    <RouteWrapper permission={{ module: "accounts.item-master", action: "read" }}>
                        <Accounts_ItemMaster team="accounts" />
                    </RouteWrapper>
                }
            />
            <Route
                path="item-master/:id"
                element={
                    <RouteWrapper permission={{ module: "accounts.item-master", action: "read" }}>
                        <Accounts_ItemMaster_Detail team="accounts" />
                    </RouteWrapper>
                }
            />
            <Route path="item" element={<Navigate to="/accounts/item-master" replace />} />
            <Route
                path="delegation/add"
                element={
                    <RouteWrapper>
                        <AddTask />
                    </RouteWrapper>
                }
            />
            <Route
                path="delegation/:id"
                element={
                    <RouteWrapper>
                        <TaskDetail />
                    </RouteWrapper>
                }
            />
            <Route
                path="delegation/:id/update"
                element={
                    <RouteWrapper>
                        <TaskStatusUpdate />
                    </RouteWrapper>
                }
            />
        </Routes>
    );
}
