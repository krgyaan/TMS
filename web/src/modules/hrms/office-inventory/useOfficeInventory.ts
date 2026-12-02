import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { officeInventoryApi } from "./officeInventory.service";
import type {
    OfficeInventoryItemPayload,
    OfficeInventoryPurchasePayload,
    OfficeInventoryBulkPurchasePayload,
    OfficeInventoryConsumptionPayload,
    OfficeEquipmentPayload,
    OfficeEquipmentLogPayload,
    OfficeAppliancePayload,
    OfficeApplianceServicePayload,
    OfficeApplianceCleaningPayload,
} from "./types";

export const OI_KEY = ["hrms", "office-inventory"] as const;

export const OI_KEYS = {
    all: OI_KEY,
    items: [...OI_KEY, "items"] as const,
    purchases: [...OI_KEY, "purchases"] as const,
    consumptions: [...OI_KEY, "consumptions"] as const,
    equipment: [...OI_KEY, "equipment"] as const,
    equipmentLogs: [...OI_KEY, "equipment-logs"] as const,
    appliances: [...OI_KEY, "appliances"] as const,
    applianceServices: [...OI_KEY, "appliance-services"] as const,
    applianceCleanings: [...OI_KEY, "appliance-cleanings"] as const,
    weeklyReports: [...OI_KEY, "weekly-report"] as const,
    weeklyReport: (startDate: string, category: string) =>
        [...OI_KEY, "weekly-report", startDate, category] as const,
    monthlyReports: [...OI_KEY, "monthly-report"] as const,
    monthlyReport: (startDate: string, category: string) =>
        [...OI_KEY, "monthly-report", startDate, category] as const,
    weeklyTasks: [...OI_KEY, "weekly-tasks"] as const,
} as const;

const STALE_TIME_MS = 30_000;

function getErrorMessage(err: unknown, fallback: string): string {
    if (err && typeof err === "object") {
        const anyErr = err as {
            response?: { data?: { message?: string | string[] } };
            message?: string;
        };
        const msg = anyErr.response?.data?.message;
        if (Array.isArray(msg)) return msg.join(", ");
        if (typeof msg === "string" && msg) return msg;
        if (anyErr.message) return anyErr.message;
    }
    return fallback;
}

export function useOfficeItems(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.items,
        queryFn: () => officeInventoryApi.listItems(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficePurchases(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.purchases,
        queryFn: () => officeInventoryApi.listPurchases(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficeConsumptions(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.consumptions,
        queryFn: () => officeInventoryApi.listConsumptions(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficeEquipment(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.equipment,
        queryFn: () => officeInventoryApi.listEquipment(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficeEquipmentLogs(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.equipmentLogs,
        queryFn: () => officeInventoryApi.listEquipmentLogs(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficeAppliances(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.appliances,
        queryFn: () => officeInventoryApi.listAppliances(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficeApplianceServices(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.applianceServices,
        queryFn: () => officeInventoryApi.listApplianceServices(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficeApplianceCleanings(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.applianceCleanings,
        queryFn: () => officeInventoryApi.listApplianceCleanings(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useWeeklyReport(startDate: string, category: string, enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.weeklyReport(startDate, category),
        queryFn: () => officeInventoryApi.getWeeklyReport(startDate, category),
        enabled,
        staleTime: STALE_TIME_MS,
        placeholderData: keepPreviousData,
    });
}

export function useMonthlyReport(startDate: string, category: string, enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.monthlyReport(startDate, category),
        queryFn: () => officeInventoryApi.getMonthlyReport(startDate, category),
        enabled,
        staleTime: STALE_TIME_MS,
        placeholderData: keepPreviousData,
    });
}

export function useWeeklyTasks(enabled = true) {
    return useQuery({
        queryKey: OI_KEYS.weeklyTasks,
        queryFn: () => officeInventoryApi.getWeeklyTasks(),
        enabled,
        staleTime: STALE_TIME_MS,
    });
}

export function useOfficeInventoryMutations() {
    const qc = useQueryClient();

    const invalidateKeys = useCallback(
        (keys: ReadonlyArray<readonly string[]>) =>
            Promise.all(keys.map(queryKey => qc.invalidateQueries({ queryKey }))),
        [qc]
    );

    const createItem = useMutation({
        mutationFn: (payload: OfficeInventoryItemPayload) =>
            officeInventoryApi.createItem(payload),
        onSuccess: () => {
            toast.success("Item added to Item Master");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to add item")),
    });

    const updateItem = useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<OfficeInventoryItemPayload> }) =>
            officeInventoryApi.updateItem(id, data),
        onSuccess: () => {
            toast.success("Item updated");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.purchases,
                OI_KEYS.consumptions,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update item")),
    });

    const deleteItem = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deleteItem(id),
        onSuccess: () => {
            toast.success("Item deleted");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete item")),
    });

    const createPurchase = useMutation({
        mutationFn: (payload: OfficeInventoryPurchasePayload) =>
            officeInventoryApi.createPurchase(payload),
        onSuccess: () => {
            toast.success("Purchase logged");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.purchases,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to log purchase")),
    });

    const createPurchasesBulk = useMutation({
        mutationFn: (payload: OfficeInventoryBulkPurchasePayload) =>
            officeInventoryApi.createPurchasesBulk(payload),
        onSuccess: (_data, variables) => {
            const count = variables.lines.length;
            toast.success(
                count === 1 ? "Purchase logged" : `${count} purchase entries logged`
            );
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.purchases,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to log purchases")),
    });

    const updatePurchase = useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<OfficeInventoryPurchasePayload> }) =>
            officeInventoryApi.updatePurchase(id, data),
        onSuccess: () => {
            toast.success("Purchase updated");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.purchases,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update purchase")),
    });

    const deletePurchase = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deletePurchase(id),
        onSuccess: () => {
            toast.success("Purchase deleted");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.purchases,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete purchase")),
    });

    const createConsumption = useMutation({
        mutationFn: (payload: OfficeInventoryConsumptionPayload) =>
            officeInventoryApi.createConsumption(payload),
        onSuccess: () => {
            toast.success("Consumption logged");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.consumptions,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to log consumption")),
    });

    const updateConsumption = useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: number;
            data: Partial<OfficeInventoryConsumptionPayload>;
        }) => officeInventoryApi.updateConsumption(id, data),
        onSuccess: () => {
            toast.success("Consumption updated");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.consumptions,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update consumption")),
    });

    const deleteConsumption = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deleteConsumption(id),
        onSuccess: () => {
            toast.success("Consumption deleted");
            void invalidateKeys([
                OI_KEYS.items,
                OI_KEYS.consumptions,
                OI_KEYS.weeklyReports,
                OI_KEYS.monthlyReports,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete consumption")),
    });

    const createEquipment = useMutation({
        mutationFn: (payload: OfficeEquipmentPayload) =>
            officeInventoryApi.createEquipment(payload),
        onSuccess: () => {
            toast.success("Equipment added");
            void invalidateKeys([OI_KEYS.equipment]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to add equipment")),
    });

    const updateEquipment = useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<OfficeEquipmentPayload> }) =>
            officeInventoryApi.updateEquipment(id, data),
        onSuccess: () => {
            toast.success("Equipment updated");
            void invalidateKeys([OI_KEYS.equipment, OI_KEYS.equipmentLogs]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update equipment")),
    });

    const deleteEquipment = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deleteEquipment(id),
        onSuccess: () => {
            toast.success("Equipment deleted");
            void invalidateKeys([OI_KEYS.equipment]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete equipment")),
    });

    const createEquipmentLog = useMutation({
        mutationFn: (payload: OfficeEquipmentLogPayload) =>
            officeInventoryApi.createEquipmentLog(payload),
        onSuccess: () => {
            toast.success("Equipment movement logged");
            void invalidateKeys([OI_KEYS.equipment, OI_KEYS.equipmentLogs, OI_KEYS.weeklyTasks]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to log equipment movement")),
    });

    const updateEquipmentLog = useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<OfficeEquipmentLogPayload> }) =>
            officeInventoryApi.updateEquipmentLog(id, data),
        onSuccess: () => {
            toast.success("Equipment movement updated");
            void invalidateKeys([OI_KEYS.equipment, OI_KEYS.equipmentLogs, OI_KEYS.weeklyTasks]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update equipment movement")),
    });

    const deleteEquipmentLog = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deleteEquipmentLog(id),
        onSuccess: () => {
            toast.success("Equipment movement deleted");
            void invalidateKeys([OI_KEYS.equipment, OI_KEYS.equipmentLogs, OI_KEYS.weeklyTasks]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete equipment movement")),
    });

    const createAppliance = useMutation({
        mutationFn: (payload: OfficeAppliancePayload) =>
            officeInventoryApi.createAppliance(payload),
        onSuccess: () => {
            toast.success("Appliance added");
            void invalidateKeys([OI_KEYS.appliances, OI_KEYS.weeklyTasks]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to add appliance")),
    });

    const updateAppliance = useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<OfficeAppliancePayload> }) =>
            officeInventoryApi.updateAppliance(id, data),
        onSuccess: () => {
            toast.success("Appliance updated");
            void invalidateKeys([
                OI_KEYS.appliances,
                OI_KEYS.applianceServices,
                OI_KEYS.applianceCleanings,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update appliance")),
    });

    const deleteAppliance = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deleteAppliance(id),
        onSuccess: () => {
            toast.success("Appliance deleted");
            void invalidateKeys([OI_KEYS.appliances, OI_KEYS.weeklyTasks]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete appliance")),
    });

    const createApplianceService = useMutation({
        mutationFn: (payload: OfficeApplianceServicePayload) =>
            officeInventoryApi.createApplianceService(payload),
        onSuccess: () => {
            toast.success("Service visit logged");
            void invalidateKeys([
                OI_KEYS.appliances,
                OI_KEYS.applianceServices,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to log service visit")),
    });

    const updateApplianceService = useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: number;
            data: Partial<OfficeApplianceServicePayload>;
        }) => officeInventoryApi.updateApplianceService(id, data),
        onSuccess: () => {
            toast.success("Service visit updated");
            void invalidateKeys([
                OI_KEYS.appliances,
                OI_KEYS.applianceServices,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update service visit")),
    });

    const deleteApplianceService = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deleteApplianceService(id),
        onSuccess: () => {
            toast.success("Service visit deleted");
            void invalidateKeys([
                OI_KEYS.appliances,
                OI_KEYS.applianceServices,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete service visit")),
    });

    const createApplianceCleaning = useMutation({
        mutationFn: (payload: OfficeApplianceCleaningPayload) =>
            officeInventoryApi.createApplianceCleaning(payload),
        onSuccess: () => {
            toast.success("Cleaning logged");
            void invalidateKeys([
                OI_KEYS.appliances,
                OI_KEYS.applianceCleanings,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to log cleaning")),
    });

    const updateApplianceCleaning = useMutation({
        mutationFn: ({
            id,
            data,
        }: {
            id: number;
            data: Partial<OfficeApplianceCleaningPayload>;
        }) => officeInventoryApi.updateApplianceCleaning(id, data),
        onSuccess: () => {
            toast.success("Cleaning log updated");
            void invalidateKeys([
                OI_KEYS.appliances,
                OI_KEYS.applianceCleanings,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to update cleaning log")),
    });

    const deleteApplianceCleaning = useMutation({
        mutationFn: (id: number) => officeInventoryApi.deleteApplianceCleaning(id),
        onSuccess: () => {
            toast.success("Cleaning log deleted");
            void invalidateKeys([
                OI_KEYS.appliances,
                OI_KEYS.applianceCleanings,
                OI_KEYS.weeklyTasks,
            ]);
        },
        onError: e => toast.error(getErrorMessage(e, "Failed to delete cleaning log")),
    });

    return useMemo(
        () => ({
            createItem,
            updateItem,
            deleteItem,
            createPurchase,
            createPurchasesBulk,
            updatePurchase,
            deletePurchase,
            createConsumption,
            updateConsumption,
            deleteConsumption,
            createEquipment,
            updateEquipment,
            deleteEquipment,
            createEquipmentLog,
            updateEquipmentLog,
            deleteEquipmentLog,
            createAppliance,
            updateAppliance,
            deleteAppliance,
            createApplianceService,
            updateApplianceService,
            deleteApplianceService,
            createApplianceCleaning,
            updateApplianceCleaning,
            deleteApplianceCleaning,
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- mutate/mutateAsync are referentially stable in React Query v5; re-memoize only when pending states change
        [
            createItem.isPending,
            updateItem.isPending,
            deleteItem.isPending,
            createPurchase.isPending,
            createPurchasesBulk.isPending,
            updatePurchase.isPending,
            deletePurchase.isPending,
            createConsumption.isPending,
            updateConsumption.isPending,
            deleteConsumption.isPending,
            createEquipment.isPending,
            updateEquipment.isPending,
            deleteEquipment.isPending,
            createEquipmentLog.isPending,
            updateEquipmentLog.isPending,
            deleteEquipmentLog.isPending,
            createAppliance.isPending,
            updateAppliance.isPending,
            deleteAppliance.isPending,
            createApplianceService.isPending,
            updateApplianceService.isPending,
            deleteApplianceService.isPending,
            createApplianceCleaning.isPending,
            updateApplianceCleaning.isPending,
            deleteApplianceCleaning.isPending,
        ]
    );
}
