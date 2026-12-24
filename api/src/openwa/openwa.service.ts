import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { eq } from 'drizzle-orm';
import {
  OpenWAApiError,
  OpenWAClient,
  OpenWARateLimitError,
  OpenWAServiceUnavailableError
} from '@rmyndharis/openwa';
import { openwaConfig } from '../config/openwa.config';
import { DRIZZLE } from '../db/database.module';
import type { DbInstance } from '../db';
import { whatsappLogs, type NewWhatsappLog } from '../db/schemas/integrations/whatsapp-logs.schema';

export interface WhatsappSendContext {
  eventType?: string;
  referenceType?: string;
  referenceId?: number | null;
  sentBy?: number | null;
  recipientPhone?: string | null;
  metadata?: Record<string, unknown>;
}

interface DeliveryEntry {
  chatId: string;
  messageType: 'text' | 'document' | 'image';
  body: string;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentBytes?: number;
  ctx?: WhatsappSendContext;
}

export interface DeliveryResult {
  messageId: string;
  /** True when dry-run mode suppressed the provider call. */
  simulated?: boolean;
}

@Injectable()
export class OpenwaService implements OnModuleInit {
  private readonly logger = new Logger(OpenwaService.name);
  private readonly client: OpenWAClient;
  private readonly sessionId: string;
  private readonly maxRetries = 3;
  private readonly baseRetryDelay = 1000;

  constructor(
    @Inject(openwaConfig.KEY)
    private readonly config: ConfigType<typeof openwaConfig>,
    @Inject(DRIZZLE) private readonly db: DbInstance,
  ) {
    this.sessionId = this.config.OPENWA_SESSION_ID;
    this.client = new OpenWAClient({
      baseUrl: this.config.OPENWA_BASE_URL,
      apiKey: this.config.OPENWA_API_KEY,
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.client.sessions.start(this.sessionId);
      this.logger.log(`OpenWA session "${this.sessionId}" started`);
    } catch (error) {
      if (
        error instanceof OpenWAApiError &&
        error.status === 400 &&
        (error.body as Record<string, unknown>)?.code === 'SESSION_ALREADY_STARTED'
      ) {
        this.logger.log(`Session "${this.sessionId}" already running`);
      } else {
        this.logger.warn(
          `OpenWA session "${this.sessionId}" failed to start (will retry on send): ${error instanceof Error ? error.message : String(error)}`,
        );
        // Don't throw - allow app to start, send operations will retry
      }
    }
  }

  // ---- Public API ----

  /** Send a text message (individual or group). Every attempt is written to whatsapp_logs. */
  async sendText(
    chatId: string,
    text: string,
    mentions?: string[],
    ctx?: WhatsappSendContext,
  ): Promise<DeliveryResult> {
    return this.deliver({ chatId, messageType: 'text', body: text, ctx }, () =>
      this.client.messages.sendText(this.sessionId, { chatId, text, mentions }),
    );
  }

  /** Send a document (PDF, etc.) via URL or base64 */
  async sendDocument(
    chatId: string,
    options: {
      url?: string;
      base64?: string;
      mimetype?: string;
      filename?: string;
      caption?: string;
      mentions?: string[];
    },
    ctx?: WhatsappSendContext,
  ): Promise<DeliveryResult> {
    return this.deliver(
      {
        chatId,
        messageType: 'document',
        body: options.caption ?? '',
        attachmentName: options.filename,
        attachmentMimeType: options.mimetype,
        attachmentBytes: options.base64 ? Buffer.byteLength(options.base64, 'base64') : undefined,
        ctx,
      },
      () => this.client.messages.sendDocument(this.sessionId, { chatId, ...options }),
    );
  }

  /** Send an image via URL or base64 */
  async sendImage(
    chatId: string,
    options: {
      url?: string;
      base64?: string;
      mimetype?: string;
      caption?: string;
      mentions?: string[];
    },
    ctx?: WhatsappSendContext,
  ): Promise<DeliveryResult> {
    return this.deliver(
      { chatId, messageType: 'image', body: options.caption ?? '', ctx },
      () => this.client.messages.sendImage(this.sessionId, { chatId, ...options }),
    );
  }

  /** Access raw client for advanced operations (webhooks, groups, etc.) */
  getClient(): OpenWAClient {
    return this.client;
  }

  // ---- Internal ----

  /**
   * Single delivery path for every WhatsApp message. In dry-run mode the API is
   * not called and the message is recorded as `skipped_dry_run`.
   */
  private async deliver(
    entry: DeliveryEntry,
    send: () => Promise<{ messageId: string }>,
  ): Promise<DeliveryResult> {
    const base: Omit<NewWhatsappLog, 'status' | 'attempts'> = {
      chatId: entry.chatId,
      isGroup: entry.chatId.endsWith('@g.us'),
      recipientPhone: entry.ctx?.recipientPhone ?? null,
      messageType: entry.messageType,
      body: entry.body,
      attachmentName: entry.attachmentName ?? null,
      eventType: entry.ctx?.eventType ?? null,
      referenceType: entry.ctx?.referenceType ?? null,
      referenceId: entry.ctx?.referenceId ?? null,
      sentBy: entry.ctx?.sentBy ?? null,
      metadata: entry.ctx?.metadata ?? {},
    };

    if (this.config.OPENWA_DRY_RUN) {
      this.logger.log(`[DRY_RUN] WhatsApp ${entry.messageType} to ${entry.chatId}:\n${entry.body}`);
      try {
        await this.insertLog({ ...base, status: 'skipped_dry_run', attempts: 0 });
      } catch (error) {
        this.logger.error(
          `Failed to write dry-run WhatsApp log for ${entry.chatId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      return { messageId: 'dry-run', simulated: true };
    }

    // Persist a claim before calling the provider. If the post-send update fails,
    // this `sending` row remains and vendor deduplication treats it as unresolved
    // rather than sending the same copy twice.
    let claimId: number;
    try {
      claimId = await this.insertLog({ ...base, status: 'sending', attempts: 0 });
    } catch (error) {
      this.logger.error(
        `Failed to persist WhatsApp delivery claim for ${entry.chatId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }

    let attempts = 0;
    try {
      const result = await this.withRetry(() => {
        attempts += 1;
        return send();
      });
      await this.updateLog(claimId, {
        status: 'sent',
        attempts,
        providerMessageId: result.messageId,
        sentAt: new Date(),
      });
      return { ...result, simulated: false };
    } catch (error) {
      await this.updateLog(claimId, {
        status: 'failed',
        attempts,
        error: error instanceof Error ? error.message : String(error),
      });
      this.logger.error(
        `OpenWA ${entry.messageType} delivery failed: ${JSON.stringify({
          chatId: entry.chatId,
          attachmentName: entry.attachmentName ?? null,
          attachmentMimeType: entry.attachmentMimeType ?? null,
          attachmentBytes: entry.attachmentBytes ?? null,
          errorMessage: error instanceof Error ? error.message : String(error),
          providerStatus: error instanceof OpenWAApiError ? error.status : null,
          providerBody: error instanceof OpenWAApiError ? this.describeProviderErrorBody(error.body) : null,
        })}`,
      );
      throw error;
    }
  }

  private describeProviderErrorBody(body: unknown): string | null {
    if (body == null) return null;
    try {
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      return text.length > 500 ? `${text.slice(0, 500)}…` : text;
    } catch {
      return null;
    }
  }

  private async insertLog(row: NewWhatsappLog): Promise<number> {
    const [inserted] = await this.db.insert(whatsappLogs).values(row).returning({ id: whatsappLogs.id });
    return inserted.id;
  }

  /** Post-send log updates are best effort; the inserted claim is the durable state. */
  private async updateLog(id: number, patch: Partial<NewWhatsappLog>): Promise<void> {
    try {
      await this.db.update(whatsappLogs).set(patch).where(eq(whatsappLogs.id, id));
    } catch (error) {
      this.logger.error(
        `Failed to update WhatsApp log ${id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Retry helper for transient errors (503, 429) */
  private async withRetry<T>(
    fn: () => Promise<T>,
    attempt = 0,
  ): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      const isRetryable =
        error instanceof OpenWAServiceUnavailableError || // 503
        error instanceof OpenWARateLimitError || // 429
        (error instanceof OpenWAApiError && error.status === 500); // 500

      if (!isRetryable || attempt >= this.maxRetries) {
        this.logger.error(
          `OpenWA call failed after ${attempt} retries`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }

      const delay = this.baseRetryDelay * Math.pow(2, attempt);
      this.logger.warn(
        `OpenWA transient error (attempt ${attempt + 1}/${this.maxRetries}), retrying in ${delay}ms`,
        error instanceof Error ? error.message : String(error),
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
      return this.withRetry(fn, attempt + 1);
    }
  }
}
