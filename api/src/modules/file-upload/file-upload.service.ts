import {
    Injectable,
    BadRequestException,
    OnModuleInit,
} from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { AppLogger } from '@/logger/app-logger.service';
import { getFileConfig, getStorageDir, formatBytes, isImage, type FileContext, type FileConfig, type ResolvedFileConfig, FILE_CONFIGS, LEGACY_CONTEXT_ALIASES, DEFAULT_STORAGE_DIR } from './config';
import { PDF_CONFIG, getOutputBaseDir } from '@/modules/pdf/config/pdf-config';

export interface UploadedFile {
    originalName: string;
    fileName: string;
    path: string;
    fullPath: string;
    mimeType: string;
    size: number;
    sizeFormatted: string;
}

export interface UploadResult {
    success: boolean;
    files: UploadedFile[];
    errors: Array<{ fileName: string; error: string }>;
}

/** Module storage directories (bi-dashboard, accounts, …) used to resolve nested paths. */
const BG_PATH_PREFIX = 'bi-dashboard/bank-guarantee/';
const FDR_PATH_PREFIX = 'bi-dashboard/fdr/';
const DD_PATH_PREFIX = 'bi-dashboard/demand-draft/';
/** Generated PDFs are written directly under uploads/<output base dir>/... */
const GENERATED_PDF_PATH_PREFIXES = Object.keys(PDF_CONFIG.templateTypes).map(templateType => `${getOutputBaseDir(templateType).replace(/\/+$/, '')}/`);

@Injectable()
export class FileUploadService implements OnModuleInit {
    private readonly logger;
    private readonly uploadsRoot: string;

    constructor(private readonly appLogger: AppLogger) {
        this.uploadsRoot = path.join(process.cwd(), 'uploads');
        this.logger = this.appLogger.withContext(FileUploadService.name);
    }

    async onModuleInit() {
        await this.ensureDirectoriesExist();
    }

    /**
     * Base directory for a context's files, resolved from the context's
     * configured storageDir (defaults to 'tendering').
     */
    private getBasePath(context: FileContext): string {
        return path.join(this.uploadsRoot, getStorageDir(context));
    }

    /**
     * Create all required directories on startup
     */
    private async ensureDirectoriesExist(): Promise<void> {
        const contexts = Object.keys(FILE_CONFIGS) as FileContext[];
        for (const context of contexts) {
            const dir = path.join(this.getBasePath(context), context);
            await fs.mkdir(dir, { recursive: true });
        }
        this.logger.log('Upload directories initialized');
    }

    /**
     * Path returned to callers (and stored by forms). Contexts that opt into
     * includeStorageDirInPath get `<storageDir>/<context>/<fileName>` — e.g.
     * bi-dashboard/bank-guarantee/bg-ext-letter/x.pdf — everything else keeps
     * the historical `<context>/<fileName>`.
     */
    private buildStoredPath(context: FileContext, fileName: string): string {
        const config = getFileConfig(context);
        const dir = getStorageDir(context);
        return config.includeStorageDirInPath && dir
            ? path.posix.join(dir, context, fileName)
            : path.posix.join(context, fileName);
    }

    /**
     * On-disk location: always `uploads/<storageDir>/<context>/<fileName>`,
     * regardless of whether the stored path includes the storage directory.
     */
    private buildAbsolutePath(context: FileContext, fileName: string): string {
        return path.join(this.uploadsRoot, getStorageDir(context), context, fileName);
    }

    /**
     * Resolve a stored relative path to an absolute location under uploads/.
     * Supports every layout that exists in the data:
     *   - `bi-dashboard/bank-guarantee/<context>/<fileName>` (new BG layout)
     *   - `<context>/<fileName>` (flat, e.g. bg-ext-letter/x.pdf, courier/x.jpg)
     * Non-BG contexts resolve exactly as before; legacy flat BG paths keep
     * resolving to their original on-disk location (module dir).
     */
    private resolveAbsolutePath(filePath: string): string {
        const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
        const segments = normalized.split('/');
        if (!normalized || segments.includes('..')) {
            throw new BadRequestException('Invalid file path');
        }

        let resolved: string;
        if (GENERATED_PDF_PATH_PREFIXES.some(prefix => normalized.startsWith(prefix))) {
            resolved = path.join(this.uploadsRoot, normalized);
        } else if (normalized.startsWith(BG_PATH_PREFIX) || normalized.startsWith(FDR_PATH_PREFIX) || normalized.startsWith(DD_PATH_PREFIX)) {
            resolved = path.join(this.uploadsRoot, normalized);
        } else {
            // Legacy flat `<context>/<file>`: resolve against the module-level
            // directory the file was written to at the time (a context may have
            // been moved into a nested storageDir since).
            const rawContext = segments[0];
            const context = (LEGACY_CONTEXT_ALIASES[rawContext] ?? rawContext) as FileContext;
            if (!(context in FILE_CONFIGS)) {
                throw new BadRequestException(`Unknown file context: ${rawContext}`);
            }
            const config = getFileConfig(context);
            const canonicalPath = [context, ...segments.slice(1)].join('/');
            resolved = path.join(
                this.uploadsRoot,
                config.moduleStorageDir ?? getStorageDir(context),
                canonicalPath,
            );
        }

        const root = path.resolve(this.uploadsRoot);
        const finalPath = path.resolve(resolved);
        if (finalPath !== root && !finalPath.startsWith(root + path.sep)) {
            throw new BadRequestException('Invalid file path');
        }
        return finalPath;
    }

    /**
     * Get config for frontend
     */
    getConfig(context: FileContext) {
        const config = getFileConfig(context);
        return {
            context,
            maxFiles: config.maxFiles,
            maxSizeBytes: config.maxSizeBytes,
            maxSizeFormatted: formatBytes(config.maxSizeBytes),
            allowedExtensions: config.allowedExtensions,
             allowedMimeTypes: config.allowedMimeTypes,
            storageDir: getStorageDir(context),
        };
    }

    /**
     * Get all configs
     */
    getAllConfigs() {
        return Object.keys(FILE_CONFIGS).map((ctx) =>
            this.getConfig(ctx as FileContext),
        );
    }

    /**
     * Upload files
     * @param files - Multer files
     * @param context - Which module (emds, rfqs, etc.)
     * @param userId - Authenticated user performing the upload
     * @returns Array of uploaded file paths
     */
    async upload(
        files: Express.Multer.File[],
        context: FileContext,
        userId: number,
    ): Promise<UploadResult> {
        const config = getFileConfig(context);
        const result: UploadResult = {
            success: true,
            files: [],
            errors: [],
        };

        if (!files || files.length === 0) {
            throw new BadRequestException('No files provided');
        }

        if (files.length > config.maxFiles) {
            throw new BadRequestException(
                `Maximum ${config.maxFiles} file(s) allowed for ${context}`,
            );
        }

        // Log upload start
        this.logger.log(
            `Upload started: ${files.length} file(s) for context '${context}'`,
        );

        for (const file of files) {
            try {
                // Log file being processed
                this.logger.log(
                    `Processing file: ${file.originalname} (${formatBytes(file.size)}, ${file.mimetype})`,
                );

                // Validate
                const error = this.validate(file, config);
                if (error) {
                    this.logger.warn(`Validation failed for ${file.originalname}: ${error}`);
                    result.errors.push({ fileName: file.originalname, error });
                    result.success = false;
                    continue;
                }

                // Process and save
                const uploaded = await this.processAndSave(file, context, config, userId);
                result.files.push(uploaded);

                // Log successful upload with details
                this.logger.log(
                    `File uploaded successfully: ${uploaded.originalName} → ${uploaded.fileName} (${uploaded.sizeFormatted})`,
                );
            } catch (err) {
                this.logger.error(`Failed to upload: ${file.originalname}`, err);
                result.errors.push({
                    fileName: file.originalname,
                    error: 'Upload failed',
                });
                result.success = false;
            }
        }

        // Log upload completion summary
        this.logger.log(
            `Upload completed: ${result.files.length} successful, ${result.errors.length} failed`,
        );

        return result;
    }

    /**
     * Validate file against config
     */
    private validate(file: Express.Multer.File, config: FileConfig): string | null {
        // Check size
        if (file.size > config.maxSizeBytes) {
            return `File size (${formatBytes(file.size)}) exceeds limit (${formatBytes(config.maxSizeBytes)})`;
        }

        // Check MIME type
        if (!config.allowedMimeTypes.includes(file.mimetype)) {
            return `File type '${file.mimetype}' not allowed`;
        }

        // Check extension
        const ext = path.extname(file.originalname).toLowerCase();
        if (!config.allowedExtensions.includes(ext)) {
            return `Extension '${ext}' not allowed`;
        }

        return null;
    }

    /**
     * Process (compress if image) and save file
     */
    private async processAndSave(
        file: Express.Multer.File,
        context: FileContext,
        config: ResolvedFileConfig,
        userId: number,
    ): Promise<UploadedFile> {
        // Generate unique filename. AMC contexts use a readable timestamp so the
        // uploader and time can be recovered from the stored name:
        //   amc: {userId}_{ddmmyy}_{hhmmss}_{sanitizedName}.ext  (e.g. 100_080826_031045_report.pdf)
        //   other contexts: {epochMs}_{sanitizedName}.ext
        const timestamp = Date.now();
        const ext = path.extname(file.originalname).toLowerCase();
        const baseName = path
            .basename(file.originalname, ext)
            .replace(/[^a-zA-Z0-9-_]/g, '_')
            .substring(0, 50);
        const isAmc = context.startsWith('amc-');
        const pad = (n: number) => String(n).padStart(2, '0');
        const fileName = isAmc
            ? (() => {
                  const now = new Date();
                  const datePart = `${pad(now.getDate())}${pad(now.getMonth() + 1)}${String(now.getFullYear()).slice(-2)}`;
                  const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
                  return `${userId}_${datePart}_${timePart}_${baseName}${ext}`;
              })()
            : `${timestamp}_${baseName}${ext}`;

        const relativePath = this.buildStoredPath(context, fileName);
        const absolutePath = this.buildAbsolutePath(context, fileName);

        let buffer = file.buffer;
        let finalSize = file.size;
        const originalSize = file.size;

        // Compress PDFs if enabled
        if (config.compressPdf && file.mimetype === 'application/pdf') {
            try {
                this.logger.log(`Compressing PDF: ${file.originalname} (${formatBytes(originalSize)})`);
                buffer = await this.compressPdf(file.buffer, config.pdfQuality);
                finalSize = buffer.length;
                const compressionRatio = ((originalSize - finalSize) / originalSize * 100).toFixed(1);
                this.logger.log(
                    `PDF compressed: ${file.originalname} - ${formatBytes(originalSize)} → ${formatBytes(finalSize)} (${compressionRatio}% reduction)`,
                );
            } catch (err) {
                this.logger.warn(`PDF compression failed for ${file.originalname}, using original: ${err}`);
                buffer = file.buffer;
                finalSize = file.size;
            }
        }

        // Compress images if enabled
        if (config.compressImages && isImage(file.mimetype)) {
            try {
                this.logger.log(`Compressing image: ${file.originalname} (${formatBytes(originalSize)})`);
                buffer = await this.compressImage(file.buffer, file.mimetype, config.imageQuality);
                finalSize = buffer.length;
                const compressionRatio = ((originalSize - finalSize) / originalSize * 100).toFixed(1);
                this.logger.log(
                    `Image compressed: ${file.originalname} - ${formatBytes(originalSize)} → ${formatBytes(finalSize)} (${compressionRatio}% reduction)`,
                );
            } catch (err) {
                this.logger.warn(`Image compression failed for ${file.originalname}, using original: ${err}`);
                buffer = file.buffer;
                finalSize = file.size;
            }
        }

        // Write to disk
        await fs.writeFile(absolutePath, buffer);

        return {
            originalName: file.originalname,
            fileName,
            path: relativePath,
            fullPath: absolutePath,
            mimeType: file.mimetype,
            size: finalSize,
            sizeFormatted: formatBytes(finalSize),
        };
    }

    /**
     * Compress image using sharp
     */
    private async compressImage(
        buffer: Buffer,
        mimeType: string,
        quality: number,
    ): Promise<Buffer> {
        let sharpInstance = sharp(buffer);

        // Auto-rotate based on EXIF
        sharpInstance = sharpInstance.rotate();

        // Resize if too large (max 2000px width/height)
        sharpInstance = sharpInstance.resize(2000, 2000, {
            fit: 'inside',
            withoutEnlargement: true,
        });

        // Compress based on type
        if (mimeType === 'image/jpeg') {
            return sharpInstance.jpeg({ quality, mozjpeg: true }).toBuffer();
        } else if (mimeType === 'image/png') {
            return sharpInstance.png({ quality, compressionLevel: 9 }).toBuffer();
        } else if (mimeType === 'image/webp') {
            return sharpInstance.webp({ quality }).toBuffer();
        }

        // Return original for unsupported types
        return buffer;
    }

    /**
     * Compress PDF using pdf-lib
     * Optimizes PDF by removing unused objects and compressing streams
     */
    private async compressPdf(buffer: Buffer, quality: number): Promise<Buffer> {
        try {
            // Load the PDF document
            const pdfDoc = await PDFDocument.load(buffer);

            // Save the PDF with compression enabled
            // pdf-lib automatically compresses streams and removes unused objects
            const compressedPdfBytes = await pdfDoc.save({
                useObjectStreams: true, // Enable object streams for better compression
                addDefaultPage: false, // Don't add default page if not needed
            });

            return Buffer.from(compressedPdfBytes);
        } catch (error) {
            this.logger.error(`PDF compression error: ${error}`);
            throw error;
        }
    }

    /**
     * Delete a file by path
     */
    async delete(filePath: string): Promise<void> {
        const absolutePath = this.resolveAbsolutePath(filePath);
        try {
            await fs.unlink(absolutePath);
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
                throw err;
            }
            // File doesn't exist, ignore
        }
    }

    /**
     * Check if file exists
     */
    async exists(filePath: string): Promise<boolean> {
        const absolutePath = this.resolveAbsolutePath(filePath);
        try {
            await fs.access(absolutePath);
            return true;
        } catch {
            return false;
        }
    }

    async resolveExistingAbsolutePath(filePath: string, legacyContext?: string): Promise<string | null> {
        const normalized = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
        const segments = normalized.split('/');
        if (!normalized || segments.includes('..')) {
            throw new BadRequestException('Invalid file path');
        }

        const fileName = segments[segments.length - 1];
        const candidates: string[] = [];
        const canonicalCandidate = this.tryResolveAbsolutePath(filePath);
        if (canonicalCandidate) candidates.push(canonicalCandidate);

        const legacyFolders = new Set<string>();
        if (legacyContext) legacyFolders.add(legacyContext);
        if (segments.length > 1) legacyFolders.add(segments[0]);

        const storageDirs = new Set<string>(['', DEFAULT_STORAGE_DIR]);
        for (const config of Object.values(FILE_CONFIGS)) {
            if (config.storageDir) storageDirs.add(config.storageDir);
        }

        for (const folder of legacyFolders) {
            if (!folder || folder === '.' || folder === '..' || folder.includes('/')) continue;
            for (const dir of storageDirs) {
                candidates.push(path.join(this.uploadsRoot, dir, folder, fileName));
            }
        }

        const root = path.resolve(this.uploadsRoot);
        for (const candidate of candidates) {
            const resolved = path.resolve(candidate);
            if (resolved !== root && !resolved.startsWith(root + path.sep)) continue;
            const accessible = await fs.access(resolved).then(() => true).catch(() => false);
            if (accessible) return resolved;
        }
        return null;
    }

    private tryResolveAbsolutePath(filePath: string): string | null {
        try {
            return this.resolveAbsolutePath(filePath);
        } catch (error) {
            if (error instanceof BadRequestException) return null;
            throw error;
        }
    }

    /**
     * Save a server-generated file (not a multer upload) into a context's directory,
     * using the same `{epochMs}_{sanitizedName}.ext` naming and stored relative
     * path as processAndSave, so it is served by GET /files/serve/*path.
     * No compression or type validation -- the caller produced the buffer itself.
     */
    async saveBuffer(buffer: Buffer, context: FileContext, originalName: string, mimeType: string): Promise<UploadedFile> {
        const ext = path.extname(originalName).toLowerCase();
        const baseName = path
            .basename(originalName, ext)
            .replace(/[^a-zA-Z0-9-_]/g, '_')
            .substring(0, 50);
        const fileName = `${Date.now()}_${baseName}${ext}`;

        const relativePath = this.buildStoredPath(context, fileName);
        const absolutePath = this.buildAbsolutePath(context, fileName);

        await fs.mkdir(path.dirname(absolutePath), { recursive: true });
        await fs.writeFile(absolutePath, buffer);

        return {
            originalName,
            fileName,
            path: relativePath,
            fullPath: absolutePath,
            mimeType,
            size: buffer.length,
            sizeFormatted: formatBytes(buffer.length),
        };
    }

    /**
     * Get absolute path for serving
     */
    getAbsolutePath(filePath: string): string {
        return this.resolveAbsolutePath(filePath);
    }
}