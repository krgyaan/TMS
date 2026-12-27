import { Controller, Get, Query } from "@nestjs/common";
import type { ChecklistListFilters } from "@/modules/operations/helpers/checklist-shared";
import { GstChecklistService } from "./gst-checklist.service";

@Controller("accounts/gst-checklists")
export class GstChecklistController {
    constructor(private readonly gstChecklistService: GstChecklistService) {}

    @Get()
    list(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("search") search?: string,
        @Query("sortBy") sortBy?: string,
        @Query("sortOrder") sortOrder?: "asc" | "desc",
        @Query("year") year?: string,
        @Query("month") month?: string,
        @Query("fromDate") fromDate?: string,
        @Query("toDate") toDate?: string
    ) {
        const filters: ChecklistListFilters = {
            page: page ? parseInt(page, 10) : undefined,
            limit: limit ? parseInt(limit, 10) : undefined,
            search,
            sortBy,
            sortOrder,
            year: year ? parseInt(year, 10) : undefined,
            month: month ? parseInt(month, 10) : undefined,
            fromDate,
            toDate,
        };
        return this.gstChecklistService.findAll(filters);
    }
}
