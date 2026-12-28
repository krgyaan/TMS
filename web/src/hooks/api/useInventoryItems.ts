import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { handleQueryError } from "@/lib/react-query";
import { inventoryItemsService } from "@/services/api";
import type {
    InventoryItem,
    InventoryItemListParams,
    InventoryItemLookupParams,
    InventoryItemPayload,
    ItemTemplatePayload,
} from "@/types/inventory-item.types";
import type { ItemMasterApi } from "@/services/api/inventory-items.service";

export type ItemMasterTeam = ItemMasterApi;
export const inventoryItemsKey = ["inventory-items"] as const;
const serviceFor = (team: ItemMasterTeam) => inventoryItemsService[team];

export type InventoryItemFilters = InventoryItemListParams;
export const itemListKey = [...inventoryItemsKey, "list"] as const;

export const useInventoryItems = (team: ItemMasterTeam, filters: InventoryItemFilters = {}) =>
    useQuery({ queryKey: [...itemListKey, team, filters], queryFn: () => serviceFor(team).getAll(filters), placeholderData: previous => previous });

export const useInventoryItem = (team: ItemMasterTeam, id: number) =>
    useQuery({ queryKey: [...inventoryItemsKey, "detail", team, id], queryFn: () => serviceFor(team).getById(id), enabled: !!id });

export const useItemCatalog = (team: ItemMasterTeam = "master") =>
    useQuery({
        queryKey: [...inventoryItemsKey, "catalog", team],
        queryFn: () => serviceFor(team).getCatalog(),
        staleTime: 60_000,
    });

/**
 * Line-item picker feed (WO BOQ, RFQ, PO). Read-only and limited to
 * id/itemCode/itemName/unit/hsnCode, so it does not require item-master
 * module access.
 */
export const useInventoryItemLookup = (filters: InventoryItemLookupParams = {}) =>
    useQuery({
        queryKey: [...inventoryItemsKey, "lookup", filters],
        queryFn: () => inventoryItemsService.lookup.lookup(filters),
        placeholderData: previous => previous,
        staleTime: 60_000,
    });

export const useItemConversionOptions = (
    unit: string,
    width?: string,
    enabled = true,
    category?: string,
    itemName?: string,
    type?: string,
    specifications?: Record<string, string>,
) =>
    useQuery({
        queryKey: [...inventoryItemsKey, "conversion-options", unit, width, category, itemName, type, specifications],
        queryFn: () => inventoryItemsService.master.getConversionOptions(unit, width, category, itemName, type, specifications),
        enabled: enabled && Boolean(unit),
    });

export const useItemCodePreview = (category: string, itemName: string, specifications: Record<string, string>, enabled = true) =>
    useQuery({
        queryKey: [...inventoryItemsKey, "code-preview", category, itemName, specifications],
        queryFn: () => inventoryItemsService.master.previewCode(category, itemName, specifications),
        enabled: enabled && Boolean(category && itemName),
        staleTime: 30_000,
    });

const useItemMutation = (action: (data: InventoryItemPayload) => Promise<InventoryItem>, message: string, includeCode = false) => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: action,
        onSuccess: item => { void client.invalidateQueries({ queryKey: inventoryItemsKey }); toast.success(includeCode ? `${message}: ${item.itemCode}` : message); },
        onError: error => toast.error(handleQueryError(error)),
    });
};

export const useCreateInventoryItem = () => useItemMutation(data => inventoryItemsService.master.create(data), "Item created successfully", true);
export const useUpdateInventoryItem = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<InventoryItemPayload> }) => inventoryItemsService.master.update(id, data),
        onSuccess: () => { void client.invalidateQueries({ queryKey: inventoryItemsKey }); toast.success("Item updated successfully"); },
        onError: error => toast.error(handleQueryError(error)),
    });
};
export const useDeleteInventoryItem = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => inventoryItemsService.master.deleteItem(id),
        onSuccess: () => { void client.invalidateQueries({ queryKey: inventoryItemsKey }); toast.success("Item deleted successfully"); },
        onError: error => toast.error(handleQueryError(error)),
    });
};

export const useItemTemplates = () =>
    useQuery({
        queryKey: [...inventoryItemsKey, "templates"],
        queryFn: () => inventoryItemsService.master.listTemplates(),
        staleTime: 60_000,
    });

export const useCreateItemTemplate = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: (data: ItemTemplatePayload) => inventoryItemsService.master.createTemplate(data),
        onSuccess: created => {
            void client.invalidateQueries({ queryKey: inventoryItemsKey });
            toast.success(`Template "${created.itemName}" added to catalog`);
        },
        onError: error => toast.error(handleQueryError(error)),
    });
};

export const useUpdateItemTemplate = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: Partial<ItemTemplatePayload> }) => inventoryItemsService.master.updateTemplate(id, data),
        onSuccess: updated => {
            void client.invalidateQueries({ queryKey: inventoryItemsKey });
            toast.success(`Template "${updated.itemName}" updated`);
        },
        onError: error => toast.error(handleQueryError(error)),
    });
};

export const useDeactivateItemTemplate = () => {
    const client = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => inventoryItemsService.master.deactivateTemplate(id),
        onSuccess: () => {
            void client.invalidateQueries({ queryKey: inventoryItemsKey });
            toast.success("Template deactivated");
        },
        onError: error => toast.error(handleQueryError(error)),
    });
};
