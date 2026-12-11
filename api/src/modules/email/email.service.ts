import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Handlebars from 'handlebars';
import * as fs from 'fs';
import * as path from 'path';
import { eq, and, lt, or, isNull, notInArray, notLike, sql } from 'drizzle-orm';
import { DRIZZLE } from '@db/database.module';
import { emailLogs, tenderInfos } from '@/db/schemas';
import { GmailClient } from './gmail.client';
import { RecipientResolver } from './recipient.resolver';
import {
    SendEmailOptions,
    SendTenderEmailOptions,
    SendPaymentEmailOptions,
    ResolvedEmail,
} from './dto/send-email.dto';
import type { DbInstance } from '@/db';
import { normalize } from 'path';
import { basename } from 'path';
import { FileUploadService } from '@/modules/file-upload/file-upload.service';

/**
 * Vendor PO/VWO dispatch is resent from the document page, which re-resolves the
 * PDF attachment. The generic retry cron replays only the stored HTML body (no
 * attachments) and ignores the per-recipient send-once check, so it must never
 * touch these events.
 */
const VENDOR_DISPATCH_EVENT_TYPES = ['po.copy_sent', 'po.payment_sent', 'vwo.copy_sent', 'vwo.payment_sent'];

@Injectable()
export class EmailService {
    private readonly logger = new Logger(EmailService.name);
    private readonly templatesDir: string;
    private readonly maxRetries: number;
    private readonly isProd: boolean;

    private readonly isSandbox: boolean;

    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly gmail: GmailClient,
        private readonly recipientResolver: RecipientResolver,
        private readonly config: ConfigService,
        private readonly fileUploadService: FileUploadService,
    ) {
        this.isSandbox = process.env.MAIL_MODE === 'sandbox' || this.config.get('MAIL_MODE') === 'sandbox';
        this.isProd = this.config.get('NODE_ENV') === 'production';
        const rootDir = this.isProd ? 'dist' : 'src';
        this.templatesDir = path.join(process.cwd(), rootDir, 'modules', 'email', 'templates');
        this.maxRetries = this.config.get('EMAIL_MAX_RETRIES', 2);
        this.registerHandlebarsHelpers();
    }

    /**
     * Register Handlebars helpers
     */
    private registerHandlebarsHelpers() {
        Handlebars.registerHelper('formatDate', (date: Date | string) => {
            if (!date) return '';
            return new Date(date).toLocaleDateString('en-IN', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
            });
        });

        Handlebars.registerHelper('formatCurrency', (amount: number) => {
            if (amount == null) return '';
            return new Intl.NumberFormat('en-IN', {
                style: 'currency',
                currency: 'INR',
            }).format(amount);
        });

        Handlebars.registerHelper('eq', (a, b) => a === b);
        Handlebars.registerHelper('ne', (a, b) => a !== b);
        Handlebars.registerHelper('or', (a, b) => a || b);
        Handlebars.registerHelper('and', (a, b) => a && b);
    }

    /**
     * Render template with data
     */
    private renderTemplate(templateName: string, data: Record<string, any>): string {
        const templatePath = path.join(this.templatesDir, templateName.endsWith('.hbs') ? templateName : `${templateName}.hbs`);

        if (!fs.existsSync(templatePath)) {
            throw new Error(`Template not found: ${templatePath}`);
        }

        const templateContent = fs.readFileSync(templatePath, 'utf-8');
        const template = Handlebars.compile(templateContent);
        return template(data);
    }

    /**
     * Resolve attachment file paths
     */
    private resolveAttachments(input: { files: string[]; baseDir?: string }): Array<{ filename: string; path: string }> {
        const attachments: Array<{ filename: string; path: string }> = [];
        const shouldLogDetails = process.env.EMAIL_LOG_ATTACHMENTS === '1';

        const requestedFiles = input.files || [];
        this.logger.debug(`resolveAttachments: requested files = ${JSON.stringify(requestedFiles)}`);

        for (const file of requestedFiles) {
            // Normalize and strip any attempted ../ segments
            const safeRelative = normalize(file).replace(/^(\.\.(\/|\\|$))+/, '');
            let finalRelative = safeRelative;
            if (input.baseDir) {
                // Ensure baseDir and safeRelative use consistent separators for comparison
                const baseDirNorm = input.baseDir.replace(/\\/g, '/');
                const safeRelativeNorm = safeRelative.replace(/\\/g, '/');
                
                if (!safeRelativeNorm.startsWith(`${baseDirNorm}/`)) {
                    finalRelative = `${input.baseDir}/${safeRelative}`;
                }
            }

            // Delegate to FileUploadService for absolute path resolution
            const absolutePath = this.fileUploadService.getAbsolutePath(finalRelative);

            if (!fs.existsSync(absolutePath)) {
                this.logger.warn(`Attachment not found on disk for RFQ/tender email: ${finalRelative}`);
                continue;
            }

            if (shouldLogDetails) {
                try {
                    const stats = fs.statSync(absolutePath);
                    this.logger.debug(
                        `resolveAttachments: file="${finalRelative}" absolutePath="${absolutePath}" size=${stats.size} bytes`,
                    );
                } catch {
                    this.logger.debug(
                        `resolveAttachments: file="${finalRelative}" absolutePath="${absolutePath}" (size unknown - stat failed)`,
                    );
                }
            }

            attachments.push({
                filename: basename(absolutePath),
                path: absolutePath,
            });
        }

        this.logger.debug(
            `resolveAttachments: resolved ${attachments.length} attachments out of ${requestedFiles.length} requested`,
        );

        return attachments;
    }

    /**
     * Generate label path for tender
     */
    private generateTenderLabelPath(teamName: string, tenderName: string): string {
        const sanitize = (str: string) => str.replace(/[\/\\:*?"<>|]/g, '-').trim();
        return `Tendering/${sanitize(teamName)}/${sanitize(tenderName)}`;
    }

    /**
     * Main send method - queues email and sends async
     */
    async send(options: SendEmailOptions): Promise<{ success: boolean; emailLogId?: number; error?: string }> {
        try {
            // 1. Check sender OAuth
            if (!this.isSandbox) {
                const hasOAuth = await this.gmail.hasValidOAuth(options.fromUserId);
                if (!hasOAuth) {
                    this.logger.warn(`Email send aborted: sender ${options.fromUserId} has no valid OAuth for event ${options.eventType}`);
                    return { success: false, error: 'Sender needs to authenticate with Google.' };
                }
            } else {
                this.logger.warn(`[SANDBOX] Skipping OAuth check for event ${options.eventType}`);
            }

            // 2. Get sender info
            const sender = await this.recipientResolver.getUserById(options.fromUserId);
            if (!sender) {
                this.logger.warn(`Email send aborted: sender ${options.fromUserId} not found for event ${options.eventType}`);
                return { success: false, error: 'Sender not found.' };
            }

            // 3. Resolve recipients
            const [toEmails, ccEmailsResolved] = await Promise.all([
                this.recipientResolver.resolveAll(options.to),
                options.cc ? this.recipientResolver.resolveAll(options.cc) : [],
            ]);

            if (toEmails.length === 0) {
                this.logger.warn(`Email send aborted: no valid recipients resolved for event ${options.eventType}`);
                return { success: false, error: 'No valid recipients.' };
            }

            // 4. Handle CC/BCC in non-production: log but don't send
            let ccEmails = ccEmailsResolved;
            if (!this.isProd && ccEmailsResolved.length > 0) {
                this.logger.log(`[NON-PROD] CC recipients (logged, not sent): ${ccEmailsResolved.join(', ')}`);
                ccEmails = []; // Don't send CC in non-production
            }

            // 5. Render template
            const templatePayload = {
                data: {
                    ...options.data,
                    senderName: sender.name,
                },
            };

            const htmlBody = this.renderTemplate(options.template, templatePayload);

            // 5.5. Process attachments if provided
            let resolvedAttachments: Array<{ filename: string; path: string }> | undefined;
            if (options.attachments && options.attachments.files.length > 0) {
                const totalRequested = options.attachments.files.length;
                resolvedAttachments = this.resolveAttachments(options.attachments);

                const resolvedCount = resolvedAttachments.length;
                this.logger.log(
                    `EmailService.send: resolved ${resolvedCount} attachment(s) out of ${totalRequested} requested for event ${options.eventType} (ref=${options.referenceType}:${options.referenceId})`,
                );

                if (resolvedCount === 0 && totalRequested > 0) {
                    this.logger.warn(
                        `EmailService.send: all requested attachments failed resolution. Requested files: ${JSON.stringify(
                            options.attachments.files,
                        )}`,
                    );
                }
            }

            // 6. Get thread info
            const threadInfo = await this.gmail.getThreadInfo(
                options.referenceType,
                options.referenceId,
            );

            // 7. Generate message ID
            const messageId = this.gmail.generateMessageId();

            // 8. Create email log (status: pending)
            // Save original CC emails to log even if not sending in non-prod
            const [log] = await this.db
                .insert(emailLogs)
                .values({
                    referenceType: options.referenceType,
                    referenceId: options.referenceId,
                    eventType: options.eventType,
                    fromUserId: options.fromUserId,
                    fromEmail: sender.email,
                    toEmails,
                    ccEmails: ccEmailsResolved,
                    subject: options.subject,
                    templateName: options.template,
                    templateData: options.data,
                    bodyHtml: htmlBody,
                    labelPath: options.labelPath || undefined,
                    status: 'pending',
                })
                .returning({ id: emailLogs.id });

            const emailLogId = log.id;

            if (this.isSandbox) {
                await this.db
                    .update(emailLogs)
                    .set({
                        // Terminal test-only status so the retry cron never
                        // replays suppressed sandbox mails after go-live.
                        status: 'test',
                        errorMessage: 'SANDBOX: suppressed (MAIL_MODE=sandbox)',
                        attempts: 0,
                        lastAttemptAt: new Date(),
                    })
                    .where(eq(emailLogs.id, emailLogId));
                this.logger.warn(`[SANDBOX] Email suppressed: ${options.subject} → ${toEmails.join(', ')}`);
                return { success: true, emailLogId };
            }

            // 9. Send email (async - fire and forget)
            // Use filtered CC emails (empty in non-prod)
            this.sendEmailAsync({
                emailLogId,
                fromUserId: options.fromUserId,
                resolved: {
                    fromEmail: sender.email,
                    fromUserId: options.fromUserId,
                    toEmails,
                    ccEmails, // Will be empty in non-prod
                    subject: options.subject,
                    htmlBody,
                    labelPath: options.labelPath || '',
                    threadId: threadInfo.threadId || undefined,
                    inReplyTo: threadInfo.inReplyTo || undefined,
                    messageId,
                    attachments: resolvedAttachments,
                },
                referenceType: options.referenceType || '',
                referenceId: options.referenceId || 0,
                isNewThread: threadInfo.isNew,
            });

            return { success: true, emailLogId };
        } catch (error) {
            this.logger.error('Email send failed:', error);
            return { success: false, error: error instanceof Error ? error.message : String(error) };
        }
    }

    /**
     * Async email sending (non-blocking)
     */
    private async sendEmailAsync(params: {
        emailLogId: number;
        fromUserId: number;
        resolved: ResolvedEmail;
        referenceType: string;
        referenceId: number;
        isNewThread: boolean;
        skipClaim?: boolean;
    }): Promise<void> {
        if (this.isSandbox) {
            try {
                await this.db
                    .update(emailLogs)
                    .set({
                        // Terminal test-only status so the retry cron never
                        // replays suppressed sandbox mails after go-live.
                        status: 'test',
                        errorMessage: 'SANDBOX: suppressed (async)',
                        attempts: 0,
                        lastAttemptAt: new Date(),
                    })
                    .where(eq(emailLogs.id, params.emailLogId));
            } catch (error) {
                this.logger.error(`Failed to mark sandbox email log: ${error instanceof Error ? error.message : String(error)}`);
            }
            return;
        }

        const { emailLogId, fromUserId, resolved, referenceType, referenceId, isNewThread, skipClaim } = params as { emailLogId: number; fromUserId: number; resolved: ResolvedEmail; referenceType: string; referenceId: number; isNewThread: boolean; skipClaim?: boolean };

        try {
            // Update status to sending unless the caller has already atomically claimed the row
            if (!skipClaim) {
                await this.db
                    .update(emailLogs)
                    .set({ status: 'sending', attempts: sql`${emailLogs.attempts} + 1`, lastAttemptAt: new Date() })
                    .where(eq(emailLogs.id, emailLogId));
            }

            // Send via Gmail
            const result = await this.gmail.send(fromUserId, resolved);
            console.log("result", result);

            if (result.success) {
                // Update log as sent
                await this.db
                    .update(emailLogs)
                    .set({
                        status: 'sent',
                        gmailMessageId: result.messageId,
                        gmailThreadId: result.threadId,
                        sentAt: new Date(),
                    })
                    .where(eq(emailLogs.id, emailLogId));

                // Save thread info - this will also keep DB in sync if we had to fall back
                // to a new Gmail thread after an invalid/stale threadId.
                if (isNewThread && result.threadId) {
                    await this.gmail.saveThreadInfo(
                        referenceType,
                        referenceId,
                        result.threadId,
                        resolved.messageId,
                    );
                }

                // Apply labels to internal recipients
                await this.labelInternalRecipients(resolved, fromUserId);

                this.logger.log(`Email sent: ${emailLogId}`);
            } else {
                throw new Error(result.error);
            }
        } catch (error: any) {
            const errorMessage = error?.message || String(error);
            const hadThreadId = !!resolved.threadId;

            this.logger.error(
                `Email ${emailLogId} failed for ref=${referenceType}:${referenceId} (hadThreadId=${hadThreadId}): ${errorMessage}`,
            );

            // Update log as failed
            await this.db
                .update(emailLogs)
                .set({ status: 'failed', errorMessage })
                .where(eq(emailLogs.id, emailLogId));
        }
    }

    /**
     * Apply labels to internal recipients' mailboxes
     */
    private async labelInternalRecipients(
        resolved: ResolvedEmail,
        senderUserId: number,
    ): Promise<void> {
        if (!resolved.labelPath) return;

        const allRecipients = [...resolved.toEmails, ...resolved.ccEmails];
        const internalUserIds = await this.gmail.findInternalUserIds(allRecipients);

        // Remove sender from list (already labeled)
        const otherUsers = internalUserIds.filter((id) => id !== senderUserId);

        for (const userId of otherUsers) {
            this.gmail
                .applyLabelToRecipient(userId, resolved.messageId, resolved.labelPath)
                .catch((err) => this.logger.debug(`Label failed for user ${userId}:`, err.message));
        }
    }

    /**
     * Convenience method for tender emails -> Luifi waala email haiiiiii-> Gyan DONNN
     */
    async sendTenderEmail(options: SendTenderEmailOptions): Promise<{ success: boolean; emailLogId?: number; error?: string }> {
        // Get tender info for team
        const tender = await this.db
            .select({ teamId: tenderInfos.team, tenderName: tenderInfos.tenderName })
            .from(tenderInfos)
            .where(eq(tenderInfos.id, options.tenderId))
            .limit(1);

        if (!tender.length) {
            return { success: false, error: 'Tender not found.' };
        }

        const teamId = tender[0].teamId;
        const teamName = this.recipientResolver.getTeamName(teamId);
        const tenderName = tender[0].tenderName;

        // Generate label path
        const labelPath = this.generateTenderLabelPath(teamName, tenderName);
        console.log("labelPath", labelPath);

        return this.send({
            referenceType: 'tender',
            referenceId: options.tenderId,
            eventType: options.eventType,
            fromUserId: options.fromUserId,
            to: options.to,
            cc: options.cc,
            subject: options.subject,
            template: options.template,
            data: {
                ...options.data,
                teamName,
                tenderName,
            },
            labelPath,
            attachments: options.attachments,
        });
    }

    /**
     * Convenience method for payment request emails
     * Handles both tender-linked and non-tender payment requests.
     * - If tenderId > 0: fetches tender info, generates label, uses tender as reference
     * - If no tenderId: skips tender lookup, no labeling, uses payment_request as reference
     */
    async sendPaymentEmail(options: SendPaymentEmailOptions): Promise<{ success: boolean; emailLogId?: number; error?: string }> {
        let labelPath = '';
        let referenceType = 'payment_request';
        let referenceId = options.requestId;
        let extraData: Record<string, any> = {};

        // If tender exists, fetch info and generate label
        if (options.tenderId && options.tenderId > 0) {
            const tender = await this.db
                .select({ teamId: tenderInfos.team, tenderName: tenderInfos.tenderName })
                .from(tenderInfos)
                .where(eq(tenderInfos.id, options.tenderId))
                .limit(1);

            if (tender.length) {
                const teamId = tender[0].teamId;
                const teamName = this.recipientResolver.getTeamName(teamId);
                const tenderName = tender[0].tenderName;

                labelPath = this.generateTenderLabelPath(teamName, tenderName);
                referenceType = 'tender';
                referenceId = options.tenderId;
                extraData = { teamName, tenderName };
            } else {
                // Tender ID was provided but tender not found in DB — proceed without labeling
                this.logger.warn(`sendPaymentEmail: Tender ${options.tenderId} not found, proceeding without label`);
            }
        }

        return this.send({
            referenceType,
            referenceId,
            eventType: options.eventType,
            fromUserId: options.fromUserId,
            to: options.to,
            cc: options.cc,
            subject: options.subject,
            template: options.template,
            data: {
                ...options.data,
                ...extraData,
            },
            labelPath: labelPath || undefined,
            attachments: options.attachments,
        });
    }

    /**
     * Retry failed emails (called by CRON)
     */
    async retryFailedEmails(): Promise<{ retried: number; failed: number }> {
        // Get failed emails with attempts < maxRetries
        // Handle NULL attempts by treating them as 0 using COALESCE
        const failedEmails = await this.db
            .select()
            .from(emailLogs)
            .where(
                and(
                    eq(emailLogs.status, 'failed'),
                    lt(sql`COALESCE(${emailLogs.attempts}, 0)`, this.maxRetries),
                    // Never replay mails that were suppressed in sandbox
                    // (legacy rows kept 'failed'; new ones use 'test').
                    or(
                        isNull(emailLogs.errorMessage),
                        notLike(emailLogs.errorMessage, 'SANDBOX:%'),
                    ),
                    // Vendor dispatch retries go through the document page, not this cron.
                    or(
                        isNull(emailLogs.eventType),
                        notInArray(emailLogs.eventType, VENDOR_DISPATCH_EVENT_TYPES),
                    ),
                )
            );

        let retried = 0;
        let failed = 0;

        for (const log of failedEmails) {
            try {
                // Atomically claim the failed row so only one retry worker sends it.
                const claimed = await this.db
                    .update(emailLogs)
                    .set({
                        status: 'sending',
                        attempts: sql`${emailLogs.attempts} + 1`,
                        lastAttemptAt: new Date(),
                    })
                    .where(
                        and(
                            eq(emailLogs.id, log.id || 0),
                            eq(emailLogs.status, 'failed'),
                            lt(sql`COALESCE(${emailLogs.attempts}, 0)`, this.maxRetries),
                        ),
                    )
                    .returning({ id: emailLogs.id });

                if (claimed.length === 0) {
                    this.logger.debug(`Email ${log.id} was already claimed by another retry worker, skipping`);
                    continue;
                }

                // Get thread info
                const threadInfo = await this.gmail.getThreadInfo(log.referenceType || '', log.referenceId || 0);
                const messageId = this.gmail.generateMessageId() || '';

                // Retry send
                await this.sendEmailAsync({
                    emailLogId: log.id || 0,
                    fromUserId: log.fromUserId || 0,
                    resolved: {
                        fromEmail: log.fromEmail || '',
                        fromUserId: log.fromUserId || 0,
                        toEmails: log.toEmails as string[],
                        ccEmails: (log.ccEmails as string[]) || [],
                        subject: log.subject || '',
                        htmlBody: log.bodyHtml || '',
                        labelPath: log.labelPath || '',
                        threadId: threadInfo.threadId || undefined,
                        inReplyTo: threadInfo.inReplyTo || undefined,
                        messageId,
                    },
                    referenceType: log.referenceType || '',
                    referenceId: log.referenceId || 0,
                    isNewThread: threadInfo.isNew,
                    skipClaim: true,
                });

                retried++;
            } catch (error) {
                failed++;
                this.logger.error(`Retry failed for email ${log.id}:`, error);
            }
        }

        if (retried > 0 || failed > 0) {
            this.logger.log(`Retry complete: ${retried} retried, ${failed} failed`);
        }

        return { retried, failed };
    }
}
