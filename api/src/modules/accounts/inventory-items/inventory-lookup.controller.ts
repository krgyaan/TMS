import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { InventoryItemsService } from "./inventory-items.service";

/**
 * Read-only line-item picker feed.
 *
 * Deliberately not gated by an item-master read permission: pages that accept
 * line items (WO BOQ, RFQ, PO) must be able to offer the master without
 * granting access to the Item Master module itself. The payload is limited to
 * id, item code, item name, unit and HSN, and only active items are returned.
 */
@Controller("inventory-items")
@UseGuards(JwtAuthGuard)
export class InventoryLookupController {
    constructor(private readonly service: InventoryItemsService) {}

    @Get("lookup")
    lookup(@Query("search") search?: string, @Query("limit") limit?: string) {
        return this.service.lookup({ search, limit: limit ? Number(limit) : undefined });
    }
}
