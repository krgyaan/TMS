import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { CanRead } from "@/modules/auth/decorators/permissions.decorator";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import { TdsReturnService } from "./tds-return.service";
import type { TdsReturnListResponse } from "./tds-return.service";

@UseGuards(JwtAuthGuard, PermissionGuard)
@CanRead("accounts.tds-returns")
@Controller("accounts/tds-returns")
export class TdsReturnController {
    constructor(private readonly tdsReturnService: TdsReturnService) {}

    @Get()
    async list(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("search") search?: string,
        @Query("sortBy") sortBy?: string,
        @Query("sortOrder") sortOrder?: "asc" | "desc",
        @Query("year") year?: string,
        @Query("month") month?: string,
        @Query("tdsSection") tdsSection?: string,
        @Query("fromDate") fromDate?: string,
        @Query("toDate") toDate?: string,
    ): Promise<TdsReturnListResponse> {
        const filters = {
            page: page ? parseInt(page, 10) : undefined,
            limit: limit ? parseInt(limit, 10) : undefined,
            search,
            sortBy,
            sortOrder,
            year: year ? parseInt(year, 10) : undefined,
            month: month ? parseInt(month, 10) : undefined,
            tdsSection,
            fromDate,
            toDate,
        };
        return this.tdsReturnService.findAll(filters);
    }
}
