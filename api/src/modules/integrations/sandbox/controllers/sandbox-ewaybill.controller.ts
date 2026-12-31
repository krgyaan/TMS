import { RequireAnyPermission } from "@/modules/auth/decorators";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { EwayBillService } from "../gst/ewaybill/ewaybill.service";
import { toSandboxHttpException } from "../sandbox-error.mapper";

const optionalText = (max: number) =>
    z.preprocess(value => (typeof value === "string" && value.trim() === "" ? undefined : typeof value === "string" ? value.trim() : value), z.string().max(max).optional());

const optionalDistance = z.preprocess(
    value => (value === "" || value === null || value === undefined ? undefined : Number(value)),
    z.number().int().positive().max(10000).optional()
);

const GenerateEwayBillSchema = z.object({
    transportMode: z.enum(["1", "2", "3", "4"]).optional(),
    vehicleNumber: optionalText(30).optional(),
    vehicleType: z.enum(["R", "O"]).optional(),
    transporterGstin: optionalText(15).optional(),
    transporterName: optionalText(255).optional(),
    distanceKm: optionalDistance,
    lrNumber: optionalText(100).optional(),
    lrDate: z.preprocess(
        value => (typeof value === "string" && value.trim() === "" ? undefined : typeof value === "string" ? value.trim() : value),
        z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, "LR date must be a YYYY-MM-DD date")
            .optional()
    ),
    overrideThreshold: z.boolean().optional(),
    subSupplyType: optionalText(5).optional(),
    transactionType: z.enum(["1", "2", "3", "4"]).optional(),
});

const CancelEwayBillSchema = z.object({
    reasonCode: z.enum(["1", "2", "3", "4"]).default("4"),
    remark: z.string().trim().max(100).default(""),
});

@Controller()
@UseGuards(JwtAuthGuard, PermissionGuard)
export class SandboxEwayBillController {
    constructor(private readonly service: EwayBillService) {}

    @Get("sale-invoices/:id/eway-bill")
    @RequireAnyPermission({ module: "ops.sale-invoices", action: "read" }, { module: "accounts.sale-invoices", action: "read" })
    async saleInvoiceStatus(@Param("id", ParseIntPipe) id: number) {
        return this.run(() => this.service.getStatus("sale_invoice", id));
    }

    @Post("sale-invoices/:id/eway-bill")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: "ops.sale-invoices", action: "update" }, { module: "accounts.sale-invoices", action: "update" })
    async generateSaleInvoice(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: ValidatedUser, @Body() body: unknown) {
        const parsed = GenerateEwayBillSchema.parse(body ?? {});

        return this.run(() => this.service.generate("sale_invoice", id, user.id, parsed));
    }

    @Post("sale-invoices/:id/eway-bill/cancel")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: "ops.sale-invoices", action: "update" }, { module: "accounts.sale-invoices", action: "update" })
    async cancelSaleInvoice(@Param("id", ParseIntPipe) id: number, @Body() body: unknown) {
        const parsed = CancelEwayBillSchema.parse(body ?? {});

        return this.run(() => this.service.cancel("sale_invoice", id, parsed.reasonCode, parsed.remark));
    }

    @Get("delivery-challans/:id/eway-bill")
    @RequireAnyPermission({ module: "ops.delivery-challans", action: "read" }, { module: "accounts.delivery-challans", action: "read" })
    async deliveryChallanStatus(@Param("id", ParseIntPipe) id: number) {
        return this.run(() => this.service.getStatus("delivery_challan", id));
    }

    @Post("delivery-challans/:id/eway-bill")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: "ops.delivery-challans", action: "update" }, { module: "accounts.delivery-challans", action: "update" })
    async generateDeliveryChallan(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: ValidatedUser, @Body() body: unknown) {
        const parsed = GenerateEwayBillSchema.parse(body ?? {});

        return this.run(() => this.service.generate("delivery_challan", id, user.id, parsed));
    }

    @Post("delivery-challans/:id/eway-bill/cancel")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: "ops.delivery-challans", action: "update" }, { module: "accounts.delivery-challans", action: "update" })
    async cancelDeliveryChallan(@Param("id", ParseIntPipe) id: number, @Body() body: unknown) {
        const parsed = CancelEwayBillSchema.parse(body ?? {});

        return this.run(() => this.service.cancel("delivery_challan", id, parsed.reasonCode, parsed.remark));
    }

    @Get("eway-bills")
    @RequireAnyPermission(
        { module: "ops.sale-invoices", action: "read" },
        { module: "accounts.sale-invoices", action: "read" },
        { module: "ops.delivery-challans", action: "read" },
        { module: "accounts.delivery-challans", action: "read" }
    )
    async listByProject(@Query("projectId", ParseIntPipe) projectId: number) {
        return this.run(() => this.service.listByProject(projectId));
    }

    private async run<T>(operation: () => Promise<T>): Promise<T> {
        try {
            return await operation();
        } catch (error) {
            throw toSandboxHttpException(error);
        }
    }
}
