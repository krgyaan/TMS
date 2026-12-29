import { Inject, Injectable, NotFoundException, BadRequestException } from "@nestjs/common";
import { and, desc, eq, gt, like, sql } from "drizzle-orm";
import { DRIZZLE } from "@/db/database.module";
import type { DbInstance } from "@/db";
import { paymentRequests } from "@/db/schemas/operations/payment-requests.schema";
import { withLegacyPaymentRequestLinks, withLegacyPaymentRequestLinksList } from "@/modules/operations/payment-requests/helpers/payment-request-link";
import { syncLinkedInstruments } from "@/modules/operations/payment-requests/helpers/payment-instrument-sync.helper";
import { fixedExpenses } from "@/db/schemas/accounts/fixed-expense.schema";
import { fixedExpensesHistory, MR_STATUS_TO_HISTORY_STATUS } from "@/db/schemas/accounts/fixed-expense-history.schema";
import { users } from "@/db/schemas/";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";

import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { InsurancePolicyService } from "@/modules/insurance/insurance-policy.service";
import { insurancePayloadSchema, insurancePolicySchema, type InsurancePayload } from "@/modules/insurance/zod/insurance-policy.schema";
import { OperationNotificationService } from "@/modules/operations/operation-notification.service";
import {
    getMakerDoneBreakdownKind,
    hasMakerDoneBreakdown,
    isMakerDoneInvoiceRequired,
    parseEmiMakerDoneBreakdown,
    parseMakerDoneBreakdown,
    type EmiMakerDoneBreakdown,
    type MakerDoneBreakdown,
} from "@/modules/accounts/fixed-expenses/helpers/maker-done-breakdown";
import { tdsReturns } from "@/db/schemas/operations/tds-returns.schema";
import { getIstDateKey } from "@/utils/ist-date";

const INSURANCE_CATEGORY = "insurance";

@Injectable()
export class MakerRequestService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        private readonly insurancePolicyService: InsurancePolicyService,
        private readonly notifications: OperationNotificationService
    ) {}

    async generateNumber(): Promise<string> {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const from = month >= 4 ? year.toString().slice(-2) : (year - 1).toString().slice(-2);
        const to = ((parseInt(from) + 1) % 100).toString().padStart(2, "0");
        const fy = `${from}${to}`;

        const last = await this.db
            .select({ id: paymentRequests.id, requestNo: paymentRequests.requestNo })
            .from(paymentRequests)
            .where(and(like(paymentRequests.requestNo, `MR/${fy}/%`), sql`${paymentRequests.projectId} IS NULL`))
            .orderBy(desc(paymentRequests.id));

        let next = 1;
        if (last[0]?.requestNo) {
            const match = last[0].requestNo.match(/(\d{4})$/);
            if (match) next = parseInt(match[1]) + 1;
        }

        return `MR/${fy}/${next.toString().padStart(4, "0")}`;
    }

    async create(body: any, userId: number) {
        const requestNo = await this.generateNumber();
        const insurance = this.parseInsurancePayload(body.insurance);

        const mr = await this.db.transaction(async tx => {
            const [created] = await tx
                .insert(paymentRequests)
                .values({
                    projectId: null,
                    requestNo,
                    partyName: body.partyName,
                    beneficiaryId: body.beneficiaryId || null,
                    accountNumber: body.accountNumber,
                    bankName: body.bankName,
                    ifsc: body.ifsc,
                    amount: body.amount?.toString(),
                    fromAccount: body.fromAccount ?? body.from_account ?? null,
                    paymentAgainst: body.category,
                    paymentMode: body.paymentMode || "BANK_TRANSFER",
                    portalLink: body.portalLink || null,
                    billFiles: body.billFiles || [],
                    uploadInvoice: body.uploadInvoice || [],
                    uploadPI: body.uploadPI || [],
                    uploadInvoiceAfterPayment: body.uploadInvoiceAfterPayment || [],
                    requestedBy: userId,
                    remark: body.remark || null,
                })
                .returning();

            if (body.category === INSURANCE_CATEGORY && insurance) {
                if (insurance.insurancePolicyId) {
                    await this.insurancePolicyService.addPaymentLink(tx, insurance.insurancePolicyId, created.id, "renewal", userId);
                } else {
                    await this.insurancePolicyService.createFromMakerRequest(tx, insurance, created.id, userId);
                }
            }

            return created;
        });

        const decoratedMr = withLegacyPaymentRequestLinks(mr);

        this.logger.info(`Maker Request created: ${requestNo}`);

        // Fire-and-forget WhatsApp notification
        this.notifications
            .notifyNewPaymentRequest({
                requestNo: mr.requestNo ?? "",
                amount: mr.amount ?? 0,
                partyName: mr.partyName ?? null,
                portalLink: mr.portalLink ?? null,
                requestedBy: userId,
                category: mr.paymentAgainst ?? "",
            })
            .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));

        return decoratedMr;
    }

    private parseInsurancePayload(raw?: unknown): InsurancePayload | null {
        if (!raw) {
            return null;
        }

        const parsed = typeof raw === "string" ? insurancePayloadSchema.safeParse(raw) : insurancePolicySchema.safeParse(raw);

        if (!parsed.success) {
            throw new BadRequestException(parsed.error.flatten());
        }

        return parsed.data;
    }

    async updateStatus(
        id: number,
        body: {
            status: string;
            utrNumber?: string;
            rejectionReason?: string;
            amount?: number | string;
            basicAmount?: number | string;
            gstPercentage?: number | string;
            gstAmount?: number | string;
            principalAmount?: number | string;
            interestAmount?: number | string;
            tdsPercentage?: number | string;
            tdsAmount?: number | string;
            totalAmount?: number | string;
            uploadInvoice?: string[];
        },
        updatedBy?: number
    ) {
        const existing = await this.db
            .select()
            .from(paymentRequests)
            .where(and(eq(paymentRequests.id, id), sql`${paymentRequests.projectId} IS NULL`))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Maker Request not found");

        const hasAmount = body.amount !== undefined && body.amount !== null && String(body.amount).trim() !== "";
        const parsedAmount = hasAmount ? Number(body.amount) : undefined;
        if (hasAmount && (!Number.isFinite(parsedAmount) || (parsedAmount as number) < 0)) {
            throw new BadRequestException("Amount must be a non-negative number");
        }

        const validTransitions: Record<string, string[]> = {
            // pending / maker_done / rejected can move back and forth; a paid
            // request is final and cannot be reverted.
            pending: ["maker_done", "rejected"],
            maker_done: ["pending", "payment_done", "rejected"],
            payment_done: ["payment_done"],
            rejected: ["pending", "maker_done"],
        };

        if (!validTransitions[existing.status]?.includes(body.status)) {
            throw new BadRequestException(`Cannot transition from "${existing.status}" to "${body.status}"`);
        }

        // Fixed-expense maker requests capture a Maker Done breakdown:
        // - Communication / Loan / Professional / Rent: invoice + Basic/GST/TDS
        // - EMI: Principal/Interest/TDS (no invoice upload)
        // Resolve through the cycle's history row first: after a rollover
        // fixed_expenses.maker_id points at the newer cycle's request, while an
        // older unfinished cycle can still be completed later.
        const [cycleLink] = await this.db
            .select({ expenseId: fixedExpensesHistory.expenseId })
            .from(fixedExpensesHistory)
            .where(eq(fixedExpensesHistory.makerId, id))
            .limit(1);
        const [linkedExpense] = cycleLink
            ? await this.db
                  .select({ type: fixedExpenses.type, amountType: fixedExpenses.amountType })
                  .from(fixedExpenses)
                  .where(eq(fixedExpenses.id, cycleLink.expenseId))
                  .limit(1)
            : await this.db
                  .select({ type: fixedExpenses.type, amountType: fixedExpenses.amountType })
                  .from(fixedExpenses)
                  .where(eq(fixedExpenses.makerId, id))
                  .limit(1);
        const isFixedExpenseMakerRequest =
            existing.projectId == null && existing.source !== "po" && existing.source !== "vwo";
        const breakdownKind =
            body.status === "maker_done" && isFixedExpenseMakerRequest && linkedExpense != null
                ? getMakerDoneBreakdownKind(linkedExpense.type)
                : null;

        let breakdown: MakerDoneBreakdown | null = null;
        let emiBreakdown: EmiMakerDoneBreakdown | null = null;
        let invoiceFiles: string[] = [];
        if (breakdownKind === "invoice") {
            invoiceFiles = Array.isArray(body.uploadInvoice) ? body.uploadInvoice.filter((file): file is string => typeof file === "string" && file.trim() !== "") : [];
            if (invoiceFiles.length === 0 && linkedExpense != null && isMakerDoneInvoiceRequired(linkedExpense.type)) {
                throw new BadRequestException("Invoice upload is required");
            }
            breakdown = parseMakerDoneBreakdown(body);
        } else if (breakdownKind === "emi") {
            emiBreakdown = parseEmiMakerDoneBreakdown(body);
        }

        const breakdownTotalAmount = breakdown?.totalAmount ?? emiBreakdown?.totalAmount ?? null;

        // For fixed-amount breakdown expenses the request amount is locked to the
        // existing fixed value, and the breakdown must reconcile to it.
        const isFixedAmountBreakdown = breakdownTotalAmount != null && linkedExpense?.amountType === "fixed";
        if (isFixedAmountBreakdown && breakdownTotalAmount != null) {
            const breakdownTotalCents = Math.round(Number(breakdownTotalAmount) * 100);
            const fixedTotalCents = Math.round(Number(existing.amount ?? 0) * 100);
            if (breakdownTotalCents !== fixedTotalCents) {
                throw new BadRequestException("Breakdown total does not match the fixed amount");
            }
        }

        const resolvedAmount = breakdownTotalAmount
            ? isFixedAmountBreakdown
                ? Number(existing.amount ?? 0).toFixed(2)
                : breakdownTotalAmount
            : hasAmount
              ? (parsedAmount as number).toFixed(2)
              : undefined;

        const updated = await this.db.transaction(async tx => {
            const [row] = await tx
                .update(paymentRequests)
                .set({
                    status: body.status,
                    utrNumber: body.utrNumber || null,
                    rejectionReason: body.rejectionReason || null,
                    updatedAt: new Date(),
                    ...(resolvedAmount ? { amount: resolvedAmount } : {}),
                    ...(breakdown
                        ? {
                              tdsPercentage: breakdown.tdsPercentage,
                              actualTdsDeducted: breakdown.tdsAmount,
                              uploadInvoice: invoiceFiles,
                          }
                        : {}),
                    ...(emiBreakdown
                        ? {
                              tdsPercentage: emiBreakdown.tdsPercentage,
                              actualTdsDeducted: emiBreakdown.tdsAmount,
                          }
                        : {}),
                })
                .where(and(eq(paymentRequests.id, id), sql`${paymentRequests.projectId} IS NULL`))
                .returning();

            await syncLinkedInstruments(tx, id, body, row.updatedAt);

            if (body.status === "payment_done" && linkedExpense != null && hasMakerDoneBreakdown(linkedExpense.type)) {
                const tdsAmount = row.actualTdsDeducted;
                if (tdsAmount != null && Number(tdsAmount) > 0) {
                    const [linkedHistory] = await tx
                        .select({ expenseId: fixedExpensesHistory.expenseId })
                        .from(fixedExpensesHistory)
                        .where(eq(fixedExpensesHistory.makerId, id))
                        .limit(1);

                    if (linkedHistory) {
                        const paymentDate = getIstDateKey();
                        const now = new Date();
                        await tx
                            .insert(tdsReturns)
                            .values({
                                projectId: null,
                                source: "fixed_expense",
                                sourceId: linkedHistory.expenseId,
                                prId: id,
                                tdsAmount,
                                tdsReturnDate: paymentDate,
                                invoiceDate: paymentDate,
                                invoiceUploadedAt: now,
                            })
                            .onConflictDoUpdate({
                                target: tdsReturns.prId,
                                set: {
                                    projectId: null,
                                    source: "fixed_expense",
                                    sourceId: linkedHistory.expenseId,
                                    tdsAmount,
                                    tdsReturnDate: paymentDate,
                                    invoiceDate: paymentDate,
                                    invoiceUploadedAt: now,
                                },
                            });
                    }
                }
            }

            return withLegacyPaymentRequestLinks(row);
        });

        this.logger.info(`Maker Request #${id} status updated to "${body.status}"`);

        if (resolvedAmount) {
            // Variable fixed expenses start at 0; the maker fills the real amount
            // on confirmation. Mirror it onto the linked expense, but never let a
            // rolled-over (older) cycle overwrite the current cycle's template amount.
            const [cycle] = await this.db
                .select({ id: fixedExpensesHistory.id, expenseId: fixedExpensesHistory.expenseId })
                .from(fixedExpensesHistory)
                .where(eq(fixedExpensesHistory.makerId, id))
                .limit(1);
            if (cycle) {
                const [newer] = await this.db
                    .select({ id: fixedExpensesHistory.id })
                    .from(fixedExpensesHistory)
                    .where(and(eq(fixedExpensesHistory.expenseId, cycle.expenseId), gt(fixedExpensesHistory.id, cycle.id)))
                    .limit(1);
                if (!newer) {
                    await this.db
                        .update(fixedExpenses)
                        .set({ amount: resolvedAmount, updatedAt: new Date() })
                        .where(eq(fixedExpenses.id, cycle.expenseId));
                }
            } else {
                await this.db.update(fixedExpenses).set({ amount: resolvedAmount, updatedAt: new Date() }).where(eq(fixedExpenses.makerId, id));
            }
        }

        await this.syncFixedExpenseHistory(id, body.status, updatedBy, resolvedAmount, breakdown, emiBreakdown);

        if (body.status === "payment_done") {
            this.notifications
                .notifyPaymentDone({
                    requestNo: existing.requestNo ?? undefined,
                    amount: updated.amount ?? 0,
                    partyName: updated.partyName ?? null,
                    portalLink: updated.portalLink ?? null,
                    utrNumber: updated.utrNumber ?? null,
                    requestedBy: existing.requestedBy ?? 0,
                    category: existing.paymentAgainst ?? "",
                })
                .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));
        }

        if (body.status === "rejected") {
            this.notifications
                .notifyRejection({
                    requestNo: existing.requestNo ?? undefined,
                    amount: updated.amount ?? 0,
                    partyName: updated.partyName ?? null,
                    portalLink: updated.portalLink ?? null,
                    rejectionReason: body.rejectionReason ?? null,
                    requestedBy: existing.requestedBy ?? 0,
                    category: existing.paymentAgainst ?? "",
                })
                .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));
        }

        if (body.status === "maker_done") {
            this.notifications
                .notifyMakerDone({
                    requestNo: existing.requestNo ?? undefined,
                    amount: updated.amount ?? 0,
                    partyName: updated.partyName ?? null,
                    portalLink: updated.portalLink ?? null,
                    requestedBy: existing.requestedBy ?? 0,
                    category: existing.paymentAgainst ?? "",
                })
                .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));
        }

        return updated;
    }

    /** Mirror a maker request status onto the linked fixed expense's workflow row. */
    private async syncFixedExpenseHistory(
        makerRequestId: number,
        requestStatus: string,
        actorId?: number,
        amount?: string,
        breakdown?: MakerDoneBreakdown | null,
        emiBreakdown?: EmiMakerDoneBreakdown | null
    ) {
        const historyStatus = MR_STATUS_TO_HISTORY_STATUS[requestStatus];
        if (!historyStatus) return;

        // The request is linked to the workflow row of its own payment cycle.
        const [linked] = await this.db
            .select({
                id: fixedExpensesHistory.id,
                expenseId: fixedExpensesHistory.expenseId,
                status: fixedExpensesHistory.status,
            })
            .from(fixedExpensesHistory)
            .where(eq(fixedExpensesHistory.makerId, makerRequestId))
            .limit(1);
        if (!linked) return;

        // Completed and skipped-rejected cycles are immutable once the rollover
        // cron has opened a newer one. Unfinished cycles (Maker Created / Maker
        // Done) that rolled after their due date must still be completable.
        if (linked.status === "Payment Done" || linked.status === "Maker Rejected") {
            const [newer] = await this.db
                .select({ id: fixedExpensesHistory.id })
                .from(fixedExpensesHistory)
                .where(and(eq(fixedExpensesHistory.expenseId, linked.expenseId), gt(fixedExpensesHistory.id, linked.id)))
                .limit(1);
            if (newer) return;
        }

        await this.db
            .update(fixedExpensesHistory)
            .set({
                status: historyStatus,
                // Workflow actions record the approver; `updated_by` stays edit-only.
                approvedBy: actorId ?? null,
                updatedAt: new Date(),
                ...(amount ? { amount } : {}),
                ...(breakdown
                    ? {
                          basicAmount: breakdown.basicAmount,
                          gstPercentage: breakdown.gstPercentage,
                          gstAmount: breakdown.gstAmount,
                      }
                    : {}),
                ...(emiBreakdown
                    ? {
                          principalAmount: emiBreakdown.principalAmount,
                          interestAmount: emiBreakdown.interestAmount,
                      }
                    : {}),
            })
            .where(eq(fixedExpensesHistory.id, linked.id));
    }

    async uploadInvoiceAfterPayment(id: number, files: string[]) {
        const existing = await this.db
            .select({ id: paymentRequests.id })
            .from(paymentRequests)
            .where(and(eq(paymentRequests.id, id), sql`${paymentRequests.projectId} IS NULL`))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Maker Request not found");

        const updated = (
            await this.db
                .update(paymentRequests)
                .set({
                    uploadInvoiceAfterPayment: files,
                    updatedAt: new Date(),
                })
                .where(and(eq(paymentRequests.id, id), sql`${paymentRequests.projectId} IS NULL`))
                .returning()
        )[0];

        this.logger.info(`Invoice after payment uploaded for Maker Request #${id}`);
        return withLegacyPaymentRequestLinks(updated);
    }

    private readonly mrFields = {
        id: paymentRequests.id,
        requestNo: paymentRequests.requestNo,
        partyName: paymentRequests.partyName,
        beneficiaryId: paymentRequests.beneficiaryId,
        accountNumber: paymentRequests.accountNumber,
        bankName: paymentRequests.bankName,
        ifsc: paymentRequests.ifsc,
        amount: paymentRequests.amount,
        fromAccount: paymentRequests.fromAccount,
        category: paymentRequests.paymentAgainst,
        paymentMode: paymentRequests.paymentMode,
        portalLink: paymentRequests.portalLink,
        billFiles: paymentRequests.billFiles,
        uploadInvoice: paymentRequests.uploadInvoice,
        uploadPI: paymentRequests.uploadPI,
        uploadInvoiceAfterPayment: paymentRequests.uploadInvoiceAfterPayment,
        remark: paymentRequests.remark,
        status: paymentRequests.status,
        utrNumber: paymentRequests.utrNumber,
        rejectionReason: paymentRequests.rejectionReason,
        requestedBy: paymentRequests.requestedBy,
        createdAt: paymentRequests.createdAt,
        updatedAt: paymentRequests.updatedAt,
        source: paymentRequests.source,
        sourceId: paymentRequests.sourceId,
        poFile: paymentRequests.poFile,
        fixedExpenseId: fixedExpenses.id,
        fixedExpenseType: fixedExpenses.type,
        tdsPercentage: paymentRequests.tdsPercentage,
        actualTdsDeducted: paymentRequests.actualTdsDeducted,
    };

    async getById(id: number) {
        const rows = await this.db
            .select({
                ...this.mrFields,
                requestedByName: users.name,
                poNumber: purchaseOrders.poNumber,
                vwoNumber: vendorWorkOrders.woNumber,
                poGrandTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                poTotalAmount: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                poTotalGstAmt: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                poTdsPercentage: purchaseOrders.tdsPercentage,
                poTdsAmount: purchaseOrders.tdsAmount,
                poAmountAfterTds: purchaseOrders.amountAfterTds,
                poTotalPaymentRequested: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status != 'rejected'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                poTotalMakerDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'maker_done'), 0)`,
                poTotalPaymentDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'payment_done'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                vwoGrandTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                vwoTotalAmount: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                vwoTotalGstAmt: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                vwoTdsPercentage: vendorWorkOrders.tdsPercentage,
                vwoTdsAmount: vendorWorkOrders.tdsAmount,
                vwoAmountAfterTds: vendorWorkOrders.amountAfterTds,
                vwoTotalPaymentRequested: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status != 'rejected'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                vwoTotalMakerDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status = 'maker_done'), 0)`,
                vwoTotalPaymentDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status = 'payment_done'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
            })
            .from(paymentRequests)
            .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
            .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
            .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
            .leftJoin(fixedExpenses, eq(fixedExpenses.makerId, paymentRequests.id))
            .where(and(eq(paymentRequests.id, id), sql`${paymentRequests.projectId} IS NULL`));

        const mr = rows[0];
        if (!mr) throw new NotFoundException("Maker Request not found");
        return withLegacyPaymentRequestLinks(mr);
    }

    async getByUser(userId: number) {
        const rows = await this.db
            .select({
                ...this.mrFields,
                requestedByName: users.name,
                poNumber: purchaseOrders.poNumber,
                vwoNumber: vendorWorkOrders.woNumber,
            })
            .from(paymentRequests)
            .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
            .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
            .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
            .leftJoin(fixedExpenses, eq(fixedExpenses.makerId, paymentRequests.id))
            .where(and(eq(paymentRequests.requestedBy, userId), sql`${paymentRequests.projectId} IS NULL`))
            .orderBy(desc(paymentRequests.id));
        return withLegacyPaymentRequestLinksList(rows);
    }

    async getAll() {
        const rows = await this.db
            .select({
                ...this.mrFields,
                requestedByName: users.name,
                poNumber: purchaseOrders.poNumber,
                vwoNumber: vendorWorkOrders.woNumber,
            })
            .from(paymentRequests)
            .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
            .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
            .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
            .leftJoin(fixedExpenses, eq(fixedExpenses.makerId, paymentRequests.id))
            .where(sql`${paymentRequests.projectId} IS NULL`)
            .orderBy(desc(paymentRequests.id));
        return withLegacyPaymentRequestLinksList(rows);
    }
}
