import { Module } from "@nestjs/common";
import { DatabaseModule } from "@/db/database.module";
import { TdsReturnController } from "./tds-return.controller";
import { TdsReturnService } from "./tds-return.service";
import { GstChecklistController } from "./gst-checklist.controller";
import { GstChecklistService } from "./gst-checklist.service";

@Module({
    imports: [DatabaseModule],
    controllers: [TdsReturnController, GstChecklistController],
    providers: [TdsReturnService, GstChecklistService],
})
export class TdsGstChecklistsModule {}
