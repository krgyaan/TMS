import { Controller, Post, Get, Delete, Param, Body, UseInterceptors, UploadedFiles, Res, StreamableFile, HttpCode, HttpStatus, NotFoundException, } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { createReadStream } from 'fs';
import * as path from 'path';
import { z } from 'zod';
import { Public } from '@/modules/auth/decorators/public.decorator';
import { CurrentUser, type CurrentUserType } from '@/decorators/current-user.decorator';
import { FileUploadService } from './file-upload.service';
import { FILE_CONFIGS, resolveFileContext, type FileContext } from './config';

const ContextSchema = z.preprocess(
    (value) => (typeof value === 'string' ? resolveFileContext(value) ?? value : value),
    z.enum(Object.keys(FILE_CONFIGS) as [FileContext, ...FileContext[]]),
);

const UploadBodySchema = z.object({
    context: ContextSchema,
});

// Hard ceiling per upload request; each context still enforces its own maxFiles.
const MAX_FILES_PER_UPLOAD = 35;

@Controller('files')
export class FileUploadController {
    constructor(private readonly service: FileUploadService) { }

    /**
     * Get all configs (for frontend)
     */
    @Public()
    @Get('configs')
    getAllConfigs() {
        return this.service.getAllConfigs();
    }

    /**
     * Get config for a specific context
     */
    @Public()
    @Get('config/:context')
    getConfig(@Param('context') context: string) {
        const parsed = ContextSchema.parse(context);
        return this.service.getConfig(parsed);
    }

    /**
     * Upload files
     * POST /files/upload
     * Body: { context: 'emds' }
     * Files: multipart form-data
     */
    @Post('upload')
    @HttpCode(HttpStatus.CREATED)
    @UseInterceptors(
        FilesInterceptor('files', MAX_FILES_PER_UPLOAD, {
            limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max
        }),
    )
    async upload(
        @UploadedFiles() files: Express.Multer.File[],
        @Body() body: unknown,
        @CurrentUser() user: CurrentUserType,
    ) {
        const { context } = UploadBodySchema.parse(body);
        return this.service.upload(files, context, user.id);
    }

    private streamFile(res: Response, fileName: string, absolutePath: string, ext: string): StreamableFile {
        // Set content type
        const mimeTypes: Record<string, string> = {
            '.pdf': 'application/pdf',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.webp': 'image/webp',
            '.doc': 'application/msword',
            '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            '.xls': 'application/vnd.ms-excel',
            '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            '.zip': 'application/zip',
            '.rar': 'application/x-rar-compressed',
        };

        res.set({
            'Content-Type': mimeTypes[ext] || 'application/octet-stream',
            'Content-Disposition': `inline; filename="${encodeURIComponent(fileName)}"`,
            'Cache-Control': 'private, max-age=3600',
        });

        const stream = createReadStream(absolutePath);
        return new StreamableFile(stream);
    }

   
    /**
     * Serve/Download file
     * GET /files/serve/:context/:fileName
     */
    @Public()
    @Get('serve/:context/:fileName')
    async serve(
        @Param('context') context: string,
        @Param('fileName') fileName: string,
        @Res({ passthrough: true }) res: Response,
    ): Promise<StreamableFile> {
        const parsedContext = ContextSchema.parse(context);
        const filePath = path.join(parsedContext, fileName);

        const absolutePath = await this.service.resolveExistingAbsolutePath(filePath, context);
        if (!absolutePath) {
            throw new NotFoundException('File not found');
        }

        const ext = path.extname(fileName).toLowerCase();
        return this.streamFile(res, fileName, absolutePath, ext);
    }

    /**
     * Serve/Download a Bank Guarantee file (stored as
     * bi-dashboard/bank-guarantee/<context>/<fileName>).
     * GET /files/serve/bi-dashboard/bank-guarantee/:context/:fileName
     */
    @Public()
    @Get('serve/bi-dashboard/bank-guarantee/:context/:fileName')
    async serveBg(
        @Param('context') context: string,
        @Param('fileName') fileName: string,
        @Res({ passthrough: true }) res: Response,
    ): Promise<StreamableFile> {
        const parsedContext = ContextSchema.parse(context);
        const filePath = `bi-dashboard/bank-guarantee/${parsedContext}/${fileName}`;

        const exists = await this.service.exists(filePath);
        if (!exists) {
            throw new NotFoundException('File not found');
        }

        const absolutePath = this.service.getAbsolutePath(filePath);
        const ext = path.extname(fileName).toLowerCase();
        return this.streamFile(res, fileName, absolutePath, ext);
    }

    /**
     * Serve/Download an auto-generated FDR letter (stored as
     * bi-dashboard/fdr/<context>/<fileName>).
     * GET /files/serve/bi-dashboard/fdr/:context/:fileName
     */
    @Public()
    @Get('serve/bi-dashboard/fdr/:context/:fileName')
    async serveFdr(
        @Param('context') context: string,
        @Param('fileName') fileName: string,
        @Res({ passthrough: true }) res: Response,
    ): Promise<StreamableFile> {
        const parsedContext = ContextSchema.parse(context);
        const filePath = `bi-dashboard/fdr/${parsedContext}/${fileName}`;

        const exists = await this.service.exists(filePath);
        if (!exists) {
            throw new NotFoundException('File not found');
        }

        const absolutePath = this.service.getAbsolutePath(filePath);
        const ext = path.extname(fileName).toLowerCase();
        return this.streamFile(res, fileName, absolutePath, ext);
    }

    /**
     * Delete file
     * DELETE /files/:context/:fileName
     */
    @Delete(':context/:fileName')
    @HttpCode(HttpStatus.OK)
    async delete(
        @Param('context') context: string,
        @Param('fileName') fileName: string,
    ) {
        const parsedContext = ContextSchema.parse(context);
        const filePath = path.join(parsedContext, fileName);
        await this.service.delete(filePath);
        return { success: true, message: 'File deleted' };
    }

    /**
     * Delete a Bank Guarantee file
     * DELETE /files/bi-dashboard/bank-guarantee/:context/:fileName
     */
    @Delete('bi-dashboard/bank-guarantee/:context/:fileName')
    @HttpCode(HttpStatus.OK)
    async deleteBg(
        @Param('context') context: string,
        @Param('fileName') fileName: string,
    ) {
        const parsedContext = ContextSchema.parse(context);
        await this.service.delete(`bi-dashboard/bank-guarantee/${parsedContext}/${fileName}`);
        return { success: true, message: 'File deleted' };
    }
}