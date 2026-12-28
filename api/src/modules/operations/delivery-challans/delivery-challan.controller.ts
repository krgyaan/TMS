import { Body, Controller, Delete, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { createReadStream, existsSync } from "fs";
import { z } from "zod";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { RequireAnyPermission } from "@/modules/auth/decorators";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { createDeliveryChallanSchema, type CreateDeliveryChallanDto } from "./dto/create-delivery-challan.dto";
import { deliveryChallanListQuerySchema, deliveryChallanTabCountsQuerySchema } from "./dto/delivery-challan-query.dto";
import { PdfRetryGuard } from "@/modules/pdf/pdf-retry.guard";
import { DeliveryChallanService } from "./delivery-challan.service";
import { isValidGstin } from "@/utils/gst.util";
import type { SubmitTlApprovalDto } from "@/modules/operations/operation-notification.service";

const DELIVERY_CHALLAN_MODULES = ["ops.delivery-challans", "accounts.delivery-challans"] as const;

const RequireDeliveryChallanPermission = (action: "create" | "read" | "update" | "delete" | "approve") =>
    RequireAnyPermission(
        { module: DELIVERY_CHALLAN_MODULES[0], action },
        { module: DELIVERY_CHALLAN_MODULES[1], action }
    );

const billingCorrectionSchema = z.object({
    billingCustomerName: z.string().trim().min(1),
    billingAddress: z.string().trim().min(1),
    billingGst: z.string().trim().toUpperCase().refine(isValidGstin, "Enter a valid billing GSTIN"),
    billingPin: z
        .string()
        .trim()
        .regex(/^(?:[1-9][0-9]{5})?$/, "Enter a valid 6-digit PIN code")
        .optional()
        .default(""),
});

@Controller("delivery-challans")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class DeliveryChallanController {
    constructor(private readonly service: DeliveryChallanService) {}

    @Get("wo-billing-data/:projectId")
    @RequireDeliveryChallanPermission("read")
    getWoBillingData(@Param("projectId", ParseIntPipe) projectId: number, @CurrentUser() user: ValidatedUser) {
        return this.service.getWoBillingData(projectId, user);
    }

    @Post("wo-addresses/:type")
    @HttpCode(HttpStatus.CREATED)
    @RequireDeliveryChallanPermission("create")
    addWoAddress(@Param("type") type: string, @Body() body: { woDetailId: number; customerName: string; address: string; gst: string }, @CurrentUser() user: ValidatedUser) {
        return this.service.addWoAddress(type, body, user.id);
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @RequireDeliveryChallanPermission("create")
    create(@Body() body: unknown, @CurrentUser() user: ValidatedUser) {
        const parsed = createDeliveryChallanSchema.parse(body);
        return this.service.create(parsed, user.id, user);
    }

    @Get("project/:projectId")
    @RequireDeliveryChallanPermission("read")
    getByProject(@Param("projectId", ParseIntPipe) projectId: number, @CurrentUser() user: ValidatedUser) {
        return this.service.getByProject(projectId, user);
    }

    @Get("project/:projectId/item-code-readiness")
    @RequireDeliveryChallanPermission("read")
    getItemCodeReadiness(@Param("projectId", ParseIntPipe) projectId: number, @CurrentUser() user: ValidatedUser) {
        return this.service.getItemCodeReadiness(projectId, user);
    }

    @Get()
    @RequireDeliveryChallanPermission("read")
    getAll(@CurrentUser() user: ValidatedUser, @Query("section") section?: string, @Query("tab") tab?: string) {
        const query = deliveryChallanListQuerySchema.parse({
            section: section || undefined,
            tab: tab || undefined,
        });
        return this.service.getAll(user, query.section, query.tab);
    }

    @Get("tab-counts")
    @RequireDeliveryChallanPermission("read")
    getTabCounts(@CurrentUser() user: ValidatedUser, @Query("section") section?: string) {
        const query = deliveryChallanTabCountsQuerySchema.parse({
            section: section || undefined,
        });
        return this.service.getTabCounts(user, query.section);
    }

    @Patch(":id/tl-approval")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: DELIVERY_CHALLAN_MODULES[0], action: "approve" }, { module: DELIVERY_CHALLAN_MODULES[1], action: "approve" })
    submitTlApproval(@Param("id", ParseIntPipe) id: number, @Body() body: SubmitTlApprovalDto, @CurrentUser() user: ValidatedUser) {
        return this.service.submitTlApproval(id, body, user);
    }

    @Put(":id/approval")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission({ module: DELIVERY_CHALLAN_MODULES[0], action: "approve" }, { module: DELIVERY_CHALLAN_MODULES[1], action: "approve" })
    decideAccountsApproval(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: { approve: boolean; remark?: string; vendorAdditions?: { emails?: string[]; numbers?: string[] } },
        @CurrentUser() user: ValidatedUser
    ) {
        return this.service.setAccountsApproval(id, body, user);
    }

    @Patch(":id/status")
    @RequireDeliveryChallanPermission("update")
    updateStatus(@Param("id", ParseIntPipe) id: number, @Body() body: { status: string; invoiceDocPaths?: string[] }, @CurrentUser() user: ValidatedUser) {
        return this.service.updateStatus(id, body, user.id);
    }

    @Patch(":id/billing-details")
    @UseGuards(JwtAuthGuard, PermissionGuard)
    @RequireAnyPermission({ module: "ops.delivery-challans", action: "update" }, { module: "accounts.delivery-challans", action: "update" })
    updateBillingDetails(@Param("id", ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: ValidatedUser) {
        return this.service.updateBillingDetails(id, billingCorrectionSchema.parse(body), user.id);
    }

    @Patch(":id")
    @RequireDeliveryChallanPermission("update")
    update(@Param("id", ParseIntPipe) id: number, @Body() body: Record<string, any>, @CurrentUser() user: ValidatedUser) {
        return this.service.update(id, body, user.id);
    }

    @Put(":id")
    @RequireDeliveryChallanPermission("update")
    updateFull(@Param("id", ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() user: ValidatedUser) {
        return this.service.updateFull(id, createDeliveryChallanSchema.parse(body), user.id);
    }

    @Get(":id/pdf/versions")
    @RequireDeliveryChallanPermission("read")
    getPdfVersions(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: ValidatedUser) {
        return this.service.getDeliveryChallanPdfVersions(id, user);
    }

    @Post(":id/pdf/retry")
    @HttpCode(HttpStatus.OK)
    @UseGuards(JwtAuthGuard, PdfRetryGuard)
    @RequireDeliveryChallanPermission("update")
    retryPdfGeneration(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: ValidatedUser) {
        return this.service.retryPdfGeneration(id, user);
    }

    @Delete(":id/pdf/versions/:version")
    @HttpCode(HttpStatus.OK)
    @RequireDeliveryChallanPermission("delete")
    deletePdfVersion(@Param("id", ParseIntPipe) id: number, @Param("version") version: string, @CurrentUser() user: ValidatedUser) {
        return this.service.deletePdfVersion(id, version, user);
    }

    @Get(":id/pdf")
    @RequireDeliveryChallanPermission("read")
    async getPdf(@Param("id", ParseIntPipe) id: number, @Query("version") version: string | undefined, @CurrentUser() user: ValidatedUser, @Res() res: Response) {
        const { absolutePath, filename } = await this.service.getDeliveryChallanPdf(id, version, user);

        if (!existsSync(absolutePath)) {
            throw new NotFoundException("PDF file not found on disk");
        }

        const fileStream = createReadStream(absolutePath);
        fileStream.on("error", () => {
            if (!res.headersSent) {
                res.status(HttpStatus.INTERNAL_SERVER_ERROR).send("Error streaming PDF");
            }
        });

        res.set({
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="${filename}"`,
        });
        fileStream.pipe(res);
    }

    @Get(":id")
    @RequireDeliveryChallanPermission("read")
    getById(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: ValidatedUser) {
        return this.service.getById(id, user);
    }
}
