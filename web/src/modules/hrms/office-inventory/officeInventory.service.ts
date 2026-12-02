import { BaseApiService } from "@/services/api/base.service";
import {
    mapApplianceCleaningDto,
    mapApplianceDto,
    mapApplianceServiceDto,
    mapConsumptionDto,
    mapEquipmentDto,
    mapEquipmentLogDto,
    mapItemDto,
    mapPeriodReportDto,
    mapPurchaseDto,
    mapWeeklyTasksDto,
    type RawOfficeApplianceCleaningDto,
    type RawOfficeApplianceDto,
    type RawOfficeApplianceServiceDto,
    type RawOfficeInventoryConsumptionDto,
    type RawOfficeEquipmentDto,
    type RawOfficeEquipmentLogDto,
    type RawOfficeInventoryItemDto,
    type RawOfficeInventoryPurchaseDto,
    type RawPeriodReportDto,
} from "./helpers/officeInventory.mappers";
import type {
    OfficeInventoryItem,
    OfficeInventoryItemPayload,
    OfficeInventoryPurchase,
    OfficeInventoryPurchasePayload,
    OfficeInventoryBulkPurchasePayload,
    OfficeInventoryConsumption,
    OfficeInventoryConsumptionPayload,
    OfficeEquipment,
    OfficeEquipmentPayload,
    OfficeEquipmentLog,
    OfficeEquipmentLogPayload,
    OfficeAppliance,
    OfficeAppliancePayload,
    OfficeApplianceService,
    OfficeApplianceServicePayload,
    OfficeApplianceCleaning,
    OfficeApplianceCleaningPayload,
    PeriodReport,
    WeeklyTasksDashboard,
} from "./types";

function mapArray<TRaw, TOut>(rows: TRaw[], mapper: (raw: TRaw) => TOut): TOut[] {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const out = new Array<TOut>(rows.length);
    for (let i = 0; i < rows.length; i++) {
        out[i] = mapper(rows[i]);
    }
    return out;
}

class OfficeInventoryApiService extends BaseApiService {
    constructor() {
        super("/hrms/office-inventory");
    }

    // Items
    async listItems(): Promise<OfficeInventoryItem[]> {
        const raw = await this.get<RawOfficeInventoryItemDto[]>("/items");
        return mapArray(raw, mapItemDto);
    }
    getNextItemCode(category: string): Promise<{ code: string }> {
        return this.get<{ code: string }>("/items/next-code", { params: { category } });
    }
    createItem(data: OfficeInventoryItemPayload) {
        return this.post("/items", data);
    }
    updateItem(id: number, data: Partial<OfficeInventoryItemPayload>) {
        return this.patch(`/items/${id}`, data);
    }
    deleteItem(id: number) {
        return this.delete(`/items/${id}`);
    }

    // Purchases
    async listPurchases(): Promise<OfficeInventoryPurchase[]> {
        const raw = await this.get<RawOfficeInventoryPurchaseDto[]>("/purchases");
        return mapArray(raw, mapPurchaseDto);
    }
    createPurchase(data: OfficeInventoryPurchasePayload) {
        return this.post("/purchases", data);
    }
    createPurchasesBulk(data: OfficeInventoryBulkPurchasePayload) {
        return this.post("/purchases/bulk", data);
    }
    updatePurchase(id: number, data: Partial<OfficeInventoryPurchasePayload>) {
        return this.patch(`/purchases/${id}`, data);
    }
    deletePurchase(id: number) {
        return this.delete(`/purchases/${id}`);
    }

    // Consumptions
    async listConsumptions(): Promise<OfficeInventoryConsumption[]> {
        const raw = await this.get<RawOfficeInventoryConsumptionDto[]>("/consumptions");
        return mapArray(raw, mapConsumptionDto);
    }
    createConsumption(data: OfficeInventoryConsumptionPayload) {
        return this.post("/consumptions", data);
    }
    updateConsumption(id: number, data: Partial<OfficeInventoryConsumptionPayload>) {
        return this.patch(`/consumptions/${id}`, data);
    }
    deleteConsumption(id: number) {
        return this.delete(`/consumptions/${id}`);
    }

    // Equipment
    async listEquipment(): Promise<OfficeEquipment[]> {
        const raw = await this.get<RawOfficeEquipmentDto[]>("/equipment");
        return mapArray(raw, mapEquipmentDto);
    }
    getNextEquipmentCode(category: string): Promise<{ code: string }> {
        return this.get<{ code: string }>("/equipment/next-code", { params: { category } });
    }
    createEquipment(data: OfficeEquipmentPayload) {
        return this.post("/equipment", data);
    }
    updateEquipment(id: number, data: Partial<OfficeEquipmentPayload>) {
        return this.patch(`/equipment/${id}`, data);
    }
    deleteEquipment(id: number) {
        return this.delete(`/equipment/${id}`);
    }

    // Equipment Logs
    async listEquipmentLogs(): Promise<OfficeEquipmentLog[]> {
        const raw = await this.get<RawOfficeEquipmentLogDto[]>("/equipment-logs");
        return mapArray(raw, mapEquipmentLogDto);
    }
    createEquipmentLog(data: OfficeEquipmentLogPayload) {
        return this.post("/equipment-logs", data);
    }
    updateEquipmentLog(id: number, data: Partial<OfficeEquipmentLogPayload>) {
        return this.patch(`/equipment-logs/${id}`, data);
    }
    deleteEquipmentLog(id: number) {
        return this.delete(`/equipment-logs/${id}`);
    }

    // Appliances
    async listAppliances(): Promise<OfficeAppliance[]> {
        const raw = await this.get<RawOfficeApplianceDto[]>("/appliances");
        return mapArray(raw, mapApplianceDto);
    }
    getNextApplianceCode(): Promise<{ code: string }> {
        return this.get<{ code: string }>("/appliances/next-code");
    }
    createAppliance(data: OfficeAppliancePayload) {
        return this.post("/appliances", data);
    }
    updateAppliance(id: number, data: Partial<OfficeAppliancePayload>) {
        return this.patch(`/appliances/${id}`, data);
    }
    deleteAppliance(id: number) {
        return this.delete(`/appliances/${id}`);
    }

    // Appliance Services
    async listApplianceServices(): Promise<OfficeApplianceService[]> {
        const raw = await this.get<RawOfficeApplianceServiceDto[]>("/appliance-services");
        return mapArray(raw, mapApplianceServiceDto);
    }
    createApplianceService(data: OfficeApplianceServicePayload) {
        return this.post("/appliance-services", data);
    }
    updateApplianceService(id: number, data: Partial<OfficeApplianceServicePayload>) {
        return this.patch(`/appliance-services/${id}`, data);
    }
    deleteApplianceService(id: number) {
        return this.delete(`/appliance-services/${id}`);
    }

    // Appliance Cleanings
    async listApplianceCleanings(): Promise<OfficeApplianceCleaning[]> {
        const raw = await this.get<RawOfficeApplianceCleaningDto[]>("/appliance-cleanings");
        return mapArray(raw, mapApplianceCleaningDto);
    }
    createApplianceCleaning(data: OfficeApplianceCleaningPayload) {
        return this.post("/appliance-cleanings", data);
    }
    updateApplianceCleaning(id: number, data: Partial<OfficeApplianceCleaningPayload>) {
        return this.patch(`/appliance-cleanings/${id}`, data);
    }
    deleteApplianceCleaning(id: number) {
        return this.delete(`/appliance-cleanings/${id}`);
    }

    // Reports & Weekly Tasks
    async getWeeklyReport(startDate?: string, category?: string): Promise<PeriodReport> {
        const raw = await this.get<RawPeriodReportDto>("/reports/weekly", {
            params: { startDate, category },
        });
        return mapPeriodReportDto(raw);
    }
    async getMonthlyReport(startDate?: string, category?: string): Promise<PeriodReport> {
        const raw = await this.get<RawPeriodReportDto>("/reports/monthly", {
            params: { startDate, category },
        });
        return mapPeriodReportDto(raw);
    }
    async getWeeklyTasks(): Promise<WeeklyTasksDashboard> {
        const raw = await this.get<WeeklyTasksDashboard>("/reports/weekly-tasks");
        return mapWeeklyTasksDto(raw);
    }
}

export const officeInventoryApi = new OfficeInventoryApiService();
