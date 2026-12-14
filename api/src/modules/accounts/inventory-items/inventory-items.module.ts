import { Module } from "@nestjs/common";
import { DatabaseModule } from "@db/database.module";
import { AccountsInventoryItemsController } from "./inventory-items.controller";
import { InventoryLookupController } from "./inventory-lookup.controller";
import { OperationsInventoryItemsController } from "./operations-inventory-items.controller";
import { SettingsInventoryItemsController } from "./settings-inventory-items.controller";
import { InventoryItemsService } from "./inventory-items.service";
import { ItemCatalogService } from "./item-catalog.service";

@Module({
    imports: [DatabaseModule],
    controllers: [AccountsInventoryItemsController, InventoryLookupController, OperationsInventoryItemsController, SettingsInventoryItemsController],
    providers: [InventoryItemsService, ItemCatalogService],
})
export class InventoryItemsModule {}
