import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseIntPipe, Patch, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import { CanCreate, CanDelete, CanRead, CanUpdate } from "@/modules/auth/decorators/permissions.decorator";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { HoItemsService } from "./ho-items.service";
import {
    CreateHoInBatchSchema,
    CreateHoItemSchema,
    CreateHoOutBatchSchema,
    HoItemListQuerySchema,
    HoPackagingListQuerySchema,
    HoTodayMovementsQuerySchema,
    UpdateHoItemSchema,
    UpdatePackagingListItemSchema,
    parseHoSchema,
} from "./dto/ho-items.dto";

export const HO_ITEMS_PERMISSION_MODULE = "shared.item-entry";

@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller("shared/ho-items")
export class HoItemsController {
    constructor(private readonly hoItemsService: HoItemsService) {}

    @Get()
    @CanRead(HO_ITEMS_PERMISSION_MODULE)
    list(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("search") search?: string,
        @Query("warehouse") warehouse?: string,
        @Query("projectId") projectId?: string,
        @Query("sortBy") sortBy?: string,
        @Query("sortOrder") sortOrder?: string
    ) {
        const query = parseHoSchema(HoItemListQuerySchema, {
            page: page || undefined,
            limit: limit || undefined,
            search: search || undefined,
            warehouse: warehouse || undefined,
            projectId: projectId || undefined,
            sortBy: sortBy || undefined,
            sortOrder: sortOrder || undefined,
        });
        return this.hoItemsService.findAll(query);
    }

    @Get("today-movements")
    @CanRead(HO_ITEMS_PERMISSION_MODULE)
    todayMovements(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("type") type?: string,
        @Query("warehouse") warehouse?: string,
        @Query("search") search?: string,
        @Query("date") date?: string,
        @Query("groupBy") groupBy?: string
    ) {
        const normalizedType = type && type.toUpperCase() !== "ALL" ? type.toUpperCase() : undefined;
        const normalizedWarehouse = warehouse && warehouse.toUpperCase() !== "ALL" ? warehouse : undefined;
        const query = parseHoSchema(HoTodayMovementsQuerySchema, {
            page: page || undefined,
            limit: limit || undefined,
            type: normalizedType,
            warehouse: normalizedWarehouse,
            search: search || undefined,
            date: date || undefined,
            groupBy: groupBy || undefined,
        });
        return this.hoItemsService.findTodayMovements(query);
    }

    @Get("packaging-lists")
    @CanRead(HO_ITEMS_PERMISSION_MODULE)
    packagingLists(
        @Query("page") page?: string,
        @Query("limit") limit?: string,
        @Query("direction") direction?: string,
        @Query("warehouse") warehouse?: string,
        @Query("search") search?: string,
        @Query("date") date?: string
    ) {
        const normalizedDirection = direction && direction.toUpperCase() !== "ALL" ? direction.toUpperCase() : undefined;
        const normalizedWarehouse = warehouse && warehouse.toUpperCase() !== "ALL" ? warehouse : undefined;
        const query = parseHoSchema(HoPackagingListQuerySchema, {
            page: page || undefined,
            limit: limit || undefined,
            direction: normalizedDirection,
            warehouse: normalizedWarehouse,
            search: search || undefined,
            date: date || undefined,
        });
        return this.hoItemsService.findPackagingLists(query);
    }

    @Get("packaging-list/:plId/pdf")
    @CanRead(HO_ITEMS_PERMISSION_MODULE)
    async downloadPackagingListPdf(
        @Param("plId", ParseIntPipe) plId: number,
        @Res() res: Response
    ) {
        const { buffer, plNumber } = await this.hoItemsService.generatePackagingListPdf(plId);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${plNumber}.pdf"`);
        res.send(buffer);
    }

    @Patch("packaging-list/:plId/items/:movementId")
    @CanUpdate(HO_ITEMS_PERMISSION_MODULE)
    updatePackagingListItem(
        @Param("plId", ParseIntPipe) plId: number,
        @Param("movementId", ParseIntPipe) movementId: number,
        @Body() body: unknown,
        @CurrentUser("id") userId?: number
    ) {
        const dto = parseHoSchema(UpdatePackagingListItemSchema, body);
        return this.hoItemsService.updatePackagingListItem(plId, movementId, dto, userId ?? null);
    }

    @Delete("packaging-list/:plId/items/:movementId")
    @CanDelete(HO_ITEMS_PERMISSION_MODULE)
    deletePackagingListItem(
        @Param("plId", ParseIntPipe) plId: number,
        @Param("movementId", ParseIntPipe) movementId: number,
        @CurrentUser("id") userId?: number
    ) {
        return this.hoItemsService.deletePackagingListItem(plId, movementId, userId ?? null);
    }

    @Get(":id")
    @CanRead(HO_ITEMS_PERMISSION_MODULE)
    getById(@Param("id", ParseIntPipe) id: number) {
        return this.hoItemsService.findById(id);
    }

    @Post("in")
    @CanCreate(HO_ITEMS_PERMISSION_MODULE)
    @HttpCode(HttpStatus.CREATED)
    recordIn(@Body() body: unknown, @CurrentUser("id") userId?: number) {
        const dto = parseHoSchema(CreateHoInBatchSchema, body);
        return this.hoItemsService.recordInBatch(dto, userId ?? null);
    }

    @Post("out")
    @CanCreate(HO_ITEMS_PERMISSION_MODULE)
    @HttpCode(HttpStatus.CREATED)
    recordOut(@Body() body: unknown, @CurrentUser("id") userId?: number) {
        const dto = parseHoSchema(CreateHoOutBatchSchema, body);
        return this.hoItemsService.recordOutBatch(dto, userId ?? null);
    }

    @Post()
    @CanCreate(HO_ITEMS_PERMISSION_MODULE)
    @HttpCode(HttpStatus.CREATED)
    create(@Body() body: unknown, @CurrentUser("id") userId?: number) {
        const dto = parseHoSchema(CreateHoItemSchema, body);
        return this.hoItemsService.create(dto, userId ?? null);
    }

    @Patch(":id")
    @CanUpdate(HO_ITEMS_PERMISSION_MODULE)
    update(@Param("id", ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser("id") userId?: number) {
        const dto = parseHoSchema(UpdateHoItemSchema, body);
        return this.hoItemsService.update(id, dto, userId ?? null);
    }

    @Delete(":id")
    @CanDelete(HO_ITEMS_PERMISSION_MODULE)
    @HttpCode(HttpStatus.NO_CONTENT)
    async remove(@Param("id", ParseIntPipe) id: number) {
        await this.hoItemsService.remove(id);
    }
}
