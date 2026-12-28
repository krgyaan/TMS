import { Module } from "@nestjs/common";
import { DatabaseModule } from "@/db/database.module";
import { PdfGeneratorModule } from "@/modules/pdf/pdf-generator.module";
import { OpenwaModule } from "@/openwa/openwa.module";
import { DeliveryChallanController } from "./delivery-challan.controller";
import { DeliveryChallanService } from "./delivery-challan.service";

@Module({
    imports: [DatabaseModule, PdfGeneratorModule, OpenwaModule],
    controllers: [DeliveryChallanController],
    providers: [DeliveryChallanService],
    exports: [DeliveryChallanService],
})
export class DeliveryChallanModule {}
