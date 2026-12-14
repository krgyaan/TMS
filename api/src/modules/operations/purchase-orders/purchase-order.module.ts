import { DatabaseModule } from "@/db/database.module";
import { InsurancePolicyModule } from "@/modules/insurance/insurance-policy.module";
import { PdfGeneratorModule } from "@/modules/pdf/pdf-generator.module";
import { ClientDirectoryModule } from "@/modules/shared/client-directory/client-directory.module";
import { OpenwaModule } from "@/openwa/openwa.module";
import { CashFlowModule } from "@/modules/operations/cash-flows/cash-flow.module";
import { VendorDispatchModule } from "@/modules/operations/vendor-dispatch/vendor-dispatch.module";
import { Module } from "@nestjs/common";
import { PurchaseOrderController } from "./purchase-order.controller";
import { PurchaseOrderService } from "./purchase-order.service";
import { PoApprovalService } from "./po-approval.service";
import { WoApprovalService } from "./wo-approval.service";

@Module({
    imports: [DatabaseModule, ClientDirectoryModule, PdfGeneratorModule, InsurancePolicyModule, OpenwaModule, CashFlowModule, VendorDispatchModule],
    providers: [PurchaseOrderService, PoApprovalService, WoApprovalService],
    controllers: [PurchaseOrderController],
    exports: [PurchaseOrderService, PoApprovalService, WoApprovalService],
})
export class PurchaseOrderModule {}
