import type { DbInstance } from "@/db";
import { DRIZZLE } from "@/db/database.module";
import { imprestCategories, tenderInformation, users } from "@/db/schemas";
import { projects } from "@/db/schemas/master/projects.schema";
import { teams } from "@/db/schemas/master/teams.schema";
import { purchaseOrders } from "@/db/schemas/operations/purchase-orders.schema";
import { woBasicDetails, woDetails } from "@/db/schemas/operations/work-order.schema";
import { employeeImprests } from "@/db/schemas/shared/employee-imprest.schema";
import { tenderInfos } from "@/db/schemas/tendering/tenders.schema";
import { paymentRequests } from "@/db/schemas/operations/payment-requests.schema";
import { instrumentChequeDetails, paymentInstruments, paymentRequests as tenderingPaymentRequests } from "@/db/schemas/tendering/payment-requests.schema";
import { purchaseInvoices } from "@/db/schemas/operations/purchase-invoices.schema";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, count, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { WINSTON_MODULE_PROVIDER } from "nest-winston";
import { Logger } from "winston";

import { getApprovedProcurementBreakdown } from "./helpers/approved-procurement";
import { getInvoiceReceivedBreakdown } from "./helpers/invoice-received";
import { getPaymentDoneBreakdown } from "./helpers/payment-done";
import { getPlannedGp } from "./helpers/planned-gp";
import { ProjectAccessService } from "./project-access.service";

export interface ProjectListFilters {
    page?: number;
    limit?: number;
    search?: string;
    teamName?: string;
    teamId?: number;
}

export interface ProjectListRow {
    id: number;
    poNo: string | null;
    projectCode: string | null;
    projectName: string | null;
    poDate: string | null;
    teamName: string | null;
    tenderId: number | null;
    tenderName: string | null;
    tenderNo: string | null;
    teamMemberName: string | null;
    enquiryId: number | null;
    totalPaymentDone?: number;
    totalInvoicesReceived?: number;
}

@Injectable()
export class ProjectDashboardService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,

        @Inject(WINSTON_MODULE_PROVIDER)
        private readonly logger: Logger,

        private readonly projectAccess: ProjectAccessService
    ) {}

    async getOverview(projectId: number, user: ValidatedUser, requestedTeamId?: number) {
        const [project] = await this.db
            .select({
                id: projects.id,
                projectCode: projects.projectCode,
                projectName: projects.projectName,
                teamName: projects.teamName,
                poNo: projects.poNo,
                tenderId: projects.tenderId,
                insuranceRequired: projects.insuranceRequired,
                insuranceRequiredRemark: projects.insuranceRequiredRemark,
                woBasicDetailId: projects.woBasicDetailId,
            })
            .from(projects)
            .where(eq(projects.id, projectId));
        if (!project) throw new NotFoundException("Project not found");

        // Authorization must run before any tender, budget or procurement data
        // is read for this project.
        await this.projectAccess.assertProjectAccess(project, user, requestedTeamId);

        const [tender] = project.tenderId
            ? await this.db.select({ id: tenderInfos.id, tenderNumber: tenderInfos.tenderNo }).from(tenderInfos).where(eq(tenderInfos.id, project.tenderId))
            : [];

        // Prefer direct woBasicDetailId FK (new multi-order path); fall back to tenderId chain (backward compat)
        const [basicDetail] = project.woBasicDetailId
            ? await this.db
                  .select({
                      id: woBasicDetails.id,
                      woValuePreGst: woBasicDetails.woValuePreGst,
                      woValueGstAmt: woBasicDetails.woValueGstAmt,
                      budget: woBasicDetails.budgetPreGst,
                      budgetSupply: woBasicDetails.budgetSupply,
                      budgetService: woBasicDetails.budgetService,
                      budgetFreight: woBasicDetails.budgetFreight,
                      budgetAdmin: woBasicDetails.budgetAdmin,
                      budgetBuybackSale: woBasicDetails.budgetBuybackSale,
                      budgetGemCharges: woBasicDetails.budgetGemCharges,
                      orderNature: woBasicDetails.orderNature,
                      tenderId: woBasicDetails.tenderId,
                      grossMargin: woBasicDetails.grossMargin,
                      receiptPreGst: woBasicDetails.receiptPreGst,
                  })
                  .from(woBasicDetails)
                  .where(eq(woBasicDetails.id, project.woBasicDetailId))
                  .limit(1)
            : tender
              ? await this.db
                    .select({
                        id: woBasicDetails.id,
                        woValuePreGst: woBasicDetails.woValuePreGst,
                        woValueGstAmt: woBasicDetails.woValueGstAmt,
                        budget: woBasicDetails.budgetPreGst,
                        budgetSupply: woBasicDetails.budgetSupply,
                        budgetService: woBasicDetails.budgetService,
                        budgetFreight: woBasicDetails.budgetFreight,
                        budgetAdmin: woBasicDetails.budgetAdmin,
                        budgetBuybackSale: woBasicDetails.budgetBuybackSale,
                        budgetGemCharges: woBasicDetails.budgetGemCharges,
                        orderNature: woBasicDetails.orderNature,
                        tenderId: woBasicDetails.tenderId,
                        grossMargin: woBasicDetails.grossMargin,
                        receiptPreGst: woBasicDetails.receiptPreGst,
                    })
                    .from(woBasicDetails)
                    .where(eq(woBasicDetails.tenderId, tender.id))
              : [];

        // Disable WC policy (insurance required) if order_nature is 'supply' in wo_basic_details
        const insuranceRequired = basicDetail?.orderNature === "supply" ? false : project.insuranceRequired;
        const insuranceRequiredRemark = basicDetail?.orderNature === "supply" ? "Supply only selected in Basic Details" : project.insuranceRequiredRemark;

        const [woDetail] = basicDetail
            ? await this.db
                  .select({
                      ldApplicable: woDetails.ldApplicable,
                      maxLd: woDetails.maxLd,
                      ldStartDate: woDetails.ldStartDate,
                      maxLdDate: woDetails.maxLdDate,
                  })
                  .from(woDetails)
                  .where(eq(woDetails.woBasicDetailId, basicDetail.id))
            : [];

        const [tenderInfo] = tender
            ? await this.db
                  .select({
                      ldRequired: tenderInformation.ldRequired,
                      ldPercentagePerWeek: tenderInformation.ldPercentagePerWeek,
                      maxLdPercentage: tenderInformation.maxLdPercentage,
                  })
                  .from(tenderInformation)
                  .where(eq(tenderInformation.tenderId, tender.id))
            : [];

        const { rows } = await this.db.execute(sql`
            SELECT
                COALESCE((SELECT SUM(ei.amount::numeric)
                          FROM employee_imprests ei
                          WHERE ei.approval_status = 1 AND ei.project_id = ${projectId}), 0) AS expenses_done,
                COALESCE((SELECT SUM(pop.total_amount::numeric)
                          FROM purchase_order_products pop
                          JOIN purchase_orders po ON po.id = pop.purchase_order_id
                          WHERE po.project_id = ${projectId} AND po.po_approved = true), 0)
                + COALESCE((SELECT SUM(oec.total_amount::numeric)
                            FROM order_extra_charges oec
                            JOIN purchase_orders po ON po.id = oec.purchase_order_id
                            WHERE po.project_id = ${projectId} AND po.po_approved = true), 0) AS po_raised,
                COALESCE((SELECT SUM(vwoi.total_amount::numeric)
                          FROM vendor_work_order_items vwoi
                          JOIN vendor_work_orders vwo ON vwo.id = vwoi.vendor_work_order_id
                          WHERE vwo.project_id = ${projectId} AND vwo.wo_approved = true), 0)
                + COALESCE((SELECT SUM(oec.total_amount::numeric)
                            FROM order_extra_charges oec
                            JOIN vendor_work_orders vwo ON vwo.id = oec.vendor_work_order_id
                            WHERE vwo.project_id = ${projectId} AND vwo.wo_approved = true), 0) AS wo_raised
        `);
        const { expenses_done, po_raised, wo_raised } = rows?.[0] ?? {};

        const [approvedProcurement, paymentDone, invoiceReceived, plannedGp] = await Promise.all([
            getApprovedProcurementBreakdown(this.db, projectId),
            getPaymentDoneBreakdown(this.db, projectId),
            getInvoiceReceivedBreakdown(this.db, projectId),
            getPlannedGp(this.db, {
                projectTenderId: project.tenderId ?? null,
                projectWoBasicDetailId: project.woBasicDetailId ?? null,
                basicDetail: basicDetail
                    ? {
                          id: basicDetail.id,
                          tenderId: basicDetail.tenderId ?? null,
                          grossMargin: basicDetail.grossMargin ?? null,
                          receiptPreGst: basicDetail.receiptPreGst ?? null,
                      }
                    : null,
            }),
        ]);

        return {
            project: {
                id: project.id,
                projectCode: project.projectCode,
                projectName: project.projectName,
                teamName: project.teamName,
                poNo: project.poNo,
                insuranceRequired,
                insuranceRequiredRemark,
            },
            tender: tender ?? undefined,
            woBasicDetail: {
                ...(basicDetail ?? {}),
                expenses_done: Number(expenses_done ?? 0),
                poRaised: Number(po_raised ?? 0),
                woRaised: Number(wo_raised ?? 0),
            },
            woDetail: woDetail ?? undefined,
            tenderInfoSheet: tenderInfo ?? undefined,
            financials: { approvedProcurement, paymentDone, invoiceReceived, plannedGp },
        };
    }

    async getWorkOrders(projectId: number, user: ValidatedUser) {
        // Authorization must run before any procurement data is read.
        const [project] = await this.db.select({ id: projects.id, teamName: projects.teamName }).from(projects).where(eq(projects.id, projectId));
        if (!project) throw new NotFoundException("Project not found");

        await this.projectAccess.assertProjectAccess(project, user);

        const workOrders = await this.db
            .select({
                id: purchaseOrders.id,
                poNumber: purchaseOrders.poNumber,
                createdAt: purchaseOrders.createdAt,
                sellerName: purchaseOrders.sellerName,
            })
            .from(purchaseOrders)
            .where(eq(purchaseOrders.projectId, projectId));

        return { woBasicDetail: workOrders };
    }

    async getImprests(projectId: number, user: ValidatedUser) {
        const [project] = await this.db.select({ id: projects.id, teamName: projects.teamName }).from(projects).where(eq(projects.id, projectId));
        if (!project) throw new NotFoundException("Project not found");

        // Employee imprest records contain names and amounts, so authorization
        // must run before the lookup.
        await this.projectAccess.assertProjectAccess(project, user);

        // Authoritative ownership is employee_imprests.project_id. Legacy rows
        // with a NULL project_id are intentionally excluded rather than matched
        // by a non-unique, mutable project name.
        const imprests = await this.db
            .select({
                userName: users.name,
                partyName: employeeImprests.partyName,
                amount: employeeImprests.amount,
                category: imprestCategories.name,
                remark: employeeImprests.remark,
                approvalStatus: employeeImprests.approvalStatus,
                approvalDate: employeeImprests.approvedDate,
                proof: employeeImprests.invoiceProof,
            })
            .from(employeeImprests)
            .innerJoin(users, eq(users.id, employeeImprests.userId))
            .innerJoin(imprestCategories, eq(imprestCategories.id, employeeImprests.categoryId))
            .where(eq(employeeImprests.projectId, projectId));
        const imprestSum = imprests.reduce((sum: number, item) => {
            return sum + Number(item.amount ?? 0);
        }, 0);
        return { imprests, imprestSum };
    }

    async getProjectList(filters: ProjectListFilters = {}, user: ValidatedUser) {
        const page = filters.page && filters.page > 0 ? filters.page : 1;
        const limit = filters.limit && filters.limit > 0 ? filters.limit : 100;
        const offset = (page - 1) * limit;

        const whereConditions: any[] = [
            // Newly created WO projects stay hidden until acceptance is confirmed.
            ne(projects.dashboardStatus, "pending_acceptance"),
        ];
        const scope = await this.projectAccess.resolveScope(user, filters.teamId);

        switch (scope.kind) {
            case "ids":
                whereConditions.push(inArray(projects.id, [...scope.ids]));
                break;
            case "team":
                whereConditions.push(eq(projects.teamName, scope.teamName));
                break;
            case "none":
                whereConditions.push(sql`1 = 0`);
                break;
            case "all":
                break;
        }

        if (filters.search) {
            const pattern = `%${filters.search}%`;
            whereConditions.push(or(ilike(projects.projectName, pattern), ilike(projects.projectCode, pattern), ilike(projects.teamName, pattern), ilike(projects.poNo, pattern)));
        }

        if (filters.teamName) {
            whereConditions.push(ilike(projects.teamName, `%${filters.teamName}%`));
        }

        const where = whereConditions.length > 0 ? and(...whereConditions) : undefined;

        // Subquery for payment done amounts per project
        const paymentDoneSubquery = this.db
            .select({
                projectId: paymentRequests.projectId,
                paymentDoneTotal: sql<number>`COALESCE(SUM(amount::numeric), 0)`.as("paymentDoneTotal"),
            })
            .from(paymentRequests)
            .where(eq(paymentRequests.status, "payment_done"))
            .groupBy(paymentRequests.projectId)
            .as("paymentDone");

        const chequePaymentDoneSubquery = this.db
            .select({
                projectId: tenderingPaymentRequests.projectId,
                chequePaymentDoneTotal: sql<number>`COALESCE(SUM(${paymentInstruments.amount}::numeric), 0)`.as("chequePaymentDoneTotal"),
            })
            .from(paymentInstruments)
            .innerJoin(instrumentChequeDetails, eq(instrumentChequeDetails.instrumentId, paymentInstruments.id))
            .innerJoin(tenderingPaymentRequests, eq(tenderingPaymentRequests.id, paymentInstruments.requestId))
            .where(
                and(
                    eq(paymentInstruments.instrumentType, "Cheque"),
                    sql`${paymentInstruments.makerRequestId} IS NULL`,
                    sql`${instrumentChequeDetails.linkedDdId} IS NULL`,
                    sql`${instrumentChequeDetails.linkedFdrId} IS NULL`,
                    sql`${paymentInstruments.status} NOT IN ('PENDING', 'ACCOUNTS_FORM_REJECTED', 'CANCELLED_TORN', 'CANCELLED')`,
                ),
            )
            .groupBy(tenderingPaymentRequests.projectId)
            .as("chequePaymentDone");

        // Subquery for invoices received per project
        const invoicesSubquery = this.db
            .select({
                projectId: purchaseInvoices.projectId,
                invoicesTotal: sql<number>`COALESCE(SUM((value_pre_gst + gst_amount)::numeric), 0)`.as("invoicesTotal"),
            })
            .from(purchaseInvoices)
            .groupBy(purchaseInvoices.projectId)
            .as("invoicesReceived");

        const [rows, [{ total }]] = await Promise.all([
            this.db
                .select({
                    id: projects.id,
                    poNo: projects.poNo,
                    projectCode: projects.projectCode,
                    projectName: projects.projectName,
                    poDate: projects.poDate,
                    teamName: projects.teamName,
                    tenderId: projects.tenderId,
                    tenderName: tenderInfos.tenderName,
                    tenderNo: tenderInfos.tenderNo,
                    teamMemberName: users.name,
                    enquiryId: projects.enquiryId,
                    totalPaymentDone: sql<number>`COALESCE(${paymentDoneSubquery.paymentDoneTotal}, 0) + COALESCE(${chequePaymentDoneSubquery.chequePaymentDoneTotal}, 0)`,
                    totalInvoicesReceived: invoicesSubquery.invoicesTotal,
                })
                .from(projects)
                .leftJoin(tenderInfos, eq(tenderInfos.id, projects.tenderId as any))
                .leftJoin(users, eq(users.id, tenderInfos.teamMember as any))
                .leftJoin(teams, eq(teams.name, projects.teamName))
                .leftJoin(paymentDoneSubquery, eq(projects.id, paymentDoneSubquery.projectId))
                .leftJoin(chequePaymentDoneSubquery, eq(projects.id, chequePaymentDoneSubquery.projectId))
                .leftJoin(invoicesSubquery, eq(projects.id, invoicesSubquery.projectId))
                .where(where as any)
                .orderBy(desc(projects.poDate))
                .limit(limit)
                .offset(offset),
            this.db
                .select({ total: count() })
                .from(projects)
                .leftJoin(teams, eq(teams.name, projects.teamName))
                .where(where as any),
        ]);

        const data: ProjectListRow[] = rows.map(row => ({
            id: Number(row.id),
            poNo: row.poNo,
            projectCode: row.projectCode,
            projectName: row.projectName,
            poDate: row.poDate,
            teamName: row.teamName,
            tenderId: row.tenderId,
            tenderName: row.tenderName,
            tenderNo: row.tenderNo,
            teamMemberName: row.teamMemberName,
            enquiryId: row.enquiryId,
            totalPaymentDone: Number(row.totalPaymentDone ?? 0),
            totalInvoicesReceived: Number(row.totalInvoicesReceived ?? 0),
        }));

        return {
            data,
            meta: {
                total: Number(total ?? 0),
                page,
                limit,
            },
        };
    }
}
