import assert from "node:assert/strict";
import test from "node:test";
import {
    computeItemCategoryCounts,
    filterInventoryItems,
    filterRowsByQuery,
    indexById,
    mapApplianceDto,
    mapItemDto,
    mapPeriodReportDto,
    mapPurchaseDto,
} from "../src/modules/hrms/office-inventory/helpers/officeInventory.mappers.ts";

test("mapItemDto normalizes numeric strings and pre-indexes lowercase search tokens", () => {
    const mapped = mapItemDto({
        id: "12",
        category: "Housekeeping",
        itemCode: "HK-012",
        itemName: "Floor Cleaner 5L",
        unit: "Can",
        minStockLevel: "5",
        openingStock: "10",
        totalPurchased: "4.5",
        totalConsumed: "11.5",
        currentStock: "3",
        status: "LOW STOCK",
        createdAt: "2026-11-01T00:00:00Z",
        updatedAt: "2026-11-02T00:00:00Z",
    });

    assert.equal(mapped.id, 12);
    assert.equal(mapped.minStockLevel, 5);
    assert.equal(mapped.currentStock, 3);
    assert.equal(mapped.status, "LOW STOCK");
    assert.ok(mapped._search?.includes("hk-012"));
    assert.ok(mapped._search?.includes("floor cleaner 5l"));
});

test("computeItemCategoryCounts aggregates all category and low-stock counts in one pass", () => {
    const items = [
        mapItemDto({
            id: 1,
            category: "Housekeeping",
            itemCode: "HK-001",
            itemName: "Phenyl",
            unit: "Bottle",
            minStockLevel: 5,
            openingStock: 2,
            totalPurchased: 0,
            totalConsumed: 0,
            currentStock: 2,
            status: "LOW STOCK",
            createdAt: "",
            updatedAt: "",
        }),
        mapItemDto({
            id: 2,
            category: "Pantry",
            itemCode: "PN-001",
            itemName: "Tea Bags",
            unit: "Box",
            minStockLevel: 2,
            openingStock: 10,
            totalPurchased: 0,
            totalConsumed: 0,
            currentStock: 10,
            status: "OK",
            createdAt: "",
            updatedAt: "",
        }),
        mapItemDto({
            id: 3,
            category: "Stationery",
            itemCode: "ST-001",
            itemName: "A4 Rim",
            unit: "Packet",
            minStockLevel: 5,
            openingStock: 5,
            totalPurchased: 0,
            totalConsumed: 0,
            currentStock: 5,
            status: "LOW STOCK",
            createdAt: "",
            updatedAt: "",
        }),
    ];

    assert.deepEqual(computeItemCategoryCounts(items), {
        All: 3,
        Housekeeping: 1,
        Pantry: 1,
        Stationery: 1,
        LOW: 2,
    });

    // O(1) reference preservation when unfiltered
    assert.equal(filterInventoryItems(items, "All", ""), items);

    // Filtered by LOW + query
    const lowFiltered = filterInventoryItems(items, "LOW", "st-001");
    assert.equal(lowFiltered.length, 1);
    assert.equal(lowFiltered[0].id, 3);

    // O(1) Map lookup by id
    const byId = indexById(items);
    assert.equal(byId.get(2)?.itemName, "Tea Bags");
    assert.equal(byId.get(999), undefined);
});

test("filterRowsByQuery and report/appliance mappers preserve types and references", () => {
    const purchases = [
        mapPurchaseDto({
            id: "7",
            purchaseDate: "2026-11-20",
            itemId: "2",
            itemCode: "PN-001",
            itemName: "Tea Bags",
            category: "Pantry",
            unit: "Box",
            qtyPurchased: "4",
            rate: "150.5",
            amount: "602",
            supplier: "Metro Cash & Carry",
            notes: "",
            createdAt: "",
        }),
    ];

    assert.equal(purchases[0].notes, null);
    assert.equal(filterRowsByQuery(purchases, ""), purchases);
    assert.equal(filterRowsByQuery(purchases, "metro").length, 1);
    assert.equal(filterRowsByQuery(purchases, "nonexistent").length, 0);

    const appliance = mapApplianceDto({
        id: "3",
        applianceCode: "AP-003",
        applianceName: "Coffee Machine",
        brandModel: "",
        location: "Pantry",
        purchaseCost: null,
        serviceFrequency: "Quarterly",
        cleaningFrequency: "Weekly",
        status: "In Service",
        serviceVisitsCount: "2",
        totalMaintenanceExpense: "1250",
        cleaningsCount: "8",
        isCleaningOverdue: false,
        createdAt: "",
        updatedAt: "",
    });
    assert.equal(appliance.brandModel, null);
    assert.equal(appliance.purchaseCost, null);
    assert.equal(appliance.totalMaintenanceExpense, 1250);

    const report = mapPeriodReportDto({
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        category: "All",
        rows: [
            {
                id: "1",
                itemCode: "HK-001",
                itemName: "Phenyl",
                category: "Housekeeping",
                unit: "Bottle",
                qtyPurchased: "5",
                purchaseAmount: "500",
                qtyConsumed: "3",
                currentStock: "4",
                minStockLevel: "5",
                status: "LOW STOCK",
            },
        ],
        totals: {
            qtyPurchased: "5",
            purchaseAmount: "500",
            qtyConsumed: "3",
        },
    });
    assert.equal(report.totals.purchaseAmount, 500);
    assert.equal(report.rows[0].qtyConsumed, 3);
});
