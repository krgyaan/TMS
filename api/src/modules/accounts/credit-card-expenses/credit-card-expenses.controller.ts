import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "@/decorators/current-user.decorator";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import { CanCreate, CanRead } from "@/modules/auth/decorators/permissions.decorator";
import { CreditCardExpensesService } from "./credit-card-expenses.service";
import {
    CreateCreditCardExpenseSchema,
    CreateCreditCardSchema,
    CreateVoucherUsageSchema,
    CreditCardExpenseQuerySchema,
    VoucherListQuerySchema,
    VoucherUsageQuerySchema,
    parseCreditCardSchema,
} from "./dto/credit-card-expenses.dto";

const PERMISSION_MODULE = "accounts.fixed-expenses";

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("accounts/credit-card-expenses")
export class CreditCardExpensesController {
    constructor(private readonly service: CreditCardExpensesService) {}

    @Get("cards")
    @CanRead(PERMISSION_MODULE)
    listCards() {
        return this.service.listCards();
    }

    @Post("cards")
    @CanCreate(PERMISSION_MODULE)
    @HttpCode(HttpStatus.CREATED)
    createCard(@Body() body: unknown, @CurrentUser("id") userId?: number) {
        const dto = parseCreditCardSchema(CreateCreditCardSchema, body);
        return this.service.createCard(dto, userId ?? null);
    }

    @Get("expenses")
    @CanRead(PERMISSION_MODULE)
    listExpenses(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("expenseType") expenseType?: string,
        @Query("creditCardId") creditCardId?: string,
        @Query("projectId") projectId?: string,
        @Query("search") search?: string
    ) {
        const query = parseCreditCardSchema(CreditCardExpenseQuerySchema, {
            page: page || undefined,
            limit: limit || undefined,
            expenseType: expenseType && expenseType !== "ALL" ? expenseType : undefined,
            creditCardId: creditCardId || undefined,
            projectId: projectId || undefined,
            search: search || undefined,
        });
        return this.service.listExpenses(query);
    }

    @Post("expenses")
    @CanCreate(PERMISSION_MODULE)
    @HttpCode(HttpStatus.CREATED)
    createExpense(@Body() body: unknown, @CurrentUser("id") userId?: number) {
        const dto = parseCreditCardSchema(CreateCreditCardExpenseSchema, body);
        return this.service.createExpense(dto, userId ?? null);
    }

    @Get("vouchers")
    @CanRead(PERMISSION_MODULE)
    listVouchers(@Query("availableOnly") availableOnly?: string) {
        const query = parseCreditCardSchema(VoucherListQuerySchema, { availableOnly });
        return this.service.listVouchers(query);
    }

    @Get("voucher-usages")
    @CanRead(PERMISSION_MODULE)
    listVoucherUsages(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("voucherId") voucherId?: string,
        @Query("projectId") projectId?: string,
        @Query("search") search?: string
    ) {
        const query = parseCreditCardSchema(VoucherUsageQuerySchema, {
            page: page || undefined,
            limit: limit || undefined,
            voucherId: voucherId || undefined,
            projectId: projectId || undefined,
            search: search || undefined,
        });
        return this.service.listVoucherUsages(query);
    }

    @Post("voucher-usages")
    @CanCreate(PERMISSION_MODULE)
    @HttpCode(HttpStatus.CREATED)
    useVoucher(@Body() body: unknown, @CurrentUser("id") userId?: number) {
        const dto = parseCreditCardSchema(CreateVoucherUsageSchema, body);
        return this.service.useVoucher(dto, userId ?? null);
    }

    @Get("reports/card-spend")
    @CanRead(PERMISSION_MODULE)
    getCardSpendReport() {
        return this.service.getCardSpendReport();
    }

    @Get("reports/project-cost")
    @CanRead(PERMISSION_MODULE)
    getProjectCostReport() {
        return this.service.getProjectCostReport();
    }
}
