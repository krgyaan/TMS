import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Queue } from "bullmq";
import type { OperationNotificationJobData, OperationNotificationMethod } from "./operation-notification.jobs";
import type { OperationNotificationSender } from "./operation-notification.service";

/**
 * Producer half of operation notifications.
 *
 * Every `notifyX(...)` keeps its original signature but now only enqueues a
 * BullMQ job. Sending happens in `tms-worker` through
 * `OperationNotificationSender`, which keeps the WhatsApp round-trip (and its
 * retries) off the HTTP request trace. Enqueue failures are logged and
 * swallowed, matching the old fire-and-forget semantics: a notification must
 * never fail the business action.
 */
@Injectable()
export class OperationNotificationService {
    private readonly logger = new Logger(OperationNotificationService.name);

    constructor(
        @Inject("OPERATION_NOTIFICATION_QUEUE")
        private readonly queue: Queue
    ) {}

    private async enqueue(method: OperationNotificationMethod, args: unknown[]): Promise<void> {
        const data: OperationNotificationJobData = { method, args };
        try {
            await this.queue.add(method, data);
        } catch (err) {
            this.logger.warn(`Failed to enqueue ${method} notification: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    notifyNewPaymentRequest(...args: Parameters<OperationNotificationSender["notifyNewPaymentRequest"]>): Promise<void> {
        return this.enqueue("notifyNewPaymentRequest", args);
    }

    notifyPaymentDone(...args: Parameters<OperationNotificationSender["notifyPaymentDone"]>): Promise<void> {
        return this.enqueue("notifyPaymentDone", args);
    }

    notifyRejection(...args: Parameters<OperationNotificationSender["notifyRejection"]>): Promise<void> {
        return this.enqueue("notifyRejection", args);
    }

    notifyMakerDone(...args: Parameters<OperationNotificationSender["notifyMakerDone"]>): Promise<void> {
        return this.enqueue("notifyMakerDone", args);
    }

    notifySuretyBondCreated(...args: Parameters<OperationNotificationSender["notifySuretyBondCreated"]>): Promise<void> {
        return this.enqueue("notifySuretyBondCreated", args);
    }

    notifySuretyBondUpdated(...args: Parameters<OperationNotificationSender["notifySuretyBondUpdated"]>): Promise<void> {
        return this.enqueue("notifySuretyBondUpdated", args);
    }

    notifySuretyBondAccountsApproved(...args: Parameters<OperationNotificationSender["notifySuretyBondAccountsApproved"]>): Promise<void> {
        return this.enqueue("notifySuretyBondAccountsApproved", args);
    }

    notifySuretyBondAccountsRejected(...args: Parameters<OperationNotificationSender["notifySuretyBondAccountsRejected"]>): Promise<void> {
        return this.enqueue("notifySuretyBondAccountsRejected", args);
    }

    notifyFdrCreated(...args: Parameters<OperationNotificationSender["notifyFdrCreated"]>): Promise<void> {
        return this.enqueue("notifyFdrCreated", args);
    }

    notifyFdrUpdated(...args: Parameters<OperationNotificationSender["notifyFdrUpdated"]>): Promise<void> {
        return this.enqueue("notifyFdrUpdated", args);
    }

    notifyFdrAccountsApproved(...args: Parameters<OperationNotificationSender["notifyFdrAccountsApproved"]>): Promise<void> {
        return this.enqueue("notifyFdrAccountsApproved", args);
    }

    notifyFdrAccountsRejected(...args: Parameters<OperationNotificationSender["notifyFdrAccountsRejected"]>): Promise<void> {
        return this.enqueue("notifyFdrAccountsRejected", args);
    }

    notifyDdCreated(...args: Parameters<OperationNotificationSender["notifyDdCreated"]>): Promise<void> {
        return this.enqueue("notifyDdCreated", args);
    }

    notifyDdUpdated(...args: Parameters<OperationNotificationSender["notifyDdUpdated"]>): Promise<void> {
        return this.enqueue("notifyDdUpdated", args);
    }

    notifyDdAccountsApproved(...args: Parameters<OperationNotificationSender["notifyDdAccountsApproved"]>): Promise<void> {
        return this.enqueue("notifyDdAccountsApproved", args);
    }

    notifyDdAccountsRejected(...args: Parameters<OperationNotificationSender["notifyDdAccountsRejected"]>): Promise<void> {
        return this.enqueue("notifyDdAccountsRejected", args);
    }

    notifyChequeCreated(...args: Parameters<OperationNotificationSender["notifyChequeCreated"]>): Promise<void> {
        return this.enqueue("notifyChequeCreated", args);
    }

    notifyChequeAccepted(...args: Parameters<OperationNotificationSender["notifyChequeAccepted"]>): Promise<void> {
        return this.enqueue("notifyChequeAccepted", args);
    }

    notifyChequeRejected(...args: Parameters<OperationNotificationSender["notifyChequeRejected"]>): Promise<void> {
        return this.enqueue("notifyChequeRejected", args);
    }

    notifyBgCreated(...args: Parameters<OperationNotificationSender["notifyBgCreated"]>): Promise<void> {
        return this.enqueue("notifyBgCreated", args);
    }

    notifyBgApproved(...args: Parameters<OperationNotificationSender["notifyBgApproved"]>): Promise<void> {
        return this.enqueue("notifyBgApproved", args);
    }

    notifyBgRejected(...args: Parameters<OperationNotificationSender["notifyBgRejected"]>): Promise<void> {
        return this.enqueue("notifyBgRejected", args);
    }

    notifyBgAccountsApproved(...args: Parameters<OperationNotificationSender["notifyBgAccountsApproved"]>): Promise<void> {
        return this.enqueue("notifyBgAccountsApproved", args);
    }

    notifyBgAccountsRejected(...args: Parameters<OperationNotificationSender["notifyBgAccountsRejected"]>): Promise<void> {
        return this.enqueue("notifyBgAccountsRejected", args);
    }

    notifyBgUpdated(...args: Parameters<OperationNotificationSender["notifyBgUpdated"]>): Promise<void> {
        return this.enqueue("notifyBgUpdated", args);
    }

    notifyPoApproved(...args: Parameters<OperationNotificationSender["notifyPoApproved"]>): Promise<void> {
        return this.enqueue("notifyPoApproved", args);
    }

    notifyVwoApproved(...args: Parameters<OperationNotificationSender["notifyVwoApproved"]>): Promise<void> {
        return this.enqueue("notifyVwoApproved", args);
    }

    notifyPoCreated(...args: Parameters<OperationNotificationSender["notifyPoCreated"]>): Promise<void> {
        return this.enqueue("notifyPoCreated", args);
    }

    notifyPoTlDecision(...args: Parameters<OperationNotificationSender["notifyPoTlDecision"]>): Promise<void> {
        return this.enqueue("notifyPoTlDecision", args);
    }

    notifyPoRejected(...args: Parameters<OperationNotificationSender["notifyPoRejected"]>): Promise<void> {
        return this.enqueue("notifyPoRejected", args);
    }

    notifyPoUpdated(...args: Parameters<OperationNotificationSender["notifyPoUpdated"]>): Promise<void> {
        return this.enqueue("notifyPoUpdated", args);
    }

    notifyVwoCreated(...args: Parameters<OperationNotificationSender["notifyVwoCreated"]>): Promise<void> {
        return this.enqueue("notifyVwoCreated", args);
    }

    notifyVwoTlDecision(...args: Parameters<OperationNotificationSender["notifyVwoTlDecision"]>): Promise<void> {
        return this.enqueue("notifyVwoTlDecision", args);
    }

    notifyVwoRejected(...args: Parameters<OperationNotificationSender["notifyVwoRejected"]>): Promise<void> {
        return this.enqueue("notifyVwoRejected", args);
    }

    notifyVwoUpdated(...args: Parameters<OperationNotificationSender["notifyVwoUpdated"]>): Promise<void> {
        return this.enqueue("notifyVwoUpdated", args);
    }

    notifySiCreated(...args: Parameters<OperationNotificationSender["notifySiCreated"]>): Promise<void> {
        return this.enqueue("notifySiCreated", args);
    }

    notifySiTlDecision(...args: Parameters<OperationNotificationSender["notifySiTlDecision"]>): Promise<void> {
        return this.enqueue("notifySiTlDecision", args);
    }

    notifySiApproved(...args: Parameters<OperationNotificationSender["notifySiApproved"]>): Promise<void> {
        return this.enqueue("notifySiApproved", args);
    }

    notifySiRejected(...args: Parameters<OperationNotificationSender["notifySiRejected"]>): Promise<void> {
        return this.enqueue("notifySiRejected", args);
    }

    notifySiUpdated(...args: Parameters<OperationNotificationSender["notifySiUpdated"]>): Promise<void> {
        return this.enqueue("notifySiUpdated", args);
    }

    notifyDcCreated(...args: Parameters<OperationNotificationSender["notifyDcCreated"]>): Promise<void> {
        return this.enqueue("notifyDcCreated", args);
    }

    notifyDcTlDecision(...args: Parameters<OperationNotificationSender["notifyDcTlDecision"]>): Promise<void> {
        return this.enqueue("notifyDcTlDecision", args);
    }

    notifyDcApproved(...args: Parameters<OperationNotificationSender["notifyDcApproved"]>): Promise<void> {
        return this.enqueue("notifyDcApproved", args);
    }

    notifyDcRejected(...args: Parameters<OperationNotificationSender["notifyDcRejected"]>): Promise<void> {
        return this.enqueue("notifyDcRejected", args);
    }

    notifyDcUpdated(...args: Parameters<OperationNotificationSender["notifyDcUpdated"]>): Promise<void> {
        return this.enqueue("notifyDcUpdated", args);
    }

    notifyWoBasicDetailsCreated(...args: Parameters<OperationNotificationSender["notifyWoBasicDetailsCreated"]>): Promise<void> {
        return this.enqueue("notifyWoBasicDetailsCreated", args);
    }

    notifyWoBasicDetailsUpdated(...args: Parameters<OperationNotificationSender["notifyWoBasicDetailsUpdated"]>): Promise<void> {
        return this.enqueue("notifyWoBasicDetailsUpdated", args);
    }

    notifyWoBasicDetailsRevised(...args: Parameters<OperationNotificationSender["notifyWoBasicDetailsRevised"]>): Promise<void> {
        return this.enqueue("notifyWoBasicDetailsRevised", args);
    }

    notifyHoWarehouseIn(...args: Parameters<OperationNotificationSender["notifyHoWarehouseIn"]>): Promise<void> {
        return this.enqueue("notifyHoWarehouseIn", args);
    }
}
