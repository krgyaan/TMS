import { z } from "zod";

// ============================================
// WO BASIC DETAILS SCHEMAS
// ============================================

/**
 * Schema for creating new WO Basic Details
 * Used by TE (Tendering Executive) within 12 hours of PO receipt
 */
export const CreateWoBasicDetailSchema = z.object({
    teamId: z.number().int().positive().nullish(),
    // Source reference - one of these should be provided
    tenderId: z.number().int().positive().optional(),
    enquiryId: z.number().int().positive().optional(),

    // Non-tender source identifiers (for project creation without a tender)
    organizationId: z.number().int().positive().nullish(),
    itemId: z.number().int().positive().nullish(),
    locationId: z.number().int().positive().nullish(),

    // Core WO information
    woNumber: z.string().max(255).optional(),
    woDate: z.string().date().optional(), // ISO date string "YYYY-MM-DD"
    projectCode: z.string().max(100).optional(), // Auto-generated, optional on create
    projectName: z.string().max(255).optional(),

    // Order type: 'single' (default) | 'repeat' | 'multiple'
    // orderSequence is derived by the backend (max existing sequence for the tender + 1)
    orderType: z.enum(["single", "repeat", "multiple"]).default("single").optional(),
    orderSequence: z.number().int().positive().optional(),
    orderNature: z.enum(["supply", "service", "sitc"]).optional(),
    poReceivedStatus: z.enum(["received", "not_received", "not_applicable"]).optional(),
    sapPoUpload: z.string().optional(),

    // Workflow state tracking
    currentStage: z.enum(["basic_details", "wo_details", "wo_acceptance", "kick_off", "contract_agreement", "wo_upload", "completed"]).optional(),

    // Financial details
    woValuePreGst: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    woValueGstAmt: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    receiptPreGst: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    budgetPreGst: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    grossMargin: z
        .string()
        .regex(/^-?\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    finalPrice: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),

    // Budget breakdown
    budgetSupply: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    budgetService: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    budgetFreight: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    budgetAdmin: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    budgetBuybackSale: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    budgetGemCharges: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),

    // Document upload
    woDraft: z.string().max(255).optional(),

    // Gem charges details (passed through to payment request)
    gemChargesAmount: z.number().nonnegative().optional(),
    gemChargesPortalLink: z.string().optional(),
    gemChargesInvoice: z.string().optional(),

    // Checklist and TMS Documents
    teChecklistConfirmed: z.boolean().optional(),
    tmsDocuments: z.record(z.boolean()).optional(),
});

export type CreateWoBasicDetailDto = z.infer<typeof CreateWoBasicDetailSchema>;
export const UpdateWoBasicDetailSchema = CreateWoBasicDetailSchema.partial();
export type UpdateWoBasicDetailDto = z.infer<typeof UpdateWoBasicDetailSchema>;

// ============================================
// OE ASSIGNMENT SCHEMAS
// ============================================

/**
 * Schema for assigning Operations Executive (OE) to a project
 * Used by TL within 12 hours of Basic Details creation
 */
export const AssignOeSchema = z.object({
    woBasicDetailId: z.number().int().positive().optional(),
    oeFirst: z.number().int().positive().nullable().optional(),
    oeFirstAssignedAt: z.coerce.date().nullable().optional(),
    oeFirstAssignedBy: z.number().int().positive().nullable().optional(),
    oeSiteVisit: z.number().int().positive().nullable().optional(),
    oeSiteVisitAssignedAt: z.coerce.date().nullable().optional(),
    oeSiteVisitAssignedBy: z.number().int().positive().nullable().optional(),
    oeDocsPrep: z.number().int().positive().nullable().optional(),
    oeDocsPrepAssignedAt: z.coerce.date().nullable().optional(),
    oeDocsPrepAssignedBy: z.number().int().positive().nullable().optional(),
});

export type AssignOeDto = z.infer<typeof AssignOeSchema>;

/**
 * Schema for bulk OE assignment
 * Allows TL to assign multiple OEs at once
 */
export const BulkAssignOeSchema = z.object({
    assignments: z
        .array(
            z.object({
                assignmentType: z.enum(["first", "siteVisit", "docsPrep"]),
                oeUserId: z.number().int().positive(),
            })
        )
        .min(1, "At least one assignment is required"),
    assignedBy: z.number().int().positive().optional(),
});

export type BulkAssignOeDto = z.infer<typeof BulkAssignOeSchema>;

/**
 * Schema for removing OE assignment
 */
export const RemoveOeAssignmentSchema = z.object({
    assignmentType: z.enum(["first", "siteVisit", "docsPrep"]),
});

export type RemoveOeAssignmentDto = z.infer<typeof RemoveOeAssignmentSchema>;

// ============================================
// QUERY/FILTER SCHEMAS
// ============================================

/**
 * Schema for filtering/querying WO Basic Details list
 */
export const WoBasicDetailsQuerySchema = z.object({
    // Pagination
    page: z.coerce.number().int().positive().default(1).optional(),
    limit: z.coerce.number().int().positive().max(100).default(10).optional(),

    // Tab-based filter
    tab: z.enum(["basic_details", "wo_details", "completed"]).optional(),

    // Filters
    teamId: z.coerce.number().int().positive().optional(),
    currentStage: z.enum(["basic_details", "wo_details", "wo_acceptance", "kick_off", "contract_agreement", "wo_upload", "completed"]).optional(),
    woDetailsStatus: z.enum(["wo_details_filled"]).optional(),
    isWorkflowPaused: z
        .enum(["true", "false"])
        .transform(val => val === "true")
        .optional(),

    // Date range filters
    woDateFrom: z.string().date().optional(),
    woDateTo: z.string().date().optional(),
    createdAtFrom: z.string().datetime().optional(),
    createdAtTo: z.string().datetime().optional(),
    // Sorting
    sortBy: z
        .enum([
            "woDate",
            "projectCode",
            "woNumber",
            "projectName",
            "woValuePreGst",
            "woValueGstAmt",
            "grossMargin",
            "oeFirstName",
            "oeSiteVisitName",
            "oeDocsPrepName",
            "currentStage",
        ])
        .default("woDate")
        .optional(),
    sortOrder: z.enum(["asc", "desc"]).default("desc").optional(),
    // Search
    search: z.string().max(255).optional(), // Search across projectName, woNumber, projectCode
});

import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
export type WoBasicDetailsQueryDto = z.infer<typeof WoBasicDetailsQuerySchema> & {
    user?: ValidatedUser;
};

// ============================================
// PREFILL DATA SCHEMA
// ============================================

export const WoBasicDetailPrefillSchema = z.object({
    team: z.number().nullable(),
    websiteId: z.number().nullable(),
    isGemTender: z.boolean(),
    organizationAcronym: z.string().nullable(),
    itemName: z.string().nullable(),
    locationName: z.string().nullable(),
    budgetPrice: z.string().nullable(),
    receiptPrice: z.string().nullable(),
    grossMargin: z.string().nullable(),
    finalPrice: z.string().nullable(),
    clients: z.array(
        z.object({
            clientName: z.string().nullable(),
            clientDesignation: z.string().nullable(),
            clientMobile: z.string().nullable(),
            clientEmail: z.string().nullable(),
        })
    ),
});

export type WoBasicDetailPrefillDto = z.infer<typeof WoBasicDetailPrefillSchema>;

// ============================================
// RESPONSE SCHEMAS
// ============================================

/**
 * Schema for WO Basic Details response with related data
 */
export const WoBasicDetailsResponseSchema = z.object({
    id: z.number(),
    tenderId: z.number().nullable(),
    enquiryId: z.number().nullable(),
    woDetailId: z.number().nullable(),
    woNumber: z.string().nullable(),
    woDate: z.string().nullable(),
    projectCode: z.string(),
    projectName: z.string().nullable(),
    currentStage: z.string(),
    orderType: z.string().nullable(),
    orderSequence: z.number().nullable(),
    woValuePreGst: z.string().nullable(),
    woValueGstAmt: z.string().nullable(),
    receiptPreGst: z.string().nullable(),
    budgetPreGst: z.string().nullable(),
    grossMargin: z.string().nullable(),
    finalPrice: z.string().nullable(),
    budgetSupply: z.string().nullable(),
    budgetService: z.string().nullable(),
    budgetFreight: z.string().nullable(),
    budgetAdmin: z.string().nullable(),
    budgetBuybackSale: z.string().nullable(),
    budgetGemCharges: z.string().nullable(),
    woDraft: z.string().nullable(),
    teChecklistConfirmed: z.boolean().nullable(),
    tmsDocuments: z.any().nullable(),

    // Joined Data
    oeFirstName: z.string().nullable().optional(),
    oeSiteVisitName: z.string().nullable().optional(),
    oeDocsPrepName: z.string().nullable().optional(),

    // OE assignments
    oeFirst: z.number().nullable(),
    oeFirstAssignedAt: z.string().nullable(),
    oeFirstAssignedBy: z.number().nullable(),
    oeSiteVisit: z.number().nullable(),
    oeSiteVisitAssignedAt: z.string().nullable(),
    oeSiteVisitAssignedBy: z.number().nullable(),
    oeDocsPrep: z.number().nullable(),
    oeDocsPrepVisitAssignedAt: z.string().nullable(),
    oeDocsPrepVisitAssignedBy: z.number().nullable(),

    // Workflow control
    isWorkflowPaused: z.boolean(),
    workflowPausedAt: z.string().nullable(),
    workflowResumedAt: z.string().nullable(),

    // Timestamps
    createdAt: z.string(),
    updatedAt: z.string(),

    // Wizard progress from joined wo_details
    currentPage: z.number().int().nullable(),
    completedPages: z.array(z.number()).nullable(),
    skippedPages: z.array(z.number()).nullable(),
    woDetailsStatus: z.string().nullable(),

    // Related data (optional, populated on demand)
    contacts: z.array(z.any()).optional(),
    woDetail: z.any().optional(),
});

export type WoBasicDetailsResponseDto = z.infer<typeof WoBasicDetailsResponseSchema>;

/**
 * Paginated list response schema
 */
export const WoBasicDetailsListResponseSchema = z.object({
    data: z.array(WoBasicDetailsResponseSchema),
    meta: z.object({
        page: z.number(),
        limit: z.number(),
        total: z.number(),
        totalPages: z.number(),
    }),
});

export type WoBasicDetailsListResponseDto = z.infer<typeof WoBasicDetailsListResponseSchema>;

// ============================================
// VALIDATION HELPERS
// ============================================

/**
 * Schema for validating financial calculations
 */
export const CalculateGrossMarginSchema = z.object({
    receiptPreGst: z.string().regex(/^\d+(\.\d{1,2})?$/),
    budgetPreGst: z.string().regex(/^\d+(\.\d{1,2})?$/),
});

export type CalculateGrossMarginDto = z.infer<typeof CalculateGrossMarginSchema>;

/**
 * Schema for validating project code uniqueness
 */
export const CheckProjectCodeSchema = z.object({
    projectCode: z.string().max(100),
});

export type CheckProjectCodeDto = z.infer<typeof CheckProjectCodeSchema>;

// ============================================
// ORDER REVISION SCHEMAS
// ============================================

/**
 * Schema for revising an existing order (repeated/revision order).
 * Only the order-level values change; the linked project and wo_details wizard are preserved.
 */
export const ReviseOrderSchema = z.object({
    woNumber: z.string().max(255).optional(),
    woDate: z.string().date().optional(),
    woValuePreGst: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    woValueGstAmt: z
        .string()
        .regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format")
        .optional(),
    woDraft: z.string().max(255).optional(),
    revisionNotes: z.string().optional(),
});

export type ReviseOrderDto = z.infer<typeof ReviseOrderSchema>;

// ============================================
// BATCH CREATE (Repeat / Multiple separate)
// ============================================

export const BatchOrderSchema = z.object({
    woNumber: z.string().max(255),
    woDate: z.string().date(),
    woValuePreGst: z.string().regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format"),
    woValueGstAmt: z.string().regex(/^\d+(\.\d{1,2})?$/, "Invalid decimal format"),
    projectCode: z.string().max(100).optional(),
    projectName: z.string().max(255).optional(),
    orderNature: z.enum(["supply", "service", "sitc"]),
    poReceivedStatus: z.enum(["received", "not_received", "not_applicable"]),
    sapPoUpload: z.string().optional(),
    woDraft: z.string().optional(),
    budgetPreGst: z.string().optional(),
    receiptPreGst: z.string().optional(),
    grossMargin: z.string().optional(),
    finalPrice: z.string().optional(),
    budgetSupply: z.string().optional(),
    budgetService: z.string().optional(),
    budgetFreight: z.string().optional(),
    budgetAdmin: z.string().optional(),
    budgetBuybackSale: z.string().optional(),
    requestGemCharges: z.boolean().optional(),
    gemChargesAmount: z.number().nonnegative().optional(),
    gemChargesPortalLink: z.string().optional(),
    gemChargesInvoice: z.string().optional(),
    contacts: z
        .array(
            z.object({
                name: z.string().optional(),
                designation: z.string().optional(),
                phone: z.string().optional(),
                phones: z.array(z.string()).optional(),
                email: z.string().optional(),
                organization: z.string().optional(),
                departments: z.string().optional(),
            })
        )
        .optional(),
});

export const BatchCreateWoBasicDetailSchema = z.object({
    tenderId: z.number().int().positive().optional(),
    teamId: z.number().int().positive().nullish(),
    organizationId: z.number().int().positive().nullish(),
    itemId: z.number().int().positive().nullish(),
    locationId: z.number().int().positive().nullish(),
    orderType: z.enum(["single", "repeat", "multiple"]).default("single"),
    tmsDocuments: z.record(z.boolean()).optional(),
    orders: z.array(BatchOrderSchema).min(1),
});

export type BatchOrderDto = z.infer<typeof BatchOrderSchema>;
export type BatchCreateWoBasicDetailDto = z.infer<typeof BatchCreateWoBasicDetailSchema>;
