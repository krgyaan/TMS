import { Module } from "@nestjs/common";
import { DatabaseModule } from "@db/database.module";
import { AuthModule } from "@/modules/auth/auth.module";
import { OpenwaModule } from "@/openwa/openwa.module";
import { PdfGeneratorModule } from "@/modules/pdf/pdf-generator.module";
import { HoItemsController } from "./ho-items.controller";
import { HoItemsService } from "./ho-items.service";

@Module({
    imports: [DatabaseModule, AuthModule, OpenwaModule, PdfGeneratorModule],
    controllers: [HoItemsController],
    providers: [HoItemsService],
    exports: [HoItemsService],
})
export class HoItemsModule {}
