import { AppController } from "@/app.controller";
import { AppService } from "@/app.service";
import appConfig, { validateAppEnv } from "@/config/app.config";
import authConfig, { validateAuthEnv } from "@/config/auth.config";
import currencyConfig, { validateCurrencyEnv } from "@/config/currency.config";
import dbConfig, { validateDbEnv } from "@/config/db.config";
import googleConfig, { validateGoogleEnv } from "@/config/google.config";
import openwaConfig, { validateOpenwaEnv } from "@/config/openwa.config";
import redisConfig, { validateRedisEnv } from "@/config/redis.config";
import sandboxConfig, { validateSandboxEnv } from "@/config/sandbox.config";
import tallyConfig, { validateTallyEnv } from "@/config/tally.config";
import volksAiConfig, { validateVolksAiEnv } from "@/config/volks-ai.config";
import { DatabaseModule } from "@/db/database.module";
import { LoggerModule } from "@/logger/logger.module";
import { MailerModule } from "@/mailer/mailer.module";
import { AuthModule } from "@/modules/auth/auth.module";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { BankGuaranteeModule } from "@/modules/bi-dashboard/bank-guarantee/bank-guarantee.module";
import { BankTransferModule } from "@/modules/bi-dashboard/bank-transfer/bank-transfer.module";
import { ChequeModule } from "@/modules/bi-dashboard/cheque/cheque.module";
import { DemandDraftModule } from "@/modules/bi-dashboard/demand-draft/demand-draft.module";
import { FdrModule } from "@/modules/bi-dashboard/fdr/fdr.module";
import { PayOnPortalModule } from "@/modules/bi-dashboard/pay-on-portal/pay-on-portal.module";
import { SuretyBondModule } from "@/modules/bi-dashboard/surety-bond/surety-bond.module";
import { TenderFeeModule } from "@/modules/bi-dashboard/tender-fee/tender-fee.module";
import { CourierModule } from "@/modules/courier/courier.module";
import { EmailModule } from "@/modules/email/email.module";
import { EmployeeImprestModule } from "@/modules/employee-imprest/employee-imprest.module";
import { InsurancePolicyModule } from "@/modules/insurance/insurance-policy.module";
import { InventoryItemsModule } from "@/modules/accounts/inventory-items/inventory-items.module";
import { FollowupSchedulerModule } from "@/modules/follow-up/follow-up-scheduler.module";
import { LeadFollowupSchedulerModule } from "@/modules/crm/leadfollowup/lead-followup-scheduler.module";
import { FollowUpModule } from "@/modules/follow-up/follow-up.module";
import { AssetsModule } from "@/modules/hrms/assets/assets.module";
import { ComplaintsModule } from "@/modules/hrms/complaints/complaints.module";
import { OfficeInventoryModule } from "@/modules/hrms/office-inventory/office-inventory.module";
import { EmployeeProfilesModule } from "@/modules/hrms/employee-profiles/employee-profiles.module";
import { ImprestAdminModule } from "@/modules/imprest-admin/imprest-admin.module";
import { GoogleIntegrationModule } from "@/modules/integrations/google/google.module";
import { IntegrationsModule } from "@/modules/integrations/integrations.module";
import { SandboxModule } from "@/modules/integrations/sandbox/sandbox.module";
import { TallyModule } from "@/modules/integrations/tally/tally.module";
import { AmcModule } from "@/modules/services/amc/amc.module";
import { AmcBillingModule } from "@/modules/services/amc-billing/amc-billing.module";
import { AmcServicesModule } from "@/modules/services/amc-services/amc-services.module";
import { CustomerModule } from "@/modules/services/customer/customer.module";
import { ConferenceModule } from "@/modules/services/conference/conference.module";
import { ServiceVisitModule } from "@/modules/services/service-visit/servicevisit.module";
import { ServiceFeedbackModule } from "@/modules/services/service-feedback/servicefeedback.module";
import { DocumentsSubmittedModule } from "@/modules/master/documents-submitted/documents-submitted.module";
import { EmdResponsibilitiesModule } from "@/modules/master/emd-responsibilities/emd-responsibilities.module";
import { FinanceDocTypeModule } from "@/modules/master/finance-doc-type/finance-doc-type.module";
import { FinancialYearModule } from "@/modules/master/financial-year/financial-year.module";
import { FollowupCategoriesModule } from "@/modules/master/followup-categories/followup-categories.module";
import { HealthModule } from "@/modules/master/health/health.module";
import { ImprestCategoriesModule } from "@/modules/master/imprest-categories/imprest-categories.module";
import { IndustriesModule } from "@/modules/master/industries/industries.module";
import { ItemHeadingsModule } from "@/modules/master/item-headings/item-headings.module";
import { ItemsModule } from "@/modules/master/items/items.module";
import { LeadTypesModule } from "@/modules/master/lead-types/lead-types.module";
import { LeadsModule } from "@/modules/crm/leads/leads.module";
import { LeadFollowupsModule } from "@/modules/crm/leadfollowup/leadfollowups.module";
import { LeadEnquiryModule } from "@/modules/crm/lead-enquiry/lead-enquiry.module";
import { HappyCallingModule } from "@/modules/crm/happy-calling/happy-calling.module";
import { BroadcastsModule } from "@/modules/crm/broadcasts/broadcasts.module";
import { LeadIndustriesModule } from "@/modules/master/lead-industries/lead-industries.module";
import { LoanPartiesModule } from "@/modules/master/loan-parties/loan-parties.module";
import { LocationsModule } from "@/modules/master/locations/locations.module";
import { OauthAccountsModule } from "@/modules/master/oauth-accounts/oauth-accounts.module";
import { OrganizationsModule } from "@/modules/master/organizations/organizations.module";
import { PermissionsModule } from "@/modules/master/permissions/permissions.module";
import { RolesModule } from "@/modules/master/roles/roles.module";
import { StatesModule } from "@/modules/master/states/states.module";
import { StatusesModule } from "@/modules/master/statuses/statuses.module";
import { TeamsModule } from "@/modules/master/teams/teams.module";
import { TenderStatusModule } from "@/modules/master/tender-status/tender-status.module";
import { TqTypesModule } from "@/modules/master/tq-types/tq-types.module";
import { TransportersModule } from "@/modules/master/transporters/transporters.module";
import { UserProfilesModule } from "@/modules/master/user-profiles/user-profiles.module";
import { UsersModule } from "@/modules/master/users/users.module";
import { WebsitesModule } from "@/modules/master/websites/websites.module";
import { WoBasicDetailsModule } from "@/modules/operations/wo-basic-details/wo-basic-details.module";
import { SchedulerModule } from "@/modules/scheduler/scheduler.module";
import { ClientDirectoryModule } from "@/modules/shared/client-directory/client-directory.module";
import { OtherContactsModule } from "@/modules/shared/other-contacts/other-contacts.module";
import { PublicNotificationsModule } from "@/modules/public-notifications/public-notifications.module";
import { FinanceDocumentsModule } from "@/modules/shared/finance-documents/finance-documents.module";
import { HoItemsModule } from "@/modules/shared/ho-items/ho-items.module";
import { PqrModule } from "@/modules/shared/pqr/pqr.module";
import { ProjectsMasterModule as SharedProjectsMasterModule } from "@/modules/shared/projects-master/projects-master.module";
import { BidSubmissionsModule } from "@/modules/tendering/bid-submissions/bid-submissions.module";
import { DocumentChecklistsModule } from "@/modules/tendering/checklists/document-checklists.module";
import { CostingApprovalsModule } from "@/modules/tendering/costing-approvals/costing-approvals.module";
import { CostingSheetsModule } from "@/modules/tendering/costing-sheets/costing-sheets.module";
import { TenderInfoSheetsModule } from "@/modules/tendering/info-sheets/info-sheets.module";
import { PaymentRequestsModule } from "@/modules/tendering/payment-requests/payment-requests.module";
import { PhysicalDocsModule } from "@/modules/tendering/physical-docs/physical-docs.module";
import { ReverseAuctionModule } from "@/modules/tendering/reverse-auction/reverse-auction.module";
import { RfqResponseModule } from "@/modules/tendering/rfq-response/rfq-response.module";
import { RfqsModule } from "@/modules/tendering/rfqs/rfq.module";
import { TenderApprovalModule } from "@/modules/tendering/tender-approval/tender-approval.module";
import { FileUploadModule } from "@/modules/file-upload/file-upload.module";
import { TenderResultModule } from "@/modules/tendering/tender-result/tender-result.module";
import { TendersModule } from "@/modules/tendering/tenders/tenders.module";
import { TqManagementModule } from "@/modules/tendering/tq-management/tq-management.module";
import { TimerDashboardModule } from "@/modules/timer-dashboard/timer-dashboard.module";
import { TimersModule } from "@/modules/timers/timers.module";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { ServeStaticModule } from "@nestjs/serve-static";
import { SentryGlobalFilter, SentryModule } from "@sentry/nestjs/setup";
import { join } from "path";
import { AllExceptionsFilter } from "./logger/all-exception.filter";
import { AccountChecklistModule } from "./modules/accounts/account-checklist/account-checklist.module";
import { LoanAdvanceModule } from "./modules/accounts/loan-advance/loan-advance.module";
import { FixedExpensesModule } from "./modules/accounts/fixed-expenses/fixed-expenses.module";
import { CreditCardExpensesModule } from "./modules/accounts/credit-card-expenses/credit-card-expenses.module";
import { TdsGstChecklistsModule } from "./modules/accounts/tds-gst-checklists/tds-gst-checklists.module";
import { EmployeeOnboardingModule } from "./modules/hrms/employee-onboarding/employee-onboarding.module";
import { OnboardingModule } from "./modules/hrms/onboarding/onboarding.module";
import { RecruitmentModule } from "./modules/hrms/recruitment/recruitment.module";
import { TrainingModule } from "./modules/hrms/training/training.module";
import { CircularsModule } from "./modules/master/circulars/circulars.module";
import { PaymentCategoriesModule } from "./modules/master/payment-categories/payment-categories.module";
import { ContractAgreementModule } from "./modules/operations/contract-agreement/contract-agreement.module";
import { KickOffMeetingModule } from "./modules/operations/kick-off-meeting/kick-off-meeting.module";
import { MakerRequestModule } from "./modules/operations/maker-requests/maker-request.module";
import { PaymentRequestModule } from "./modules/operations/payment-requests/payment-request.module";
import { ProjectDashboardModule } from "./modules/operations/projects/project-dashboard.module";
import { ProjectRfqsModule } from "./modules/operations/project-rfqs/project-rfq.module";
import { PurchaseInvoiceModule } from "./modules/operations/purchase-invoices/purchase-invoice.module";
import { PurchaseOrderModule } from "./modules/operations/purchase-orders/purchase-order.module";
import { InventoryModule } from "./modules/operations/inventory/inventory.module";
import { SaleInvoiceModule } from "./modules/operations/sale-invoices/sale-invoice.module";
import { DeliveryChallanModule } from "./modules/operations/delivery-challans/delivery-challan.module";
import { VendorWorkOrderModule } from "./modules/operations/vendor-work-orders/vendor-work-order.module";
import { WoAmendmentsModule } from "./modules/operations/wo-amendments/wo-amendments.module";
import { WoContactsModule } from "./modules/operations/wo-contacts/wo-contacts.module";
import { WoDetailsModule } from "./modules/operations/wo-details/wo-details.module";
import { WoDocumentsModule } from "./modules/operations/wo-documents/wo-documents.module";
import { WoQueriesModule } from "./modules/operations/wo-queries/wo-queries.module";
import { BusinessPerformanceModule } from "./modules/performance/business-performance/business-performance.module";
import { CustomerPerformanceModule } from "./modules/performance/customer-performance/customer-performance.module";
import { LocationPerformanceModule } from "./modules/performance/location-performance/location-performance.module";
import { OemPerformanceModule } from "./modules/performance/oem-performance/oem-performance.module";
import { TeamLeaderPerformanceModule } from "./modules/performance/team-leader-performance/team-leader-performance.module";
import { TenderExecutivePerformanceModule } from "./modules/performance/tender-executive-performance/tender-executive-performance.module";
import { ProfileModule } from "./modules/profile/profile.module";
import { RequestExtensionsModule } from "./modules/tendering/request_extensions/request-extension.module";
import { SubmitQueriesModule } from "./modules/tendering/submit-queries/submit-queries.module";
import { OpenwaModule } from "./openwa/openwa.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { CashFlowModule } from "./modules/operations/cash-flows/cash-flow.module";
import { WebhookController } from "./webhook/webhook.controller";
import { VendorMasterModule } from "./modules/master/vendor-master/vendor-master.module";
import { QueueMonitoringModule } from "./modules/queue-monitoring/queue-monitoring.module";

@Module({
    imports: [
        SentryModule.forRoot(),
        ServeStaticModule.forRoot({
            rootPath: join(process.cwd(), "uploads"),
            serveRoot: "/uploads",
            serveStaticOptions: {
                index: false,
                fallthrough: true,
            },
        }),
        ConfigModule.forRoot({
            isGlobal: true,
            expandVariables: true,
            load: [appConfig, dbConfig, googleConfig, authConfig, redisConfig, openwaConfig, volksAiConfig, currencyConfig, tallyConfig, sandboxConfig],
            validate: env => ({
                ...validateAppEnv(env),
                ...validateDbEnv(env),
                ...validateGoogleEnv(env),
                ...validateAuthEnv(env),
                ...validateRedisEnv(env),
                ...validateOpenwaEnv(env),
                ...validateVolksAiEnv(env),
                ...validateCurrencyEnv(env),
                ...validateTallyEnv(env),
                ...validateSandboxEnv(env),
            }),
        }),
        ScheduleModule.forRoot(),
        LoggerModule,
        DatabaseModule,
        UsersModule,
        RolesModule,
        PermissionsModule,
        TeamsModule,
        UserProfilesModule,
        OauthAccountsModule,
        HealthModule,
        TenderStatusModule,
        DocumentsSubmittedModule,
        FollowupCategoriesModule,
        ImprestCategoriesModule,
        IndustriesModule,
        ItemHeadingsModule,
        ItemsModule,
        LoanPartiesModule,
        LocationsModule,
        OrganizationsModule,
        StatusesModule,
        TqTypesModule,
        TransportersModule,
        VendorMasterModule,
        GoogleIntegrationModule,
        IntegrationsModule,
        TallyModule,
        SandboxModule,
        CashFlowModule,
        AuthModule,
        WebsitesModule,
        StatesModule,
        LeadTypesModule,
        LeadIndustriesModule,
        LeadsModule,
        LeadFollowupsModule,
        LeadEnquiryModule,
        HappyCallingModule,
        BroadcastsModule,
        TendersModule,
        EmployeeImprestModule,
        InsurancePolicyModule,
        InventoryItemsModule,
        TenderInfoSheetsModule,
        TenderApprovalModule,
        PhysicalDocsModule,
        RfqResponseModule,
        RfqsModule,
        CourierModule,
        MailerModule,
        FollowUpModule,
        PaymentRequestsModule,
        DocumentChecklistsModule,
        CostingSheetsModule,
        CostingApprovalsModule,
        BidSubmissionsModule,
        TqManagementModule,
        ReverseAuctionModule,
        TenderResultModule,
        ImprestAdminModule,
        FileUploadModule,
        EmailModule,
        EmdResponsibilitiesModule,
        FinancialYearModule,
        FinanceDocTypeModule,
        TenderExecutivePerformanceModule,
        TeamLeaderPerformanceModule,
        OemPerformanceModule,
        PayOnPortalModule,
        BankGuaranteeModule,
        DemandDraftModule,
        FdrModule,
        BankTransferModule,
        ChequeModule,
        SuretyBondModule,
        TenderFeeModule,
        TimersModule,
        TimerDashboardModule,
        WoBasicDetailsModule,
        WoDetailsModule,
        WoContactsModule,
        WoAmendmentsModule,
        WoDocumentsModule,
        WoQueriesModule,
        KickOffMeetingModule,
        ProjectDashboardModule,
        ProjectRfqsModule,
        FollowupSchedulerModule,
        LeadFollowupSchedulerModule,
        PqrModule,
        FinanceDocumentsModule,
        HoItemsModule,
        SharedProjectsMasterModule,
        BusinessPerformanceModule,
        RequestExtensionsModule,
        SubmitQueriesModule,
        LoanAdvanceModule,
        FixedExpensesModule,
        CreditCardExpensesModule,
        PaymentCategoriesModule,
        TdsGstChecklistsModule,
        CustomerPerformanceModule,
        LocationPerformanceModule,
        ContractAgreementModule,
        VendorWorkOrderModule,
        SaleInvoiceModule,
        DeliveryChallanModule,
        PurchaseOrderModule,
        PurchaseInvoiceModule,
        InventoryModule,
        PaymentRequestModule,
        MakerRequestModule,
        EmployeeProfilesModule,
        AssetsModule,
        ComplaintsModule,
        OfficeInventoryModule,
        AccountChecklistModule,
        SchedulerModule,
        OnboardingModule,
        EmployeeOnboardingModule,
        RecruitmentModule,
        ProfileModule,
        ClientDirectoryModule,
        OtherContactsModule,
        TrainingModule,
        CircularsModule,
        AmcModule,
        AmcBillingModule,
        AmcServicesModule,
        CustomerModule,
        ConferenceModule,
        ServiceVisitModule,
        ServiceFeedbackModule,
        OpenwaModule,
        NotificationsModule,
        PublicNotificationsModule,
        QueueMonitoringModule,
    ],
    controllers: [AppController, WebhookController],
    providers: [
        AppService,
        {
            provide: APP_GUARD,
            useClass: JwtAuthGuard,
        },
        {
            provide: APP_FILTER,
            useClass: SentryGlobalFilter,
        },
        {
            provide: APP_FILTER,
            useClass: AllExceptionsFilter,
        },
        AllExceptionsFilter,
    ],
    exports: [],
})
export class AppModule {}
