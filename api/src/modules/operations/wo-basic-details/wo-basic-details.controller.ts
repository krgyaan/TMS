import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import type { ValidatedUser } from '@/modules/auth/strategies/jwt.strategy';
import { RoleName } from '@/common/constants/roles.constant';
import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpStatus, Inject, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import { Logger } from "winston";
import type { AssignOeDto, BatchCreateWoBasicDetailDto, CreateWoBasicDetailDto, RemoveOeAssignmentDto, ReviseOrderDto, UpdateWoBasicDetailDto, WoBasicDetailsQueryDto } from './dto/wo-basic-details.dto';
import { AssignOeSchema, BatchCreateWoBasicDetailSchema, CreateWoBasicDetailSchema, RemoveOeAssignmentSchema, ReviseOrderSchema, UpdateWoBasicDetailSchema, WoBasicDetailsQuerySchema } from './dto/wo-basic-details.dto';
import { WoBasicDetailsService } from './wo-basic-details.service';

@Controller('wo-basic-details')
export class WoBasicDetailsController {
    constructor(
        private readonly woBasicDetailsService: WoBasicDetailsService,

        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger: Logger,    
    ) {}

    // CRUD OPERATIONS
    @Get()
    async list(
        @CurrentUser() user: ValidatedUser,
        @Query('page') page?: string,
        @Query('limit') limit?: string,
        @Query('sortBy') sortBy?: string,
        @Query('sortOrder') sortOrder?: 'asc' | 'desc',
        @Query('search') search?: string,
        @Query('teamId') teamId?: string,
        @Query('tab') tab?: string,
    ) {
        const rawFilters = { page, limit, sortBy, sortOrder, search, teamId, tab };

        const parsed = WoBasicDetailsQuerySchema.parse(rawFilters) as WoBasicDetailsQueryDto;
        parsed.user = user;
        return this.woBasicDetailsService.findAll(parsed);
    }

    // UTILITY OPERATIONS (static routes must be before :id)
    @Get('project-name-check')
    async checkProjectName(
        @Query('projectName') projectName: string,
        @Query('teamId') teamId?: string,
    ) {
        return this.woBasicDetailsService.checkProjectNameExists(projectName, teamId ? Number(teamId) : undefined);
    }

    @Get('by-tender/:tenderId')
    async getByTenderId(@Param('tenderId', ParseIntPipe) tenderId: number) {
        return this.woBasicDetailsService.findByTenderId(tenderId);
    }

    @Get('by-enquiry/:enquiryId')
    async getByEnquiryId(@Param('enquiryId', ParseIntPipe) enquiryId: number) {
        return this.woBasicDetailsService.findByEnquiryId(enquiryId);
    }

    @Get('prefill/:tenderId')
    async getPrefillData(@Param('tenderId', ParseIntPipe) tenderId: number) {
        return this.woBasicDetailsService.getPrefillData(tenderId);
    }

    @Get(':id')
    async getById(@Param('id', ParseIntPipe) id: number) {
        return this.woBasicDetailsService.findById(id);
    }

    @Get(':id/with-relations')
    async getByIdWithRelations(@Param('id', ParseIntPipe) id: number) {
        return this.woBasicDetailsService.findByIdWithRelations(id);
    }

    @Post('batch')
    @HttpCode(HttpStatus.CREATED)
    async createBatch(
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser,
    ) {
        const parsed = BatchCreateWoBasicDetailSchema.parse(body) as BatchCreateWoBasicDetailDto;
        this.assertCanCreateWithoutTenderOrEnquiry(parsed.tenderId, undefined, user);
        return this.woBasicDetailsService.createBatch(parsed, user.sub);
    }

    @Post()
    @HttpCode(HttpStatus.CREATED)
    async create(
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser,
    ) {
        this.logger.info(`Creating WO basic detail for tender. User: ${user.sub}`);
        this.logger.debug(`Request Body: ${JSON.stringify(body, null, 2)}`);
        const parsed = CreateWoBasicDetailSchema.parse(body) as CreateWoBasicDetailDto;
        this.assertCanCreateWithoutTenderOrEnquiry(parsed.tenderId, parsed.enquiryId, user);
        return this.woBasicDetailsService.create(parsed, user.sub);
    }

    private assertCanCreateWithoutTenderOrEnquiry(
        tenderId: number | undefined,
        enquiryId: number | undefined,
        user: ValidatedUser,
    ) {
        if (tenderId || enquiryId) return;
        const role = user.role;
        if (role === RoleName.ADMIN || role === RoleName.SUPER_USER) return;
        throw new ForbiddenException(
            'Basic details can only be created without a tender or enquiry by an Admin or Super User.',
        );
    }

    @Patch(':id')
    async update(
        @Param('id', ParseIntPipe) id: number,
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser,
    ) {
        const parsed = UpdateWoBasicDetailSchema.parse(body) as UpdateWoBasicDetailDto;
        return this.woBasicDetailsService.update(id, parsed, user.sub);
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    async delete(@Param('id', ParseIntPipe) id: number) {
        await this.woBasicDetailsService.delete(id);
    }

    // ORDER REVISION OPERATIONS
    @Post(':id/revise-order')
    @HttpCode(HttpStatus.OK)
    async reviseOrder(
        @Param('id', ParseIntPipe) id: number,
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser,
    ) {
        const parsed = ReviseOrderSchema.parse(body) as ReviseOrderDto;
        return this.woBasicDetailsService.reviseOrder(id, parsed, user.sub);
    }

    @Get(':id/revisions')
    async getOrderRevisions(@Param('id', ParseIntPipe) id: number) {
        return this.woBasicDetailsService.getOrderRevisions(id);
    }

    // OE ASSIGNMENT OPERATIONS
    @Post(':id/assign-oe')
    @HttpCode(HttpStatus.OK)
    async assignOe(
        @Param('id', ParseIntPipe) id: number,
        @Body() body: unknown,
        @CurrentUser() currentUser: ValidatedUser,
    ) {
        const parsed = AssignOeSchema.parse(body) as AssignOeDto;
        return this.woBasicDetailsService.assignOe(id, parsed, currentUser?.sub);
    }

    @Delete(':id/remove-oe-assignment')
    @HttpCode(HttpStatus.OK)
    async removeOeAssignment(
        @Param('id', ParseIntPipe) id: number,
        @Body() body: unknown,
    ) {
        const parsed = RemoveOeAssignmentSchema.parse(body) as RemoveOeAssignmentDto;
        return this.woBasicDetailsService.removeOeAssignment(id, parsed);
    }

    @Get(':id/oe-assignments')
    async getOeAssignments(@Param('id', ParseIntPipe) id: number) {
        return this.woBasicDetailsService.getOeAssignments(id);
    }

    // DASHBOARD/REPORTING
    @Get('dashboard/summary')
    async getDashboardSummary(
        @CurrentUser() user: ValidatedUser,
        @Query('teamId') teamId?: string,
    ) {
        return this.woBasicDetailsService.getDashboardSummary(user, teamId ? Number(teamId) : undefined);
    }

    @Get('dashboard/pending-assignments')
    async getPendingOeAssignments(
        @CurrentUser() user: ValidatedUser,
        @Query('teamId') teamId?: string,
    ) {
        return this.woBasicDetailsService.getPendingOeAssignments(user, teamId ? Number(teamId) : undefined);
    }

    @Get('dashboard/workflow-status')
    async getWorkflowStatusSummary(
        @CurrentUser() user: ValidatedUser,
        @Query('teamId') teamId?: string,
    ) {
        return this.woBasicDetailsService.getWorkflowStatusSummary(user, teamId ? Number(teamId) : undefined);
    }
}
