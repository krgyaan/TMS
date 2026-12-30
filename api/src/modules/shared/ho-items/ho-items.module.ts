import { Module } from "@nestjs/common";
import { DatabaseModule } from "@db/database.module";
import { AuthModule } from "@/modules/auth/auth.module";
import { OpenwaModule } from "@/openwa/openwa.module";
import { HoItemsController } from "./ho-items.controller";
import { HoItemsRepository } from "./ho-items.repository";
import { HoMovementsAggregator } from "./ho-movements-aggregator";
import { HoItemsService } from "./ho-items.service";
import { HoStockCalculator } from "./ho-stock-calculator";

@Module({
    imports: [DatabaseModule, AuthModule, OpenwaModule],
    controllers: [HoItemsController],
    providers: [HoItemsRepository, HoStockCalculator, HoMovementsAggregator, HoItemsService],
    exports: [HoItemsService],
})
export class HoItemsModule {}
