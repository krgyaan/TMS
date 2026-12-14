import { Controller, Post, Req, Headers, HttpCode, HttpStatus, Logger } from '@nestjs/common';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { ConfigService } from '@nestjs/config';

import { Public } from '@/modules/auth/decorators/public.decorator';

interface OpenwaWebhookPayload {
  event: string;
  sessionId: string;
  /**
   * Event payloads are not uniform: `message.sent` carries `id`, `message.ack`
   * carries both `id` and `messageId`, and neither includes every field a
   * received message has. Everything but the fields an event actually uses is
   * therefore optional.
   */
  data: {
    id?: string;
    messageId?: string;
    chatId?: string;
    from?: string;
    sender?: string;
    body?: string;
    type?: string;
    timestamp?: number;
    fromMe?: boolean;
    hasMedia?: boolean;
    mentions?: string[];
    status?: string;
    ack?: number;
    [key: string]: unknown;
  };
}

@Public()
@Controller('webhook/openwa')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(private readonly config: ConfigService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async handleWebhook(
    @Req() req: Request,
    @Headers('x-openwa-signature') signature: string,
  ): Promise<{ received: boolean }> {
    // 1. Verify HMAC signature
    if (!signature) {
      this.logger.warn('Missing x-openwa-signature header');
      return { received: false };
    }

    const secret = this.config.getOrThrow<string>('OPENWA_WEBHOOK_SECRET');
    const rawBody = (req as any).rawBody;
    const bodyString = rawBody ? rawBody.toString() : JSON.stringify(req.body);
    const expectedSignature = createHmac('sha256', secret)
      .update(bodyString)
      .digest('hex');

    const providedBuffer = Buffer.from(signature.replace('sha256=', ''), 'hex');
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');

    if (
      providedBuffer.length !== expectedBuffer.length ||
      !timingSafeEqual(providedBuffer, expectedBuffer)
    ) {
      this.logger.warn('Invalid webhook signature');
      return { received: false };
    }

    // 2. Process event
    const payload = req.body as OpenwaWebhookPayload;
    this.logger.debug(`Received webhook: ${payload.event}`, {
      sessionId: payload.sessionId,
    });

    await this.routeEvent(payload);

    return { received: true };
  }

  private async routeEvent(payload: OpenwaWebhookPayload): Promise<void> {
    switch (payload.event) {
      case 'message.received':
        await this.handleIncomingMessage(payload.data);
        break;
      case 'message.sent':
        this.logger.log(`Message sent confirmed: ${payload.data.id ?? payload.data.messageId ?? 'unknown'}`);
        break;
      case 'message.ack':
        this.logger.debug(`Message ack: ${payload.data.messageId ?? payload.data.id} - ${payload.data.ack}`);
        break;
      case 'session.status':
        this.logger.log(`Session status: ${payload.data.status}`);
        break;
      default:
        this.logger.debug(`Unhandled webhook event: ${payload.event}`);
    }
  }

  private async handleIncomingMessage(data: OpenwaWebhookPayload['data']): Promise<void> {
    // TODO: Implement your inbound message handling logic here
    // Examples:
    // - Parse commands (e.g., "!status TENDER-123")
    // - Auto-reply for specific keywords
    // - Forward to internal ticketing system
    // - Store in database for audit

    // Message bodies carry bank/UTR and personal data; log only that one arrived.
    this.logger.log(`Incoming message from ${data.sender ?? 'unknown'} in ${data.chatId ?? 'unknown'} (${data.body?.length ?? 0} chars)`);

    // Example: echo back for testing
    // if (data.body?.startsWith('!echo ')) {
    //   await this.openwa.sendText(data.chatId, `Echo: ${data.body.slice(6)}`);
    // }
  }
}