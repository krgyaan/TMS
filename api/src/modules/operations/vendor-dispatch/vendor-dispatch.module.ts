import { Module } from "@nestjs/common";

import { DatabaseModule } from "@/db/database.module";
import { VendorDispatchController } from "./vendor-dispatch.controller";
import { VendorDispatchService } from "./vendor-dispatch.service";

@Module({
    imports: [DatabaseModule],
    providers: [VendorDispatchService],
    controllers: [VendorDispatchController],
    exports: [VendorDispatchService],
})
export class VendorDispatchModule {}
