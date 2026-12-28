import { Controller, Headers, HttpCode, HttpStatus, Inject, Post, Req, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { createHash } from "node:crypto";
import type { Request } from "express";
import type { SandboxConfig } from "@/config/sandbox.config";
import { Public } from "@/modules/auth/decorators/public.decorator";
import type { SandboxLogger } from "../audit/sandbox-api-log.store";
import { SANDBOX_CONFIG } from "../sandbox.constants";
import { parseSandboxWebhookBody, SandboxWebhookHandler } from "./sandbox-webhook.handler";
import { verifySandboxWebhookSignature } from "./sandbox-webhook.signature";
import { SandboxWebhookStore } from "./sandbox-webhook.store";

interface RawBodyRequest extends Request {
    rawBody?: Buffer;
}

@Public()
@Controller("webhook/sandbox")
export class SandboxWebhookController {
    constructor(
        @Inject(SANDBOX_CONFIG) private readonly config: SandboxConfig,
        private readonly store: SandboxWebhookStore,
        private readonly handler: SandboxWebhookHandler,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: SandboxLogger
    ) {}

    @Post()
    @HttpCode(HttpStatus.OK)
    async handle(@Req() req: RawBodyRequest, @Headers("x-sandbox-signature") signature?: string): Promise<{ received: boolean; duplicate?: boolean }> {
        if (!this.config.enabled || !this.config.webhook.enabled || !this.config.webhook.secret) {
            return { received: false };
        }

        const rawBody = req.rawBody?.toString("utf8") ?? null;
        const valid = verifySandboxWebhookSignature(rawBody, req.body, signature, this.config.webhook.secret);

        if (!valid) {
            this.logger.warn("Invalid Sandbox webhook signature");
            throw new UnauthorizedException("Invalid Sandbox webhook signature");
        }

        const payload = parseSandboxWebhookBody(req.body);
        const bodyHashSource = rawBody ?? JSON.stringify(req.body ?? {});
        const payloadHash = createHash("sha256").update(bodyHashSource).digest("hex");

        const { row, duplicate } = await this.store.recordReceived({
            environment: this.config.environment,
            event: payload.event,
            payloadHash,
            transactionId: payload.transactionId,
            providerJobId: payload.providerJobId,
        });

        if (duplicate && row.status !== "failed") {
            return { received: true, duplicate: true };
        }

        try {
            const handled = await this.handler.dispatch(payload);

            await this.store.mark(row.id, handled ? "processed" : "ignored");
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);

            await this.store.mark(row.id, "failed", message);

            this.logger.error("Sandbox webhook processing failed", {
                event: payload.event,
                transactionId: payload.transactionId,
                error: message,
            });

            throw new ServiceUnavailableException("Sandbox webhook processing failed");
        }

        return { received: true };
    }
}
