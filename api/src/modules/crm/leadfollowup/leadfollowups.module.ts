import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuthModule } from "@/modules/auth/auth.module";
import { OpenwaModule } from "@/openwa/openwa.module";
import { openwaConfig } from "@/config/openwa.config";
import { FollowupsController, EnquiryFollowupsController } from "./leadfollowups.controller";
import { HappyCallingFollowupsController } from "./happy-calling.leadfollowups.controller";
import { LeadFollowupsServiceModule } from "./leadfollowups-service.module";
import { LeadFollowupWhatsappNotifier } from "./lead-followup-whatsapp.notifier";
import { UrlShortenerModule } from "@/modules/url-shortener/url-shortener.module";

@Module({
    imports: [LeadFollowupsServiceModule, AuthModule, OpenwaModule, ConfigModule.forFeature(openwaConfig), UrlShortenerModule],
    controllers: [FollowupsController, HappyCallingFollowupsController, EnquiryFollowupsController],
    providers: [LeadFollowupWhatsappNotifier],
    exports: [LeadFollowupsServiceModule, LeadFollowupWhatsappNotifier],
})
export class LeadFollowupsModule {}
