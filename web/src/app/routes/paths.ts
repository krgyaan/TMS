export const paths = {
    // ==================== AUTH ====================
    auth: {
        login: "/login",
        googleCallback: "/auth/google/callback",
        forgotPassword: "/forgot-password",
    },

    // ==================== PUBLIC NOTIFICATIONS ====================
    notify: {
        route: "/notify/:token",
        page: (token: string) => `/notify/${token}`,
    },
    // Short-link redirect page — resolves /n/<token> then jumps to /notify/<jwt>
    notifyShort: {
        route: "/n/:token",
        page: (token: string) => `/n/${token}`,
    },

    // ==================== INTEGRATIONS ====================
    integrations: {
        google: "/integrations/google",
        googleStatus: "/integrations/google/status",
    },

    // ==================== TENDERING ====================

    dashboard: "/",
    profile: "/profile",
    changelog: "/changelog",

    // ==================== SYSTEM ====================
    system: {
        health: "/system-health",
        tenderCosts: "/system-health/tender-costs",
    },


    training: {
        root: "/training",
        // Add future nested training paths here
    },

    // ==================== TENDERING ====================
    tendering: {
        tenders: "/tendering/tenders",
        tenderCreate: "/tendering/tenders/create",
        tenderEdit: (id: number | string) => `/tendering/tenders/${id}/edit`,
        tenderView: (id: number | string) => `/tendering/tenders/${id}`,
        infoSheetCreate: (tenderId: number | string) => `/tendering/info-sheet/create/${tenderId}`,
        infoSheetEdit: (tenderId: number | string) => `/tendering/info-sheet/edit/${tenderId}`,
        tenderApproval: "/tendering/tender-approval",
        tenderApprovalCreate: (tenderId: number | string) => `/tendering/tender-approval/create/${tenderId}`,
        tenderApprovalView: (tenderId: number | string) => `/tendering/tender-approval/${tenderId}`,
        physicalDocs: "/tendering/physical-docs",
        physicalDocsCreate: (tenderId: number | string) => `/tendering/physical-docs/create/${tenderId}`,
        physicalDocsEdit: (tenderId: number | string) => `/tendering/physical-docs/${tenderId}/edit`,
        physicalDocsView: (tenderId: number | string) => `/tendering/physical-docs/${tenderId}`,
        rfqs: "/tendering/rfqs",
        rfqsCreate: (tenderId: number | string) => `/tendering/rfqs/create/${tenderId}`,
        rfqsEdit: (tenderId: number | string) => `/tendering/rfqs/${tenderId}/edit`,
        rfqsView: (tenderId: number | string) => `/tendering/rfqs/${tenderId}`,
        rfqsResponseNew: (rfqId: number | string) => `/tendering/rfqs/response/new/${rfqId}`,
        rfqsResponses: "/tendering/rfqs/responses",
        rfqsResponseList: (rfqId: number | string) => `/tendering/rfqs/${rfqId}/responses`,
        rfqResponseView: (responseId: number | string) => `/tendering/rfqs/response/${responseId}`,
        emdsTenderFees: "/tendering/emds-tenderfees",
        emdsTenderFeesCreate: (tenderId: number | string) => `/tendering/emds-tenderfees/create/${tenderId}`,
        oldEmdsTenderFeesCreate: () => `/tendering/emds-tenderfees/old-entries/create`,
        oldEmdsForDD: () => `/tendering/emds-tenderfees/old-entries/create?mode=DD`,
        oldEmdsForFDR: () => `/tendering/emds-tenderfees/old-entries/create?mode=FDR`,
        oldEmdsForBG: () => `/tendering/emds-tenderfees/old-entries/create?mode=BG`,
        oldEmdsForCHEQUE: () => `/tendering/emds-tenderfees/old-entries/create?mode=CHEQUE`,
        biOtherThanEmdsCreate: () => `/tendering/emds-tenderfees/bi-other-than-emds/create`,
        emdsTenderFeesEdit: (id: number | string) => `/tendering/emds-tenderfees/${id}/edit`,
        emdsTenderFeesView: (tenderId: number | string) => `/tendering/emds-tenderfees/${tenderId}`,
        emdsTenderFeesFollowUp: (id: number | string) => `/tendering/emds-tenderfees/follow-up/${id}`,
        emdsSuretyBondDocuments: (instrumentId: number | string) =>
            `/tendering/emds-tenderfees/surety-bond-documents/${instrumentId}`,
        checklists: "/tendering/document-checklists",
        documentChecklistCreate: (tenderId: number | string) => `/tendering/document-checklists/create/${tenderId}`,
        documentChecklistEdit: (tenderId: number | string) => `/tendering/document-checklists/edit/${tenderId}`,
        documentChecklistView: (tenderId: number | string) => `/tendering/document-checklists/${tenderId}`,
        costingSheets: "/tendering/costing-sheets",
        costingSheetCreate: (tenderId: number | string) => `/tendering/costing-sheets/create/${tenderId}`,
        costingSheetSubmit: (tenderId: number | string) => `/tendering/costing-sheets/submit/${tenderId}`,
        costingSheetEdit: (tenderId: number | string) => `/tendering/costing-sheets/edit/${tenderId}`,
        costingSheetResubmit: (tenderId: number | string) => `/tendering/costing-sheets/resubmit/${tenderId}`,
        costingSheetView: (tenderId: number | string) => `/tendering/costing-sheets/${tenderId}`,
        costingApprovals: "/tendering/costing-approvals",
        costingApprove: (costingSheetId: number) => `/tendering/costing-approvals/approve/${costingSheetId}`,
        costingEditApproval: (costingSheetId: number) => `/tendering/costing-approvals/edit/${costingSheetId}`,
        costingApprovalView: (tenderId: number) => `/tendering/costing-approvals/view/${tenderId}`,
        bidSubmissions: "/tendering/bid-submissions",
        bidSubmit: (tenderId: number) => `/tendering/bid-submissions/submit/${tenderId}`,
        bidEdit: (bidSubmissionId: number) => `/tendering/bid-submissions/edit/${bidSubmissionId}`,
        bidMarkMissed: (tenderId: number) => `/tendering/bid-submissions/mark-missed/${tenderId}`,
        bidMissedGlobal: (tenderId: number, stage: string) => `/tendering/bid-submissions/mark-missed/${tenderId}/${stage}`,
        bidEditMissed: (bidSubmissionId: number) => `/tendering/bid-submissions/edit-missed/${bidSubmissionId}`,
        bidView: (tenderId: number) => `/tendering/bid-submissions/view/${tenderId}`,
        tqManagement: "/tendering/tq-management",
        tqReceived: (tenderId: number) => `/tendering/tq-management/received/${tenderId}`,
        tqEditReceived: (tenderId: number) => `/tendering/tq-management/edit-received/${tenderId}`,
        tqReplied: (tenderId: number) => `/tendering/tq-management/replied/${tenderId}`,
        tqEditReplied: (tenderId: number) => `/tendering/tq-management/edit-replied/${tenderId}`,
        tqMissed: (tenderId: number) => `/tendering/tq-management/missed/${tenderId}`,
        tqEditMissed: (tenderId: number) => `/tendering/tq-management/edit-missed/${tenderId}`,
        tqView: (tenderId: number) => `/tendering/tq-management/view/${tenderId}`,
        ras: "/tendering/reverse-auctions",
        rasSchedule: (tenderId: number) => `/tendering/reverse-auctions/schedule/${tenderId}`,
        rasUploadResult: (raId: number) => `/tendering/reverse-auctions/upload-result/${raId}`,
        rasShow: (tenderId: number) => `/tendering/reverse-auctions/${tenderId}`,
        rasEdit: (id: number) => `/tendering/reverse-auctions/${id}/edit`,
        results: "/tendering/results",
        resultsUpload: (tenderId: number) => `/tendering/results/upload/${tenderId}`,
        resultsShow: (tenderId: number) => `/tendering/results/${tenderId}`,
        resultsEdit: (id: number) => `/tendering/results/${id}/edit`,
        requestExtension: "/tendering/request-extension",
        requestExtensionCreate: (tenderId: number) => `/tendering/request-extension/${tenderId}/create`,
        requestExtensionEdit: (tenderId: number, id: number) => `/tendering/request-extension/${tenderId}/edit/${id}`,
        requestExtensionView: (tenderId: number, id: number) => `/tendering/request-extension/${tenderId}/view/${id}`,
        submitQuery: "/tendering/submit-queries",
        submitQueryCreate: (tenderId: number) => `/tendering/submit-queries/${tenderId}/create`,
        submitQueryEdit: (tenderId: number, id: number) => `/tendering/submit-queries/${tenderId}/edit/${id}`,
        submitQueryView: (tenderId: number, id: number) => `/tendering/submit-queries/${tenderId}/view/${id}`,
        timerDashboard: "/tendering/timer-dashboard",
    },

    // ==================== OPERATIONS ====================
    operations: {
        itemMaster: "/operations/item-master",
        itemMasterView: (id: number | string) => `/operations/item-master/${id}`,
        woBasicDetailListPage: "/operations/work-order/details/basic",
        woBasicDetailCreatePage: "/operations/work-order/details/basic/create",
        woBasicDetailEditPage: (id: number) => `/operations/work-order/details/basic/${id}/edit`,
        woBasicDetailShowPage: (id: number) => `/operations/work-order/details/basic/${id}`,
        woAssignOePage: (id: number) => `/operations/work-order/details/assign-oe/${id}`,
        woDetailCreatePage: (woBasicDetailId: number) => `/operations/work-order/details/full/create/${woBasicDetailId}`,
        woDetailEditPage: (id: number) => `/operations/work-order/details/full/${id}/edit`,
        woDetailShowPage: (id: number) => `/operations/work-order/details/full/${id}`,
        woDetailAcceptanceListPage: "/operations/work-order/acceptance",
        woAcceptancePage: (id: number) => `/operations/work-order/acceptance/${id}`,
        woAcceptanceEditPage: (id: number) => `/operations/work-order/acceptance/${id}/edit`,
        woRaiseQueryPage: (id: number) => `/operations/work-order/acceptance/raise-query/${id}`,
        woRaiseQueryEditPage: (id: number) => `/operations/work-order/acceptance/raise-query/${id}/edit`,
        woUploadPage: (id: number) => `/operations/work-order/acceptance/upload/${id}`,

        woKickOffListPage: "/operations/work-order/kick-off",
        woKickOffCreatePage: (id: number) => `/operations/work-order/kick-off/create/${id}`,
        woKickOffShowPage: (id: number) => `/operations/work-order/kick-off/${id}`,

        contractAgreementListPage: "/operations/work-order/contract-agreement",
        contractAgreementShowPage: (id: number) => `/operations/work-order/contract-agreement/${id}`,

        projectListPage: "/operations/project-dashboard",
        projectListApi: "/projects/list",
        biRequests: "/operations/bi-requests",
        projectDashboard: (id?: number) => id ? `/operations/project-dashboard/${id}` : "/operations/project-dashboard",
        projectShowPage: (id: number) => `/operations/project-dashboard/show/${id}`,
        projectRfqs: "/operations/project-rfqs",
        projectRfqCreate: (projectId: number) => `/operations/project-rfqs/project/${projectId}/create`,
        projectRfqView: (projectId: number) => `/operations/project-rfqs/project/${projectId}`,
        projectRfqEdit: (rfqId: number) => `/operations/project-rfqs/${rfqId}/edit`,
        projectRfqResponse: (rfqId: number | string) => `/operations/project-rfqs/response/${rfqId}`,
        raisePoForm: (projectId: number) => `/operations/project-dashboard/${projectId}/purchase-order/create`,
        viewPoPage: (poId: number, projectId: number) => `/operations/project-dashboard/${projectId}/purchase-order/${poId}`,
        editPoPage: (poId: number, projectId: number) => `/operations/project-dashboard/${projectId}/purchase-order/${poId}/edit`,
        poPdfVersions: (poId: number, projectId: number) => `/operations/project-dashboard/${projectId}/purchase-order/${poId}/pdf-versions`,
        purchaseOrders: "/operations/purchase-orders",
        purchaseInvoices: "/operations/purchase-invoices",
        viewPurchaseInvoice: (piId: number) => `/operations/purchase-invoices/${piId}`,
        vendorWorkOrders: "/operations/vendor-work-orders",
        raiseVendorWoForm: (projectId: number) => `/operations/project-dashboard/${projectId}/vendor-work-order/create`,
        viewVendorWoPage: (woId: number, projectId: number) => `/operations/project-dashboard/${projectId}/vendor-work-order/${woId}`,
        editVendorWoPage: (woId: number, projectId: number) => `/operations/project-dashboard/${projectId}/vendor-work-order/${woId}/edit`,
        vendorWoPdfVersions: (woId: number, projectId: number) => `/operations/project-dashboard/${projectId}/vendor-work-order/${woId}/pdf-versions`,

        raiseProjectPurchaseInvoiceForm: (projectId: number, poId?: number) =>
            `/operations/project-dashboard/${projectId}/project-purchase-invoice/create${poId ? `?poId=${poId}` : ''}`,
        raiseVendorWoInvoiceForm: (projectId: number, vwoId?: number) =>
            `/operations/project-dashboard/${projectId}/project-purchase-invoice/create${vwoId ? `?vwoId=${vwoId}` : ''}`,
        editProjectPurchaseInvoicePage: (piId: number, projectId: number) => `/operations/project-dashboard/${projectId}/project-purchase-invoice/${piId}/edit`,
        raiseSaleInvoiceForm: (projectId: number) =>
            `/operations/project-dashboard/${projectId}/sale-invoice/create`,
        saleInvoices: "/operations/sale-invoices",
        raiseDeliveryChallanForm: (projectId: number) =>
            `/operations/project-dashboard/${projectId}/delivery-challan/create`,
        deliveryChallans: "/operations/delivery-challans",
        viewDeliveryChallan: (dcId: number) => `/operations/delivery-challans/${dcId}`,
        dcPdfVersions: (dcId: number) => `/operations/delivery-challans/${dcId}/pdf-versions`,
        viewSaleInvoice: (siId: number) => `/operations/sale-invoices/${siId}`,
        siPdfVersions: (siId: number) => `/operations/sale-invoices/${siId}/pdf-versions`,
        raiseProjectPaymentRequestForm: (projectId: number, poId?: number, vwoId?: number) =>
            `/operations/project-dashboard/${projectId}/project-payment-request/create${poId ? `?poId=${poId}` : vwoId ? `?vwoId=${vwoId}` : ''}`,
        editProjectPaymentRequestPage: (prId: number, projectId: number) => `/operations/project-dashboard/${projectId}/project-payment-request/${prId}/edit`,
        raiseProjectInsuranceForm: (projectId: number) => `/operations/project-dashboard/${projectId}/insurance/create`,
        raiseProjectInsuranceRenewalForm: (projectId: number, policyId: number) =>
            `/operations/project-dashboard/${projectId}/insurance/create?policyId=${policyId}`,
        biRequestBgCreate: (projectId: number) =>
            `/operations/project-dashboard/${projectId}/bi-request/bank-guarantee/create`,
        biRequestFdrCreate: (projectId: number) =>
            `/operations/project-dashboard/${projectId}/bi-request/fdr/create`,
        biRequestDdCreate: (projectId: number) =>
            `/operations/project-dashboard/${projectId}/bi-request/demand-draft/create`,
        biRequestView: (projectId: number, requestId: number) =>
            `/operations/project-dashboard/${projectId}/bi-request/${requestId}`,
        paymentRequests: "/operations/payment-requests",
    },

    // ==================== SERVICES ====================
    services: {
        customer: "/services/customer",
        customerCreate: "/services/customer/create",
        customerEdit: (id: number | string) => `/services/customer/${id}/edit`,
        customerShow: (id: number | string) => `/services/customer/${id}`,
        customerView: (id: number | string) => `/services/customer/${id}/view`,
        conference: "/services/conference",
        conferenceCreate: "/services/conference/create",
        conferenceView: (id: number | string) => `/services/conference/${id}/view`,
        conferenceShow: (id: number | string) => `/services/conference/${id}`,
        visit: "/services/visit",
        visitCreate: "/services/visit/create",
        visitView: (id: number | string) => `/services/visit/${id}/view`,
        visitShow: (id: number | string) => `/services/visit/${id}`,
        feedback: "/services/feedback",
        feedbackForm: "/services/feedback/form",
        feedbackView: (id: number | string) => `/services/feedback/${id}/view`,
        feedbackShow: (id: number | string) => `/services/feedback/${id}`,
        amc: "/services/amc",
        amcCreate: "/services/amc/create",
        amcEdit: (id: number | string) => `/services/amc/${id}/edit`,
        amcShow: (id: number | string) => `/services/amc/${id}`,
        amcView: (id: number | string) => `/services/amc/${id}/view`,
        amcServices: "/services/amc-services",
        amcServiceShow: (id: number | string) => `/services/amc-services/${id}`,
        amcServiceView: (id: number | string) => `/services/amc-services/${id}/view`,
        amcBilling: "/services/amc-billing",
        amcBillingShow: (id: number | string) => `/services/amc-billing/${id}`,
        amcBillingView: (id: number | string) => `/services/amc-billing/${id}/view`,
        amcBillingFollowUp: (id: number | string) => `/services/amc-billing/${id}/follow-up`,
    },

    // ==================== BI DASHBOARD ====================
    bi: {
        demandDraft: "/bi-dashboard/demand-draft",
        demandDraftView: (requestId: number) => `/bi-dashboard/demand-draft/details/${requestId}`,
        demandDraftAction: (id: number) => `/bi-dashboard/demand-draft/action/${id}`,
        DDMeetingRemarks: (id: number) => `/bi-dashboard/demand-draft/meeting-remarks/${id}`,
        fdr: "/bi-dashboard/fdr",
        fdrCreate: () => `/bi-dashboard/fdr/create`,
        fdrView: (requestId: number) => `/bi-dashboard/fdr/details/${requestId}`,
        fdrAction: (id: number) => `/bi-dashboard/fdr/action/${id}`,
        FdrMeetingRemarksPage: (id: number) => `/bi-dashboard/fdr/meeting-remarks/${id}`,
        cheque: "/bi-dashboard/cheque",
        chequeView: (requestId: number) => `/bi-dashboard/cheque/details/${requestId}`,
        chequeAction: (id: number) => `/bi-dashboard/cheque/action/${id}`,
        chequeMeetingRemarks: (id: number) => `/bi-dashboard/cheque/meeting-remarks/${id}`,
        bankGuarantee: "/bi-dashboard/bank-guarantee",
        bankGuaranteeCreate: () => `/bi-dashboard/bank-guarantee/create`,
        bankGuaranteeOldEntry: () => `/bi-dashboard/bank-guarantee/old-entry`,
        bankGuaranteeView: (requestId: number) => `/bi-dashboard/bank-guarantee/details/${requestId}`,
        bankGuaranteeAction: (id: number) => `/bi-dashboard/bank-guarantee/action/${id}`,
        bankGuaranteeEdit: (id: number) => `/bi-dashboard/bank-guarantee/edit/${id}`,
        bankGuaranteeMeetingRemarks: (id: number) => `/bi-dashboard/bank-guarantee/meeting-remarks/${id}`,
        bankGuaranteeApproval: (instrumentId: number) => `/bi-dashboard/bank-guarantee/approval/${instrumentId}`,
        bankTransfer: "/bi-dashboard/bank-transfer",
        bankTransferView: (requestId: number) => `/bi-dashboard/bank-transfer/details/${requestId}`,
        bankTransferAction: (id: number) => `/bi-dashboard/bank-transfer/action/${id}`,
        bankTransferMeetingRemarks: (id: number) => `/bi-dashboard/bank-transfer/meeting-remarks/${id}`,
        payOnPortal: "/bi-dashboard/pay-on-portal",
        payOnPortalView: (requestId: number) => `/bi-dashboard/pay-on-portal/details/${requestId}`,
        payOnPortalAction: (id: number) => `/bi-dashboard/pay-on-portal/action/${id}`,
        payOnPortalMeetingRemarks: (id: number) => `/bi-dashboard/pay-on-portal/meeting-remarks/${id}`,
        suretyBond: "/bi-dashboard/surety-bond",
        suretyBondOldEntry: () => `/bi-dashboard/surety-bond/old-entry`,
        suretyBondAction: (instrumentId: number) => `/bi-dashboard/surety-bond/action/${instrumentId}`,
        suretyBondView: (requestId: number) => `/bi-dashboard/surety-bond/details/${requestId}`,
        tenderFee: "/bi-dashboard/tender-fee",
        tenderFeeView: (type: string, id: number) => `/bi-dashboard/tender-fee/details/${type}/${id}`,
        tenderFeeAction: (type: string, id: number) => `/bi-dashboard/tender-fee/action/${type}/${id}`,
    },

    // ==================== ACCOUNTS ====================
    accounts: {
        imprests: "/accounts/imprests",
        imprestsUserView: (id: number) => `/accounts/imprests/user/${id}`,
        imprestsCreate: "/accounts/imprests/create",
        imprestsEdit: (id: number) => `/accounts/imprests/${id}/edit`,
        imprestsPaymentHistory: "/accounts/imprests/payment-history",
        imprestsPaymentHistoryByUser: (id: number) => `/accounts/imprests/payment-history?userId=${id}`,
        imprestsVoucher: "/accounts/imprests/voucher",
        imprestsVoucherByUser: (id: number) => `/accounts/imprests/voucher/${id}`,
        imprestsVoucherLedgerReview: (voucherId: number) => `/accounts/imprests/voucher/${voucherId}/ledger-review`,
        imprestsVoucherJournalPreview: (voucherId: number) => `/accounts/imprests/voucher/${voucherId}/journal-preview`,
        financialDocs: "/accounts/financial-docs",
        loanAdvances: "/accounts/loan-advances",
        loanAdvancesCreate: "/accounts/loan-advances/create",
        loanAdvancesEdit: (id: number) => `/accounts/loan-advances/${id}/edit`,
        loanAdvancesView: (id: number) => `/accounts/loan-advances/${id}`,
        loanEmiPayment: (id: number) => `/accounts/loan-advances/emis/${id}`,
        loanTdsRecovery: (id: number) =>`/accounts/loan-advances/tds/${id}`,
        loanClosure: (id: number) =>`/accounts/loan-advances/closure/${id}`,
        insurance: "/accounts/insurance",
        insuranceCreate: "/accounts/insurance/create",
        insuranceEdit: (id: number) => `/accounts/insurance/${id}/edit`,
        insuranceView: (id: number) => `/accounts/insurance/${id}`,
        accountChecklists: "/accounts/account-checklists",
        gstChecklists: "/accounts/gst-checklists",
        fixedExpenses: "/accounts/fixed-expenses",
        fixedExpenseCreate: "/accounts/fixed-expenses/create",
        fixedExpenseEdit: (id: number) => `/accounts/fixed-expenses/${id}/edit`,
        fixedExpenseView: (id: number) => `/accounts/fixed-expenses/${id}`,
        creditCardExpenses: "/accounts/credit-card-expenses",
        projects: "/projects",
        tdsReturns: "/accounts/tds-returns",

        taskChecklists: "/accounts/task-checklists",
        taskChecklistsCreate: "/accounts/task-checklists/create",

        taskChecklistsEdit: (id: number) => `/accounts/task-checklists/${id}/edit`,
        taskChecklistsView: (id: number) => `/accounts/task-checklists/${id}`,
        taskChecklistsReport:(id: number) => `/accounts/task-checklists/${id}/report`,

        delegation: "/accounts/delegation",
        delegationAdd: "/accounts/delegation/add",
        delegationView: (id: string) => `/accounts/delegation/${id}`,
        delegationUpdate: (id: string) => `/accounts/delegation/${id}/update`,
        purchaseOrders: "/accounts/purchase-orders",
        poClosure: (poId: number) => `/accounts/purchase-orders/${poId}/closure`,
        purchaseInvoices: "/accounts/purchase-invoices",
        viewPurchaseInvoice: (piId: number) => `/accounts/purchase-invoices/${piId}`,
        saleInvoices: "/accounts/sale-invoices",
        deliveryChallans: "/accounts/delivery-challans",
        vendorWorkOrders: "/accounts/vendor-work-orders",
        vwoClosure: (id: number) => `/accounts/vendor-work-orders/${id}/closure`,
        paymentRequests: "/accounts/payment-requests",
        inventory: "/accounts/inventory",
        itemMaster: "/accounts/item-master",
        itemMasterView: (id: number | string) => `/accounts/item-master/${id}`,
        inventoryItems: "/accounts/item",
        inventoryProject: (projectId: number) => `/accounts/inventory?projectId=${projectId}`,
        vendorMaster: "/accounts/vendor-master",
        vendorMasterCreate: "/accounts/vendor-master/create",
        vendorMasterEdit: (id: number | string) => `/accounts/vendor-master/${id}/edit`,
        vendorMasterView: (id: number | string) => `/accounts/vendor-master/${id}`,
        parties: "/accounts/parties",
    },

    
    crm: {
        leads: "/crm/leads",
        leadCreate: "/crm/leads/create",
        leadEdit: (id: number | string) => `/crm/leads/${id}/edit`,
        leadView: (id: number | string) => `/crm/leads/${id}`,
        leadFollowup: (leadId: number | string) => `/crm/followup/${leadId}`,

        enquiries: "/crm/enquiries",
        enquiryCreate: "/crm/enquiries/create",
        enquiryCreateFromLead: (leadId: number | string) => `/crm/enquiry/create/${leadId}`,
        enquiryEdit: (id: number | string) => `/crm/enquiries/${id}/edit`,
        enquiryView: (id: number | string) => `/crm/enquiries/${id}`,
        enquiryQuotationFollowup: (id: number | string) => `/crm/enquiries/${id}/quotation-followup`,

        happyCalling: "/crm/happy-calling",
        happyCallingCreate: (clientId: number | string) => `/crm/happy-calling/create/${clientId}`,
        happyCallingView: (id: number | string) => `/crm/happy-calling/${id}`,
        happyCallingEdit: (id: number | string) => `/crm/happy-calling/${id}/edit`,
        happyCallingFollowup: (id: number | string) => `/crm/happy-calling/followup/${id}`,
        happyCallingEnquiryCreate: (id: number | string) => `/crm/happy-calling/enquiry/create/${id}`,
    },

    // ==================== PERFORMANCE ====================
    performance: {
        tenderExecutive: "/performance/tender-executive",
        teamLeader: "/performance/team-leader",
        operationTeam: "/performance/operation-team",
        accountTeam: "/performance/account-team",
        oemDashboard: "/performance/oem-dashboard",
        businessDashboard: "/performance/business-dashboard",
        customerDashboard: "/performance/customer-dashboard",
        locationDashboard: "/performance/location-dashboard",
    },

    // ==================== MASTER ====================
    master: {
        itemMaster: "/master/item-master",
        itemMasterNew: "/master/item-master/new",
        itemMasterEdit: (id: number | string) => `/master/item-master/${id}/edit`,
        itemMasterCatalog: "/master/item-master/catalog",
        users: "/master/users",
        users_bulk_permissions: "/master/users/bulk-permissions",
        users_create: "/master/users/create",
        users_edit: (id: number | string) => `/master/users/${id}/edit`,
        users_permissions: (id: number | string) => `/master/users/${id}/permissions`,
        users_view: (id: number | string) => `/master/users/${id}`,

        statuses: "/master/statuses",
        statuses_create: "/master/statuses/create",
        statuses_edit: (id: number | string) => `/master/statuses/${id}/edit`,

        organizations: "/master/organizations",
        organizations_create: "/master/organizations/create",
        organizations_edit: (id: number | string) => `/master/organizations/${id}/edit`,

        items: "/master/items",
        items_create: "/master/items/create",
        items_edit: (id: number | string) => `/master/items/${id}/edit`,

        vendors: "/master/vendors",
        vendors_create: "/master/vendors/create",
        vendors_merge: "/master/vendors/merge",
        vendors_edit: (id: number | string) => `/master/vendors/${id}/edit`,
        vendors_view: (id: number | string) => `/master/vendors/${id}`,

        websites: "/master/websites",
        websites_create: "/master/websites/create",
        websites_edit: (id: number | string) => `/master/websites/${id}/edit`,

        locations: "/master/locations",
        locations_create: "/master/locations/create",
        locations_edit: (id: number | string) => `/master/locations/${id}/edit`,

        documentSubmitted: "/master/document-submitted",
        documentSubmitted_create: "/master/document-submitted/create",
        documentSubmitted_edit: (id: number | string) => `/master/document-submitted/${id}/edit`,

        imprestCategories: "/master/imprest-categories",
        imprestCategories_create: "/master/imprest-categories/create",
        imprestCategories_edit: (id: number | string) => `/master/imprest-categories/${id}/edit`,

        documentType: "/master/document-type",
        documentType_create: "/master/document-type/create",
        documentType_edit: (id: number | string) => `/master/document-type/${id}/edit`,

        financialYears: "/master/financial-years",
        financialYears_create: "/master/financial-years/create",
        financialYears_edit: (id: number | string) => `/master/financial-years/${id}/edit`,

        followupCategories: "/master/followup-categories",
        followupCategories_create: "/master/followup-categories/create",
        followupCategories_edit: (id: number | string) => `/master/followup-categories/${id}/edit`,

        emdsResponsibilities: "/master/emds-responsibilities",
        emdsResponsibilities_create: "/master/emds-responsibilities/create",
        emdsResponsibilities_edit: (id: number | string) => `/master/emds-responsibilities/${id}/edit`,

        designations: "/master/designations",
        designations_create: "/master/designations/create",
        designations_edit: (id: number | string) => `/master/designations/${id}/edit`,

        roles: "/master/roles",
        roles_create: "/master/roles/create",
        roles_edit: (id: number | string) => `/master/roles/${id}/edit`,

        permissions: "/master/permissions",

        industries: "/master/industries",
        industries_create: "/master/industries/create",
        industries_edit: (id: number | string) => `/master/industries/${id}/edit`,

        tqTypes: "/master/tq-types",
        tqTypes_create: "/master/tq-types/create",
        tqTypes_edit: (id: number | string) => `/master/tq-types/${id}/edit`,

        loanParties: "/master/loan-parties",
        loanParties_create: "/master/loan-parties/create",
        loanParties_edit: (id: number | string) => `/master/loan-parties/${id}/edit`,

        states: "/master/states",
        states_create: "/master/states/create",
        states_edit: (id: number | string) => `/master/states/${id}/edit`,

        teams: "/master/teams",
        teams_create: "/master/teams/create",
        teams_edit: (id: number | string) => `/master/teams/${id}/edit`,

        leadTypes: "/master/lead-types",
        leadTypes_create: "/master/lead-types/create",
        leadTypes_edit: (id: number | string) => `/master/lead-types/${id}/edit`,

        circulars : "/master/circular",
    },

    // ==================== SHARED ====================
    shared: {
        followUp: "/shared/follow-up",
        followUpCreate: "/shared/follow-up/create",
        followUpEdit: (id: number) => `/shared/follow-up/edit/${id}`,
        followUpShow: (id: number) => `/shared/follow-up/show/${id}`,

        couriers: "/shared/couriers",
        courierCreate: "/shared/couriers/create",
        courierView: (id: number) => `/shared/couriers/show/${id}`,
        courierEdit: (id: number) => `/shared/couriers/edit/${id}`,
        courierAction: (id: number) => `/shared/couriers/action/${id}`,

        imprest: "/shared/imprests",
        imprestUser: (id: number) => `/shared/imprests/user/${id}`,
        imprestCreate: "/shared/imprests/create",
        imprestEdit: (id: number) => `/shared/imprests/${id}/edit`,
        imprestPaymentHistory: "/shared/imprests/payment-history",
        imprestPaymentHistoryByUser: (id: number) => `/shared/imprests/payment-history?userId=${id}`,

        imprestVoucher: "/shared/imprests/voucher",
        imprestVoucherByUser: (id: number) => `/shared/imprests/voucher/${id}`,

        imprestVoucherView: (params: { userId: number; from: string; to: string }) =>
            `/shared/imprests/voucher/view?userId=${params.userId}&from=${encodeURIComponent(params.from)}&to=${encodeURIComponent(params.to)}`,

        makerRequests: "/shared/maker-requests",
        makerRequestCreate: "/shared/maker-requests/create",
        itemEntry: "/shared/item-entry",
        itemEntryIn: "/shared/item-entry/in",
        itemEntryOut: "/shared/item-entry/out",
        itemEntryToday: "/shared/item-entry/today",
    },

    // ==================== DOCUMENT DASHBOARD ====================
    documentDashboard: {
        pqr: "/document-dashboard/pqr",
        pqrCreate: "/document-dashboard/pqr/create",
        pqrEdit: (id: number | string) => `/document-dashboard/pqr/${id}/edit`,
        pqrView: (id: number | string) => `/document-dashboard/pqr/${id}`,
        financeDocument: "/document-dashboard/finance-document",
        financeDocumentCreate: "/document-dashboard/finance-document/create",
        financeDocumentEdit: (id: number | string) => `/document-dashboard/finance-document/${id}/edit`,
        financeDocumentView: (id: number | string) => `/document-dashboard/finance-document/${id}`,
        projects: "/document-dashboard/projects",
        projectsCreate: "/document-dashboard/projects/create",
        projectsEdit: (id: number | string) => `/document-dashboard/projects/${id}/edit`,
        projectsView: (id: number | string) => `/document-dashboard/projects/${id}`,
        clientDirectory: "/document-dashboard/client-directory",
        vendors: "/document-dashboard/vendors",
        vendorsView: (id: number | string) => `/document-dashboard/vendors/${id}`,
    },

    // ==================== HRMS ====================
    hrms: {
        employeeRegistration: "/hrms/employees/register",
        employeeProfile: (id: number | string) => `/hrms/employees/${id}`,

        
        myAssets: "/hrms/assets/my",
        
        dashboard: "/hrms/admin",
        
        assetAdminDashboard: "/hrms/admin/assets",
        assignAsset: "/hrms/admin/assets/create",
        assetEdit: (id: number) => `/hrms/admin/assets/edit/${id}`,
        assetStatus: (id: number) => `/hrms/admin/assets/status/${id}`,
        assetView: (id: number) => `/hrms/admin/assets/view/${id}`,

        assets: {
            list: "/hrms/admin/assets",
            create: "/hrms/admin/assets/create",
            edit: (id: number) => `/hrms/admin/assets/edit/${id}`,
            show: (id: number) => `/hrms/admin/assets/view/${id}`,
            status: (id: number) => `/hrms/admin/assets/status/${id}`,
            my: "/hrms/assets/my",
        },

        complaints: {
            list: "/hrms/complaints",
            create: "/hrms/complaints/create",
            view: (id: number | string) => `/hrms/complaints/${id}/view`,
        },

        officeInventory: "/hrms/office-inventory",
        recruitment: "/hrms/recruitment",
        recruitmentCandidate: (id: string) => `/hrms/recruitment/candidates/${encodeURIComponent(id)}`,
        recruitmentVacancy: (id: string) => `/hrms/recruitment/vacancies/${encodeURIComponent(id)}`,
        
        //================ onboarding  ==============================//
        onboardingDashboard: "/hrms/onboarding/dashboard",
        onboardingCandidate: (id: number | string) => `/hrms/onboarding/candidate/${id}`,
        profileDetailsDashboard: "/hrms/onboarding/profile-details",
        documentDashboard: "/hrms/onboarding/documents",
        inductionDashboard: "/hrms/onboarding/induction",
        inductionEmployee: (id: number | string) => `/hrms/onboarding/induction/${id}`,
        inductionWorkDetails: (id: number | string) => `/hrms/onboarding/induction/${id}/work-details`,

        // =========================training =======================//
        trainingDashboard: "/hrms/training",
        uploadVideo: "/hrms/training/upload-video",
        assignCourse: "/hrms/training/assign-course"
    },
};
