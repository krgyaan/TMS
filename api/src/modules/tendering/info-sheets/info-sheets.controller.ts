import { Body, Controller, Get, HttpCode, HttpStatus, Logger, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { TenderInfoSheetsService } from '@/modules/tendering/info-sheets/info-sheets.service';
import { TenderInfoSheetPayloadSchema, CreateTenderClientSchema } from '@/modules/tendering/info-sheets/dto/info-sheet.dto';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import type { ValidatedUser } from '@/modules/auth/strategies/jwt.strategy';

@Controller('tender-info-sheets')
export class TenderInfoSheetsController {
    private readonly logger = new Logger(TenderInfoSheetsController.name);

    constructor(private readonly infoSheetsService: TenderInfoSheetsService) { }

    @Get('auto-extract/:jobId')
    async getAutoExtractStatus(
        @Param('jobId') jobId: string,
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.infoSheetsService.getAutoExtractStatus(jobId);
    }

    @Get(':tenderId')
    async getByTender(@Param('tenderId', ParseIntPipe) tenderId: number) {
        return this.infoSheetsService.findByTenderId(tenderId);
    }

    @Get(':tenderId/contacts')
    async getTenderContacts(@Param('tenderId', ParseIntPipe) tenderId: number) {
        return this.infoSheetsService.getTenderContacts(tenderId);
    }

    /**
     * Adds one contact to tender_clients. Deliberately separate from
     * POST/PATCH /:tenderId, which replace the full client list.
     */
    @Post(':tenderId/clients')
    @HttpCode(HttpStatus.CREATED)
    async addClient(
        @Param('tenderId', ParseIntPipe) tenderId: number,
        @Body() body: unknown,
    ) {
        const payload = CreateTenderClientSchema.parse(body);
        return this.infoSheetsService.addClient(tenderId, payload);
    }

    @Get(':tenderId/extraction')
    async getSavedExtraction(@Param('tenderId', ParseIntPipe) tenderId: number) {
        return this.infoSheetsService.getSavedExtraction(tenderId);
    }

    @Post(':tenderId/extraction/replay')
    @HttpCode(HttpStatus.OK)
    async replaySavedExtraction(
        @Param('tenderId', ParseIntPipe) tenderId: number,
        @Body() body: { policyVersion?: string; policySnapshot?: Record<string, unknown> } = {},
        @CurrentUser() user: ValidatedUser,
    ) {
        return this.infoSheetsService.replaySavedExtraction(tenderId, user.sub, body);
    }

    /**
     * @deprecated POST /:tenderId/extraction/save is deprecated. The background extraction
     * worker is now the single writer that persists extraction results to PostgreSQL in
     * a single atomic transaction. Do not remove yet; retained for backwards compatibility.
     */
    @Post(':tenderId/extraction/save')
    @HttpCode(HttpStatus.OK)
    async saveExtraction(
        @Param('tenderId', ParseIntPipe) tenderId: number,
        @Body() body: any,
        @CurrentUser() user: ValidatedUser,
    ) {
        this.logger.warn(
            `[DEPRECATED] POST /tender-info-sheets/${tenderId}/extraction/save was called by user ${user?.sub}. Worker persistence is the authoritative write path.`,
        );
        return this.infoSheetsService.saveExtractionResult(tenderId, body, user.sub);
    }

    @Post(':tenderId/auto-extract')
    @HttpCode(HttpStatus.OK)
    async autoExtract(
        @Param('tenderId', ParseIntPipe) tenderId: number,
        @CurrentUser() user: ValidatedUser,
        @Body() body?: { force?: boolean },
    ) {
        if (body?.force !== undefined) {
            return this.infoSheetsService.autoExtractFromPdf(tenderId, user.sub, body.force);
        }
        return this.infoSheetsService.autoExtractFromPdf(tenderId, user.sub);
    }

    @Post(':tenderId')
    @HttpCode(HttpStatus.CREATED)
    async create(
        @Param('tenderId', ParseIntPipe) tenderId: number,
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser
    ) {
        const payload = TenderInfoSheetPayloadSchema.parse(body);
        return this.infoSheetsService.create(tenderId, payload, user.sub);
    }

    @Patch(':tenderId')
    async update(
        @Param('tenderId', ParseIntPipe) tenderId: number,
        @Body() body: unknown,
        @CurrentUser() user: ValidatedUser
    ) {
        const payload = TenderInfoSheetPayloadSchema.parse(body);
        return this.infoSheetsService.update(tenderId, payload, user.sub);
    }
}
