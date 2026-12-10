import { Module } from "@nestjs/common";
import { DatabaseModule } from "@db/database.module";
import { PaymentRequestsNotificationServiceModule } from "@/modules/tendering/payment-requests/payment-requests-notification-service.module";
import { SuretyBondController } from "./surety-bond.controller";
import { SuretyBondService } from "./surety-bond.service";

@Module({
    imports: [DatabaseModule, PaymentRequestsNotificationServiceModule],
    controllers: [SuretyBondController],
    providers: [SuretyBondService],
    exports: [SuretyBondService],
})
export class SuretyBondModule {}
