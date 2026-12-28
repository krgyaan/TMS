import { BadRequestException, Logger, NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { DRIZZLE } from "@db/database.module";
import { hoInOut, hoItem } from "@db/schemas/shared/ho-item.schema";
import { GROUPS } from "@/config/groups";
import { OperationNotificationService } from "@/modules/operations/operation-notification.service";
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
        let mockOperationNotification: { notifyHoWarehouseIn: jest.Mock };

        beforeEach(async () => {
            insertedHoItems = [];
            insertedLedgerEntries = [];
            selectQueue = [];
            updateReturningRows = [];
            deleteReturningRows = [];
            mockOperationNotification = {
                notifyHoWarehouseIn: jest.fn().mockResolvedValue(undefined),
            };

            interface MockSelectChain {
                from: jest.Mock<MockSelectChain, []>;
                innerJoin: jest.Mock<MockSelectChain, []>;
                leftJoin: jest.Mock<MockSelectChain, []>;
                where: jest.Mock<MockSelectChain, []>;
                groupBy: jest.Mock<MockSelectChain, []>;
                orderBy: jest.Mock<MockSelectChain, []>;
                limit: jest.Mock<MockSelectChain, []>;
                offset: jest.Mock<Promise<unknown[]>, []>;
                as: jest.Mock<MockSelectChain, []>;
                for: jest.Mock<Promise<unknown[]>, []>;
                then: (onFulfilled: (value: unknown[]) => unknown) => Promise<unknown>;
            }

            const makeSelectChain = (): MockSelectChain => {
                const result = selectQueue.shift() ?? [];
                const chain: MockSelectChain = {
                    from: jest.fn((): MockSelectChain => chain),
                    innerJoin: jest.fn((): MockSelectChain => chain),
                    leftJoin: jest.fn((): MockSelectChain => chain),
                    where: jest.fn((): MockSelectChain => chain),
                    groupBy: jest.fn((): MockSelectChain => chain),
                    orderBy: jest.fn((): MockSelectChain => chain),
                    limit: jest.fn((): MockSelectChain => chain),
                    offset: jest.fn(() => Promise.resolve(result)),
                    as: jest.fn((): MockSelectChain => chain),
                    for: jest.fn(() => Promise.resolve(result)),
                    then: (onFulfilled: (value: unknown[]) => unknown) => Promise.resolve(result).then(onFulfilled),
                };
                return chain;
            };

            const mockTx = {
                select: jest.fn((): MockSelectChain => makeSelectChain()),
                insert: jest.fn((table: unknown) => ({
                    values: jest.fn((values: Record<string, unknown> | Record<string, unknown>[]) => {
                        if (table === hoItem) {
                            const row = Array.isArray(values) ? values[0] : values;
                            insertedHoItems.push(row);
                            return {
                                returning: jest.fn().mockResolvedValue([
                                    {
                                        id: 101,
                                        itemCode: row.itemCode,
                                        itemDescription: row.itemDescription,
                                        warehouse: row.warehouse,
                                        projectId: row.projectId ?? null,
                                        price: row.price,
                                        createdBy: row.createdBy ?? null,
                                        updatedBy: row.updatedBy ?? null,
                                        createdAt: now,
                                        updatedAt: now,
                                    },
                                ]),
                            };
                        }
                        if (table === hoInOut) {
                            if (Array.isArray(values)) {
                                insertedLedgerEntries.push(...values);
                            } else {
                                insertedLedgerEntries.push(values);
                            }
                        }
                        return Promise.resolve([]);
                    }),
                })),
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
                providers: [
                    HoItemsService,
                    { provide: DRIZZLE, useValue: mockDb },
                    { provide: OperationNotificationService, useValue: mockOperationNotification },
                ],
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
            selectQueue.push(
                [], // qtyAggSubquery
                [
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
                ],
                [{ id: 101 }], // locked row
                [{ qty: "100.00" }]
            );

            const updated = await service.update(101, { warehouse: "HO" }, 11);

            expect(updated.warehouse).toBe("HO");
            expect(updated.projectId).toBeNull();
            expect(updated.projectName).toBeNull();
            expect(updated.projectCode).toBeNull();
            expect(updated.qty).toBe(100);
        });

        it("records a manual IN ledger adjustment when editing qty upward", async () => {
            selectQueue.push(
                [], // qtyAggSubquery
                [
                    {
                        id: 101,
                        itemCode: 15,
                        itemCodeLabel: "AC-CAB-001",
                        itemName: "DC Solar Cable",
                        itemDescription: "DC Solar Cable",
                        warehouse: "HO",
                        projectId: null,
                        projectName: null,
                        projectCode: null,
                        qty: "10.00",
                        price: "85.00",
                        createdBy: 7,
                        updatedBy: 7,
                        createdAt: now,
                        updatedAt: now,
                    },
                ],
                [{ id: 101 }], // locked row
                [{ qty: "10.00" }]
            );

            const updated = await service.update(101, { qty: 14.5 }, 11);

            expect(updated.qty).toBe(14.5);
            expect(insertedLedgerEntries).toHaveLength(1);
            expect(insertedLedgerEntries[0]).toMatchObject({
                hoItemId: 101,
                movementType: "IN",
                qty: "4.50",
                price: "85.00",
                remark: "Manual quantity adjustment",
                createdBy: 11,
            });
        });

        it("records a manual OUT ledger adjustment when editing qty downward", async () => {
            selectQueue.push(
                [], // qtyAggSubquery
                [
                    {
                        id: 101,
                        itemCode: 15,
                        itemCodeLabel: "AC-CAB-001",
                        itemName: "DC Solar Cable",
                        itemDescription: "DC Solar Cable",
                        warehouse: "HO",
                        projectId: null,
                        projectName: null,
                        projectCode: null,
                        qty: "10.00",
                        price: "85.00",
                        createdBy: 7,
                        updatedBy: 7,
                        createdAt: now,
                        updatedAt: now,
                    },
                ],
                [{ id: 101 }], // locked row
                [{ qty: "10.00" }]
            );

            const updated = await service.update(101, { qty: 6.25 }, 11);

            expect(updated.qty).toBe(6.25);
            expect(insertedLedgerEntries).toHaveLength(1);
            expect(insertedLedgerEntries[0]).toMatchObject({
                hoItemId: 101,
                movementType: "OUT",
                qty: "3.75",
                price: "85.00",
                remark: "Manual quantity adjustment",
                createdBy: 11,
            });
        });

        it("allows decimal OUT quantities that sum to exact available stock without float drift", async () => {
            selectQueue.push(
                [{ id: 101, itemDescription: "Copper Cable", price: "100.00" }],
                [{ hoItemId: 101, qty: "0.30" }]
            );

            const res = await service.recordOutBatch(
                {
                    items: [
                        { hoItemId: 101, qty: 0.1, amount: 10 },
                        { hoItemId: 101, qty: 0.2, amount: 20 },
                    ],
                },
                7
            );

            expect(res).toEqual({ count: 2, hoItemIds: [101] });
            expect(insertedLedgerEntries).toHaveLength(2);
        });

        it("rejects OUT batch when cumulative quantity exceeds available stock", async () => {
            selectQueue.push(
                [{ id: 101, itemDescription: "Copper Cable", price: "100.00" }],
                [{ hoItemId: 101, qty: "5.00" }]
            );

            await expect(
                service.recordOutBatch(
                    {
                        items: [
                            { hoItemId: 101, qty: 3, amount: 0 },
                            { hoItemId: 101, qty: 2.5, amount: 0 },
                        ],
                    },
                    7
                )
            ).rejects.toThrow(BadRequestException);
        });

        it("creates an item with qty = 50 and records exactly 50.00 in ho_in_out", async () => {
            selectQueue.push([
                {
                    id: 77,
                    itemCode: "UPVC-SOCK-25",
                    itemName: "UPVC Socket",
                },
            ]);

            const created = await service.create(
                {
                    itemCode: 77,
                    itemDescription: "UPVC Socket",
                    warehouse: "HO",
                    projectId: null,
                    qty: 50,
                    price: 120,
                },
                7
            );

            expect(created.qty).toBe(50);
            expect(insertedHoItems).toHaveLength(1);
            expect(insertedLedgerEntries).toHaveLength(1);
            expect(insertedLedgerEntries[0]).toMatchObject({
                hoItemId: 101,
                movementType: "IN",
                qty: "50.00",
                price: "120.00",
            });
        });

        it("records IN batch with qty = 50 without multiplying or duplicating ledger rows", async () => {
            selectQueue.push(
                [{ id: 77, itemCode: "UPVC-SOCK-25", itemName: "UPVC Socket" }], // inventoryItems lookup
                [{ id: 205, itemCode: 77 }, { id: 310, itemCode: 77 }] // duplicate HO items -> picks earliest id (205)
            );

            const res = await service.recordInBatch(
                {
                    items: [{ inventoryItemId: 77, qty: 50, amount: 120 }],
                },
                7
            );

            expect(res).toEqual({ count: 1, hoItemIds: [205] });
            expect(insertedLedgerEntries).toHaveLength(1);
            expect(insertedLedgerEntries[0]).toMatchObject({
                hoItemId: 205,
                movementType: "IN",
                qty: "50.00",
                price: "120.00",
            });
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledTimes(1);
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledWith(
                expect.objectContaining({
                    createdBy: 7,
                    items: [
                        expect.objectContaining({
                            itemCodeLabel: "UPVC-SOCK-25",
                            itemDescription: "UPVC Socket",
                            warehouse: "HO",
                            qty: 50,
                            amount: 120,
                        }),
                    ],
                })
            );
        });

        it("sends one consolidated HOSTORE notification for multi-item IN batch and succeeds even if notification throws", async () => {
            expect(GROUPS.HOSTORE).toBe("120363411666104303@g.us");

            selectQueue.push(
                [
                    { id: 77, itemCode: "UPVC-SOCK-25", itemName: "UPVC Socket" },
                    { id: 88, itemCode: "CPVC-PIPE-32", itemName: "CPVC Pipe" },
                ],
                [
                    { id: 205, itemCode: 77 },
                    { id: 206, itemCode: 88 },
                ]
            );

            mockOperationNotification.notifyHoWarehouseIn.mockRejectedValueOnce(new Error("OpenWA timeout"));
            const warnSpy = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);

            const res = await service.recordInBatch(
                {
                    proof: "ho-in-out-proof/batch-invoice.pdf",
                    items: [
                        { inventoryItemId: 77, qty: 10, amount: 1200, make: "Finolex", model: "S25" },
                        { inventoryItemId: 88, qty: 5, amount: 2500 },
                    ],
                },
                22
            );

            expect(res).toEqual({ count: 2, hoItemIds: [205, 206] });
            expect(insertedLedgerEntries).toHaveLength(2);
            expect(insertedLedgerEntries[0]).toMatchObject({ proof: "ho-in-out-proof/batch-invoice.pdf" });
            expect(insertedLedgerEntries[1]).toMatchObject({ proof: "ho-in-out-proof/batch-invoice.pdf" });
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledTimes(1);
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledWith(
                expect.objectContaining({
                    createdBy: 22,
                    items: [
                        expect.objectContaining({ itemCodeLabel: "UPVC-SOCK-25", qty: 10, amount: 1200, make: "Finolex", model: "S25" }),
                        expect.objectContaining({ itemCodeLabel: "CPVC-PIPE-32", qty: 5, amount: 2500 }),
                    ],
                })
            );
            expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("OpenWA timeout"));
            warnSpy.mockRestore();
        });

        it("returns today's IN/OUT movements in a single joined query with aggregated summary", async () => {
            selectQueue.push(
                [
                    {
                        totalMovements: 2,
                        totalInQty: "50.00",
                        totalOutQty: "12.50",
                    },
                ],
                [
                    {
                        id: 501,
                        hoItemId: 101,
                        type: "IN",
                        qty: "50.00",
                        price: "120.00",
                        itemCode: 77,
                        itemCodeLabel: "UPVC-SOCK-25",
                        itemName: "UPVC Socket",
                        itemDescription: "UPVC Socket",
                        warehouse: "HO",
                        make: "Finolex",
                        model: "S25",
                        proof: null,
                        remark: "Morning delivery",
                        createdBy: 7,
                        createdByName: "Rahul Sharma",
                        createdAt: now,
                    },
                    {
                        id: 502,
                        hoItemId: 102,
                        type: "OUT",
                        qty: "12.50",
                        price: "250.00",
                        itemCode: 88,
                        itemCodeLabel: "CPVC-PIPE-32",
                        itemName: "CPVC Pipe",
                        itemDescription: "CPVC Pipe 32mm",
                        warehouse: "Project",
                        make: null,
                        model: null,
                        proof: null,
                        remark: "Issued to site",
                        createdBy: 9,
                        createdByName: "Amit Kumar",
                        createdAt: now,
                    },
                ]
            );

            const res = await service.findTodayMovements({ page: 1, limit: 50, groupBy: "movement" });

            expect(res.summary).toEqual({
                totalInQty: 50,
                totalOutQty: 12.5,
                totalMovements: 2,
            });
            expect(res.meta).toEqual({
                total: 2,
                page: 1,
                limit: 50,
                totalPages: 1,
            });
            expect(res.data).toHaveLength(2);
            expect(res.data[0]).toMatchObject({
                id: 501,
                type: "IN",
                qty: 50,
                itemCodeLabel: "UPVC-SOCK-25",
                warehouse: "HO",
                createdByName: "Rahul Sharma",
            });
            expect(res.data[1]).toMatchObject({
                id: 502,
                type: "OUT",
                qty: 12.5,
                itemCodeLabel: "CPVC-PIPE-32",
                warehouse: "Project",
                createdByName: "Amit Kumar",
            });
        });

        it("groups multiple IN/OUT movements for the same item into one item-wise row in a single query", async () => {
            const t1 = new Date("2026-12-28T05:17:00.000Z");
            const t2 = new Date("2026-12-28T05:19:00.000Z");
            const t3 = new Date("2026-12-28T05:20:00.000Z");

            selectQueue.push([
                {
                    id: 83,
                    hoItemId: 57,
                    type: "IN",
                    qty: "6.00",
                    price: "380000.00",
                    itemCode: 461,
                    itemCodeLabel: "HO-LOCAL-461",
                    itemName: "Split AC",
                    itemDescription: "Split AC",
                    uom: "Nos",
                    warehouse: "HO",
                    make: "Carrier",
                    model: "CAI24XD5R36WO",
                    proof: null,
                    remark: null,
                    createdBy: 22,
                    createdByName: "Rahul Sharma",
                    createdAt: t3,
                },
                {
                    id: 82,
                    hoItemId: 57,
                    type: "OUT",
                    qty: "42.00",
                    price: "300000.00",
                    itemCode: 461,
                    itemCodeLabel: "HO-LOCAL-461",
                    itemName: "Split AC",
                    itemDescription: "Split AC",
                    uom: "Nos",
                    warehouse: "HO",
                    make: null,
                    model: null,
                    proof: null,
                    remark: "Out",
                    createdBy: 22,
                    createdByName: "Rahul Sharma",
                    createdAt: t2,
                },
                {
                    id: 81,
                    hoItemId: 57,
                    type: "IN",
                    qty: "6.00",
                    price: "300000.00",
                    itemCode: 461,
                    itemCodeLabel: "HO-LOCAL-461",
                    itemName: "Split AC",
                    itemDescription: "Split AC",
                    uom: "Nos",
                    warehouse: "HO",
                    make: "Carrier",
                    model: "CAI24XD5R36WO",
                    proof: null,
                    remark: null,
                    createdBy: 22,
                    createdByName: "Rahul Sharma",
                    createdAt: t1,
                },
            ]);

            const res = await service.findTodayMovements({ page: 1, limit: 50, date: "2026-12-28", groupBy: "item" });

            expect(res.summary).toEqual({
                totalInQty: 12,
                totalOutQty: 42,
                totalMovements: 3,
                totalItems: 1,
            });
            expect(res.meta.total).toBe(1);
            expect(res.groupedData).toHaveLength(1);
            expect(res.groupedData?.[0]).toMatchObject({
                hoItemId: 57,
                itemCodeLabel: "HO-LOCAL-461",
                uom: "Nos",
                warehouse: "HO",
                totalInQty: 12,
                totalOutQty: 42,
                netQty: -30,
                totalInAmount: 680000,
                totalOutAmount: 300000,
                movementCount: 3,
                lastMovementAt: t3,
                addedByNames: ["Rahul Sharma"],
                makeModels: ["Carrier / CAI24XD5R36WO"],
                remarks: ["Out"],
            });
            expect(res.groupedData?.[0].movements).toHaveLength(3);
        });

        it("throws NotFoundException when deleting a non-existent item", async () => {
            deleteReturningRows = [];
            await expect(service.remove(999)).rejects.toThrow(NotFoundException);
        });
    });
});
