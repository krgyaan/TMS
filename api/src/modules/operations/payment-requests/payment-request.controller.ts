import { Controller, Get, Post, Put, Patch, Param, Body, Query, ParseIntPipe, HttpCode, HttpStatus } from "@nestjs/common";
import { PaymentRequestService } from "./payment-request.service";
import { paymentRequestCountsQuerySchema, paymentRequestListQuerySchema } from "./dto/payment-request-query.dto";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

@Controller("project-payment-requests")
export class PaymentRequestController {
    constructor(private readonly service: PaymentRequestService) {}

    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(@Body() body: any, @CurrentUser() user: ValidatedUser) {
        return this.service.create(body, user.id);
    }

    @Put(":id")
    @HttpCode(HttpStatus.OK)
    update(@Param("id", ParseIntPipe) id: number, @Body() body: any) {
        return this.service.update(id, body);
    }

    @Get("next-number")
    getNextNumber(@Query("projectName") projectName: string) {
        return this.service.generateNumber(projectName);
    }

    @Get("project/:projectId")
    getByProject(@Param("projectId", ParseIntPipe) projectId: number) {
        return this.service.getByProject(projectId);
    }

    @Get("counts")
    getCounts(
        @Query("search") search?: string,
        @Query("section") section?: string,
        @Query("type") type?: "project" | "maker",
        @Query("teamId") teamId?: string,
        @CurrentUser() user?: ValidatedUser
    ) {
        const filters = paymentRequestCountsQuerySchema.parse({
            search: search || undefined,
            section: section || undefined,
            type: type || undefined,
            teamId: teamId ? Number(teamId) : undefined,
        });
        return this.service.getTabCounts(filters, user);
    }

    @Get()
    getAll(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("search") search?: string,
        @Query("status") status?: string,
        @Query("section") section?: string,
        @Query("type") type?: "project" | "maker",
        @Query("teamId") teamId?: string,
        @Query("sortBy") sortBy?: string,
        @Query("sortOrder") sortOrder?: "asc" | "desc",
        @CurrentUser() user?: ValidatedUser
    ) {
        const filters = paymentRequestListQuerySchema.parse({
            page: page ? parseInt(page, 10) : undefined,
            limit: limit ? parseInt(limit, 10) : undefined,
            search: search || undefined,
            status: status || undefined,
            section: section || undefined,
            type: type || undefined,
            teamId: teamId ? Number(teamId) : undefined,
            sortBy: sortBy || undefined,
            sortOrder: sortOrder || undefined,
        });
        return this.service.getAll(filters, user);
    }

    @Patch(":id/status")
    @HttpCode(HttpStatus.OK)
    updateStatus(@Param("id", ParseIntPipe) id: number, @Body() body: any, @CurrentUser() user: ValidatedUser) {
        return this.service.updateStatus(id, body, user.id);
    }

    @Patch(":id/revert")
    @HttpCode(HttpStatus.OK)
    revertStatus(@Param("id", ParseIntPipe) id: number, @Body() body: { status: string; remark: string }, @CurrentUser() user: ValidatedUser) {
        return this.service.revertStatus(id, body, user.id);
    }

    @Patch(":id/upload-invoice-after-payment")
    @HttpCode(HttpStatus.OK)
    uploadInvoiceAfterPayment(@Param("id", ParseIntPipe) id: number, @Body() body: { files: string[] }) {
        return this.service.uploadInvoiceAfterPayment(id, body.files);
    }

    // ── Beneficiary routes (must be before :id routes) ──

    @Post("beneficiaries")
    @HttpCode(HttpStatus.CREATED)
    createBeneficiary(@Body() body: any) {
        return this.service.createBeneficiary(body);
    }

    @Get("beneficiaries")
    listBeneficiaries() {
        return this.service.listBeneficiaries();
    }

    @Get("beneficiaries/:id")
    getBeneficiary(@Param("id", ParseIntPipe) id: number) {
        return this.service.getBeneficiary(id);
    }

    @Put("beneficiaries/:id")
    updateBeneficiary(@Param("id", ParseIntPipe) id: number, @Body() body: any) {
        return this.service.updateBeneficiary(id, body);
    }

    @Get(":id")
    getById(@Param("id", ParseIntPipe) id: number) {
        return this.service.getById(id);
    }
}
