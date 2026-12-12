import { Module } from "@nestjs/common";

import { DatabaseModule } from "@/db/database.module";
import { VendorDispatchController } from "./vendor-dispatch.controller";
import { VendorDispatchService } from "./vendor-dispatch.service";
import { VendorDispatchPermissionGuard } from "./vendor-dispatch-permission.guard";

@Module({
    imports: [DatabaseModule],
    providers: [VendorDispatchService, VendorDispatchPermissionGuard],
    controllers: [VendorDispatchController],
    exports: [VendorDispatchService],
})
export class VendorDispatchModule {}
