import { Module } from "@nestjs/common";
import { QueueModule } from "@/infra/queue/queue.module";
import { TallyServiceModule } from "../integrations/tally/tally-service.module";
import { ImprestAdminController } from "./imprest-admin.controller";
import { ImprestAdminService } from "./imprest-admin.service";
import { PermissionService } from "../auth/services/permission.service";
import { PdfGeneratorModule } from "../pdf/pdf-generator.module";

@Module({
    imports: [PdfGeneratorModule, TallyServiceModule, QueueModule],
    controllers: [ImprestAdminController],
    providers: [ImprestAdminService, PermissionService],
    exports: [ImprestAdminService],
})
export class ImprestAdminModule {}
