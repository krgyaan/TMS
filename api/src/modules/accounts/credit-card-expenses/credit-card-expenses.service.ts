import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, gt, ilike, or, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import {
    creditCardExpenses,
    creditCardVouchers,
    creditCardVoucherUsages,
    creditCards,
} from "@db/schemas/accounts/credit-card-expense.schema";
import { users } from "@db/schemas/auth/users.schema";
import { projects } from "@db/schemas/master/projects.schema";
import type {
    CreateCreditCardDto,
    CreateCreditCardExpenseDto,
    CreateVoucherUsageDto,
    CreditCardExpenseQueryDto,
    CreditCardExpenseType,
    UpdateCreditCardExpenseDto,
    UpdateVoucherUsageDto,
    VoucherListQueryDto,
    VoucherUsageQueryDto,
} from "./dto/credit-card-expenses.dto";

const PAISE_SCALE = 100;

export function toPaise(value: number | string | null | undefined): number {
    const numeric = Number(value ?? 0);
    if (!Number.isFinite(numeric)) return 0;
    return Math.round(numeric * PAISE_SCALE);
}

export function fromPaise(paise: number): number {
    return paise / PAISE_SCALE;
}

export function formatPaise(paise: number): string {
    return fromPaise(paise).toFixed(2);
}

export interface CreditCardRow {
    id: number;
    name: string;
    last4: string;
    isActive: boolean;
    createdAt: Date;
}

export interface CreditCardExpenseRow {
    id: number;
    creditCardId: number;
    creditCardName: string;
    creditCardLast4: string;
    expenseType: CreditCardExpenseType;
    expenseDate: string;
    amount: number;
    projectId: number | null;
    projectCode: string | null;
    projectName: string | null;
    invoiceFile: string | null;
    remarks: string | null;
    voucherId: number | null;
    voucherName: string | null;
    voucherRemainingBalance: number | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: Date;
}

export interface CreditCardVoucherRow {
    id: number;
    sourceExpenseId: number;
    voucherName: string;
    purchaseAmount: number;
    remainingBalance: number;
    usedAmount: number;
    purchaseDate: string | null;
    creditCardId: number | null;
    creditCardName: string | null;
    creditCardLast4: string | null;
    usageCount: number;
    createdAt: Date;
}

export interface CreditCardVoucherUsageRow {
    id: number;
    voucherId: number;
    voucherName: string;
    usageDate: string;
    amountUsed: number;
    projectId: number;
    projectCode: string | null;
    projectName: string | null;
    invoiceFile: string;
    remarks: string | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: Date;
}

export interface CardSpendReportRow {
    creditCardId: number;
    creditCardName: string;
    creditCardLast4: string;
    projectExpenseTotal: number;
    voucherPurchaseTotal: number;
    totalCardSpend: number;
    transactionCount: number;
}

export interface ProjectCostReportRow {
    projectId: number;
    projectCode: string | null;
    projectName: string | null;
    directCardExpenseTotal: number;
    voucherUsageTotal: number;
    totalProjectCost: number;
    directExpenseCount: number;
    voucherUsageCount: number;
}

@Injectable()
export class CreditCardExpensesService {
    constructor(@Inject(DRIZZLE) private readonly db: DbInstance) {}

    // -------------------------------------------------------------------------
    // Credit Cards (name + last4 ONLY — never stores full card number/CVV/expiry)
    // -------------------------------------------------------------------------

    async listCards(): Promise<CreditCardRow[]> {
        const rows = await this.db
            .select({
                id: creditCards.id,
                name: creditCards.name,
                last4: creditCards.last4,
                isActive: creditCards.isActive,
                createdAt: creditCards.createdAt,
            })
            .from(creditCards)
            .where(eq(creditCards.isActive, true))
            .orderBy(asc(creditCards.name), asc(creditCards.last4));

        return rows.map(r => ({
            id: Number(r.id),
            name: r.name,
            last4: r.last4,
            isActive: r.isActive,
            createdAt: r.createdAt,
        }));
    }

    async createCard(dto: CreateCreditCardDto, userId: number | null = null): Promise<CreditCardRow> {
        const trimmedName = dto.name.trim();
        const trimmedLast4 = dto.last4.trim();

        const [existing] = await this.db
            .select({ id: creditCards.id })
            .from(creditCards)
            .where(and(eq(creditCards.name, trimmedName), eq(creditCards.last4, trimmedLast4)))
            .limit(1);

        if (existing) {
            throw new ConflictException(`Credit card "${trimmedName} •••• ${trimmedLast4}" already exists`);
        }

        const [created] = await this.db
            .insert(creditCards)
            .values({
                name: trimmedName,
                last4: trimmedLast4,
                isActive: true,
                createdBy: userId,
            })
            .returning();

        return {
            id: Number(created.id),
            name: created.name,
            last4: created.last4,
            isActive: created.isActive,
            createdAt: created.createdAt,
        };
    }

    // -------------------------------------------------------------------------
    // Form 1: Add Expense (Project Expense vs Voucher Purchase)
    // -------------------------------------------------------------------------

    async listExpenses(filters: CreditCardExpenseQueryDto) {
        const offset = (filters.page - 1) * filters.limit;
        const conditions: SQL[] = [];

        if (filters.expenseType) conditions.push(eq(creditCardExpenses.expenseType, filters.expenseType));
        if (filters.creditCardId) conditions.push(eq(creditCardExpenses.creditCardId, filters.creditCardId));
        if (filters.projectId) conditions.push(eq(creditCardExpenses.projectId, filters.projectId));

        const search = filters.search?.trim();
        if (search) {
            const pattern = `%${search}%`;
            const clause = or(
                ilike(creditCards.name, pattern),
                ilike(creditCards.last4, pattern),
                ilike(projects.projectCode, pattern),
                ilike(projects.projectName, pattern),
                ilike(creditCardVouchers.voucherName, pattern),
                ilike(creditCardExpenses.remarks, pattern)
            );
            if (clause) conditions.push(clause);
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const [countRows, rows] = await Promise.all([
            this.db
                .select({ total: sql<number>`count(*)::int` })
                .from(creditCardExpenses)
                .innerJoin(creditCards, eq(creditCards.id, creditCardExpenses.creditCardId))
                .leftJoin(projects, eq(projects.id, creditCardExpenses.projectId))
                .leftJoin(creditCardVouchers, eq(creditCardVouchers.sourceExpenseId, creditCardExpenses.id))
                .where(whereClause),
            this.db
                .select({
                    id: creditCardExpenses.id,
                    creditCardId: creditCardExpenses.creditCardId,
                    creditCardName: creditCards.name,
                    creditCardLast4: creditCards.last4,
                    expenseType: creditCardExpenses.expenseType,
                    expenseDate: creditCardExpenses.expenseDate,
                    amount: creditCardExpenses.amount,
                    projectId: creditCardExpenses.projectId,
                    projectCode: projects.projectCode,
                    projectName: projects.projectName,
                    invoiceFile: creditCardExpenses.invoiceFile,
                    remarks: creditCardExpenses.remarks,
                    voucherId: creditCardVouchers.id,
                    voucherName: creditCardVouchers.voucherName,
                    voucherRemainingBalance: creditCardVouchers.remainingBalance,
                    createdBy: creditCardExpenses.createdBy,
                    createdByName: users.name,
                    createdAt: creditCardExpenses.createdAt,
                })
                .from(creditCardExpenses)
                .innerJoin(creditCards, eq(creditCards.id, creditCardExpenses.creditCardId))
                .leftJoin(projects, eq(projects.id, creditCardExpenses.projectId))
                .leftJoin(creditCardVouchers, eq(creditCardVouchers.sourceExpenseId, creditCardExpenses.id))
                .leftJoin(users, eq(users.id, creditCardExpenses.createdBy))
                .where(whereClause)
                .orderBy(desc(creditCardExpenses.expenseDate), desc(creditCardExpenses.id))
                .limit(filters.limit)
                .offset(offset),
        ]);

        const total = Number(countRows[0]?.total ?? 0);
        const data: CreditCardExpenseRow[] = rows.map(row => ({
            id: Number(row.id),
            creditCardId: Number(row.creditCardId),
            creditCardName: row.creditCardName,
            creditCardLast4: row.creditCardLast4,
            expenseType: row.expenseType === "VOUCHER_PURCHASE" ? "VOUCHER_PURCHASE" : "PROJECT_EXPENSE",
            expenseDate: String(row.expenseDate),
            amount: fromPaise(toPaise(row.amount)),
            projectId: row.projectId !== null ? Number(row.projectId) : null,
            projectCode: row.projectCode ?? null,
            projectName: row.projectName ?? null,
            invoiceFile: row.invoiceFile ?? null,
            remarks: row.remarks ?? null,
            voucherId: row.voucherId !== null ? Number(row.voucherId) : null,
            voucherName: row.voucherName ?? null,
            voucherRemainingBalance:
                row.voucherRemainingBalance !== null && row.voucherRemainingBalance !== undefined
                    ? fromPaise(toPaise(row.voucherRemainingBalance))
                    : null,
            createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
            createdByName: row.createdByName ?? null,
            createdAt: row.createdAt,
        }));

        return {
            data,
            meta: {
                total,
                page: filters.page,
                limit: filters.limit,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
            },
        };
    }

    async createExpense(dto: CreateCreditCardExpenseDto, userId: number | null = null) {
        const amountPaise = toPaise(dto.amount);
        if (amountPaise <= 0) {
            throw new BadRequestException("Amount must be greater than 0");
        }
        const formattedAmount = formatPaise(amountPaise);

        const [card] = await this.db
            .select({ id: creditCards.id, name: creditCards.name, last4: creditCards.last4 })
            .from(creditCards)
            .where(and(eq(creditCards.id, dto.creditCardId), eq(creditCards.isActive, true)))
            .limit(1);

        if (!card) {
            throw new NotFoundException(`Credit card with ID ${dto.creditCardId} not found`);
        }

        let normalizedProjectId: number | null = null;
        let normalizedInvoice: string | null = null;

        if (dto.expenseType === "PROJECT_EXPENSE") {
            if (!dto.projectId) {
                throw new BadRequestException("Project Code is required for a Project Expense");
            }
            if (!dto.invoiceFile?.trim()) {
                throw new BadRequestException("Invoice upload is required for a Project Expense");
            }
            const [project] = await this.db
                .select({ id: projects.id })
                .from(projects)
                .where(eq(projects.id, dto.projectId))
                .limit(1);
            if (!project) {
                throw new BadRequestException(`Project with ID ${dto.projectId} does not exist`);
            }
            normalizedProjectId = Number(project.id);
            normalizedInvoice = dto.invoiceFile.trim();
        } else {
            // VOUCHER_PURCHASE: never attach projectId or invoiceFile (unallocated until redeemed)
            if (!dto.voucherName?.trim()) {
                throw new BadRequestException("Voucher name is required for a Voucher Purchase");
            }
            normalizedProjectId = null;
            normalizedInvoice = null;
        }

        return this.db.transaction(async tx => {
            const [expense] = await tx
                .insert(creditCardExpenses)
                .values({
                    creditCardId: card.id,
                    expenseType: dto.expenseType,
                    expenseDate: dto.expenseDate,
                    amount: formattedAmount,
                    projectId: normalizedProjectId,
                    invoiceFile: normalizedInvoice,
                    remarks: dto.remarks?.trim() || null,
                    createdBy: userId,
                })
                .returning();

            let voucher: { id: number; voucherName: string; purchaseAmount: number; remainingBalance: number } | null = null;
            if (dto.expenseType === "VOUCHER_PURCHASE") {
                const [insertedVoucher] = await tx
                    .insert(creditCardVouchers)
                    .values({
                        sourceExpenseId: expense.id,
                        voucherName: dto.voucherName!.trim(),
                        purchaseAmount: formattedAmount,
                        remainingBalance: formattedAmount,
                        createdBy: userId,
                    })
                    .returning();

                voucher = {
                    id: Number(insertedVoucher.id),
                    voucherName: insertedVoucher.voucherName,
                    purchaseAmount: fromPaise(toPaise(insertedVoucher.purchaseAmount)),
                    remainingBalance: fromPaise(toPaise(insertedVoucher.remainingBalance)),
                };
            }

            return {
                id: Number(expense.id),
                creditCardId: Number(expense.creditCardId),
                expenseType: dto.expenseType,
                expenseDate: String(expense.expenseDate),
                amount: fromPaise(amountPaise),
                projectId: normalizedProjectId,
                invoiceFile: normalizedInvoice,
                remarks: expense.remarks ?? null,
                voucher,
            };
        });
    }

    // -------------------------------------------------------------------------
    // Vouchers & Form 2: Use Voucher (Atomic Overdraft Prevention)
    // -------------------------------------------------------------------------

    async listVouchers(filters: VoucherListQueryDto): Promise<CreditCardVoucherRow[]> {
        const usageAgg = this.db
            .select({
                voucherId: creditCardVoucherUsages.voucherId,
                usageCount: sql<number>`count(*)::int`.as("usage_count"),
            })
            .from(creditCardVoucherUsages)
            .groupBy(creditCardVoucherUsages.voucherId)
            .as("cc_voucher_usage_agg");

        const whereClause = filters.availableOnly ? gt(creditCardVouchers.remainingBalance, "0") : undefined;

        const rows = await this.db
            .select({
                id: creditCardVouchers.id,
                sourceExpenseId: creditCardVouchers.sourceExpenseId,
                voucherName: creditCardVouchers.voucherName,
                purchaseAmount: creditCardVouchers.purchaseAmount,
                remainingBalance: creditCardVouchers.remainingBalance,
                purchaseDate: creditCardExpenses.expenseDate,
                creditCardId: creditCards.id,
                creditCardName: creditCards.name,
                creditCardLast4: creditCards.last4,
                usageCount: sql<number>`COALESCE(${usageAgg.usageCount}, 0)::int`,
                createdAt: creditCardVouchers.createdAt,
            })
            .from(creditCardVouchers)
            .innerJoin(creditCardExpenses, eq(creditCardExpenses.id, creditCardVouchers.sourceExpenseId))
            .innerJoin(creditCards, eq(creditCards.id, creditCardExpenses.creditCardId))
            .leftJoin(usageAgg, eq(usageAgg.voucherId, creditCardVouchers.id))
            .where(whereClause)
            .orderBy(desc(creditCardVouchers.createdAt), desc(creditCardVouchers.id));

        return rows.map(row => {
            const purchasePaise = toPaise(row.purchaseAmount);
            const remainingPaise = toPaise(row.remainingBalance);
            return {
                id: Number(row.id),
                sourceExpenseId: Number(row.sourceExpenseId),
                voucherName: row.voucherName,
                purchaseAmount: fromPaise(purchasePaise),
                remainingBalance: fromPaise(remainingPaise),
                usedAmount: fromPaise(Math.max(0, purchasePaise - remainingPaise)),
                purchaseDate: row.purchaseDate ? String(row.purchaseDate) : null,
                creditCardId: row.creditCardId !== null ? Number(row.creditCardId) : null,
                creditCardName: row.creditCardName ?? null,
                creditCardLast4: row.creditCardLast4 ?? null,
                usageCount: Number(row.usageCount ?? 0),
                createdAt: row.createdAt,
            };
        });
    }

    async listVoucherUsages(filters: VoucherUsageQueryDto) {
        const offset = (filters.page - 1) * filters.limit;
        const conditions: SQL[] = [];

        if (filters.voucherId) conditions.push(eq(creditCardVoucherUsages.voucherId, filters.voucherId));
        if (filters.projectId) conditions.push(eq(creditCardVoucherUsages.projectId, filters.projectId));

        const search = filters.search?.trim();
        if (search) {
            const pattern = `%${search}%`;
            const clause = or(
                ilike(creditCardVouchers.voucherName, pattern),
                ilike(projects.projectCode, pattern),
                ilike(projects.projectName, pattern),
                ilike(creditCardVoucherUsages.remarks, pattern)
            );
            if (clause) conditions.push(clause);
        }

        const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

        const [countRows, rows] = await Promise.all([
            this.db
                .select({ total: sql<number>`count(*)::int` })
                .from(creditCardVoucherUsages)
                .innerJoin(creditCardVouchers, eq(creditCardVouchers.id, creditCardVoucherUsages.voucherId))
                .leftJoin(projects, eq(projects.id, creditCardVoucherUsages.projectId))
                .where(whereClause),
            this.db
                .select({
                    id: creditCardVoucherUsages.id,
                    voucherId: creditCardVoucherUsages.voucherId,
                    voucherName: creditCardVouchers.voucherName,
                    usageDate: creditCardVoucherUsages.usageDate,
                    amountUsed: creditCardVoucherUsages.amountUsed,
                    projectId: creditCardVoucherUsages.projectId,
                    projectCode: projects.projectCode,
                    projectName: projects.projectName,
                    invoiceFile: creditCardVoucherUsages.invoiceFile,
                    remarks: creditCardVoucherUsages.remarks,
                    createdBy: creditCardVoucherUsages.createdBy,
                    createdByName: users.name,
                    createdAt: creditCardVoucherUsages.createdAt,
                })
                .from(creditCardVoucherUsages)
                .innerJoin(creditCardVouchers, eq(creditCardVouchers.id, creditCardVoucherUsages.voucherId))
                .leftJoin(projects, eq(projects.id, creditCardVoucherUsages.projectId))
                .leftJoin(users, eq(users.id, creditCardVoucherUsages.createdBy))
                .where(whereClause)
                .orderBy(desc(creditCardVoucherUsages.usageDate), desc(creditCardVoucherUsages.id))
                .limit(filters.limit)
                .offset(offset),
        ]);

        const total = Number(countRows[0]?.total ?? 0);
        const data: CreditCardVoucherUsageRow[] = rows.map(row => ({
            id: Number(row.id),
            voucherId: Number(row.voucherId),
            voucherName: row.voucherName,
            usageDate: String(row.usageDate),
            amountUsed: fromPaise(toPaise(row.amountUsed)),
            projectId: Number(row.projectId),
            projectCode: row.projectCode ?? null,
            projectName: row.projectName ?? null,
            invoiceFile: row.invoiceFile,
            remarks: row.remarks ?? null,
            createdBy: row.createdBy !== null ? Number(row.createdBy) : null,
            createdByName: row.createdByName ?? null,
            createdAt: row.createdAt,
        }));

        return {
            data,
            meta: {
                total,
                page: filters.page,
                limit: filters.limit,
                totalPages: Math.max(1, Math.ceil(total / filters.limit)),
            },
        };
    }

    async useVoucher(dto: CreateVoucherUsageDto, userId: number | null = null) {
        const amountUsedPaise = toPaise(dto.amountUsed);
        if (amountUsedPaise <= 0) {
            throw new BadRequestException("Amount used must be greater than 0");
        }

        const [project] = await this.db
            .select({ id: projects.id })
            .from(projects)
            .where(eq(projects.id, dto.projectId))
            .limit(1);

        if (!project) {
            throw new BadRequestException(`Project with ID ${dto.projectId} does not exist`);
        }

        return this.db.transaction(async tx => {
            // Atomic row-level lock prevents concurrent overdraft race conditions
            const [lockedVoucher] = await tx
                .select({
                    id: creditCardVouchers.id,
                    voucherName: creditCardVouchers.voucherName,
                    purchaseAmount: creditCardVouchers.purchaseAmount,
                    remainingBalance: creditCardVouchers.remainingBalance,
                })
                .from(creditCardVouchers)
                .where(eq(creditCardVouchers.id, dto.voucherId))
                .for("update");

            if (!lockedVoucher) {
                throw new NotFoundException(`Voucher with ID ${dto.voucherId} not found`);
            }

            const remainingPaise = toPaise(lockedVoucher.remainingBalance);
            if (amountUsedPaise > remainingPaise) {
                throw new BadRequestException(
                    `Amount used (₹${formatPaise(amountUsedPaise)}) exceeds remaining balance (₹${formatPaise(remainingPaise)}) for voucher "${lockedVoucher.voucherName}"`
                );
            }

            const nextRemainingPaise = remainingPaise - amountUsedPaise;

            const [usage] = await tx
                .insert(creditCardVoucherUsages)
                .values({
                    voucherId: lockedVoucher.id,
                    usageDate: dto.usageDate,
                    amountUsed: formatPaise(amountUsedPaise),
                    projectId: Number(project.id),
                    invoiceFile: dto.invoiceFile.trim(),
                    remarks: dto.remarks?.trim() || null,
                    createdBy: userId,
                })
                .returning();

            await tx
                .update(creditCardVouchers)
                .set({
                    remainingBalance: formatPaise(nextRemainingPaise),
                    updatedAt: new Date(),
                })
                .where(eq(creditCardVouchers.id, lockedVoucher.id));

            return {
                id: Number(usage.id),
                voucherId: Number(lockedVoucher.id),
                voucherName: lockedVoucher.voucherName,
                usageDate: String(usage.usageDate),
                amountUsed: fromPaise(amountUsedPaise),
                remainingBalance: fromPaise(nextRemainingPaise),
                projectId: Number(project.id),
                invoiceFile: usage.invoiceFile,
                remarks: usage.remarks ?? null,
            };
        });
    }

    // -------------------------------------------------------------------------
    // Admin / Super User Only: Edit & Delete Expenses and Voucher Usages
    // -------------------------------------------------------------------------

    async updateExpense(id: number, dto: UpdateCreditCardExpenseDto) {
        return this.db.transaction(async tx => {
            const [existing] = await tx
                .select({
                    id: creditCardExpenses.id,
                    creditCardId: creditCardExpenses.creditCardId,
                    expenseType: creditCardExpenses.expenseType,
                    expenseDate: creditCardExpenses.expenseDate,
                    amount: creditCardExpenses.amount,
                    projectId: creditCardExpenses.projectId,
                    invoiceFile: creditCardExpenses.invoiceFile,
                    remarks: creditCardExpenses.remarks,
                })
                .from(creditCardExpenses)
                .where(eq(creditCardExpenses.id, id))
                .for("update");

            if (!existing) {
                throw new NotFoundException(`Credit card expense with ID ${id} not found`);
            }

            if (dto.creditCardId !== undefined) {
                const [card] = await tx
                    .select({ id: creditCards.id })
                    .from(creditCards)
                    .where(and(eq(creditCards.id, dto.creditCardId), eq(creditCards.isActive, true)))
                    .limit(1);
                if (!card) {
                    throw new NotFoundException(`Credit card with ID ${dto.creditCardId} not found`);
                }
            }

            const isVoucherPurchase = existing.expenseType === "VOUCHER_PURCHASE";
            const nextAmountPaise = dto.amount !== undefined ? toPaise(dto.amount) : toPaise(existing.amount);
            if (nextAmountPaise <= 0) {
                throw new BadRequestException("Amount must be greater than 0");
            }

            let nextProjectId = existing.projectId;
            let nextInvoice = existing.invoiceFile;

            if (!isVoucherPurchase) {
                if (dto.projectId !== undefined) {
                    if (!dto.projectId) {
                        throw new BadRequestException("Project Code is required for a Project Expense");
                    }
                    const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, dto.projectId)).limit(1);
                    if (!project) {
                        throw new BadRequestException(`Project with ID ${dto.projectId} does not exist`);
                    }
                    nextProjectId = Number(project.id);
                }
                if (dto.invoiceFile !== undefined) {
                    if (!dto.invoiceFile?.trim()) {
                        throw new BadRequestException("Invoice upload is required for a Project Expense");
                    }
                    nextInvoice = dto.invoiceFile.trim();
                }
            } else {
                nextProjectId = null;
                nextInvoice = null;

                const [voucher] = await tx
                    .select({
                        id: creditCardVouchers.id,
                        voucherName: creditCardVouchers.voucherName,
                        purchaseAmount: creditCardVouchers.purchaseAmount,
                        remainingBalance: creditCardVouchers.remainingBalance,
                    })
                    .from(creditCardVouchers)
                    .where(eq(creditCardVouchers.sourceExpenseId, id))
                    .for("update");

                if (voucher) {
                    const oldPurchasePaise = toPaise(voucher.purchaseAmount);
                    const oldRemainingPaise = toPaise(voucher.remainingBalance);
                    const usedPaise = Math.max(0, oldPurchasePaise - oldRemainingPaise);

                    if (nextAmountPaise < usedPaise) {
                        throw new BadRequestException(
                            `Cannot reduce voucher amount below already used amount (₹${formatPaise(usedPaise)})`
                        );
                    }

                    await tx
                        .update(creditCardVouchers)
                        .set({
                            voucherName: dto.voucherName !== undefined ? dto.voucherName.trim() : voucher.voucherName,
                            purchaseAmount: formatPaise(nextAmountPaise),
                            remainingBalance: formatPaise(nextAmountPaise - usedPaise),
                            updatedAt: new Date(),
                        })
                        .where(eq(creditCardVouchers.id, voucher.id));
                }
            }

            const [updated] = await tx
                .update(creditCardExpenses)
                .set({
                    creditCardId: dto.creditCardId ?? existing.creditCardId,
                    expenseDate: dto.expenseDate ?? existing.expenseDate,
                    amount: formatPaise(nextAmountPaise),
                    projectId: nextProjectId,
                    invoiceFile: nextInvoice,
                    remarks: dto.remarks !== undefined ? dto.remarks?.trim() || null : existing.remarks,
                    updatedAt: new Date(),
                })
                .where(eq(creditCardExpenses.id, id))
                .returning();

            return {
                id: Number(updated.id),
                amount: fromPaise(nextAmountPaise),
                expenseDate: String(updated.expenseDate),
            };
        });
    }

    async deleteExpense(id: number): Promise<void> {
        await this.db.transaction(async tx => {
            const [existing] = await tx
                .select({
                    id: creditCardExpenses.id,
                    expenseType: creditCardExpenses.expenseType,
                })
                .from(creditCardExpenses)
                .where(eq(creditCardExpenses.id, id))
                .for("update");

            if (!existing) {
                throw new NotFoundException(`Credit card expense with ID ${id} not found`);
            }

            if (existing.expenseType === "VOUCHER_PURCHASE") {
                const [voucher] = await tx
                    .select({ id: creditCardVouchers.id, voucherName: creditCardVouchers.voucherName })
                    .from(creditCardVouchers)
                    .where(eq(creditCardVouchers.sourceExpenseId, id))
                    .for("update");

                if (voucher) {
                    const [usageCountRow] = await tx
                        .select({ cnt: sql<number>`count(*)::int` })
                        .from(creditCardVoucherUsages)
                        .where(eq(creditCardVoucherUsages.voucherId, voucher.id));

                    if (Number(usageCountRow?.cnt ?? 0) > 0) {
                        throw new BadRequestException(
                            `Cannot delete voucher "${voucher.voucherName}" because it already has recorded usages. Delete its usage entries first.`
                        );
                    }
                }
            }

            await tx.delete(creditCardExpenses).where(eq(creditCardExpenses.id, id));
        });
    }

    async updateVoucherUsage(id: number, dto: UpdateVoucherUsageDto) {
        return this.db.transaction(async tx => {
            const [existing] = await tx
                .select({
                    id: creditCardVoucherUsages.id,
                    voucherId: creditCardVoucherUsages.voucherId,
                    usageDate: creditCardVoucherUsages.usageDate,
                    amountUsed: creditCardVoucherUsages.amountUsed,
                    projectId: creditCardVoucherUsages.projectId,
                    invoiceFile: creditCardVoucherUsages.invoiceFile,
                    remarks: creditCardVoucherUsages.remarks,
                })
                .from(creditCardVoucherUsages)
                .where(eq(creditCardVoucherUsages.id, id))
                .for("update");

            if (!existing) {
                throw new NotFoundException(`Voucher usage with ID ${id} not found`);
            }

            const [voucher] = await tx
                .select({
                    id: creditCardVouchers.id,
                    voucherName: creditCardVouchers.voucherName,
                    remainingBalance: creditCardVouchers.remainingBalance,
                })
                .from(creditCardVouchers)
                .where(eq(creditCardVouchers.id, existing.voucherId))
                .for("update");

            if (!voucher) {
                throw new NotFoundException(`Voucher with ID ${existing.voucherId} not found`);
            }

            if (dto.projectId !== undefined) {
                const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, dto.projectId)).limit(1);
                if (!project) {
                    throw new BadRequestException(`Project with ID ${dto.projectId} does not exist`);
                }
            }

            const oldAmountPaise = toPaise(existing.amountUsed);
            const nextAmountPaise = dto.amountUsed !== undefined ? toPaise(dto.amountUsed) : oldAmountPaise;
            if (nextAmountPaise <= 0) {
                throw new BadRequestException("Amount used must be greater than 0");
            }

            const availablePaise = toPaise(voucher.remainingBalance) + oldAmountPaise;
            if (nextAmountPaise > availablePaise) {
                throw new BadRequestException(
                    `Amount used (₹${formatPaise(nextAmountPaise)}) exceeds available balance (₹${formatPaise(availablePaise)}) for voucher "${voucher.voucherName}"`
                );
            }

            const nextRemainingPaise = availablePaise - nextAmountPaise;

            const [updated] = await tx
                .update(creditCardVoucherUsages)
                .set({
                    usageDate: dto.usageDate ?? existing.usageDate,
                    amountUsed: formatPaise(nextAmountPaise),
                    projectId: dto.projectId ?? existing.projectId,
                    invoiceFile: dto.invoiceFile !== undefined ? dto.invoiceFile.trim() : existing.invoiceFile,
                    remarks: dto.remarks !== undefined ? dto.remarks?.trim() || null : existing.remarks,
                })
                .where(eq(creditCardVoucherUsages.id, id))
                .returning();

            await tx
                .update(creditCardVouchers)
                .set({
                    remainingBalance: formatPaise(nextRemainingPaise),
                    updatedAt: new Date(),
                })
                .where(eq(creditCardVouchers.id, voucher.id));

            return {
                id: Number(updated.id),
                voucherId: Number(voucher.id),
                amountUsed: fromPaise(nextAmountPaise),
                remainingBalance: fromPaise(nextRemainingPaise),
            };
        });
    }

    async deleteVoucherUsage(id: number): Promise<void> {
        await this.db.transaction(async tx => {
            const [existing] = await tx
                .select({
                    id: creditCardVoucherUsages.id,
                    voucherId: creditCardVoucherUsages.voucherId,
                    amountUsed: creditCardVoucherUsages.amountUsed,
                })
                .from(creditCardVoucherUsages)
                .where(eq(creditCardVoucherUsages.id, id))
                .for("update");

            if (!existing) {
                throw new NotFoundException(`Voucher usage with ID ${id} not found`);
            }

            const [voucher] = await tx
                .select({
                    id: creditCardVouchers.id,
                    purchaseAmount: creditCardVouchers.purchaseAmount,
                    remainingBalance: creditCardVouchers.remainingBalance,
                })
                .from(creditCardVouchers)
                .where(eq(creditCardVouchers.id, existing.voucherId))
                .for("update");

            if (voucher) {
                const refundedPaise = Math.min(
                    toPaise(voucher.purchaseAmount),
                    toPaise(voucher.remainingBalance) + toPaise(existing.amountUsed)
                );
                await tx
                    .update(creditCardVouchers)
                    .set({
                        remainingBalance: formatPaise(refundedPaise),
                        updatedAt: new Date(),
                    })
                    .where(eq(creditCardVouchers.id, voucher.id));
            }

            await tx.delete(creditCardVoucherUsages).where(eq(creditCardVoucherUsages.id, id));
        });
    }

    // -------------------------------------------------------------------------
    // Reports (Strict No-Double-Counting Guarantees)
    // -------------------------------------------------------------------------

    /**
     * Card Spend Report:
     * Counts ONLY direct charges on `credit_card_expenses` (PROJECT_EXPENSE + VOUCHER_PURCHASE).
     * NEVER includes `credit_card_voucher_usages` so voucher purchases are counted ONCE on the card.
     */
    async getCardSpendReport(): Promise<{
        data: CardSpendReportRow[];
        summary: { totalProjectExpenses: number; totalVoucherPurchases: number; totalCardSpend: number };
    }> {
        const rows = await this.db
            .select({
                creditCardId: creditCards.id,
                creditCardName: creditCards.name,
                creditCardLast4: creditCards.last4,
                projectExpenseTotal: sql<string>`COALESCE(SUM(CASE WHEN ${creditCardExpenses.expenseType} = 'PROJECT_EXPENSE' THEN ${creditCardExpenses.amount} ELSE 0 END), 0)`,
                voucherPurchaseTotal: sql<string>`COALESCE(SUM(CASE WHEN ${creditCardExpenses.expenseType} = 'VOUCHER_PURCHASE' THEN ${creditCardExpenses.amount} ELSE 0 END), 0)`,
                totalCardSpend: sql<string>`COALESCE(SUM(${creditCardExpenses.amount}), 0)`,
                transactionCount: sql<number>`count(${creditCardExpenses.id})::int`,
            })
            .from(creditCards)
            .leftJoin(creditCardExpenses, eq(creditCardExpenses.creditCardId, creditCards.id))
            .where(eq(creditCards.isActive, true))
            .groupBy(creditCards.id, creditCards.name, creditCards.last4)
            .orderBy(asc(creditCards.name), asc(creditCards.last4));

        let totalProjectPaise = 0;
        let totalVoucherPaise = 0;

        const data: CardSpendReportRow[] = rows.map(row => {
            const projPaise = toPaise(row.projectExpenseTotal);
            const vouchPaise = toPaise(row.voucherPurchaseTotal);
            const totalPaise = projPaise + vouchPaise;
            totalProjectPaise += projPaise;
            totalVoucherPaise += vouchPaise;
            return {
                creditCardId: Number(row.creditCardId),
                creditCardName: row.creditCardName,
                creditCardLast4: row.creditCardLast4,
                projectExpenseTotal: fromPaise(projPaise),
                voucherPurchaseTotal: fromPaise(vouchPaise),
                totalCardSpend: fromPaise(totalPaise),
                transactionCount: Number(row.transactionCount ?? 0),
            };
        });

        return {
            data,
            summary: {
                totalProjectExpenses: fromPaise(totalProjectPaise),
                totalVoucherPurchases: fromPaise(totalVoucherPaise),
                totalCardSpend: fromPaise(totalProjectPaise + totalVoucherPaise),
            },
        };
    }

    /**
     * Project Cost Report:
     * Counts direct PROJECT_EXPENSE charges + voucher redemptions (`credit_card_voucher_usages`) per project.
     * NEVER includes unallocated VOUCHER_PURCHASE rows in project costs.
     */
    async getProjectCostReport(): Promise<{
        data: ProjectCostReportRow[];
        summary: { totalDirectCardExpenses: number; totalVoucherUsages: number; totalProjectCost: number };
    }> {
        const directAgg = this.db
            .select({
                projectId: creditCardExpenses.projectId,
                directTotal: sql<string>`COALESCE(SUM(${creditCardExpenses.amount}), 0)`.as("direct_total"),
                directCount: sql<number>`count(*)::int`.as("direct_count"),
            })
            .from(creditCardExpenses)
            .where(and(eq(creditCardExpenses.expenseType, "PROJECT_EXPENSE"), sql`${creditCardExpenses.projectId} IS NOT NULL`))
            .groupBy(creditCardExpenses.projectId)
            .as("cc_direct_proj_agg");

        const voucherUsageAgg = this.db
            .select({
                projectId: creditCardVoucherUsages.projectId,
                usageTotal: sql<string>`COALESCE(SUM(${creditCardVoucherUsages.amountUsed}), 0)`.as("usage_total"),
                usageCount: sql<number>`count(*)::int`.as("usage_count"),
            })
            .from(creditCardVoucherUsages)
            .groupBy(creditCardVoucherUsages.projectId)
            .as("cc_voucher_proj_agg");

        const rows = await this.db
            .select({
                projectId: projects.id,
                projectCode: projects.projectCode,
                projectName: projects.projectName,
                directTotal: sql<string>`COALESCE(${directAgg.directTotal}, 0)`,
                directCount: sql<number>`COALESCE(${directAgg.directCount}, 0)::int`,
                usageTotal: sql<string>`COALESCE(${voucherUsageAgg.usageTotal}, 0)`,
                usageCount: sql<number>`COALESCE(${voucherUsageAgg.usageCount}, 0)::int`,
            })
            .from(projects)
            .leftJoin(directAgg, eq(directAgg.projectId, projects.id))
            .leftJoin(voucherUsageAgg, eq(voucherUsageAgg.projectId, projects.id))
            .where(or(sql`${directAgg.directCount} > 0`, sql`${voucherUsageAgg.usageCount} > 0`))
            .orderBy(asc(projects.projectCode), asc(projects.id));

        let totalDirectPaise = 0;
        let totalUsagePaise = 0;

        const data: ProjectCostReportRow[] = rows.map(row => {
            const directPaise = toPaise(row.directTotal);
            const usagePaise = toPaise(row.usageTotal);
            totalDirectPaise += directPaise;
            totalUsagePaise += usagePaise;
            return {
                projectId: Number(row.projectId),
                projectCode: row.projectCode ?? null,
                projectName: row.projectName ?? null,
                directCardExpenseTotal: fromPaise(directPaise),
                voucherUsageTotal: fromPaise(usagePaise),
                totalProjectCost: fromPaise(directPaise + usagePaise),
                directExpenseCount: Number(row.directCount ?? 0),
                voucherUsageCount: Number(row.usageCount ?? 0),
            };
        });

        return {
            data,
            summary: {
                totalDirectCardExpenses: fromPaise(totalDirectPaise),
                totalVoucherUsages: fromPaise(totalUsagePaise),
                totalProjectCost: fromPaise(totalDirectPaise + totalUsagePaise),
            },
        };
    }
}
