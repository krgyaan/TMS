/**
 * Contract shared by the notification facade (producer) and the BullMQ worker
 * (consumer). A job carries the sender method to call and the arguments it was
 * given, so the facade can keep the original `notifyX(...)` signatures without
 * duplicating payload types.
 */
export const OPERATION_NOTIFICATION_QUEUE_NAME = "operation-notification-queue";

/** Every public sender method a job is allowed to invoke. */
export const OPERATION_NOTIFICATION_METHODS = [
    "notifyNewPaymentRequest",
    "notifyPaymentDone",
    "notifyRejection",
    "notifyMakerDone",
    "notifySuretyBondCreated",
    "notifySuretyBondUpdated",
    "notifySuretyBondAccountsApproved",
    "notifySuretyBondAccountsRejected",
    "notifyFdrCreated",
    "notifyFdrUpdated",
    "notifyFdrAccountsApproved",
    "notifyFdrAccountsRejected",
    "notifyDdCreated",
    "notifyDdUpdated",
    "notifyDdAccountsApproved",
    "notifyDdAccountsRejected",
    "notifyChequeCreated",
    "notifyChequeAccepted",
    "notifyChequeRejected",
    "notifyBgCreated",
    "notifyBgApproved",
    "notifyBgRejected",
    "notifyBgAccountsApproved",
    "notifyBgAccountsRejected",
    "notifyBgUpdated",
    "notifyPoApproved",
    "notifyVwoApproved",
    "notifyPoCreated",
    "notifyPoTlDecision",
    "notifyPoRejected",
    "notifyPoUpdated",
    "notifyVwoCreated",
    "notifyVwoTlDecision",
    "notifyVwoRejected",
    "notifyVwoUpdated",
    "notifySiCreated",
    "notifySiTlDecision",
    "notifySiApproved",
    "notifySiRejected",
    "notifySiUpdated",
    "notifyDcCreated",
    "notifyDcTlDecision",
    "notifyDcApproved",
    "notifyDcRejected",
    "notifyDcUpdated",
    "notifyWoBasicDetailsCreated",
    "notifyWoBasicDetailsUpdated",
    "notifyWoBasicDetailsRevised",
    "notifyHoWarehouseIn",
] as const;

export type OperationNotificationMethod = (typeof OPERATION_NOTIFICATION_METHODS)[number];

export interface OperationNotificationJobData {
    method: OperationNotificationMethod;
    args: unknown[];
}

export function isOperationNotificationMethod(value: string): value is OperationNotificationMethod {
    return (OPERATION_NOTIFICATION_METHODS as readonly string[]).includes(value);
}
