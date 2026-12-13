import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { RequireAnyPermission } from "@/modules/auth/decorators";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { EInvoiceService } from "../gst/einvoice/einvoice.service";
import { toSandboxHttpException } from "../sandbox-error.mapper";

const CancelSchema = z
    .object({
        reasonCode: z.enum(["1", "2", "3", "4"]).default("4"),
        remark: z.string().trim().max(100).default(""),
    })
    .strict();

@Controller("sale-invoices")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class SandboxEInvoiceController {
    constructor(private readonly service: EInvoiceService) {}

    @Get(":id/einvoice")
    @RequireAnyPermission({ module: "ops.sale-invoices", action: "read" }, { module: "accounts.sale-invoices", action: "read" })
    async status(@Param("id", ParseIntPipe) id: number) {
        try {
            return await this.service.getStatus(id);
        } catch (error) {
            throw toSandboxHttpException(error);
        }
    }

    @Post(":id/einvoice")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: "ops.sale-invoices", action: "update" }, { module: "accounts.sale-invoices", action: "update" })
    async generate(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: ValidatedUser) {
        try {
            return await this.service.generate(id, user.id);
        } catch (error) {
            throw toSandboxHttpException(error);
        }
    }

    @Post(":id/einvoice/cancel")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: "ops.sale-invoices", action: "update" }, { module: "accounts.sale-invoices", action: "update" })
    async cancel(@Param("id", ParseIntPipe) id: number, @Body() body: unknown) {
        const parsed = CancelSchema.parse(body);

        try {
            return await this.service.cancel(id, parsed.reasonCode, parsed.remark);
        } catch (error) {
            throw toSandboxHttpException(error);
        }
    }

    @Get(":id/einvoice/pdf")
    @RequireAnyPermission({ module: "ops.sale-invoices", action: "read" }, { module: "accounts.sale-invoices", action: "read" })
    async pdf(@Param("id", ParseIntPipe) id: number) {
        try {
            return await this.service.getPdfUrl(id);
        } catch (error) {
            throw toSandboxHttpException(error);
        }
    }
}
