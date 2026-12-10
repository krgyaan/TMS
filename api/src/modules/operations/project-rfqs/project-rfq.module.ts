import { Module } from "@nestjs/common";
import { DatabaseModule } from "@/db/database.module";
import { RfqsModule } from "@/modules/tendering/rfqs/rfq.module";
import { ProjectRfqsController } from "./project-rfq.controller";
import { ProjectRfqsService } from "./project-rfq.service";

@Module({
    imports: [DatabaseModule, RfqsModule],
    controllers: [ProjectRfqsController],
    providers: [ProjectRfqsService],
    exports: [ProjectRfqsService],
})
export class ProjectRfqsModule {}
