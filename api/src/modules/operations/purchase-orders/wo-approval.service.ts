import {
    BadRequestException,
    ForbiddenException,
    Inject,
    Injectable,
    NotFoundException,
} from "@nestjs/common";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";

import { RoleName } from "@/common/constants/roles.constant";
import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { users } from "@/db/schemas";
import { paymentRequests } from "@/db/schemas/operations";
import { orderExtraCharges } from "@/db/schemas/operations/order-extra-charges.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { vendorWorkOrderItems } from "@/db/schemas/operations/vendor-work-order-items.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import { instrumentChequeDetails, paymentInstruments } from "@/db/schemas/tendering/payment-requests.schema";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { CashFlowService } from "@/modules/operations/cash-flows/cash-flow.service";
import {
    OperationNotificationService,
    type SubmitTlApprovalDto,
} from "@/modules/operations/operation-notification.service";
import { parseVendorSendInput } from "@/modules/operations/vendor-dispatch/vendor-contacts.util";
import { VendorDispatchService } from "@/modules/operations/vendor-dispatch/vendor-dispatch.service";
import type { VendorRecipientAdditions } from "@/modules/operations/vendor-dispatch/vendor-dispatch.types";
import {
    clearAccountAdditions,
    emptyRecipientStore,
    mergeAccountEmails,
    mergeAccountNumbers,
    normalizeVendorAdditions,
    readRecipientStore,
} from "@/modules/operations/vendor-dispatch/vendor-recipients.util";
import { round2 } from "@/utils/money.util";

import { evaluateStage1Approval } from "./stage1-approval.policy";

@Injectable()
export class WoApprovalService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        private readonly notifications: OperationNotificationService,
        private readonly cashFlowService?: CashFlowService,
        private readonly vendorDispatch?: VendorDispatchService
    ) {}

    async setVwoApproval(
        id: number,
        {
            approve,
            tdsPercentage,
            tdsSection,
            remark,
            vendorAdditions,
            overrideReject,
        }: {
            approve: boolean;
            tdsPercentage?: number;
            tdsSection?: string;
            remark?: string;
            vendorAdditions?: VendorRecipientAdditions;
            overrideReject?: boolean;
        },
        actor?: { id: number; role: string | null }
    ) {
        const userId = actor?.id;
        const outcome = await this.db.transaction(async tx => {
            // Serialize with payment completion, which also locks this row FOR UPDATE.
            const [wo] = await tx
                .select()
                .from(vendorWorkOrders)
                .where(eq(vendorWorkOrders.id, id))
                .for("update");
            if (!wo) throw new NotFoundException("Vendor Work Order not found");

            if (approve) {
                if (wo.tlStatus !== 1) {
                    throw new BadRequestException("Stage 1 TL approval is required before Accounts can approve");
                }
                if (tdsPercentage == null || tdsPercentage < 0) {
                    throw new BadRequestException("TDS percentage is required when approving");
                }
                const approvedTdsPercentage = Number(tdsPercentage);

                const items = await tx
                    .select()
                    .from(vendorWorkOrderItems)
                    .where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));

                const subtotal = items.reduce((acc, item) => acc + Number(item.taxableAmount), 0);
                const charges = await tx
                    .select()
                    .from(orderExtraCharges)
                    .where(eq(orderExtraCharges.vendorWorkOrderId, id));
                const chargesTotal = charges.reduce((sum, c) => sum + Number(c.totalAmount ?? 0), 0);
                const grandTotal = items.reduce((acc, item) => acc + Number(item.totalAmount), 0) + chargesTotal;
                const tdsAmt = (subtotal * approvedTdsPercentage) / 100;
                const amountAfterTds = grandTotal - tdsAmt;

                // Accounts may add recipients but never remove the TL's choices.
                // Once the first copy has gone out the recipient list is locked;
                // TDS-only corrections remain allowed.
                const additions = normalizeVendorAdditions(vendorAdditions);
                if ((additions.emails.length > 0 || additions.numbers.length > 0) && wo.vendorCopySentAt != null) {
                    throw new BadRequestException(
                        "Recipients are locked once the Work Order copy has been sent"
                    );
                }
                const emailStore = mergeAccountEmails(readRecipientStore(wo.vendorSendEmails), additions.emails);
                const numberStore = mergeAccountNumbers(readRecipientStore(wo.vendorSendNumbers), additions.numbers);

                const [updated] = await tx
                    .update(vendorWorkOrders)
                    .set({
                        tdsPercentage: approvedTdsPercentage.toString(),
                        tdsSection: tdsSection?.toString(),
                        tdsAmount: round2(tdsAmt).toFixed(2),
                        amountAfterTds: round2(amountAfterTds).toFixed(2),
                        woApproved: true,
                        woApprovalRemark: remark || null,
                        vendorSendEmails: emailStore,
                        vendorSendNumbers: numberStore,
                        updatedAt: sql`now()`,
                    })
                    .where(eq(vendorWorkOrders.id, id))
                    .returning();

                const pendingPrs = await tx
                    .select({
                        id: paymentRequests.id,
                        requestNo: paymentRequests.requestNo,
                        amount: paymentRequests.amount,
                        partyName: paymentRequests.partyName,
                        portalLink: paymentRequests.portalLink,
                        paymentAgainst: paymentRequests.paymentAgainst,
                        requestedBy: paymentRequests.requestedBy,
                    })
                    .from(paymentRequests)
                    .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id), eq(paymentRequests.status, "po_approval_pending")));

                if (pendingPrs.length > 0) {
                    await tx
                        .update(paymentRequests)
                        .set({ status: "pending", tdsPercentage: approvedTdsPercentage.toString(), updatedAt: new Date() })
                        .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id), eq(paymentRequests.status, "po_approval_pending")));
                }

                return {
                    kind: "approved" as const,
                    wo,
                    updated,
                    pendingPrs,
                    grandTotal,
                    tdsAmt,
                    amountAfterTds,
                    tdsPercentage: approvedTdsPercentage,
                };
            }

            // Rejection is allowed even after approval, but not once money has moved or a
            // vendor invoice is on record. Both checks run after the parent row lock so a
            // concurrent payment completion cannot slip in between. Admins (only) may
            // override the block; the override is logged and does not revert the payment
            // or invoice already on record.
            const [paid] = await tx
                .select({ id: paymentRequests.id })
                .from(paymentRequests)
                .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id), eq(paymentRequests.status, "payment_done")))
                .limit(1);
            const [paidCheque] = await tx
                .select({ id: paymentInstruments.id })
                .from(paymentInstruments)
                .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
                .where(
                    and(
                        eq(paymentInstruments.instrumentType, "Cheque"),
                        eq(instrumentChequeDetails.vendorWorkOrderId, id),
                        notInArray(paymentInstruments.status, ["PENDING", "ACCOUNTS_FORM_REJECTED", "CANCELLED_TORN", "CANCELLED"]),
                    ),
                )
                .limit(1);
            const hasPaymentDone = Boolean(paid || paidCheque);
            const [invoice] = await tx.select({ id: purchaseInvoices.id }).from(purchaseInvoices).where(eq(purchaseInvoices.vendorWorkOrderId, id)).limit(1);
            const blockedReason = hasPaymentDone ? "payment_done" : invoice ? "invoice_received" : null;
            let overrideAudit: { reason: string; blockedReason: string } | null = null;
            if (blockedReason && !overrideReject) {
                throw new BadRequestException(
                    hasPaymentDone ? "Cannot reject this Work Order after a payment has been marked done." : "Cannot reject this Work Order after an invoice has been received."
                );
            }
            if (blockedReason) {
                if (actor?.role !== RoleName.ADMIN) {
                    throw new ForbiddenException("Only an Admin can override the rejection block on this Work Order.");
                }
                const overrideReason = remark?.trim();
                if (!overrideReason) {
                    throw new BadRequestException("A rejection reason is required when overriding the rejection block.");
                }
                overrideAudit = { reason: overrideReason, blockedReason };
            }
            const [updated] = await tx
                .update(vendorWorkOrders)
                .set({
                    woApproved: false,
                    tdsSection: null,
                    woApprovalRemark: remark || null,
                    vendorSendEmails: clearAccountAdditions(readRecipientStore(wo.vendorSendEmails)),
                    vendorSendNumbers: clearAccountAdditions(readRecipientStore(wo.vendorSendNumbers)),
                    updatedAt: sql`now()`,
                })
                .where(eq(vendorWorkOrders.id, id))
                .returning();

            const rejectedCount = await tx
                .update(paymentRequests)
                .set({ status: "rejected", rejectionReason: remark || "VWO Rejected", updatedAt: new Date() })
                .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id), eq(paymentRequests.status, "po_approval_pending")))
                .returning({ id: paymentRequests.id });

            const rejectItems = await tx
                .select()
                .from(vendorWorkOrderItems)
                .where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));
            const rejectGrandTotal = rejectItems.reduce((acc, item) => acc + Number(item.totalAmount), 0);

            return { kind: "rejected" as const, wo, updated, rejectedCount, rejectGrandTotal, overrideAudit };
        });

        if (outcome.kind === "approved") {
            const { wo, updated, pendingPrs, grandTotal, tdsAmt, amountAfterTds, tdsPercentage: approvedTdsPercentage } = outcome;

            this.logger.info(`VWO approved #${id}: ${approvedTdsPercentage}%, TDS Amount: ${tdsAmt}, After TDS: ${amountAfterTds}`);

            for (const pr of pendingPrs) {
                this.notifications
                    .notifyNewPaymentRequest({
                        requestNo: pr.requestNo ?? "",
                        amount: pr.amount ?? 0,
                        partyName: pr.partyName ?? null,
                        portalLink: pr.portalLink ?? null,
                        requestedBy: pr.requestedBy ?? 0,
                        category: pr.paymentAgainst ?? "",
                    })
                    .catch(err => this.logger.warn(`WhatsApp notification failed for PR #${pr.id}: ${err}`));
            }

            if (pendingPrs.length > 0) {
                this.logger.info(`Bulk updated ${pendingPrs.length} payment requests from po_approval_pending to pending for VWO #${id}`);
            }

            this.notifications
                .notifyVwoApproved({
                    vendorWorkOrderId: id,
                    woNumber: wo.woNumber ?? `#${id}`,
                    sellerName: wo.sellerName,
                    grandTotal: round2(grandTotal).toFixed(2),
                    tdsPercentage: approvedTdsPercentage.toString(),
                    amountAfterTds: round2(amountAfterTds).toFixed(2),
                    approvedBy: userId ?? 0,
                })
                .catch(err => this.logger.warn(`WhatsApp VWO approval notification failed: ${err}`));

            this.vendorDispatch
                ?.sendCopy("vwo", id, userId)
                .catch(err => this.logger.warn(`Vendor VWO copy dispatch failed for VWO #${id}: ${err}`));

            if (wo.projectId && this.cashFlowService) {
                await this.cashFlowService
                    .create({
                        projectId: wo.projectId,
                        eventType: "vwo_approved",
                        amount: round2(amountAfterTds).toFixed(2),
                        direction: "outflow",
                        referenceType: "vendor_work_order",
                        referenceId: wo.id,
                        referenceNo: wo.woNumber ?? `VWO #${wo.id}`,
                        tdsPercentage: approvedTdsPercentage.toString(),
                        tdsAmount: round2(tdsAmt).toFixed(2),
                        remark: `VWO approved with TDS @ ${approvedTdsPercentage}%`,
                        createdBy: userId ?? 0,
                    })
                    .catch(err => this.logger.warn(`Cash flow creation failed for VWO approval #${wo.id}: ${err}`));
            }

            return updated;
        }

        if (outcome.rejectedCount.length > 0) {
            this.logger.info(`Bulk rejected ${outcome.rejectedCount.length} payment requests for rejected VWO #${id}`);
        }

        if (outcome.overrideAudit) {
            this.logger.warn(
                `ADMIN OVERRIDE: VWO #${id} rejected by admin #${userId ?? 0} despite ${outcome.overrideAudit.blockedReason}; reason: ${outcome.overrideAudit.reason}`
            );
        }

        this.notifications
            .notifyVwoRejected({
                vendorWorkOrderId: id,
                woNumber: outcome.wo.woNumber ?? `#${id}`,
                sellerName: outcome.wo.sellerName,
                grandTotal: outcome.rejectGrandTotal.toString(),
                remark: remark || null,
                rejectedBy: userId ?? 0,
            })
            .catch(err => this.logger.warn(`WhatsApp VWO rejection notification failed: ${err}`));

        this.logger.info(`VWO rejected #${id}: ${remark || "no remark"}`);
        return outcome.updated;
    }

    async submitTlApproval(
        id: number,
        body: SubmitTlApprovalDto,
        user?: ValidatedUser
    ) {
        if (!user) {
            throw new ForbiddenException(
                "Authentication is required for TL approval"
            );
        }

        const tlStatus = Number(body?.tlStatus);
        if (tlStatus !== 1 && tlStatus !== 2 && tlStatus !== 3) {
            throw new BadRequestException(
                "tlStatus must be 1 (Approve), 2 (Reject), or 3 (Edit Requested)"
            );
        }

        const rawComment =
            typeof body?.tlComment === "string" ? body.tlComment.trim() || null : null;
        const rejectionFields = Array.isArray(body?.rejectionFields)
            ? body.rejectionFields
                  .map(f => ({
                      field: String(f?.field ?? "").trim(),
                      label: String(f?.label ?? f?.field ?? "").trim(),
                      remark: String(f?.remark ?? "").trim(),
                  }))
                  .filter(f => f.field && f.remark)
            : [];
        const editFields = Array.isArray(body?.editFields)
            ? body.editFields
                  .map(f => ({
                      field: String(f?.field ?? "").trim(),
                      label: String(f?.label ?? f?.field ?? "").trim(),
                      oldValue: String(f?.oldValue ?? "").trim(),
                      newValue: String(f?.newValue ?? "").trim(),
                      ...(typeof f?.remark === "string" && f.remark.trim()
                          ? { remark: f.remark.trim() }
                          : {}),
                  }))
                  .filter(f => f.field && f.newValue)
            : [];

        if (tlStatus === 2 && !rawComment && rejectionFields.length === 0) {
            throw new BadRequestException(
                "Rejection reason (tlComment or per-field rejection remarks) is required when rejecting a Work Order"
            );
        }
        if (tlStatus === 3 && !rawComment && editFields.length === 0) {
            throw new BadRequestException(
                "At least one requested field change (editFields) or edit remark is required when requesting an edit on a Work Order"
            );
        }

        const comment =
            tlStatus === 2 && rejectionFields.length > 0
                ? [
                      ...rejectionFields.map(f => `${f.label || f.field}: ${f.remark}`),
                      ...(rawComment ? [`Note: ${rawComment}`] : []),
                  ].join(" | ")
                : tlStatus === 3 && editFields.length > 0
                  ? [
                        ...editFields.map(
                            f =>
                                `${f.label || f.field}: "${f.oldValue || "—"}" → "${f.newValue}"${f.remark ? ` (${f.remark})` : ""}`
                        ),
                        ...(rawComment ? [`Note: ${rawComment}`] : []),
                    ].join(" | ")
                  : rawComment;

        const wo = await this.db
            .select()
            .from(vendorWorkOrders)
            .where(eq(vendorWorkOrders.id, id))
            .then(rows => rows[0]);

        if (!wo) {
            throw new NotFoundException("Vendor Work Order not found");
        }

        if (wo.woApproved === true) {
            throw new BadRequestException(
                "Cannot change TL approval after Accounts has already approved the Work Order"
            );
        }

        // Resolve creatorTeamId: COALESCE(creator.primary_team_id, creator.team, wo.team)
        let creatorTeamId: number | null = wo.team != null ? Number(wo.team) : null;
        let raiserRoleId: number | null = null;
        if (wo.woRaisedBy) {
            const [creator] = await this.db
                .select({
                    primaryTeamId: users.primaryTeamId,
                    team: users.team,
                    roleId: users.roleId,
                })
                .from(users)
                .where(eq(users.id, wo.woRaisedBy))
                .limit(1);

            creatorTeamId =
                creator?.primaryTeamId != null
                    ? Number(creator.primaryTeamId)
                    : creator?.team != null
                      ? Number(creator.team)
                      : creatorTeamId;
            raiserRoleId =
                creator?.roleId != null ? Number(creator.roleId) : null;
        }

        const decision = evaluateStage1Approval(
            {
                id: user.id,
                roleId: user.roleId,
                roleName: user.role,
                teamId: user.teamId,
            },
            {
                raisedById: wo.woRaisedBy,
                raiserRoleId,
                creatorTeamId,
            }
        );

        if (!decision.allowed) {
            throw new ForbiddenException(decision.message);
        }

        const items = await this.db
            .select()
            .from(vendorWorkOrderItems)
            .where(eq(vendorWorkOrderItems.vendorWorkOrderId, id));
        const itemsGrandTotal = items.reduce(
            (acc, item) => acc + Number(item.totalAmount),
            0
        );
        const charges = await this.db
            .select()
            .from(orderExtraCharges)
            .where(eq(orderExtraCharges.vendorWorkOrderId, id));
        const chargesTotal = charges.reduce(
            (sum, c) => sum + Number(c.totalAmount ?? 0),
            0
        );
        const grandTotal = itemsGrandTotal + chargesTotal;

        // Only rewrite recipients when the TL actually sent a choice; a re-approval
        // without the picker must keep the saved recipients instead of clearing them.
        const vendorRecipients =
            tlStatus === 1 && body?.vendorSend !== undefined ? parseVendorSendInput(body.vendorSend) : null;
        const now = new Date();

        if (tlStatus === 1) {
            const tlFeedback = rawComment
                ? {
                      action: "approve" as const,
                      generalRemark: rawComment,
                      actedBy: user.id,
                      actedAt: now.toISOString(),
                  }
                : null;
            const [updated] = await this.db
                .update(vendorWorkOrders)
                .set({
                    tlStatus: 1,
                    tlComment: comment,
                    tlFeedback,
                    ...(vendorRecipients
                        ? {
                              vendorSendEmails: {
                                  ...readRecipientStore(wo.vendorSendEmails),
                                  tl: vendorRecipients.emails,
                              },
                              vendorSendNumbers: {
                                  ...readRecipientStore(wo.vendorSendNumbers),
                                  tl: vendorRecipients.numbers,
                              },
                          }
                        : {}),
                    ...(wo.woApproved === false &&
                    (wo.tlStatus === 2 || wo.tlStatus === 3)
                        ? { woApproved: null, woApprovalRemark: null }
                        : {}),
                    updatedAt: now,
                })
                .where(eq(vendorWorkOrders.id, id))
                .returning();

            this.notifications
                .notifyVwoTlDecision({
                    vendorWorkOrderId: id,
                    woNumber: wo.woNumber ?? `#${id}`,
                    sellerName: wo.sellerName,
                    grandTotal: round2(grandTotal).toFixed(2),
                    projectName: wo.projectName,
                    tdsPercentage: wo.tdsPercentage ?? null,
                    amountAfterTds: wo.amountAfterTds ?? null,
                    tlStatus: 1,
                    tlComment: comment,
                    actedBy: user.id,
                    createdBy: wo.woRaisedBy ?? null,
                    teamId: creatorTeamId,
                })
                .catch(err =>
                    this.logger.warn(
                        `WhatsApp VWO TL approval notification failed: ${err}`
                    )
                );

            this.logger.info(`VWO #${id} approved by TL/Admin user #${user.id}`);
            return updated;
        } else if (tlStatus === 3) {
            const tlFeedback = {
                action: "edit" as const,
                generalRemark: rawComment,
                editFields,
                actedBy: user.id,
                actedAt: now.toISOString(),
            };
            const [updated] = await this.db
                .update(vendorWorkOrders)
                .set({
                    tlStatus: 3,
                    tlComment: comment,
                    tlFeedback,
                    vendorSendEmails: emptyRecipientStore(),
                    vendorSendNumbers: emptyRecipientStore(),
                    ...(wo.woApproved === false && wo.tlStatus === 2
                        ? { woApproved: null, woApprovalRemark: null }
                        : {}),
                    updatedAt: now,
                })
                .where(eq(vendorWorkOrders.id, id))
                .returning();

            this.notifications
                .notifyVwoTlDecision({
                    vendorWorkOrderId: id,
                    woNumber: wo.woNumber ?? `#${id}`,
                    sellerName: wo.sellerName,
                    grandTotal: round2(grandTotal).toFixed(2),
                    projectName: wo.projectName,
                    tlStatus: 3,
                    tlComment: comment,
                    editFields,
                    actedBy: user.id,
                    createdBy: wo.woRaisedBy ?? null,
                    teamId: creatorTeamId,
                })
                .catch(err =>
                    this.logger.warn(
                        `WhatsApp VWO TL edit-request notification failed: ${err}`
                    )
                );

            this.logger.info(
                `VWO #${id} edit requested by TL/Admin user #${user.id}: ${comment}`
            );
            return updated;
        } else {
            const tlFeedback = {
                action: "reject" as const,
                generalRemark: rawComment,
                rejectionFields,
                actedBy: user.id,
                actedAt: now.toISOString(),
            };
            const [updated] = await this.db
                .update(vendorWorkOrders)
                .set({
                    tlStatus: 2,
                    tlComment: comment,
                    tlFeedback,
                    vendorSendEmails: emptyRecipientStore(),
                    vendorSendNumbers: emptyRecipientStore(),
                    woApproved: false,
                    woApprovalRemark: comment,
                    updatedAt: now,
                })
                .where(eq(vendorWorkOrders.id, id))
                .returning();

            await this.db
                .update(paymentRequests)
                .set({
                    status: "rejected",
                    rejectionReason: comment || "VWO Rejected by Team Leader",
                    updatedAt: now,
                })
                .where(
                    and(
                        eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, id),
                        eq(paymentRequests.status, "po_approval_pending")
                    )
                );

            this.notifications
                .notifyVwoTlDecision({
                    vendorWorkOrderId: id,
                    woNumber: wo.woNumber ?? `#${id}`,
                    sellerName: wo.sellerName,
                    grandTotal: round2(grandTotal).toFixed(2),
                    projectName: wo.projectName,
                    tlStatus: 2,
                    tlComment: comment,
                    ...(rejectionFields.length > 0 ? { rejectionFields } : {}),
                    actedBy: user.id,
                    createdBy: wo.woRaisedBy ?? null,
                    teamId: creatorTeamId,
                })
                .catch(err =>
                    this.logger.warn(
                        `WhatsApp VWO TL rejection notification failed: ${err}`
                    )
                );

            this.logger.info(
                `VWO #${id} rejected by TL/Admin user #${user.id}: ${comment}`
            );
            return updated;
        }
    }
}
