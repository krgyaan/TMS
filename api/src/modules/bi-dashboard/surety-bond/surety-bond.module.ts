import { Module } from "@nestjs/common";
import { DatabaseModule } from "@db/database.module";
import { SuretyBondController } from "./surety-bond.controller";
import { SuretyBondService } from "./surety-bond.service";

@Module({
    imports: [DatabaseModule],
    controllers: [SuretyBondController],
    providers: [SuretyBondService],
    exports: [SuretyBondService],
})
export class SuretyBondModule {}
