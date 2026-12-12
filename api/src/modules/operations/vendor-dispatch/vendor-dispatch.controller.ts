import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Post, UseGuards } from "@nestjs/common";
import { ZodValidationPipe } from "nestjs-zod";

import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

import { VendorDispatchService } from "./vendor-dispatch.service";
import { parseVendorDocType } from "./vendor-contacts.util";
import {
    VendorCopyRequestSchema,
    VendorPaymentDetailsRequestSchema,
    type VendorCopyRequestDto,
    type VendorPaymentDetailsRequestDto,
} from "./dto/vendor-dispatch.dto";
import { VendorDispatchPermissionGuard } from "./vendor-dispatch-permission.guard";

@Controller("vendor-dispatch")
@UseGuards(JwtAuthGuard, VendorDispatchPermissionGuard)
export class VendorDispatchController {
    constructor(private readonly service: VendorDispatchService) {}

    @Get(":docType/:id")
    getStatus(@Param("docType") docType: string, @Param("id", ParseIntPipe) id: number) {
        return this.service.getStatus(parseVendorDocType(docType), id);
    }

    @Post(":docType/:id/copy")
    @HttpCode(HttpStatus.OK)
    sendCopy(
        @Param("docType") docType: string,
        @Param("id", ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(VendorCopyRequestSchema)) body: VendorCopyRequestDto,
        @CurrentUser() user: ValidatedUser
    ) {
        return this.service.submitCopy(parseVendorDocType(docType), id, body, user.id);
    }

    @Post(":docType/:id/payment")
    @HttpCode(HttpStatus.OK)
    sendPaymentDetails(
        @Param("docType") docType: string,
        @Param("id", ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(VendorPaymentDetailsRequestSchema)) body: VendorPaymentDetailsRequestDto,
        @CurrentUser() user: ValidatedUser
    ) {
        return this.service.sendPaymentDetails(parseVendorDocType(docType), id, body, user.id);
    }
}
