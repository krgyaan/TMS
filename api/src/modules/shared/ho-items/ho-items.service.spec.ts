import { BadRequestException, Logger, NotFoundException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { DRIZZLE } from "@db/database.module";
import { hoInOut, hoItem, hoPackagingList } from "@db/schemas/shared/ho-item.schema";
import { GROUPS } from "@/config/groups";
import { OperationNotificationService } from "@/modules/operations/operation-notification.service";
import { PdfGeneratorService } from "@/modules/pdf/pdf-generator.service";
import {
    HoItemsService,
    assertSufficientStock,
    computeStockAdjustment,
    formatHundredths,
    groupMovementsByItem,
    resolveIstDayBounds,
    roundQty,
    toHundredths,
} from "./ho-items.service";
import { CreateHoItemSchema, parseHoSchema } from "./dto/ho-items.dto";

describe("HoItemsService", () => {
    const now = new Date("2026-12-28T12:00:00.000Z");

    describe("Stock & UOM helpers", () => {
        it("performs integer-hundredths math without floating-point drift", () => {
            expect(toHundredths(0.1) + toHundredths(0.2)).toBe(toHundredths(0.3));
            expect(roundQty("12.500")).toBe(12.5);
            expect(formatHundredths(1450)).toBe("14.50");
        });

        it("computes IN/OUT manual adjustments cleanly", () => {
            expect(computeStockAdjustment("10.00", 14.5)).toEqual({ movementType: "IN", qty: "4.50", finalUnits: 1450 });
            expect(computeStockAdjustment("10.00", 6.25)).toEqual({ movementType: "OUT", qty: "3.75", finalUnits: 625 });
            expect(computeStockAdjustment("10.00", 10)).toBeNull();
            expect(() => computeStockAdjustment("10.00", -1)).toThrow(BadRequestException);
        });

        it("validates cumulative stock across duplicate OUT lines", () => {
            const meta = new Map([[101, { itemDescription: "Copper Cable" }]]);
            const avail = new Map([[101, toHundredths("0.30")]]);

            expect(() =>
                assertSufficientStock(
                    [
                        { hoItemId: 101, qty: 0.1 },
                        { hoItemId: 101, qty: 0.2 },
                    ],
                    meta,
                    avail
                )
            ).not.toThrow();

            expect(() =>
                assertSufficientStock(
                    [
                        { hoItemId: 101, qty: 0.2 },
                        { hoItemId: 101, qty: 0.15 },
                    ],
                    meta,
                    avail
                )
            ).toThrow(BadRequestException);
        });
    });

    describe("IST bounds & movement grouping", () => {
        it("resolves exact IST day bounds for YYYY-MM-DD dates", () => {
            const { start, end } = resolveIstDayBounds("2026-12-28");
            expect(start).toBeInstanceOf(Date);
            expect(end).toBeInstanceOf(Date);
            expect((start as Date).toISOString()).toBe("2026-12-27T18:30:00.000Z");
            expect((end as Date).toISOString()).toBe("2026-12-28T18:30:00.000Z");
        });

        it("groups multiple IN/OUT movements for the same item accurately", () => {
            const t1 = new Date("2026-12-28T05:17:00.000Z");
            const t2 = new Date("2026-12-28T05:19:00.000Z");
            const t3 = new Date("2026-12-28T05:20:00.000Z");

            const result = groupMovementsByItem(
                [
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
                ],
                1,
                50
            );

            expect(result.summary).toEqual({
                totalInQty: 12,
                totalOutQty: 42,
                totalMovements: 3,
                totalItems: 1,
            });
            expect(result.groupedData).toHaveLength(1);
            expect(result.groupedData?.[0]).toMatchObject({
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
            expect(result.groupedData?.[0].movements).toHaveLength(3);
        });
    });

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

        it("rejects invalid warehouse/project combinations and non-positive qty", () => {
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

            expect(() =>
                parseHoSchema(CreateHoItemSchema, {
                    itemCode: 15,
                    itemDescription: "Junction Box",
                    warehouse: "HO",
                    qty: 0,
                    price: 10,
                })
            ).toThrow(BadRequestException);
        });
    });

    describe("HoItemsService orchestrator", () => {
        let service: HoItemsService;
        let insertedHoItems: Record<string, unknown>[];
        let insertedLedgerEntries: Record<string, unknown>[];
        let insertedPackagingLists: Record<string, unknown>[];
        let selectQueue: unknown[][];
        let deleteReturningRows: unknown[];
        let mockOperationNotification: { notifyHoWarehouseIn: jest.Mock };

        beforeEach(async () => {
            insertedHoItems = [];
            insertedLedgerEntries = [];
            insertedPackagingLists = [];
            selectQueue = [];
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
                        if (table === hoPackagingList) {
                            const row = Array.isArray(values) ? values[0] : values;
                            insertedPackagingLists.push(row);
                            return {
                                returning: jest.fn().mockResolvedValue([
                                    {
                                        id: 500 + insertedPackagingLists.length,
                                        ...row,
                                        createdAt: now,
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
                            returning: jest.fn().mockResolvedValue([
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
                            ]),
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
            };

            const moduleRef: TestingModule = await Test.createTestingModule({
                providers: [
                    HoItemsService,
                    { provide: DRIZZLE, useValue: mockDb },
                    { provide: OperationNotificationService, useValue: mockOperationNotification },
                    {
                        provide: PdfGeneratorService,
                        useValue: {
                            grandTotalInWords: jest.fn(() => "Rupees Five Hundred Only"),
                            generatePdfBuffer: jest.fn(async () => Buffer.from("%PDF-1.4")),
                        },
                    },
                ],
            }).compile();

            service = moduleRef.get<HoItemsService>(HoItemsService);
        });

        it("creates an HO item with qty = 50, records exactly 50.00 in ho_in_out, and fires notification", async () => {
            selectQueue.push([{ id: 77, itemCode: "UPVC-SOCK-25", itemName: "UPVC Socket", unit: "Nos" }]);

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
            expect(created.uom).toBe("Nos");
            expect(insertedHoItems).toHaveLength(1);
            expect(insertedLedgerEntries).toHaveLength(1);
            expect(insertedLedgerEntries[0]).toMatchObject({ hoItemId: 101, movementType: "IN", qty: "50.00", unit: "Nos", price: "120.00" });
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledTimes(1);
        });

        it("records a manual IN ledger adjustment when editing qty upward", async () => {
            selectQueue.push(
                [],
                [
                    {
                        id: 101,
                        itemCode: 15,
                        itemCodeLabel: "AC-CAB-001",
                        itemName: "DC Solar Cable",
                        itemDescription: "DC Solar Cable",
                        uom: "Mtr",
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
                [{ id: 101 }],
                [{ hoItemId: 101, qty: "10.00" }]
            );

            const updated = await service.update(101, { qty: 14.5 }, 11);

            expect(updated.qty).toBe(14.5);
            expect(insertedLedgerEntries).toHaveLength(1);
            expect(insertedLedgerEntries[0]).toMatchObject({
                hoItemId: 101,
                movementType: "IN",
                qty: "4.50",
                remark: "Manual quantity adjustment",
            });
        });

        it("returns immediately without blocking on WhatsApp notification and attaches batch proof to all rows", async () => {
            expect(GROUPS.HOSTORE).toBe("120363411666104303@g.us");

            selectQueue.push(
                [
                    { id: 77, itemCode: "UPVC-SOCK-25", itemName: "UPVC Socket", unit: "Nos." },
                    { id: 88, itemCode: "CPVC-PIPE-32", itemName: "CPVC Pipe", unit: "Mtr" },
                ],
                [
                    { id: 205, itemCode: 77 },
                    { id: 206, itemCode: 88 },
                ],
                [{ plNumber: "PLI001" }] // latest PLI -> generates PLI002
            );

            // Simulate a slow/hanging notification promise — recordInBatch must NOT block on it.
            let rejectNotification!: (err: Error) => void;
            mockOperationNotification.notifyHoWarehouseIn.mockImplementationOnce(
                () =>
                    new Promise((_resolve, reject) => {
                        rejectNotification = reject;
                    })
            );
            const errorSpy = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);

            const res = await service.recordInBatch(
                {
                    destinationWarehouse: "HO",
                    partyType: "VENDOR",
                    vendorId: 12,
                    partyAddress: "Industrial Area, Delhi",
                    proof: "ho-in-out-proof/batch-invoice.pdf",
                    items: [
                        { inventoryItemId: 77, qty: 10, rate: 100, gstPercent: 18, amount: 1180, make: "Finolex", model: "S25" },
                        { inventoryItemId: 88, qty: 5, rate: 400, gstPercent: 18, amount: 2360 },
                    ],
                },
                22
            );

            expect(res).toEqual({ count: 2, hoItemIds: [205, 206], packagingListId: 501, plNumber: "PLI002" });
            expect(insertedPackagingLists).toHaveLength(1);
            expect(insertedPackagingLists[0]).toMatchObject({
                plNumber: "PLI002",
                direction: "IN",
                destinationWarehouse: "HO",
                partyType: "VENDOR",
                vendorId: 12,
                subtotalTaxable: "3000.00",
                totalGst: "540.00",
                grandTotal: "3540.00",
            });
            expect(insertedLedgerEntries).toHaveLength(2);
            expect(insertedLedgerEntries[0]).toMatchObject({ packagingListId: 501, unit: "Nos.", proof: "ho-in-out-proof/batch-invoice.pdf" });
            expect(insertedLedgerEntries[1]).toMatchObject({ packagingListId: 501, unit: "Mtr", proof: "ho-in-out-proof/batch-invoice.pdf" });
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledTimes(1);
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledWith(
                expect.objectContaining({ plNumber: "PLI002" })
            );

            rejectNotification(new Error("OpenWA timeout"));
            await new Promise(resolve => setImmediate(resolve));
            expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("OpenWA timeout"), expect.anything());
            errorSpy.mockRestore();
        });

        it("accepts partyType OLD_STOCK with null vendorId and null projectId", async () => {
            selectQueue.push(
                [{ id: 77, itemCode: "UPVC-SOCK-25", itemName: "UPVC Socket", unit: "Nos." }],
                [{ id: 205, itemCode: 77 }],
                [{ plNumber: "PLI002" }]
            );

            const res = await service.recordInBatch(
                {
                    destinationWarehouse: "HO",
                    partyType: "OLD_STOCK",
                    vendorId: null,
                    projectId: null,
                    items: [{ inventoryItemId: 77, qty: 10, rate: 50, gstPercent: 0, amount: 500 }],
                },
                22
            );

            expect(res).toEqual({ count: 1, hoItemIds: [205], packagingListId: 501, plNumber: "PLI003" });
            expect(insertedPackagingLists).toHaveLength(1);
            expect(insertedPackagingLists[0]).toMatchObject({
                plNumber: "PLI003",
                direction: "IN",
                destinationWarehouse: "HO",
                partyType: "OLD_STOCK",
                vendorId: null,
                projectId: null,
            });
            expect(mockOperationNotification.notifyHoWarehouseIn).toHaveBeenCalledWith(
                expect.objectContaining({ plNumber: "PLI003", partyLabel: "Old Stock" })
            );
        });

        it("generates PLO001 and links OUT batch items inside a single transaction", async () => {
            selectQueue.push(
                [{ id: 101, itemCode: 15, itemDescription: "Copper Cable", price: "100.00" }],
                [{ hoItemId: 101, qty: "10.00" }],
                [{ id: 15, unit: "Mtr" }], // fallback unit lookup from inventory_items
                [] // no prior PLO -> generates PLO001
            );

            const res = await service.recordOutBatch(
                {
                    projectId: 42,
                    partyAddress: "NTPC Solar Park, Rajasthan",
                    items: [{ hoItemId: 101, qty: 4, rate: 100, gstPercent: 18, amount: 472 }],
                },
                7
            );

            expect(res).toEqual({ count: 1, hoItemIds: [101], packagingListId: 501, plNumber: "PLO001" });
            expect(insertedPackagingLists).toHaveLength(1);
            expect(insertedPackagingLists[0]).toMatchObject({
                plNumber: "PLO001",
                direction: "OUT",
                partyType: "PROJECT",
                projectId: 42,
                subtotalTaxable: "400.00",
                totalGst: "72.00",
                grandTotal: "472.00",
            });
            expect(insertedLedgerEntries[0]).toMatchObject({ packagingListId: 501, movementType: "OUT", qty: "4.00", unit: "Mtr" });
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
                            { hoItemId: 101, qty: 3, gstPercent: 0, amount: 0 },
                            { hoItemId: 101, qty: 2.5, gstPercent: 0, amount: 0 },
                        ],
                    },
                    7
                )
            ).rejects.toThrow(BadRequestException);
        });

        it("persists explicit chosen unit 'Mtrs' from comma-separated master unit 'Kgs, Mtrs' and rejects raw comma-separated unit", async () => {
            selectQueue.push(
                [{ id: 77, itemCode: "CU-PIPE-18", itemName: "Copper Pipe", unit: "Kgs, Mtrs" }],
                [{ id: 205, itemCode: 77 }],
                [{ plNumber: "PLI002" }]
            );

            const res = await service.recordInBatch(
                {
                    destinationWarehouse: "HO",
                    partyType: "VENDOR",
                    vendorId: 12,
                    items: [{ inventoryItemId: 77, unit: "Mtrs", qty: 54, rate: 0, gstPercent: 0, amount: 0 }],
                },
                22
            );

            expect(res.plNumber).toBe("PLI003");
            expect(insertedLedgerEntries[0]).toMatchObject({ packagingListId: 501, movementType: "IN", qty: "54.00", unit: "Mtrs" });

            selectQueue.push(
                [{ id: 77, itemCode: "CU-PIPE-18", itemName: "Copper Pipe", unit: "Kgs, Mtrs" }],
                [{ id: 205, itemCode: 77 }]
            );

            await expect(
                service.recordInBatch(
                    {
                        destinationWarehouse: "HO",
                        partyType: "VENDOR",
                        vendorId: 12,
                        items: [{ inventoryItemId: 77, unit: "Kgs, Mtrs", qty: 10, rate: 0, gstPercent: 0, amount: 0 }],
                    },
                    22
                )
            ).rejects.toThrow(BadRequestException);
        });

        it("updates a packaging list IN line item and recalculates batch grand total", async () => {
            selectQueue.push(
                [
                    {
                        id: 901,
                        hoItemId: 101,
                        packagingListId: 501,
                        movementType: "IN",
                        qty: "10.00",
                        unit: "Nos.",
                        rate: "100.00",
                        gstPercent: "0.00",
                        make: "Finolex",
                        model: "S25",
                    },
                ],
                [{ id: 101, itemDescription: "UPVC Socket" }],
                [{ subtotalTaxable: "1800.00", totalGst: "0.00", grandTotal: "1800.00" }]
            );

            const res = await service.updatePackagingListItem(
                501,
                901,
                { qty: 12, rate: 150, unit: "Mtrs", make: "Astral", model: "M30" },
                22
            );

            expect(res).toMatchObject({
                id: 901,
                hoItemId: 101,
                qty: 12,
                unit: "Mtrs",
                rate: 150,
                totalAmount: 1800,
                make: "Astral",
                model: "M30",
                batchTotals: { subtotalTaxable: 1800, totalGst: 0, grandTotal: 1800 },
            });
        });

        it("blocks deleting an IN packaging list item when stock would go negative", async () => {
            selectQueue.push(
                [
                    {
                        id: 901,
                        hoItemId: 101,
                        packagingListId: 501,
                        movementType: "IN",
                        qty: "10.00",
                    },
                ],
                [{ id: 101, itemDescription: "UPVC Socket" }],
                [{ qty: "4.00" }]
            );

            await expect(service.deletePackagingListItem(501, 901, 22)).rejects.toThrow(BadRequestException);
        });

        it("deletes the empty packaging list header when removing the last item", async () => {
            selectQueue.push(
                [
                    {
                        id: 901,
                        hoItemId: 101,
                        packagingListId: 501,
                        movementType: "OUT",
                        qty: "3.00",
                    },
                ],
                [{ id: 101, itemDescription: "UPVC Socket" }],
                [{ remainingCount: "0", subtotalTaxable: "0.00", totalGst: "0.00", grandTotal: "0.00" }]
            );

            const res = await service.deletePackagingListItem(501, 901, 22);
            expect(res).toEqual({
                deleted: true,
                batchDeleted: true,
                subtotalTaxable: 0,
                totalGst: 0,
                grandTotal: 0,
            });
        });

        it("deletes an orphaned packaging list item and empty header when parent ho_item is missing", async () => {
            selectQueue.push(
                [
                    {
                        id: 902,
                        hoItemId: 89,
                        packagingListId: 502,
                        movementType: "IN",
                        qty: "5.00",
                    },
                ],
                [], // parent ho_item ID 89 no longer exists
                [{ remainingCount: "0", subtotalTaxable: "0.00", totalGst: "0.00", grandTotal: "0.00" }]
            );

            const res = await service.deletePackagingListItem(502, 902, 22);
            expect(res).toEqual({
                deleted: true,
                batchDeleted: true,
                subtotalTaxable: 0,
                totalGst: 0,
                grandTotal: 0,
            });
        });

        it("throws NotFoundException when deleting a non-existent item", async () => {
            deleteReturningRows = [];
            await expect(service.remove(999)).rejects.toThrow(NotFoundException);
        });
    });
});
