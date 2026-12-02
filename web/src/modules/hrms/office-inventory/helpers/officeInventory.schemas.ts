import { z } from "zod";
import {
    APPLIANCE_CLEANING_FREQUENCIES,
    APPLIANCE_CLEANING_TYPES,
    APPLIANCE_SERVICE_FREQUENCIES,
    APPLIANCE_STATUSES,
    APPLIANCE_VISIT_TYPES,
    EQUIPMENT_CATEGORIES,
    EQUIPMENT_CONDITIONS,
    EQUIPMENT_MOVEMENT_TYPES,
    ITEM_CATEGORIES,
} from "../types";

// 1. Item Master Form
export const ItemFormSchema = z.object({
    category: z.enum(ITEM_CATEGORIES),
    itemCode: z.string().trim().min(1, "Item code is required").max(50),
    itemName: z.string().trim().min(1, "Item name is required").max(255),
    unit: z.string().trim().min(1, "Unit is required").max(50),
    minStockLevel: z.coerce.number().min(0, "Must be 0 or greater").default(0),
    openingStock: z.coerce.number().min(0, "Must be 0 or greater").default(0),
});
export type ItemFormValues = z.infer<typeof ItemFormSchema>;

// 2a. Bulk Purchase Form (Multi-row add with shared header)
export const PurchaseLineFormSchema = z.object({
    itemId: z.coerce.number().int().positive({ message: "Select an item code" }),
    qtyPurchased: z.coerce.number().gt(0, "Qty must be > 0"),
    rate: z.coerce.number().min(0, "Rate must be >= 0").default(0),
    notes: z.string().optional().default(""),
});

export const PurchaseBulkFormSchema = z.object({
    purchaseDate: z.string().min(10, "Purchase date is required"),
    supplier: z.string().optional().default(""),
    notes: z.string().optional().default(""),
    lines: z
        .array(PurchaseLineFormSchema)
        .min(1, "Add at least one purchase item")
        .max(100, "Cannot log more than 100 items at once"),
});
export type PurchaseBulkFormValues = z.infer<typeof PurchaseBulkFormSchema>;

// 2b. Single Purchase Edit Form
export const PurchaseEditFormSchema = z.object({
    purchaseDate: z.string().min(10, "Purchase date is required"),
    itemId: z.coerce.number().int().positive({ message: "Select an item code" }),
    qtyPurchased: z.coerce.number().gt(0, "Qty must be > 0"),
    rate: z.coerce.number().min(0, "Rate must be >= 0").default(0),
    supplier: z.string().optional().default(""),
    notes: z.string().optional().default(""),
});
export type PurchaseEditFormValues = z.infer<typeof PurchaseEditFormSchema>;

// 3. Consumption Form
export const ConsumptionFormSchema = z.object({
    consumptionDate: z.string().min(10, "Date is required"),
    itemId: z.coerce.number().int().positive({ message: "Select an item" }),
    qtyIssued: z.coerce.number().gt(0, "Qty issued must be > 0"),
    issuedTo: z.string().optional().default(""),
    notes: z.string().optional().default(""),
});
export type ConsumptionFormValues = z.infer<typeof ConsumptionFormSchema>;

// 4. Equipment Form
export const EquipmentFormSchema = z.object({
    category: z.enum(EQUIPMENT_CATEGORIES),
    equipmentCode: z.string().trim().min(1, "Equipment code is required").max(50),
    itemName: z.string().trim().min(1, "Equipment name is required").max(255),
    unit: z.string().trim().min(1, "Unit is required").max(50),
    location: z.string().optional().default(""),
    openingQty: z.coerce.number().min(0, "Must be 0 or greater").default(0),
    unitCost: z.coerce.number().min(0, "Must be 0 or greater").default(0),
    condition: z.enum(EQUIPMENT_CONDITIONS).default("Good"),
    remarks: z.string().optional().default(""),
});
export type EquipmentFormValues = z.infer<typeof EquipmentFormSchema>;

// 5. Equipment Movement Log Form
export const EquipmentLogFormSchema = z.object({
    logDate: z.string().min(10, "Date is required"),
    equipmentId: z.coerce.number().int().positive({ message: "Select equipment" }),
    movementType: z.enum(EQUIPMENT_MOVEMENT_TYPES),
    qty: z.coerce.number().gt(0, "Qty must be > 0"),
    cost: z.coerce.number().min(0, "Must be 0 or greater").nullable().optional(),
    reasonNotes: z.string().optional().default(""),
    approvedBy: z.string().optional().default(""),
});
export type EquipmentLogFormValues = z.infer<typeof EquipmentLogFormSchema>;

// 6. Pantry Appliance Form
export const ApplianceFormSchema = z.object({
    applianceCode: z.string().trim().min(1, "Appliance code is required").max(50),
    applianceName: z.string().trim().min(1, "Appliance name is required").max(255),
    brandModel: z.string().optional().default(""),
    location: z.string().optional().default(""),
    purchaseDate: z.string().optional().default(""),
    purchaseCost: z.coerce.number().min(0, "Must be 0 or greater").nullable().optional(),
    warrantyExpiry: z.string().optional().default(""),
    serviceFrequency: z.enum(APPLIANCE_SERVICE_FREQUENCIES).default("Quarterly"),
    cleaningFrequency: z.enum(APPLIANCE_CLEANING_FREQUENCIES).default("Weekly"),
    status: z.enum(APPLIANCE_STATUSES).default("In Service"),
    discardDate: z.string().optional().default(""),
    notes: z.string().optional().default(""),
});
export type ApplianceFormValues = z.infer<typeof ApplianceFormSchema>;

// 7. Appliance Service Visit Form
export const ApplianceServiceFormSchema = z.object({
    serviceDate: z.string().min(10, "Service date is required"),
    applianceId: z.coerce.number().int().positive({ message: "Select an appliance" }),
    visitType: z.enum(APPLIANCE_VISIT_TYPES),
    vendorTechnician: z.string().optional().default(""),
    expense: z.coerce.number().min(0, "Must be 0 or greater").default(0),
    nextServiceDue: z.string().optional().default(""),
    notes: z.string().optional().default(""),
});
export type ApplianceServiceFormValues = z.infer<typeof ApplianceServiceFormSchema>;

// 8. Appliance Cleaning Log Form
export const ApplianceCleaningFormSchema = z.object({
    cleaningDate: z.string().min(10, "Cleaning date is required"),
    applianceId: z.coerce.number().int().positive({ message: "Select an appliance" }),
    cleaningType: z.enum(APPLIANCE_CLEANING_TYPES),
    doneBy: z.string().optional().default(""),
    cost: z.coerce.number().min(0, "Must be 0 or greater").default(0),
    notes: z.string().optional().default(""),
});
export type ApplianceCleaningFormValues = z.infer<typeof ApplianceCleaningFormSchema>;
