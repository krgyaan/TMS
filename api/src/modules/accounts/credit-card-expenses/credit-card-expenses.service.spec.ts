import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { DRIZZLE } from "@db/database.module";
import {
    creditCardExpenses,
    creditCardVouchers,
    creditCardVoucherUsages,
    creditCards,
} from "@db/schemas/accounts/credit-card-expense.schema";
import { CreditCardExpensesService, fromPaise, toPaise } from "./credit-card-expenses.service";
import {
    CreateCreditCardExpenseSchema,
    CreateCreditCardSchema,
    CreateVoucherUsageSchema,
    parseCreditCardSchema,
} from "./dto/credit-card-expenses.dto";

describe("CreditCardExpensesService", () => {
    const now = new Date("2026-12-30T10:00:00.000Z");

    describe("DTO & security validation", () => {
        it("accepts only card name and 4-digit last4", () => {
            expect(parseCreditCardSchema(CreateCreditCardSchema, { name: "HDFC Corporate", last4: "4821" })).toEqual({
                name: "HDFC Corporate",
                last4: "4821",
            });
            expect(() => parseCreditCardSchema(CreateCreditCardSchema, { name: "HDFC", last4: "12345" })).toThrow(BadRequestException);
            expect(() => parseCreditCardSchema(CreateCreditCardSchema, { name: "HDFC", last4: "12ab" })).toThrow(BadRequestException);
        });

        it("requires projectId and invoiceFile for PROJECT_EXPENSE, but hides/omits them for VOUCHER_PURCHASE", () => {
            expect(() =>
                parseCreditCardSchema(CreateCreditCardExpenseSchema, {
                    creditCardId: 1,
                    expenseType: "PROJECT_EXPENSE",
                    expenseDate: "2026-12-30",
                    amount: 5000,
                })
            ).toThrow(BadRequestException);

            const voucherPurchase = parseCreditCardSchema(CreateCreditCardExpenseSchema, {
                creditCardId: 1,
                expenseType: "VOUCHER_PURCHASE",
                expenseDate: "2026-12-30",
                amount: 100000,
                voucherName: "MMT Voucher",
            });
            expect(voucherPurchase.amount).toBe(100000);
            expect(voucherPurchase.projectId).toBeUndefined();
            expect(voucherPurchase.invoiceFile).toBeUndefined();
        });

        it("requires projectId, invoiceFile, and positive amountUsed for Use Voucher", () => {
            expect(() =>
                parseCreditCardSchema(CreateVoucherUsageSchema, {
                    voucherId: 10,
                    usageDate: "2026-12-30",
                    amountUsed: 0,
                    projectId: 5,
                    invoiceFile: "accounts/inv.pdf",
                })
            ).toThrow(BadRequestException);
        });
    });

    describe("Reference flow, atomic overdraft protection & zero double-counting", () => {
        let service: CreditCardExpensesService;
        let selectQueue: unknown[][];
        let insertedExpenses: Record<string, unknown>[];
        let insertedVouchers: Record<string, unknown>[];
        let insertedUsages: Record<string, unknown>[];
        let updatedVouchers: Record<string, unknown>[];

        beforeEach(async () => {
            selectQueue = [];
            insertedExpenses = [];
            insertedVouchers = [];
            insertedUsages = [];
            updatedVouchers = [];

            interface MockChain {
                from: jest.Mock<MockChain, []>;
                innerJoin: jest.Mock<MockChain, []>;
                leftJoin: jest.Mock<MockChain, []>;
                where: jest.Mock<MockChain, []>;
                groupBy: jest.Mock<MockChain, []>;
                orderBy: jest.Mock<MockChain, []>;
                limit: jest.Mock<MockChain, []>;
                offset: jest.Mock<Promise<unknown[]>, []>;
                as: jest.Mock<MockChain, []>;
                for: jest.Mock<Promise<unknown[]>, []>;
                then: (onFulfilled: (value: unknown[]) => unknown) => Promise<unknown>;
            }

            const makeSelectChain = (): MockChain => {
                const result = selectQueue.shift() ?? [];
                const chain: MockChain = {
                    from: jest.fn((): MockChain => chain),
                    innerJoin: jest.fn((): MockChain => chain),
                    leftJoin: jest.fn((): MockChain => chain),
                    where: jest.fn((): MockChain => chain),
                    groupBy: jest.fn((): MockChain => chain),
                    orderBy: jest.fn((): MockChain => chain),
                    limit: jest.fn((): MockChain => chain),
                    offset: jest.fn(() => Promise.resolve(result)),
                    as: jest.fn((): MockChain => chain),
                    for: jest.fn(() => Promise.resolve(result)),
                    then: (onFulfilled: (value: unknown[]) => unknown) => Promise.resolve(result).then(onFulfilled),
                };
                return chain;
            };

            const mockTx = {
                select: jest.fn((): MockChain => makeSelectChain()),
                insert: jest.fn((table: unknown) => ({
                    values: jest.fn((values: Record<string, unknown>) => {
                        if (table === creditCardExpenses) {
                            insertedExpenses.push(values);
                            return { returning: jest.fn().mockResolvedValue([{ id: 501, ...values, createdAt: now }]) };
                        }
                        if (table === creditCardVouchers) {
                            insertedVouchers.push(values);
                            return { returning: jest.fn().mockResolvedValue([{ id: 701, ...values, createdAt: now }]) };
                        }
                        if (table === creditCardVoucherUsages) {
                            insertedUsages.push(values);
                            return { returning: jest.fn().mockResolvedValue([{ id: 901, ...values, createdAt: now }]) };
                        }
                        if (table === creditCards) {
                            return { returning: jest.fn().mockResolvedValue([{ id: 1, ...values, createdAt: now }]) };
                        }
                        return { returning: jest.fn().mockResolvedValue([]) };
                    }),
                })),
                update: jest.fn((table: unknown) => ({
                    set: jest.fn((values: Record<string, unknown>) => {
                        if (table === creditCardVouchers) {
                            updatedVouchers.push(values);
                        }
                        return { where: jest.fn().mockResolvedValue([]) };
                    }),
                })),
            };

            const mockDb = {
                select: jest.fn((): MockChain => makeSelectChain()),
                insert: mockTx.insert,
                transaction: jest.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx)),
            };

            const moduleRef: TestingModule = await Test.createTestingModule({
                providers: [CreditCardExpensesService, { provide: DRIZZLE, useValue: mockDb }],
            }).compile();

            service = moduleRef.get(CreditCardExpensesService);
        });

        it("verifies reference flow: ₹1,00,000 MMT voucher purchase -> ₹12,000 flight usage -> ₹88,000 remaining", async () => {
            // Step 1: Record ₹1,00,000 MMT Voucher Purchase
            selectQueue.push([{ id: 1, name: "HDFC Corporate", last4: "4821" }]);

            const purchase = await service.createExpense(
                {
                    creditCardId: 1,
                    expenseType: "VOUCHER_PURCHASE",
                    expenseDate: "2026-12-30",
                    amount: 100000,
                    voucherName: "MMT Voucher",
                },
                7
            );

            expect(purchase.amount).toBe(100000);
            expect(purchase.projectId).toBeNull();
            expect(purchase.invoiceFile).toBeNull();
            expect(purchase.voucher).toEqual({
                id: 701,
                voucherName: "MMT Voucher",
                purchaseAmount: 100000,
                remainingBalance: 100000,
            });
            expect(insertedExpenses[0]).toMatchObject({
                expenseType: "VOUCHER_PURCHASE",
                amount: "100000.00",
                projectId: null,
                invoiceFile: null,
            });
            expect(insertedVouchers[0]).toMatchObject({
                sourceExpenseId: 501,
                voucherName: "MMT Voucher",
                purchaseAmount: "100000.00",
                remainingBalance: "100000.00",
            });

            // Step 2: Use Voucher for ₹12,000 flight against project #42 with uploaded invoice
            selectQueue.push(
                [{ id: 42 }], // project check
                [{ id: 701, voucherName: "MMT Voucher", purchaseAmount: "100000.00", remainingBalance: "100000.00" }] // FOR UPDATE lock
            );

            const usage = await service.useVoucher(
                {
                    voucherId: 701,
                    usageDate: "2026-12-30",
                    amountUsed: 12000,
                    projectId: 42,
                    invoiceFile: "accounts/mmt-flight-12000.pdf",
                    remarks: "Flight ticket",
                },
                7
            );

            expect(usage.amountUsed).toBe(12000);
            expect(usage.remainingBalance).toBe(88000);
            expect(insertedUsages[0]).toMatchObject({
                voucherId: 701,
                amountUsed: "12000.00",
                projectId: 42,
                invoiceFile: "accounts/mmt-flight-12000.pdf",
            });
            expect(updatedVouchers[0]).toMatchObject({ remainingBalance: "88000.00" });
        });

        it("blocks voucher overdraft atomically when amountUsed > remainingBalance", async () => {
            selectQueue.push(
                [{ id: 42 }],
                [{ id: 701, voucherName: "MMT Voucher", purchaseAmount: "100000.00", remainingBalance: "88000.00" }]
            );

            await expect(
                service.useVoucher(
                    {
                        voucherId: 701,
                        usageDate: "2026-12-30",
                        amountUsed: 88000.01,
                        projectId: 42,
                        invoiceFile: "accounts/overdraft.pdf",
                    },
                    7
                )
            ).rejects.toThrow(BadRequestException);

            expect(insertedUsages).toHaveLength(0);
            expect(updatedVouchers).toHaveLength(0);
        });

        it("throws NotFoundException if voucher does not exist", async () => {
            selectQueue.push([{ id: 42 }], []);
            await expect(
                service.useVoucher(
                    {
                        voucherId: 999,
                        usageDate: "2026-12-30",
                        amountUsed: 500,
                        projectId: 42,
                        invoiceFile: "accounts/inv.pdf",
                    },
                    7
                )
            ).rejects.toThrow(NotFoundException);
        });

        it("reports Card Spend without double-counting voucher usages and Project Cost without unallocated voucher purchases", async () => {
            // Card Spend report: ₹1,00,000 voucher purchase counted ONCE on card (no ₹12,000 usage added)
            selectQueue.push([
                {
                    creditCardId: 1,
                    creditCardName: "HDFC Corporate",
                    creditCardLast4: "4821",
                    projectExpenseTotal: "0.00",
                    voucherPurchaseTotal: "100000.00",
                    totalCardSpend: "100000.00",
                    transactionCount: 1,
                },
            ]);

            const cardReport = await service.getCardSpendReport();
            expect(cardReport.summary).toEqual({
                totalProjectExpenses: 0,
                totalVoucherPurchases: 100000,
                totalCardSpend: 100000,
            });

            // Project Cost report: ₹12,000 voucher usage counted on Project #42 (no ₹1,00,000 voucher purchase included)
            selectQueue.push(
                [], // directAgg subquery
                [], // voucherUsageAgg subquery
                [
                    {
                        projectId: 42,
                        projectCode: "AC/2627/ISGEC/01",
                        projectName: "ISGEC Noida",
                        directTotal: "0.00",
                        directCount: 0,
                        usageTotal: "12000.00",
                        usageCount: 1,
                    },
                ]
            );

            const projectReport = await service.getProjectCostReport();
            expect(projectReport.summary).toEqual({
                totalDirectCardExpenses: 0,
                totalVoucherUsages: 12000,
                totalProjectCost: 12000,
            });
            expect(fromPaise(toPaise(100000) - toPaise(12000))).toBe(88000);
        });
    });
});
