import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ZodValidationPipe } from "nestjs-zod";
import { CanCreate, CanRead, CanUpdate } from "@/modules/auth/decorators";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";

import { CreateProjectRfqSchema, UpdateProjectRfqSchema, type CreateProjectRfqDto, type UpdateProjectRfqDto } from "./dto/project-rfq.dto";
import { ProjectRfqsService, type ProjectRfqTab } from "./project-rfq.service";

const PERMISSION_MODULE = "ops.rfqs";

/**
 * Operations (project-scoped) RFQs.
 *
 * Fully separate from the Tendering `/rfqs` endpoints: these RFQs are anchored
 * to a project and never change tender status, history or timers.
 *
 * There is intentionally no delete endpoint — sent RFQs carry vendor quotations.
 */
@Controller("project-rfqs")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class ProjectRfqsController {
    constructor(private readonly service: ProjectRfqsService) {}

    @Get("dashboard")
    @CanRead(PERMISSION_MODULE)
    getDashboard(
        @CurrentUser() user: ValidatedUser,
        @Query("tab") tab?: ProjectRfqTab,
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("search") search?: string,
        @Query("teamId") teamId?: string,
        @Query("sortBy") sortBy?: string,
        @Query("sortOrder") sortOrder?: "asc" | "desc",
    ) {
        return this.service.getDashboard(user, {
            tab: tab || "all",
            page: page ? Number(page) : undefined,
            limit: limit ? Number(limit) : undefined,
            search: search || undefined,
            teamId: teamId ? Number(teamId) : undefined,
            sortBy: sortBy || undefined,
            sortOrder: sortOrder || undefined,
        });
    }

    @Get("dashboard/counts")
    @CanRead(PERMISSION_MODULE)
    getDashboardCounts(@CurrentUser() user: ValidatedUser, @Query("teamId") teamId?: string) {
        return this.service.getDashboardCounts(user, teamId ? Number(teamId) : undefined);
    }

    @Get("project/:projectId")
    @CanRead(PERMISSION_MODULE)
    findByProject(@Param("projectId", ParseIntPipe) projectId: number) {
        return this.service.findAllByProject(projectId);
    }

    @Get(":id")
    @CanRead(PERMISSION_MODULE)
    findOne(@Param("id", ParseIntPipe) id: number) {
        return this.service.findOne(id);
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @CanCreate(PERMISSION_MODULE)
    create(
        @Body(new ZodValidationPipe(CreateProjectRfqSchema)) body: CreateProjectRfqDto,
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.service.create(body, user.id);
    }

    @Patch(":id")
    @HttpCode(HttpStatus.OK)
    @CanUpdate(PERMISSION_MODULE)
    update(
        @Param("id", ParseIntPipe) id: number,
        @Body(new ZodValidationPipe(UpdateProjectRfqSchema)) body: UpdateProjectRfqDto,
    ) {
        return this.service.update(id, body);
    }
}
