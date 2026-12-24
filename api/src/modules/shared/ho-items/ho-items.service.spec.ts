import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { DRIZZLE } from "@db/database.module";
import { hoInOut, hoItem } from "@db/schemas/shared/ho-item.schema";
import { HoItemsService } from "./ho-items.service";
import { CreateHoItemSchema, parseHoSchema } from "./dto/ho-items.dto";

describe("HoItemsService & DTOs", () => {
    const now = new Date("2026-12-03T12:00:00.000Z");

    describe("CreateHoItemSchema validation", () => {
        it("accepts HO entry with integer inventory_items id and without projectId", () => {
            const parsed = parseHoSchema(CreateHoItemSchema, {
                itemCode: 15,
                itemDescription: "Copper Cable 4Sqmm",
                warehouse: "HO",
                projectId: null,
                qty: 25,
                price: 150.5,
            });

            expect(parsed.itemCode).toBe(15);
            expect(parsed.warehouse).toBe("HO");
            expect(parsed.qty).toBe(25);
            expect(parsed.price).toBe(150.5);
        });

        it("rejects non-numeric or non-positive itemCode", () => {
            expect(() =>
                parseHoSchema(CreateHoItemSchema, {
                    itemCode: "ITM-001",
                    itemDescription: "Copper Cable 4Sqmm",
                    warehouse: "HO",
                    qty: 10,
                    price: 100,
                })
            ).toThrow(BadRequestException);

            expect(() =>
                parseHoSchema(CreateHoItemSchema, {
                    itemCode: 0,
                    itemDescription: "Copper Cable 4Sqmm",
                    warehouse: "HO",
                    qty: 10,
                    price: 100,
                })
            ).toThrow(BadRequestException);
        });

        it("rejects Project warehouse without projectId", () => {
            expect(() =>
                parseHoSchema(CreateHoItemSchema, {
                    itemCode: 15,
                    itemDescription: "Solar Inverter",
                    warehouse: "Project",
                    projectId: null,
                    qty: 5,
                    price: 1000,
                })
            ).toThrow(BadRequestException);
        });

        it("rejects non-positive qty and negative price", () => {
            expect(() =>
                parseHoSchema(CreateHoItemSchema, {
                    itemCode: 15,
                    itemDescription: "Junction Box",
                    warehouse: "HO",
                    qty: 0,
                    price: 10,
                })
            ).toThrow(BadRequestException);

            expect(() =>
                parseHoSchema(CreateHoItemSchema, {
                    itemCode: 15,
                    itemDescription: "Junction Box",
                    warehouse: "HO",
                    qty: 2,
                    price: -1,
                })
            ).toThrow(BadRequestException);
        });
    });

    describe("HoItemsService", () => {
        let service: HoItemsService;
        let insertedHoItems: Record<string, unknown>[];
        let insertedLedgerEntries: Record<string, unknown>[];
        let selectQueue: unknown[][];
        let updateReturningRows: unknown[];
        let deleteReturningRows: unknown[];

        beforeEach(async () => {
            insertedHoItems = [];
            insertedLedgerEntries = [];
            selectQueue = [];
            updateReturningRows = [];
            deleteReturningRows = [];

            interface MockSelectChain {
                from: jest.Mock<MockSelectChain, []>;
                leftJoin: jest.Mock<MockSelectChain, []>;
                where: jest.Mock<MockSelectChain, []>;
                orderBy: jest.Mock<MockSelectChain, []>;
                limit: jest.Mock<MockSelectChain, []>;
                offset: jest.Mock<Promise<unknown[]>, []>;
                then: (onFulfilled: (value: unknown[]) => unknown) => Promise<unknown>;
            }

            const makeSelectChain = (): MockSelectChain => {
                const result = selectQueue.shift() ?? [];
                const chain: MockSelectChain = {
                    from: jest.fn((): MockSelectChain => chain),
                    leftJoin: jest.fn((): MockSelectChain => chain),
                    where: jest.fn((): MockSelectChain => chain),
                    orderBy: jest.fn((): MockSelectChain => chain),
                    limit: jest.fn((): MockSelectChain => chain),
                    offset: jest.fn(() => Promise.resolve(result)),
                    then: (onFulfilled: (value: unknown[]) => unknown) => Promise.resolve(result).then(onFulfilled),
                };
                return chain;
            };

            const mockTx = {
                insert: jest.fn((table: unknown) => ({
                    values: jest.fn((values: Record<string, unknown>) => {
                        if (table === hoItem) {
                            insertedHoItems.push(values);
                            return {
                                returning: jest.fn().mockResolvedValue([
                                    {
                                        id: 101,
                                        itemCode: values.itemCode,
                                        itemDescription: values.itemDescription,
                                        warehouse: values.warehouse,
                                        projectId: values.projectId ?? null,
                                        qty: values.qty,
                                        price: values.price,
                                        createdBy: values.createdBy ?? null,
                                        updatedBy: values.updatedBy ?? null,
                                        createdAt: now,
                                        updatedAt: now,
                                    },
                                ]),
                            };
                        }
                        if (table === hoInOut) {
                            insertedLedgerEntries.push(values);
                        }
                        return Promise.resolve([]);
                    }),
                })),
            };

            const mockDb = {
                select: jest.fn((): MockSelectChain => makeSelectChain()),
                transaction: jest.fn(async (callback: (tx: typeof mockTx) => Promise<unknown>) => callback(mockTx)),
                update: jest.fn(() => ({
                    set: jest.fn((values: Record<string, unknown>) => ({
                        where: jest.fn(() => ({
                            returning: jest.fn().mockImplementation(() => {
                                if (updateReturningRows.length > 0) {
                                    return Promise.resolve(updateReturningRows);
                                }
                                return Promise.resolve([
                                    {
                                        id: 101,
                                        itemCode: values.itemCode,
                                        itemDescription: values.itemDescription,
                                        warehouse: values.warehouse,
                                        projectId: values.projectId ?? null,
                                        qty: values.qty,
                                        price: values.price,
                                        createdBy: 7,
                                        updatedBy: values.updatedBy ?? null,
                                        createdAt: now,
                                        updatedAt: now,
                                    },
                                ]);
                            }),
                        })),
                    })),
                })),
                delete: jest.fn(() => ({
                    where: jest.fn(() => ({
                        returning: jest.fn().mockImplementation(() => Promise.resolve(deleteReturningRows)),
                    })),
                })),
            };

            const moduleRef: TestingModule = await Test.createTestingModule({
                providers: [HoItemsService, { provide: DRIZZLE, useValue: mockDb }],
            }).compile();

            service = moduleRef.get<HoItemsService>(HoItemsService);
        });

        it("creates an HO item referencing inventory_items.id and inserts an initial IN ledger row in one transaction", async () => {
            selectQueue.push([
                {
                    id: 15,
                    itemCode: "AC-CAB-001",
                    itemName: "DC Solar Cable",
                },
            ]);

            const created = await service.create(
                {
                    itemCode: 15,
                    itemDescription: "DC Solar Cable",
                    warehouse: "HO",
                    projectId: 99,
                    qty: 12.5,
                    price: 85,
                },
                7
            );

            expect(created.id).toBe(101);
            expect(created.itemCode).toBe(15);
            expect(created.itemCodeLabel).toBe("AC-CAB-001");
            expect(created.warehouse).toBe("HO");
            expect(created.projectId).toBeNull();
            expect(created.qty).toBe(12.5);
            expect(created.price).toBe(85);

            expect(insertedHoItems).toHaveLength(1);
            expect(insertedHoItems[0]?.itemCode).toBe(15);
            expect(insertedHoItems[0]?.projectId).toBeNull();

            expect(insertedLedgerEntries).toHaveLength(1);
            expect(insertedLedgerEntries[0]).toMatchObject({
                hoItemId: 101,
                movementType: "IN",
                qty: "12.50",
                price: "85.00",
                createdBy: 7,
            });
        });

        it("rejects creation if referenced inventory_items id does not exist", async () => {
            selectQueue.push([]);

            await expect(
                service.create(
                    {
                        itemCode: 9999,
                        itemDescription: "Unknown Item",
                        warehouse: "HO",
                        projectId: null,
                        qty: 1,
                        price: 10,
                    },
                    7
                )
            ).rejects.toThrow(BadRequestException);
        });

        it("validates project existence when creating a Project warehouse item", async () => {
            selectQueue.push(
                [
                    {
                        id: 22,
                        itemCode: "DC-MOD-550",
                        itemName: "550Wp Mono PERC Module",
                    },
                ],
                [
                    {
                        id: 42,
                        projectName: "NTPC Solar Park",
                        projectCode: "AC/2627/NTPC/0042",
                    },
                ]
            );

            const created = await service.create(
                {
                    itemCode: 22,
                    itemDescription: "550Wp Mono PERC Module",
                    warehouse: "Project",
                    projectId: 42,
                    qty: 100,
                    price: 11200,
                },
                9
            );

            expect(created.itemCode).toBe(22);
            expect(created.itemCodeLabel).toBe("DC-MOD-550");
            expect(created.projectId).toBe(42);
            expect(created.projectName).toBe("NTPC Solar Park");
            expect(created.projectCode).toBe("AC/2627/NTPC/0042");
        });

        it("clears projectId when updating warehouse from Project to HO", async () => {
            selectQueue.push([
                {
                    id: 101,
                    itemCode: 22,
                    itemCodeLabel: "DC-MOD-550",
                    itemName: "550Wp Mono PERC Module",
                    itemDescription: "550Wp Mono PERC Module",
                    warehouse: "Project",
                    projectId: 42,
                    projectName: "NTPC Solar Park",
                    projectCode: "AC/2627/NTPC/0042",
                    qty: "100.00",
                    price: "11200.00",
                    createdBy: 9,
                    updatedBy: 9,
                    createdAt: now,
                    updatedAt: now,
                },
            ]);

            const updated = await service.update(101, { warehouse: "HO" }, 11);

            expect(updated.warehouse).toBe("HO");
            expect(updated.projectId).toBeNull();
            expect(updated.projectName).toBeNull();
            expect(updated.projectCode).toBeNull();
        });

        it("throws NotFoundException when deleting a non-existent item", async () => {
            deleteReturningRows = [];
            await expect(service.remove(999)).rejects.toThrow(NotFoundException);
        });
    });
});
