import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { users } from "@/db/schemas/";
import { projects } from "@/db/schemas/master/projects.schema";
import { beneficiaries } from "@/db/schemas/operations/beneficiaries.schema";
import { fixedExpenses } from "@/db/schemas/accounts/fixed-expense.schema";
import { fixedExpensesHistory, MR_STATUS_TO_HISTORY_STATUS } from "@/db/schemas/accounts/fixed-expense-history.schema";
import { paymentRequests, type PaymentRequest as OperationPaymentRequest } from "@/db/schemas/operations/payment-requests.schema";
import { tdsReturns } from "@/db/schemas/operations/tds-returns.schema";
import { gst2bReco } from "@/db/schemas/operations/gst2b-reco.schema";
import { employeeImprestTransactions } from "@/db/schemas/shared/employee-imprest-transaction.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { purchaseOrderProducts } from "@/db/schemas/operations/purchase-order-products.schema";
import { vendorWorkOrders } from "@/db/schemas/operations/vendor-work-orders.schema";
import { vendorWorkOrderItems } from "@/db/schemas/operations/vendor-work-order-items.schema";
import { orderExtraCharges } from "@/db/schemas/operations/order-extra-charges.schema";
import { instrumentChequeDetails, paymentInstruments } from "@/db/schemas/tendering/payment-requests.schema";
import { woBasicDetails } from "@/db/schemas/operations/work-order.schema";
import { CHEQUE_STATUSES } from "@/modules/tendering/payment-requests/constants/payment-request-statuses";
import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, ilike, inArray, isNull, like, ne, notInArray, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import {
    getMakerDoneBreakdownKind,
    hasMakerDoneBreakdown,
    isMakerDoneInvoiceRequired,
    parseEmiMakerDoneBreakdown,
    parseMakerDoneBreakdown,
    type EmiMakerDoneBreakdown,
    type MakerDoneBreakdown,
} from "@/modules/accounts/fixed-expenses/helpers/maker-done-breakdown";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";
import { InsurancePolicyService } from "@/modules/insurance/insurance-policy.service";
import { CashFlowService } from "@/modules/operations/cash-flows/cash-flow.service";
import { insurancePayloadSchema, insurancePolicySchema, type InsurancePayload } from "@/modules/insurance/zod/insurance-policy.schema";
import { OperationNotificationService } from "@/modules/operations/operation-notification.service";
import { computeTdsDeducted } from "./helpers/tds-calculator";
import { getIstDateKey } from "@/utils/ist-date";
import { syncLinkedInstruments } from "./helpers/payment-instrument-sync.helper";
import { resolvePaymentRequestLinkFromBody, withLegacyPaymentRequestLinks, withLegacyPaymentRequestLinksList } from "./helpers/payment-request-link";
import { wrapPaginatedResponse } from "@/utils/responseWrapper";
import type { PaymentRequestCountsQuery, PaymentRequestListQuery, PaymentRequestTab } from "./dto/payment-request-query.dto";

export { computeTdsDeducted };

export interface PaymentRequestConstraintInput {
    projectId?: number | null;
    paymentAgainst?: string | null;
    purchaseOrderId?: number | null;
    vendorWorkOrderId?: number | null;
    amount: number;
}

export interface PaymentRequestConstraintOptions {
    /** When true, the linked PO/VWO must already be approved. Used for BI cheque creation. */
    requireApprovedOrder?: boolean;
}

export interface PaymentRequestConstraintResult {
    orderApproved: boolean | null;
    tdsPercentage: number | null;
}

const CHEQUE_EXCLUDED_STATUSES = [CHEQUE_STATUSES.ACCOUNTS_FORM_REJECTED, CHEQUE_STATUSES.CANCELLED_TORN, CHEQUE_STATUSES.CANCELLED];

export type DocumentTdsReturn = {
    projectId: number;
    source: "po" | "vwo";
    sourceId: number;
    prId: number;
    tdsAmount: string;
};

type PaymentRequestViewer = {
    id?: number | null;
    role?: string | null;
    teamId?: number | null;
};

@Injectable()
export class PaymentRequestService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
        private readonly insurancePolicyService: InsurancePolicyService,
        private readonly notifications: OperationNotificationService,
        private readonly cashFlowService: CashFlowService
    ) {}

    /** Sum of active BI cheque instruments (maker_request_id IS NULL) linked to a PO/VWO. */
    private async sumActiveBiChequesForOrder(linkage: { purchaseOrderId?: number; vendorWorkOrderId?: number }): Promise<number> {
        const conditions = [
            eq(paymentInstruments.instrumentType, "Cheque"),
            isNull(paymentInstruments.makerRequestId),
            notInArray(paymentInstruments.status, CHEQUE_EXCLUDED_STATUSES),
        ];

        if (linkage.purchaseOrderId != null) {
            conditions.push(eq(instrumentChequeDetails.purchaseOrderId, linkage.purchaseOrderId));
        } else if (linkage.vendorWorkOrderId != null) {
            conditions.push(eq(instrumentChequeDetails.vendorWorkOrderId, linkage.vendorWorkOrderId));
        } else {
            return 0;
        }

        const [row] = await this.db
            .select({ total: sql<number>`COALESCE(SUM(${paymentInstruments.amount}::numeric), 0)` })
            .from(paymentInstruments)
            .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .where(and(...conditions));

        return Number(row?.total ?? 0);
    }

    /**
     * Shared guards for creating payment requests:
     * - WC insurance gate (ops create + BI cheque create)
     * - PO/VWO approval gate (only when requireApprovedOrder is set, e.g. BI cheque)
     * - PO/VWO remaining limit, counting both ops payment requests and active BI cheques
     */
    async validatePaymentRequestConstraints(input: PaymentRequestConstraintInput, options: PaymentRequestConstraintOptions = {}): Promise<PaymentRequestConstraintResult> {
        const { paymentAgainst, purchaseOrderId, vendorWorkOrderId, amount } = input;
        const requireApprovedOrder = options.requireApprovedOrder === true;

        if (purchaseOrderId != null && vendorWorkOrderId != null) {
            throw new BadRequestException("Payment request cannot reference both a Purchase Order and a Vendor Work Order");
        }

        if (requireApprovedOrder) {
            if (paymentAgainst === "po" && purchaseOrderId == null) {
                throw new BadRequestException("Purchase Order is required for a PO payment request");
            }
            if (paymentAgainst === "vwo" && vendorWorkOrderId == null) {
                throw new BadRequestException("Vendor Work Order is required for a Work Order payment request");
            }
        }

        // Validate against PO grand total
        if (purchaseOrderId != null) {
            const [po] = await this.db
                .select({
                    id: purchaseOrders.id,
                    poApproved: purchaseOrders.poApproved,
                    tdsPercentage: purchaseOrders.tdsPercentage,
                })
                .from(purchaseOrders)
                .where(eq(purchaseOrders.id, purchaseOrderId))
                .limit(1);

            if (!po) {
                throw new NotFoundException("Purchase Order not found");
            }

            if (requireApprovedOrder && po.poApproved !== true) {
                throw new BadRequestException("Purchase Order must be approved before creating a cheque payment request.");
            }

            const [productRow] = await this.db
                .select({ total: sql<number>`COALESCE(SUM(total_amount::numeric), 0)` })
                .from(purchaseOrderProducts)
                .where(eq(purchaseOrderProducts.purchaseOrderId, purchaseOrderId));
            const [extraRow] = await this.db
                .select({ total: sql<number>`COALESCE(SUM(total_amount::numeric), 0)` })
                .from(orderExtraCharges)
                .where(eq(orderExtraCharges.purchaseOrderId, purchaseOrderId));
            const poGrandTotal = Number(productRow?.total ?? 0) + Number(extraRow?.total ?? 0);

            const [opsSumRow] = await this.db
                .select({ total: sql<number>`COALESCE(SUM(amount::numeric), 0)` })
                .from(paymentRequests)
                .where(and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrderId), ne(paymentRequests.status, "rejected")));
            const existingSum = Number(opsSumRow?.total ?? 0) + (await this.sumActiveBiChequesForOrder({ purchaseOrderId }));
            const requestedAmount = Number(amount ?? 0);

            if (existingSum + requestedAmount > poGrandTotal) {
                throw new BadRequestException(
                    `Payment request amount (${requestedAmount}) exceeds remaining PO limit. ` + `Available: ${poGrandTotal - existingSum}, Already used: ${existingSum}`
                );
            }

            return {
                orderApproved: po.poApproved === true,
                tdsPercentage: po.tdsPercentage ? Number(po.tdsPercentage) : null,
            };
        }

        // Validate against VWO grand total
        if (vendorWorkOrderId != null) {
            const [wo] = await this.db
                .select({
                    id: vendorWorkOrders.id,
                    woApproved: vendorWorkOrders.woApproved,
                    tdsPercentage: vendorWorkOrders.tdsPercentage,
                })
                .from(vendorWorkOrders)
                .where(eq(vendorWorkOrders.id, vendorWorkOrderId))
                .limit(1);

            if (!wo) {
                throw new NotFoundException("Vendor Work Order not found");
            }

            if (requireApprovedOrder && wo.woApproved !== true) {
                throw new BadRequestException("Vendor Work Order must be approved before creating a cheque payment request.");
            }

            const [itemRow] = await this.db
                .select({ total: sql<number>`COALESCE(SUM(total_amount::numeric), 0)` })
                .from(vendorWorkOrderItems)
                .where(eq(vendorWorkOrderItems.vendorWorkOrderId, vendorWorkOrderId));
            const [extraRow] = await this.db
                .select({ total: sql<number>`COALESCE(SUM(total_amount::numeric), 0)` })
                .from(orderExtraCharges)
                .where(eq(orderExtraCharges.vendorWorkOrderId, vendorWorkOrderId));
            const woGrandTotal = Number(itemRow?.total ?? 0) + Number(extraRow?.total ?? 0);

            const [opsSumRow] = await this.db
                .select({ total: sql<number>`COALESCE(SUM(amount::numeric), 0)` })
                .from(paymentRequests)
                .where(and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrderId), ne(paymentRequests.status, "rejected")));
            const existingSum = Number(opsSumRow?.total ?? 0) + (await this.sumActiveBiChequesForOrder({ vendorWorkOrderId }));
            const requestedAmount = Number(amount ?? 0);

            if (existingSum + requestedAmount > woGrandTotal) {
                throw new BadRequestException(
                    `Payment request amount (${requestedAmount}) exceeds remaining WO limit. ` + `Available: ${woGrandTotal - existingSum}, Already used: ${existingSum}`
                );
            }

            return {
                orderApproved: wo.woApproved === true,
                tdsPercentage: wo.tdsPercentage ? Number(wo.tdsPercentage) : null,
            };
        }

        return { orderApproved: null, tdsPercentage: null };
    }

    async generateNumber(projectName?: string) {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const from = month >= 4 ? year.toString().slice(-2) : (year - 1).toString().slice(-2);
        const to = ((Number.parseInt(from) + 1) % 100).toString().padStart(2, "0");
        const fy = `${from}${to}`;

        const sanitizedName = projectName ? this.sanitizeProjectName(projectName) : "PROJECT";
        const prefix = `VE/${sanitizedName}/${fy}`;

        const last = await this.db
            .select({ id: paymentRequests.id, requestNo: paymentRequests.requestNo })
            .from(paymentRequests)
            .where(like(paymentRequests.requestNo, `VE/%/${fy}/PR%`))
            .orderBy(desc(paymentRequests.id));

        let next = 1;
        if (last[0]?.requestNo) {
            const match = RegExp(/PR(\d{4})$/).exec(last[0].requestNo);
            if (match) next = parseInt(match[1]) + 1;
        }

        return `${prefix}/PR${next.toString().padStart(4, "0")}`;
    }

    async create(body: any, userId: number) {
        if (body.paymentMode === "CHEQUE") {
            throw new BadRequestException("Payment Cheque requests must be created through the BI Payment Request endpoint, not Operations payment requests.");
        }
        const requestNo = body.requestNo || (await this.generateNumber(body.projectName));
        const link = resolvePaymentRequestLinkFromBody(body);

        const { orderApproved, tdsPercentage } = await this.validatePaymentRequestConstraints({
            projectId: body.projectId,
            paymentAgainst: body.paymentAgainst,
            purchaseOrderId: body.purchaseOrderId,
            vendorWorkOrderId: body.vendorWorkOrderId,
            amount: Number(body.amount ?? 0),
        });

        // Determine initial status based on PO/VWO approval
        const initialStatus = orderApproved === false ? "po_approval_pending" : "pending";

        const insurance = this.parseInsurancePayload(body.insurance);

        const pr = await this.db.transaction(async tx => {
            const [created] = await tx
                .insert(paymentRequests)
                .values({
                    projectId: body.projectId || null,
                    beneficiaryId: body.beneficiaryId || null,
                    requestNo,
                    partyName: body.partyName,
                    accountNumber: body.accountNumber,
                    bankName: body.bankName,
                    ifsc: body.ifsc,
                    amount: body.amount?.toString(),
                    fromAccount: body.fromAccount || (body.projectId && (body.paymentMode === "BANK_TRANSFER" || !body.paymentMode) ? "AU_8316" : null),
                    paymentAgainst: body.paymentAgainst,
                    purchaseInvoiceId: body.purchaseInvoiceId,
                    source: link?.source ?? null,
                    sourceId: link?.sourceId ?? null,
                    uploadedInvoiceFile: body.uploadedInvoiceFile,
                    poFile: body.poFile,
                    paymentMode: body.paymentMode || "BANK_TRANSFER",
                    portalLink: body.portalLink || null,
                    billFiles: body.billFiles || [],
                    remark: body.remark,
                    status: initialStatus,
                    tdsPercentage: tdsPercentage?.toString() ?? null,
                    requestedBy: userId,
                })
                .returning();

            if (insurance && body.paymentAgainst === "insurance" && body.projectId) {
                if (insurance.insurancePolicyId) {
                    await this.insurancePolicyService.addPaymentLink(tx, insurance.insurancePolicyId, created.id, "renewal", userId);
                } else {
                    await this.insurancePolicyService.createFromPaymentRequest(tx, insurance, created.id, body.projectId, userId);
                }
            }

            return created;
        });

        this.logger.info(`Payment Request created: ${requestNo}`);

        if (pr.projectId) {
            const prAmount = Number(pr.amount);
            const tdsAmt = tdsPercentage ? (prAmount * tdsPercentage) / 100 : undefined;
            await this.cashFlowService
                .create({
                    projectId: pr.projectId,
                    eventType: "payment_requested",
                    amount: prAmount.toString(),
                    direction: "outflow",
                    referenceType: "payment_request",
                    referenceId: pr.id,
                    referenceNo: requestNo ?? `PR #${pr.id}`,
                    tdsPercentage: tdsPercentage?.toString(),
                    tdsAmount: tdsAmt?.toString(),
                    remark: `Payment requested against ${pr.paymentAgainst}`,
                    createdBy: userId,
                })
                .catch(err => this.logger.warn(`Cash flow creation failed for PR #${pr.id}: ${err}`));
        }

        // Use the requestNo stored in the DB (not the transient local value)
        const [storedPr] = await this.db.select({ requestNo: paymentRequests.requestNo }).from(paymentRequests).where(eq(paymentRequests.id, pr.id)).limit(1);

        // Fire-and-forget WhatsApp notification (skip for po_approval_pending)
        if (initialStatus !== "po_approval_pending") {
            this.notifications
                .notifyNewPaymentRequest({
                    requestNo: storedPr?.requestNo ?? pr.requestNo ?? "",
                    amount: pr.amount ?? 0,
                    partyName: pr.partyName ?? null,
                    portalLink: pr.portalLink ?? null,
                    requestedBy: userId,
                    category: pr.paymentAgainst ?? "",
                })
                .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));
        }

        return withLegacyPaymentRequestLinks(pr);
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

    async update(id: number, body: any) {
        const existing = await this.db
            .select()
            .from(paymentRequests)
            .where(eq(paymentRequests.id, id))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Payment Request not found");

        const editableStatuses = ["pending", "po_approval_pending", "rejected"];
        if (!editableStatuses.includes(existing.status)) {
            throw new BadRequestException(`This payment request is "${existing.status}". Revert it to Pending before editing it.`);
        }

        const link = resolvePaymentRequestLinkFromBody(body);

        const updated = (
            await this.db
                .update(paymentRequests)
                .set({
                    // Only touch the beneficiary link when the client actually sent it,
                    // so an incomplete form cannot silently unlink the beneficiary.
                    ...(body.beneficiaryId !== undefined ? { beneficiaryId: body.beneficiaryId || null } : {}),
                    partyName: body.partyName,
                    accountNumber: body.accountNumber,
                    bankName: body.bankName,
                    ifsc: body.ifsc,
                    amount: body.amount?.toString(),
                    ...(body.fromAccount !== undefined ? { fromAccount: body.fromAccount || null } : {}),
                    paymentAgainst: body.paymentAgainst,
                    purchaseInvoiceId: body.purchaseInvoiceId,
                    ...(link !== undefined ? link : {}),
                    uploadedInvoiceFile: body.uploadedInvoiceFile,
                    poFile: body.poFile,
                    paymentMode: body.paymentMode,
                    portalLink: body.portalLink || null,
                    billFiles: body.billFiles,
                    remark: body.remark,
                    updatedAt: new Date(),
                })
                .where(eq(paymentRequests.id, id))
                .returning()
        )[0];

        return withLegacyPaymentRequestLinks(updated);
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
            .where(eq(paymentRequests.id, id))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Payment Request not found");

        const hasAmount = body.amount !== undefined && body.amount !== null && String(body.amount).trim() !== "";
        const parsedAmount = hasAmount ? Number(body.amount) : undefined;
        if (hasAmount && (!Number.isFinite(parsedAmount) || (parsedAmount as number) < 0)) {
            throw new BadRequestException("Amount must be a non-negative number");
        }

        const validTransitions: Record<string, string[]> = {
            // pending / maker_done / rejected can move back and forth; a paid
            // request is final and cannot be reverted.
            pending: ["maker_done", "rejected"],
            po_approval_pending: ["pending", "rejected"],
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
        // Only fixed-expense requests (no project/PO/VWO) can match.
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

        // For breakdown categories the Total becomes the request amount (except
        // fixed-amount expenses, which keep their existing fixed amount); other
        // requests keep the existing optional-amount behaviour.
        const resolvedAmount = breakdownTotalAmount
            ? isFixedAmountBreakdown
                ? Number(existing.amount ?? 0).toFixed(2)
                : breakdownTotalAmount
            : hasAmount
              ? (parsedAmount as number).toFixed(2)
              : undefined;

        const persisted = await this.db.transaction(async tx => {
            const tdsCapSet: { actualTdsDeducted?: string } = {};
            let tdsReturn: DocumentTdsReturn | null = null;

            const computeDocumentTds = async (
                tdsPercentage: string | null,
                tdsAmount: string | null,
                usedFilter: SQL,
                source: "po" | "vwo",
                sourceId: number
            ): Promise<{ actualTdsDeducted?: string; tdsReturn?: DocumentTdsReturn }> => {
                if (tdsAmount == null) return {};

                const [{ used, paid }] = await tx
                    .select({
                        used: sql<string>`COALESCE(SUM(${paymentRequests.actualTdsDeducted}::numeric), 0)`,
                        paid: sql<string>`COALESCE(SUM(${paymentRequests.amount}::numeric), 0)`,
                    })
                    .from(paymentRequests)
                    .where(and(usedFilter, eq(paymentRequests.status, "payment_done"), ne(paymentRequests.id, existing.id)));

                // Use the amount confirmed in this request when one was supplied;
                // `existing.amount` would be the pre-update value.
                const effectiveAmount = hasAmount ? (parsedAmount as number) : Number(existing.amount ?? 0);
                const actualTds = computeTdsDeducted(effectiveAmount, Number(tdsPercentage ?? 0), Number(tdsAmount), Number(used), Number(paid));
                // Always persist the capped value (including 0) whenever the
                // document has a TDS budget, so the UI can distinguish "cap
                // exhausted / no TDS due" from "never computed".
                const result: { actualTdsDeducted?: string; tdsReturn?: DocumentTdsReturn } = {
                    actualTdsDeducted: actualTds.toFixed(2),
                };
                if (actualTds > 0 && existing.projectId != null) {
                    result.tdsReturn = {
                        projectId: existing.projectId,
                        source,
                        sourceId,
                        prId: existing.id,
                        tdsAmount: actualTds.toFixed(2),
                    };
                }
                return result;
            };

            if (body.status === "payment_done" && existing.source === "po" && existing.sourceId != null) {
                const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, existing.sourceId)).for("update");

                if (po) {
                    const result = await computeDocumentTds(
                        po.tdsPercentage,
                        po.tdsAmount,
                        sql`${paymentRequests.source} = 'po' AND ${paymentRequests.sourceId} = ${existing.sourceId}`,
                        "po",
                        existing.sourceId
                    );
                    if (result.actualTdsDeducted !== undefined) tdsCapSet.actualTdsDeducted = result.actualTdsDeducted;
                    if (result.tdsReturn) tdsReturn = result.tdsReturn;
                }
            } else if (body.status === "payment_done" && existing.source === "vwo" && existing.sourceId != null) {
                const [wo] = await tx.select().from(vendorWorkOrders).where(eq(vendorWorkOrders.id, existing.sourceId)).for("update");

                if (wo) {
                    const result = await computeDocumentTds(
                        wo.tdsPercentage,
                        wo.tdsAmount,
                        sql`${paymentRequests.source} = 'vwo' AND ${paymentRequests.sourceId} = ${existing.sourceId}`,
                        "vwo",
                        existing.sourceId
                    );
                    if (result.actualTdsDeducted !== undefined) tdsCapSet.actualTdsDeducted = result.actualTdsDeducted;
                    if (result.tdsReturn) tdsReturn = result.tdsReturn;
                }
            }

            const updated = (
                await tx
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
                        ...tdsCapSet,
                    })
                    .where(eq(paymentRequests.id, id))
                    .returning()
            )[0];

            await syncLinkedInstruments(tx, id, body, updated.updatedAt);

            if (resolvedAmount) {
                // Fixed expenses are created with amount 0 when variable; the amount
                // is filled in when the maker confirms. Keep the expense in sync,
                // but never let a rolled-over (older) cycle overwrite the template
                // amount owned by the current cycle.
                const [cycle] = await tx
                    .select({ id: fixedExpensesHistory.id, expenseId: fixedExpensesHistory.expenseId })
                    .from(fixedExpensesHistory)
                    .where(eq(fixedExpensesHistory.makerId, id))
                    .limit(1);
                if (cycle) {
                    const [newer] = await tx
                        .select({ id: fixedExpensesHistory.id })
                        .from(fixedExpensesHistory)
                        .where(and(eq(fixedExpensesHistory.expenseId, cycle.expenseId), gt(fixedExpensesHistory.id, cycle.id)))
                        .limit(1);
                    if (!newer) {
                        await tx
                            .update(fixedExpenses)
                            .set({ amount: resolvedAmount, updatedAt: new Date() })
                            .where(eq(fixedExpenses.id, cycle.expenseId));
                    }
                } else {
                    await tx.update(fixedExpenses).set({ amount: resolvedAmount, updatedAt: new Date() }).where(eq(fixedExpenses.makerId, id));
                }
            }

            await this.syncFixedExpenseHistory(tx, id, body.status, updatedBy, resolvedAmount, breakdown, emiBreakdown);

            if (tdsReturn) {
                const tdsReturnDate = getIstDateKey();
                // Upsert on pr_id: a reverted request can still have its old TDS row,
                // and re-completing payment must refresh it with the current amount.
                await tx
                    .insert(tdsReturns)
                    .values({ ...tdsReturn, tdsReturnDate })
                    .onConflictDoUpdate({
                        target: tdsReturns.prId,
                        set: {
                            projectId: tdsReturn.projectId,
                            source: tdsReturn.source,
                            sourceId: tdsReturn.sourceId,
                            tdsAmount: tdsReturn.tdsAmount,
                            tdsReturnDate,
                        },
                    });
            }

            // Fixed-expense breakdown requests have no project/PO/VWO, so their
            // GST reco and TDS return rows are created here at Payment Done.
            if (
                body.status === "payment_done" &&
                existing.projectId == null &&
                existing.source !== "po" &&
                existing.source !== "vwo" &&
                linkedExpense != null &&
                hasMakerDoneBreakdown(linkedExpense.type)
            ) {
                const [linkedHistory] = await tx
                    .select({
                        id: fixedExpensesHistory.id,
                        expenseId: fixedExpensesHistory.expenseId,
                        gstAmount: fixedExpensesHistory.gstAmount,
                    })
                    .from(fixedExpensesHistory)
                    .where(eq(fixedExpensesHistory.makerId, id))
                    .limit(1);

                if (linkedHistory) {
                    const paymentDate = getIstDateKey();
                    const now = new Date();

                    if (linkedHistory.gstAmount != null && Number(linkedHistory.gstAmount) > 0) {
                        const [existingGst] = await tx
                            .select({ id: gst2bReco.id })
                            .from(gst2bReco)
                            .where(and(eq(gst2bReco.source, "fixed_expense_history"), eq(gst2bReco.sourceId, linkedHistory.id)))
                            .limit(1);

                        if (existingGst) {
                            await tx
                                .update(gst2bReco)
                                .set({
                                    invoiceDate: paymentDate,
                                    invoiceUploadedAt: now,
                                    gstAmount: linkedHistory.gstAmount,
                                })
                                .where(eq(gst2bReco.id, existingGst.id));
                        } else {
                            await tx.insert(gst2bReco).values({
                                projectId: null,
                                source: "fixed_expense_history",
                                sourceId: linkedHistory.id,
                                invoiceId: null,
                                invoiceDate: paymentDate,
                                invoiceUploadedAt: now,
                                gstAmount: linkedHistory.gstAmount,
                            });
                        }
                    }

                    const tdsAmount = updated.actualTdsDeducted;
                    if (tdsAmount != null && Number(tdsAmount) > 0) {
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

            if (existing.paymentAgainst != null && body.status === "payment_done" && ["imprest", "others"].includes(existing.paymentAgainst)) {
                await this.creditImprestForPaymentRequest(tx, existing);
            }

            this.logger.info(`Payment Request #${id} status updated to "${body.status}"`);

            return withLegacyPaymentRequestLinks(updated);
        });

        // Side effects run only after the transaction has committed. A failed
        // cash-flow insert must not be able to poison the still-open transaction
        // (Postgres aborts the whole transaction on any failed statement, even
        // when the JS error is caught), and notifications must not fire for a
        // rolled-back status change.
        if (body.status === "payment_done") {
            this.notifications
                .notifyPaymentDone({
                    requestNo: existing.requestNo ?? undefined,
                    amount: persisted.amount ?? 0,
                    partyName: persisted.partyName ?? null,
                    portalLink: persisted.portalLink ?? null,
                    utrNumber: persisted.utrNumber ?? null,
                    requestedBy: existing.requestedBy ?? 0,
                    category: existing.paymentAgainst ?? "",
                })
                .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));

            if (existing.projectId) {
                const tdsPct = existing.tdsPercentage ? Number(existing.tdsPercentage).toString() : undefined;
                const tdsAmt = existing.tdsPercentage ? (Number(existing.amount) * Number(existing.tdsPercentage)) / 100 : 0;
                await this.cashFlowService
                    .create({
                        projectId: existing.projectId,
                        eventType: "payment_paid",
                        amount: Number(persisted.amount).toString(),
                        direction: "outflow",
                        referenceType: "payment_request",
                        referenceId: existing.id,
                        referenceNo: existing.requestNo ?? `PR #${existing.id}`,
                        tdsPercentage: tdsPct,
                        tdsAmount: tdsAmt.toString(),
                        remark: `Payment done. UTR: ${persisted.utrNumber ?? "N/A"}`,
                        createdBy: existing.requestedBy ?? 0,
                    })
                    .catch(err => this.logger.warn(`Cash flow creation failed for payment_paid PR #${existing.id}: ${err}`));
            }
        }

        if (body.status === "rejected") {
            this.notifications
                .notifyRejection({
                    requestNo: existing.requestNo ?? undefined,
                    amount: persisted.amount ?? 0,
                    partyName: persisted.partyName ?? null,
                    portalLink: persisted.portalLink ?? null,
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
                    amount: persisted.amount ?? 0,
                    partyName: persisted.partyName ?? null,
                    portalLink: persisted.portalLink ?? null,
                    requestedBy: existing.requestedBy ?? 0,
                    category: existing.paymentAgainst ?? "",
                })
                .catch(err => this.logger.warn(`WhatsApp notification failed: ${err}`));

            if (existing.projectId) {
                const tdsPct = existing.tdsPercentage ? Number(existing.tdsPercentage).toString() : undefined;
                const tdsAmt = existing.tdsPercentage ? (Number(existing.amount) * Number(existing.tdsPercentage)) / 100 : 0;
                await this.cashFlowService
                    .create({
                        projectId: existing.projectId,
                        eventType: "payment_approved",
                        amount: Number(persisted.amount).toString(),
                        direction: "outflow",
                        referenceType: "payment_request",
                        referenceId: existing.id,
                        referenceNo: existing.requestNo ?? `PR #${existing.id}`,
                        tdsPercentage: tdsPct,
                        tdsAmount: tdsAmt.toString(),
                        remark: `Payment approved by maker for ${existing.paymentAgainst}`,
                        createdBy: existing.requestedBy ?? 0,
                    })
                    .catch(err => this.logger.warn(`Cash flow creation failed for payment_approved PR #${existing.id}: ${err}`));
            }
        }

        return persisted;
    }

    /**
     * Credits the beneficiary's imprest (employee_imprest_transactions) when an
     * imprest-category payment request is marked payment_done.
     *
     * Requires an explicit user link via the beneficiary record (beneficiary.user_id).
     * No name matching — name differences between the beneficiary and the user table
     * are intentionally left unresolved; if there is no link, the credit is skipped.
     */
    private async creditImprestForPaymentRequest(tx: DbInstance, existing: OperationPaymentRequest) {
        const userId = await this.resolveImprestUserId(tx, existing);

        if (userId == null) {
            this.logger.warn(`Imprest credit skipped for payment request #${existing.id} (${existing.requestNo}): no linked user for beneficiary`);
            return;
        }

        const [user] = await tx.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, userId)).limit(1);

        if (!user) {
            this.logger.warn(`Imprest credit skipped for payment request #${existing.id}: linked user #${userId} not found`);
            return;
        }

        await tx.insert(employeeImprestTransactions).values({
            userId: user.id,
            txnDate: new Date().toISOString().split("T")[0],
            teamMemberName: user.name,
            amount: Math.round(Number(existing.amount) || 0),
            projectName: `${existing.requestNo ?? `PR #${existing.id}`} (${existing.paymentAgainst} Maker)`,
            createdAt: new Date(),
            updatedAt: new Date(),
        });

        this.logger.info(`Imprest credited ${existing.amount} to user #${user.id} (${user.name}) for payment request #${existing.id} (${existing.requestNo})`);
    }

    private async resolveImprestUserId(tx: DbInstance, existing: OperationPaymentRequest): Promise<number | null> {
        if (existing.beneficiaryId == null) return null;

        const [ben] = await tx.select({ userId: beneficiaries.userId }).from(beneficiaries).where(eq(beneficiaries.id, existing.beneficiaryId)).limit(1);

        if (ben?.userId == null) {
            this.logger.warn(`Imprest credit: beneficiary #${existing.beneficiaryId} has no linked user`);
            return null;
        }

        return ben.userId;
    }

    /**
     * A revert can only move a request *backwards* to a status it has already
     * passed through. Anything else is either a no-op (same status) or a silent
     * forward jump that bypasses Maker Done / Payment Done.
     */
    private readonly revertTargets: Record<string, string[]> = {
        maker_done: ["pending", "rejected"],
        rejected: ["pending", "maker_done"],
    };

    async revertStatus(id: number, body: { status: string; remark: string }, updatedBy?: number) {
        const existing = await this.db
            .select()
            .from(paymentRequests)
            .where(eq(paymentRequests.id, id))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Payment Request not found");

        const allowedTargets = this.revertTargets[existing.status];
        if (!allowedTargets) {
            throw new BadRequestException(`Cannot revert from "${existing.status}". Only rejected or maker_done can be reverted.`);
        }
        if (!allowedTargets.includes(body.status)) {
            throw new BadRequestException(`Cannot revert from "${existing.status}" to "${body.status}". Allowed: ${allowedTargets.join(", ")}.`);
        }

        return await this.db.transaction(async tx => {
            const updated = (
                await tx
                    .update(paymentRequests)
                    .set({
                        status: body.status,
                        remark: body.remark,
                        utrNumber: existing.status === "payment_done" ? null : existing.utrNumber,
                        rejectionReason: existing.status === "rejected" ? null : existing.rejectionReason,
                        // Only PO/VWO requests accrue TDS through the payment flow; a
                        // fixed-expense maker request keeps the TDS captured at Maker Done.
                        actualTdsDeducted: existing.status === "payment_done" && (existing.source === "po" || existing.source === "vwo") ? "0.00" : existing.actualTdsDeducted,
                        updatedAt: new Date(),
                    })
                    .where(eq(paymentRequests.id, id))
                    .returning()
            )[0];

            this.logger.info(`Payment Request #${id} reverted from "${existing.status}" to "${body.status}"`);

            if (existing.status === "payment_done") {
                // The payment is being undone, so its TDS entry must not survive.
                // It is re-created (upserted) when the request is marked paid again.
                await tx.delete(tdsReturns).where(eq(tdsReturns.prId, id));

                // Fixed-expense GST reco rows are keyed by the cycle history row;
                // PO/VWO rows have a different source and stay untouched.
                const [linkedHistory] = await tx.select({ id: fixedExpensesHistory.id }).from(fixedExpensesHistory).where(eq(fixedExpensesHistory.makerId, id)).limit(1);
                if (linkedHistory) {
                    await tx.delete(gst2bReco).where(and(eq(gst2bReco.source, "fixed_expense_history"), eq(gst2bReco.sourceId, linkedHistory.id)));
                }
            }

            await this.syncFixedExpenseHistory(tx, id, body.status, updatedBy);

            return withLegacyPaymentRequestLinks(updated);
        });
    }

    /**
     * Mirror a payment request status onto the linked fixed expense's workflow
     * row. Project payment requests have no linked expense, so they are skipped.
     */
    private async syncFixedExpenseHistory(
        tx: DbInstance,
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
        const [linked] = await tx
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
            const [newer] = await tx
                .select({ id: fixedExpensesHistory.id })
                .from(fixedExpensesHistory)
                .where(and(eq(fixedExpensesHistory.expenseId, linked.expenseId), gt(fixedExpensesHistory.id, linked.id)))
                .limit(1);
            if (newer) return;
        }

        await tx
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
            .where(eq(paymentRequests.id, id))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Payment Request not found");

        const updated = (
            await this.db
                .update(paymentRequests)
                .set({
                    uploadInvoiceAfterPayment: files,
                    updatedAt: new Date(),
                })
                .where(eq(paymentRequests.id, id))
                .returning()
        )[0];

        this.logger.info(`Invoice after payment uploaded for Request #${id}`);
        return withLegacyPaymentRequestLinks(updated);
    }

    private readonly prFields = {
        id: paymentRequests.id,
        projectId: paymentRequests.projectId,
        beneficiaryId: paymentRequests.beneficiaryId,
        requestNo: paymentRequests.requestNo,
        partyName: paymentRequests.partyName,
        accountNumber: paymentRequests.accountNumber,
        bankName: paymentRequests.bankName,
        ifsc: paymentRequests.ifsc,
        amount: paymentRequests.amount,
        fromAccount: paymentRequests.fromAccount,
        paymentAgainst: paymentRequests.paymentAgainst,
        purchaseInvoiceId: paymentRequests.purchaseInvoiceId,
        source: paymentRequests.source,
        sourceId: paymentRequests.sourceId,
        uploadedInvoiceFile: paymentRequests.uploadedInvoiceFile,
        poFile: paymentRequests.poFile,
        paymentMode: paymentRequests.paymentMode,
        portalLink: paymentRequests.portalLink,
        billFiles: paymentRequests.billFiles,
        uploadInvoice: paymentRequests.uploadInvoice,
        uploadPI: paymentRequests.uploadPI,
        uploadInvoiceAfterPayment: paymentRequests.uploadInvoiceAfterPayment,
        remark: paymentRequests.remark,
        utrNumber: paymentRequests.utrNumber,
        rejectionReason: paymentRequests.rejectionReason,
        status: paymentRequests.status,
        tdsPercentage: paymentRequests.tdsPercentage,
        actualTdsDeducted: paymentRequests.actualTdsDeducted,
        requestedBy: paymentRequests.requestedBy,
        createdAt: paymentRequests.createdAt,
        updatedAt: paymentRequests.updatedAt,
        piCategory: purchaseInvoices.category,
        piPartyName: purchaseInvoices.partyName,
        piValuePreGst: purchaseInvoices.valuePreGst,
        piGstAmount: purchaseInvoices.gstAmount,
        piInvoiceDate: purchaseInvoices.invoiceDate,
        piInvoiceFile: purchaseInvoices.invoiceFile,
    };

    async getById(id: number) {
        const rows = await this.db
            .select({
                ...this.prFields,
                requestedByName: users.name,
                projectName: projects.projectName,
                poNumber: purchaseOrders.poNumber,
                vwoNumber: vendorWorkOrders.woNumber,
                poTotalAmount: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                poTotalGstAmt: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                poGrandTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM purchase_order_products WHERE purchase_order_id = ${purchaseOrders.id}), 0) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE purchase_order_id = ${purchaseOrders.id}), 0)`,
                poTdsPercentage: purchaseOrders.tdsPercentage,
                poTdsAmount: purchaseOrders.tdsAmount,
                poAmountAfterTds: purchaseOrders.amountAfterTds,
                poTdsAlreadyDeducted: sql<number>`COALESCE((SELECT SUM(pr_other.actual_tds_deducted::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'po' AND pr_other.source_id = ${purchaseOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                poOtherPaidAmount: sql<number>`COALESCE((SELECT SUM(pr_other.amount::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'po' AND pr_other.source_id = ${purchaseOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                poTotalPaymentRequested: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status != 'rejected'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                poTotalMakerDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'maker_done'), 0)`,
                poTotalPaymentDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'po' AND source_id = ${purchaseOrders.id} AND status = 'payment_done'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.purchase_order_id = ${purchaseOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                vwoTotalAmount: sql<number>`COALESCE((SELECT SUM(taxable_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(taxable_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                vwoTotalGstAmt: sql<number>`COALESCE((SELECT SUM(gst_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(gst_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                vwoGrandTotal: sql<number>`COALESCE((SELECT SUM(total_amount::numeric) FROM vendor_work_order_items WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0) + COALESCE((SELECT SUM(total_amount::numeric) FROM order_extra_charges WHERE vendor_work_order_id = ${vendorWorkOrders.id}), 0)`,
                vwoTdsPercentage: vendorWorkOrders.tdsPercentage,
                vwoTdsAmount: vendorWorkOrders.tdsAmount,
                vwoAmountAfterTds: vendorWorkOrders.amountAfterTds,
                vwoTdsAlreadyDeducted: sql<number>`COALESCE((SELECT SUM(pr_other.actual_tds_deducted::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'vwo' AND pr_other.source_id = ${vendorWorkOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                vwoOtherPaidAmount: sql<number>`COALESCE((SELECT SUM(pr_other.amount::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'vwo' AND pr_other.source_id = ${vendorWorkOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                vwoTotalPaymentRequested: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status != 'rejected'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                vwoTotalMakerDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status = 'maker_done'), 0)`,
                vwoTotalPaymentDone: sql<number>`COALESCE((SELECT SUM(amount::numeric) FROM project_payment_requests WHERE source = 'vwo' AND source_id = ${vendorWorkOrders.id} AND status = 'payment_done'), 0) + COALESCE((SELECT SUM(pi.amount::numeric) FROM payment_instruments pi JOIN instrument_cheque_details icd ON icd.instrument_id = pi.id WHERE pi.instrument_type = 'Cheque' AND pi.maker_request_id IS NULL AND icd.vendor_work_order_id = ${vendorWorkOrders.id} AND pi.status NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')), 0)`,
                fixedExpenseId: fixedExpenses.id,
                fixedExpenseAmountType: fixedExpenses.amountType,
                fixedExpenseType: fixedExpenses.type,
                basicAmount: fixedExpensesHistory.basicAmount,
                gstPercentage: fixedExpensesHistory.gstPercentage,
                gstAmount: fixedExpensesHistory.gstAmount,
                principalAmount: fixedExpensesHistory.principalAmount,
                interestAmount: fixedExpensesHistory.interestAmount,
                gemChargesPreGstAmount: woBasicDetails.gemChargesPreGstAmount,
                gemChargesGstAmount: woBasicDetails.gemChargesGstAmount,
                gemChargesTotalPayable: woBasicDetails.gemChargesTotalPayable,
                gemChargesTdsAmount: woBasicDetails.gemChargesTdsAmount,
                gemChargesNetPayable: woBasicDetails.gemChargesNetPayable,
            })
            .from(paymentRequests)
            .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
            .leftJoin(projects, eq(paymentRequests.projectId, projects.id))
            .leftJoin(woBasicDetails, eq(projects.woBasicDetailId, woBasicDetails.id))
            .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
            .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
            .leftJoin(purchaseInvoices, eq(paymentRequests.purchaseInvoiceId, purchaseInvoices.id))
            .leftJoin(fixedExpenses, eq(fixedExpenses.makerId, paymentRequests.id))
            .leftJoin(fixedExpensesHistory, eq(fixedExpensesHistory.makerId, paymentRequests.id))
            .where(eq(paymentRequests.id, id));

        const pr = rows[0];
        if (!pr) throw new NotFoundException("Payment Request not found");
        return withLegacyPaymentRequestLinks(pr);
    }

    /**
     * Visibility rules mirrored from the payment-request list UI:
     * - accounts section hides po_approval_pending except on its dedicated tab
     * - Admin / Super User see everything
     * - team 5 categories are restricted to team 5 or specific users
     * - salary / related_party / investment are restricted to specific users
     */
    private buildPaymentRequestVisibilityConditions(user?: PaymentRequestViewer): SQL[] {
        const conditions: SQL[] = [];
        if (!user) return conditions;

        const isAdmin = user.role === "Admin" || user.role === "Super User";
        if (isAdmin) return conditions;

        const userId = user.id ?? null;
        const teamId = user.teamId ?? null;
        const team5Categories = ["electricity", "rent", "emi", "nbfc_oc_acc", "loan_principal_return", "AU_5242", "AU_5180", "AU_5190", "AU_8316", "AU_9589", "AU_9284", "amex_cc"];
        const userAllowedCategories: Record<string, number[]> = {
            salary: [13, 7, 21, 42, 26],
            related_party: [13, 7, 21, 26],
            investment: [13, 7, 21, 26],
        };

        const hiddenCategories = new Set<string>();
        const canSeeTeam5 = teamId === 5 || (userId !== null && [7, 21, 13].includes(userId));
        if (!canSeeTeam5) {
            for (const category of team5Categories) hiddenCategories.add(category);
        }
        for (const [category, allowedUsers] of Object.entries(userAllowedCategories)) {
            if (userId === null || !allowedUsers.includes(userId)) hiddenCategories.add(category);
        }

        if (hiddenCategories.size > 0) {
            const categoryList = sql.join(
                [...hiddenCategories].map(category => sql`${category}`),
                sql`, `
            );
            conditions.push(sql`COALESCE(${paymentRequests.paymentAgainst}, '') NOT IN (${categoryList})`);
        }

        return conditions;
    }

    private buildPaymentRequestListConditions(
        filters: {
            search?: string;
            status?: PaymentRequestTab;
            section?: "operations" | "accounts";
            type?: "project" | "maker";
        },
        user?: PaymentRequestViewer
    ): SQL[] {
        const conditions: SQL[] = [];

        if (filters.type === "project") {
            conditions.push(sql`${paymentRequests.projectId} IS NOT NULL`);
        } else if (filters.type === "maker") {
            conditions.push(sql`${paymentRequests.projectId} IS NULL`);
        }

        conditions.push(...this.buildPaymentRequestVisibilityConditions(user));

        const term = filters.search?.trim();
        if (term) {
            const pattern = `%${term}%`;
            conditions.push(
                or(
                    ilike(paymentRequests.requestNo, pattern),
                    ilike(paymentRequests.partyName, pattern),
                    ilike(paymentRequests.utrNumber, pattern),
                    ilike(paymentRequests.paymentAgainst, pattern),
                    ilike(paymentRequests.status, pattern),
                    ilike(projects.projectName, pattern),
                    ilike(purchaseOrders.poNumber, pattern),
                    ilike(vendorWorkOrders.woNumber, pattern),
                    ilike(users.name, pattern),
                    sql`${paymentRequests.amount}::text ILIKE ${pattern}`
                ) as SQL
            );
        }

        if (filters.status) {
            conditions.push(eq(paymentRequests.status, filters.status));
        }

        return conditions;
    }

    async getAll(filters: PaymentRequestListQuery, user?: PaymentRequestViewer) {
        const page = filters.page ?? 1;
        const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
        const offset = (page - 1) * limit;
        const sortOrder = filters.sortOrder ?? "desc";
        const sortBy = filters.sortBy ?? "createdAt";

        const conditions = this.buildPaymentRequestListConditions(filters, user);
        // Accounts keeps po_approval_pending hidden except on its dedicated tab.
        if (filters.section === "accounts" && filters.status !== "po_approval_pending") {
            conditions.push(ne(paymentRequests.status, "po_approval_pending"));
        }
        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const sortColumnMap: Record<string, AnyColumn> = {
            requestNo: paymentRequests.requestNo,
            projectName: projects.projectName,
            partyName: paymentRequests.partyName,
            paymentAgainst: paymentRequests.paymentAgainst,
            paymentMode: paymentRequests.paymentMode,
            status: paymentRequests.status,
            requestedByName: users.name,
            createdAt: paymentRequests.createdAt,
        };
        const orderColumn = sortColumnMap[sortBy] ?? paymentRequests.createdAt;
        const orderFn = sortOrder === "asc" ? asc : desc;

        const [countRow, rows] = await Promise.all([
            this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(paymentRequests)
                .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
                .leftJoin(projects, eq(paymentRequests.projectId, projects.id))
                .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
                .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
                .where(whereClause)
                .then(([row]) => Number(row?.count ?? 0)),
            this.db
                .select({
                    ...this.prFields,
                    requestedByName: users.name,
                    projectName: projects.projectName,
                    poNumber: purchaseOrders.poNumber,
                    vwoNumber: vendorWorkOrders.woNumber,
                    poTdsPercentage: purchaseOrders.tdsPercentage,
                    poTdsAmount: purchaseOrders.tdsAmount,
                    poTdsAlreadyDeducted: sql<number>`COALESCE((SELECT SUM(pr_other.actual_tds_deducted::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'po' AND pr_other.source_id = ${purchaseOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                    poOtherPaidAmount: sql<number>`COALESCE((SELECT SUM(pr_other.amount::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'po' AND pr_other.source_id = ${purchaseOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                    vwoTdsPercentage: vendorWorkOrders.tdsPercentage,
                    vwoTdsAmount: vendorWorkOrders.tdsAmount,
                    vwoTdsAlreadyDeducted: sql<number>`COALESCE((SELECT SUM(pr_other.actual_tds_deducted::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'vwo' AND pr_other.source_id = ${vendorWorkOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                    vwoOtherPaidAmount: sql<number>`COALESCE((SELECT SUM(pr_other.amount::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'vwo' AND pr_other.source_id = ${vendorWorkOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                    fixedExpenseId: fixedExpenses.id,
                    fixedExpenseAmountType: fixedExpenses.amountType,
                    fixedExpenseType: fixedExpenses.type,
                })
                .from(paymentRequests)
                .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
                .leftJoin(projects, eq(paymentRequests.projectId, projects.id))
                .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
                .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
                .leftJoin(purchaseInvoices, eq(paymentRequests.purchaseInvoiceId, purchaseInvoices.id))
                .leftJoin(fixedExpenses, eq(fixedExpenses.makerId, paymentRequests.id))
                .where(whereClause)
                .orderBy(orderFn(orderColumn), desc(paymentRequests.id))
                .limit(limit)
                .offset(offset),
        ]);

        return wrapPaginatedResponse(withLegacyPaymentRequestLinksList(rows), countRow, page, limit);
    }

    async getTabCounts(filters: PaymentRequestCountsQuery, user?: PaymentRequestViewer) {
        const baseConditions = this.buildPaymentRequestListConditions({ search: filters.search, section: filters.section, type: filters.type }, user);

        const countFor = async (statusCondition: SQL): Promise<number> => {
            const [row] = await this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(paymentRequests)
                .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
                .leftJoin(projects, eq(paymentRequests.projectId, projects.id))
                .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
                .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
                .where(and(...baseConditions, statusCondition));
            return Number(row?.count ?? 0);
        };

        const [pending, poApprovalPending, makerDone, paymentDone, rejected] = await Promise.all([
            countFor(eq(paymentRequests.status, "pending")),
            countFor(eq(paymentRequests.status, "po_approval_pending")),
            countFor(eq(paymentRequests.status, "maker_done")),
            countFor(eq(paymentRequests.status, "payment_done")),
            countFor(eq(paymentRequests.status, "rejected")),
        ]);

        return {
            po_approval_pending: poApprovalPending,
            pending,
            maker_done: makerDone,
            payment_done: paymentDone,
            rejected,
        };
    }

    async getByProject(projectId: number) {
        const rows = await this.db
            .select({
                ...this.prFields,
                requestedByName: users.name,
                projectName: projects.projectName,
                poNumber: purchaseOrders.poNumber,
                vwoNumber: vendorWorkOrders.woNumber,
                poTdsPercentage: purchaseOrders.tdsPercentage,
                poTdsAmount: purchaseOrders.tdsAmount,
                poTdsAlreadyDeducted: sql<number>`COALESCE((SELECT SUM(pr_other.actual_tds_deducted::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'po' AND pr_other.source_id = ${purchaseOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                poOtherPaidAmount: sql<number>`COALESCE((SELECT SUM(pr_other.amount::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'po' AND pr_other.source_id = ${purchaseOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                vwoTdsPercentage: vendorWorkOrders.tdsPercentage,
                vwoTdsAmount: vendorWorkOrders.tdsAmount,
                vwoTdsAlreadyDeducted: sql<number>`COALESCE((SELECT SUM(pr_other.actual_tds_deducted::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'vwo' AND pr_other.source_id = ${vendorWorkOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
                vwoOtherPaidAmount: sql<number>`COALESCE((SELECT SUM(pr_other.amount::numeric) FROM project_payment_requests pr_other WHERE pr_other.source = 'vwo' AND pr_other.source_id = ${vendorWorkOrders.id} AND pr_other.status = 'payment_done' AND pr_other.id != ${paymentRequests.id}), 0)`,
            })
            .from(paymentRequests)
            .leftJoin(users, eq(paymentRequests.requestedBy, users.id))
            .leftJoin(projects, eq(paymentRequests.projectId, projects.id))
            .leftJoin(purchaseOrders, and(eq(paymentRequests.source, "po"), eq(paymentRequests.sourceId, purchaseOrders.id)))
            .leftJoin(vendorWorkOrders, and(eq(paymentRequests.source, "vwo"), eq(paymentRequests.sourceId, vendorWorkOrders.id)))
            .leftJoin(purchaseInvoices, eq(paymentRequests.purchaseInvoiceId, purchaseInvoices.id))
            .where(eq(paymentRequests.projectId, projectId))
            .orderBy(desc(paymentRequests.id));
        return withLegacyPaymentRequestLinksList(rows);
    }

    // ── Beneficiary CRUD ──

    async createBeneficiary(body: any) {
        const ben = (
            await this.db
                .insert(beneficiaries)
                .values({
                    name: body.name,
                    accountNumber: body.accountNumber,
                    ifsc: body.ifsc,
                    bankName: body.bankName,
                })
                .returning()
        )[0];
        return ben;
    }

    async listBeneficiaries() {
        return this.db.select().from(beneficiaries).orderBy(desc(beneficiaries.createdAt));
    }

    async getBeneficiary(id: number) {
        const ben = await this.db
            .select()
            .from(beneficiaries)
            .where(eq(beneficiaries.id, id))
            .then(rows => rows[0]);
        if (!ben) throw new NotFoundException("Beneficiary not found");
        return ben;
    }

    async updateBeneficiary(id: number, body: any) {
        const existing = await this.db
            .select()
            .from(beneficiaries)
            .where(eq(beneficiaries.id, id))
            .then(rows => rows[0]);
        if (!existing) throw new NotFoundException("Beneficiary not found");

        const updated = (
            await this.db
                .update(beneficiaries)
                .set({
                    name: body.name,
                    userId: body.userId === undefined ? existing.userId : body.userId || null,
                    accountNumber: body.accountNumber,
                    ifsc: body.ifsc,
                    bankName: body.bankName,
                    updatedAt: new Date(),
                })
                .where(eq(beneficiaries.id, id))
                .returning()
        )[0];
        return updated;
    }

    private sanitizeProjectName(name: string): string {
        return name
            .replace(/[^a-zA-Z0-9\s-]/g, "")
            .trim()
            .replace(/[\s-]+/g, "_");
    }
}
