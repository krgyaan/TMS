import { Controller, Get, Post, Put, Param, Body, ParseIntPipe, HttpCode, HttpStatus, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { PurchaseInvoiceService } from "./purchase-invoice.service";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { RequireAnyPermission } from "@/modules/auth/decorators";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

const PURCHASE_INVOICE_MODULES = ["ops.purchase-invoices", "accounts.purchase-invoices"] as const;

const decideApprovalSchema = z.object({
    approve: z.boolean(),
    remark: z.string().max(2000).optional(),
});

@Controller("project-purchase-invoices")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class PurchaseInvoiceController {
    constructor(private readonly service: PurchaseInvoiceService) {}

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @RequireAnyPermission(
        { module: PURCHASE_INVOICE_MODULES[0], action: "create" },
        { module: PURCHASE_INVOICE_MODULES[1], action: "create" },
    )
    create(@Body() body: any, @CurrentUser() user: ValidatedUser) {
        return this.service.create(body, user.id);
    }

    @Put(":id/approval")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: "accounts.purchase-invoices", action: "approve" })
    setApproval(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.setApproval(id, decideApprovalSchema.parse(body), user.id);
    }

    @Put(":id")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission(
        { module: PURCHASE_INVOICE_MODULES[0], action: "update" },
        { module: PURCHASE_INVOICE_MODULES[1], action: "update" },
    )
    update(@Param("id", ParseIntPipe) id: number, @Body() body: any, @CurrentUser() user: ValidatedUser) {
        return this.service.update(id, body, user.id);
    }

    @Get("project/:projectId")
    getByProject(@Param("projectId", ParseIntPipe) projectId: number) {
        return this.service.getByProject(projectId);
    }

    @Get("tab-counts")
    @RequireAnyPermission(
        { module: PURCHASE_INVOICE_MODULES[0], action: "read" },
        { module: PURCHASE_INVOICE_MODULES[1], action: "read" },
    )
    getTabCounts() {
        return this.service.getTabCounts();
    }

    @Get()
    @RequireAnyPermission(
        { module: PURCHASE_INVOICE_MODULES[0], action: "read" },
        { module: PURCHASE_INVOICE_MODULES[1], action: "read" },
    )
    getAll(@Query("status") status?: string) {
        return this.service.getAll(status);
    }

    @Get(":id")
    getById(@Param("id", ParseIntPipe) id: number) {
        return this.service.getById(id);
    }
}
