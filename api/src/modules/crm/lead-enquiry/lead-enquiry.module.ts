import { Module } from "@nestjs/common";
import { DatabaseModule } from "@db/database.module";
import { GoogleIntegrationModule } from "@/modules/integrations/google/google.module";
import { TenderStatusHistoryModule } from "@/modules/tendering/tender-status-history/tender-status-history.module";
import { LeadEnquiryController } from "./lead-enquiry.controller";
import { LeadEnquiryService } from "./lead-enquiry.service";
import { LeadFollowupsModule } from "@/modules/crm/leadfollowup/leadfollowups.module";

@Module({
    imports: [DatabaseModule, GoogleIntegrationModule, TenderStatusHistoryModule, LeadFollowupsModule],
    controllers: [LeadEnquiryController],
    providers: [LeadEnquiryService],
    exports: [LeadEnquiryService],
})
export class LeadEnquiryModule {}
