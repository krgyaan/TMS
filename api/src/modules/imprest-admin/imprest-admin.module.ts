import { Module } from "@nestjs/common";
import { TallyModule } from "../integrations/tally/tally.module";
import { ImprestAdminController } from "./imprest-admin.controller";
import { ImprestAdminService } from "./imprest-admin.service";
import { PermissionService } from "../auth/services/permission.service";
import { PdfGeneratorModule } from "../pdf/pdf-generator.module";

@Module({
    imports: [PdfGeneratorModule, TallyModule],
    controllers: [ImprestAdminController],
    providers: [ImprestAdminService, PermissionService],
    exports: [ImprestAdminService],
})
export class ImprestAdminModule {}
