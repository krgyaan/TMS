import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, UseGuards } from "@nestjs/common";

import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { RequireAnyPermission } from "@/modules/auth/decorators";
import type { PermissionRequirement } from "@/modules/auth/guards/permission.guard";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

import { VendorDispatchService, type CopyRequest, type PaymentDetailsRequest } from "./vendor-dispatch.service";
import { parseVendorDocType } from "./vendor-contacts.util";

const documentModules = (action: string): PermissionRequirement[] => [
    { module: "accounts.purchase-orders", action },
    { module: "ops.purchase-orders", action },
    { module: "accounts.vendor-work-orders", action },
    { module: "ops.vendor-work-orders", action },
];

@Controller("vendor-dispatch")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class VendorDispatchController {
    constructor(private readonly service: VendorDispatchService) {}

    @Get(":docType/:id")
    @RequireAnyPermission(...documentModules("read"))
    getStatus(@Param("docType") docType: string, @Param("id", ParseIntPipe) id: number) {
        return this.service.getStatus(parseVendorDocType(docType), id);
    }

    @Post(":docType/:id/copy")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission(...documentModules("approve"))
    sendCopy(
        @Param("docType") docType: string,
        @Param("id", ParseIntPipe) id: number,
        @Body() body: CopyRequest,
        @CurrentUser() user: ValidatedUser
    ) {
        return this.service.submitCopy(parseVendorDocType(docType), id, body, user.id);
    }

    @Post(":docType/:id/payment")
    @HttpCode(HttpStatus.OK)
    @RequireAnyPermission(...documentModules("approve"))
    sendPaymentDetails(
        @Param("docType") docType: string,
        @Param("id", ParseIntPipe) id: number,
        @Body() body: PaymentDetailsRequest,
        @CurrentUser() user: ValidatedUser
    ) {
        return this.service.sendPaymentDetails(parseVendorDocType(docType), id, body, user.id);
    }
}
