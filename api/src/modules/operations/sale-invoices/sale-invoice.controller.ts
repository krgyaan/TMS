import { Body, Controller, Delete, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { createReadStream, existsSync } from "fs";
import { join } from "path";
import { z } from "zod";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { RequireAnyPermission } from "@/modules/auth/decorators";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { createSaleInvoiceSchema, type CreateSaleInvoiceDto } from "./dto/create-sale-invoice.dto";
import { PdfRetryGuard } from "@/modules/pdf/pdf-retry.guard";
import { isValidGstin, SaleInvoiceService } from "./sale-invoice.service";
import type { SubmitTlApprovalDto } from "@/modules/operations/operation-notification.service";

const SALE_INVOICE_MODULES = ["ops.sale-invoices", "accounts.sale-invoices"] as const;

const itemCodeMappingItemSchema = z.object({
    id: z.number().int().positive(),
    inventoryItemId: z.number().int().positive(),
});

const boqItemMappingSchema = z.object({
    id: z.number().int().positive(),
    inventoryItemId: z.number().int().positive().optional(),
    unit: z.string().trim().max(20).optional(),
});

const itemCodeMappingSchema = z
    .object({
        boqItems: z.array(boqItemMappingSchema).optional().default([]),
        poItems: z.array(itemCodeMappingItemSchema).optional().default([]),
    })
    .strict();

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

@Controller("sale-invoices")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class SaleInvoiceController {
    constructor(private readonly service: SaleInvoiceService) {}

    @Get("wo-billing-data/:projectId")
    getWoBillingData(@Param("projectId", ParseIntPipe) projectId: number) {
        return this.service.getWoBillingData(projectId);
    }

    @Post("wo-addresses/:type")
    @HttpCode(HttpStatus.CREATED)
    addWoAddress(
        @Param("type") type: string,
        @Body() body: { woDetailId: number; customerName: string; address: string; gst: string },
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.addWoAddress(type, body, user.id);
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(@Body() body: unknown, @CurrentUser() user: ValidatedUser) {
        const parsed = createSaleInvoiceSchema.parse(body) as CreateSaleInvoiceDto;
        return this.service.create(parsed, user.id);
    }

    @Get("project/:projectId")
    getByProject(@Param("projectId", ParseIntPipe) projectId: number) {
        return this.service.getByProject(projectId);
    }

    @Get("project/:projectId/item-code-readiness")
    getItemCodeReadiness(@Param("projectId", ParseIntPipe) projectId: number) {
        return this.service.getItemCodeReadiness(projectId);
    }

    @Post("project/:projectId/item-codes")
    @HttpCode(HttpStatus.OK)
    saveItemCodes(
        @Param("projectId", ParseIntPipe) projectId: number,
        @Body() body: unknown,
    ) {
        return this.service.saveItemCodes(projectId, itemCodeMappingSchema.parse(body));
    }

    @Get()
    getAll(@CurrentUser() user: ValidatedUser, @Query("section") section?: string) {
        return this.service.getAll(user, section);
    }

    @Patch(":id/tl-approval")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission(
        { module: SALE_INVOICE_MODULES[0], action: "approve" },
        { module: SALE_INVOICE_MODULES[1], action: "approve" },
    )
    submitTlApproval(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: SubmitTlApprovalDto,
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.submitTlApproval(id, body, user);
    }

    @Put(":id/approval")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission(
        { module: SALE_INVOICE_MODULES[0], action: "approve" },
        { module: SALE_INVOICE_MODULES[1], action: "approve" },
    )
    decideAccountsApproval(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: { approve: boolean; remark?: string; vendorAdditions?: { emails?: string[]; numbers?: string[] } },
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.setAccountsApproval(id, body, user);
    }

    @Patch(":id/status")
    updateStatus(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: { status: string; invoiceDocPaths?: string[] },
    ) {
        return this.service.updateStatus(id, body);
    }

    @Patch(":id/billing-details")
    @UseGuards(JwtAuthGuard, PermissionGuard)
    @RequireAnyPermission(
        { module: "ops.sale-invoices", action: "update" },
        { module: "accounts.sale-invoices", action: "update" },
    )
    updateBillingDetails(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.updateBillingDetails(id, billingCorrectionSchema.parse(body), user.id);
    }

    @Patch(":id")
    update(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: Record<string, any>,
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.update(id, body, user.id);
    }

    @Put(":id")
    updateFull(
        @Param("id", ParseIntPipe) id: number,
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.updateFull(id, createSaleInvoiceSchema.parse(body), user.id);
    }

    @Get(":id/pdf/versions")
    getPdfVersions(@Param("id", ParseIntPipe) id: number) {
        return this.service.getSaleInvoicePdfVersions(id);
    }

    @Post(":id/pdf/retry")
    @HttpCode(HttpStatus.OK)
    @UseGuards(JwtAuthGuard, PdfRetryGuard)
    retryPdfGeneration(@Param("id", ParseIntPipe) id: number) {
        return this.service.retryPdfGeneration(id);
    }

    @Delete(":id/pdf/versions/:version")
    @HttpCode(HttpStatus.OK)
    deletePdfVersion(@Param("id", ParseIntPipe) id: number, @Param("version") version: string) {
        return this.service.deletePdfVersion(id, version);
    }

    @Get(":id/pdf")
    async getPdf(
        @Param("id", ParseIntPipe) id: number,
        @Query("version") version: string | undefined,
        @Res() res: Response,
    ) {
        const { path: relPath, filename } = await this.service.getSaleInvoicePdf(id, version);
        const absolutePath = join(process.cwd(), "uploads", relPath);

        if (!existsSync(absolutePath)) {
            throw new NotFoundException("PDF file not found on disk");
        }

        const fileStream = createReadStream(absolutePath);
        fileStream.on("error", (err) => {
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
    getById(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: ValidatedUser) {
        return this.service.getById(id, user);
    }
}