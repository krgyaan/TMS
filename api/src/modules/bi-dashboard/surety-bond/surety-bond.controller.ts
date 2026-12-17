import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { SuretyBondService } from './surety-bond.service';

@Controller('surety-bonds')
export class SuretyBondController {
    constructor(private readonly suretyBondService: SuretyBondService) {}

    @Get('dashboard')
    getDashboard(
        @Query('tab') tab?: string,
        @Query('page') page?: string,
        @Query('limit') limit?: string,
        @Query('sortBy') sortBy?: string,
        @Query('sortOrder') sortOrder?: 'asc' | 'desc',
        @Query('search') search?: string,
        @Query('teamId') teamId?: string,
    ) {
        return this.suretyBondService.getDashboardData(tab, {
            page: page ? parseInt(page, 10) : undefined,
            limit: limit ? parseInt(limit, 10) : undefined,
            sortBy,
            sortOrder,
            search,
            teamId: teamId ? parseInt(teamId, 10) : undefined,
        });
    }

    @Get('dashboard/export')
    getExportData(@Query('tab') tab?: string, @Query('teamId') teamId?: string) {
        return this.suretyBondService.getExportData(tab, {
            teamId: teamId ? parseInt(teamId, 10) : undefined,
        });
    }

    @Get('dashboard/counts')
    getDashboardCounts(@Query('teamId') teamId?: string) {
        return this.suretyBondService.getDashboardCounts(teamId ? parseInt(teamId, 10) : undefined);
    }

    @Post('old-entry')
    async createOldEntry(@Body() body: any, @Req() req: any) {
        return this.suretyBondService.createOldEntry(body, req.user);
    }

    @Get('instruments/:id/action-form')
    async getActionFormData(@Param('id', ParseIntPipe) id: number) {
        return this.suretyBondService.getActionFormData(id);
    }

    @Post('instruments/:id/action')
    async submitAccountsForm(
        @Param('id', ParseIntPipe) id: number,
        @Body() body: Record<string, any>,
        @Req() req: any,
    ) {
        return this.suretyBondService.submitAccountsForm(id, body, req.user);
    }

    @Get('requests/:id')
    async getById(@Param('id', ParseIntPipe) id: number) {
        return this.suretyBondService.getById(id);
    }
}
