import { Module } from '@nestjs/common';
import { WoDetailsController } from './wo-details.controller';
import { WoDetailsService } from './wo-details.service';
import { WoAcceptanceController } from './wo-acceptance.controller';
import { WoAcceptanceService } from './wo-acceptance.service';
import { DatabaseModule } from '@/db/database.module';
import { EmailModule } from '@/modules/email/email.module';
import { FollowUpModule } from '@/modules/follow-up/follow-up.module';
import { CourierModule } from '@/modules/courier/courier.module';
import { WoAmendmentsModule } from '../wo-amendments/wo-amendments.module';
import { ClientDirectoryModule } from '@/modules/shared/client-directory/client-directory.module';
import { PaymentRequestsModule } from '@/modules/tendering/payment-requests/payment-requests.module';

@Module({
    imports: [DatabaseModule, EmailModule, FollowUpModule, CourierModule, WoAmendmentsModule, ClientDirectoryModule, PaymentRequestsModule],
    controllers: [WoDetailsController, WoAcceptanceController],
    providers: [WoDetailsService, WoAcceptanceService],
    exports: [WoDetailsService, WoAcceptanceService],
})
export class WoDetailsModule { }
