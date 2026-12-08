import type { RfqFormValues } from './rfq.schema';
import type { TimerStatus } from '@/modules/tendering/tenders/helpers/tenderInfo.types';

/**
 * Props for RfqForm component.
 *
 * The same form serves both flows:
 *  - Tendering: pass `tenderData` (the form fetches history by tender id itself).
 *  - Operations: pass `projectContext`, which supplies the project header, the
 *    already-fetched RFQ history and the project-scoped create/update mutations.
 */
export interface RfqFormProps {
    tenderData?: RfqDashboardRow; // Tendering: contains tenderNo, tenderName, rfqTo, etc.
    projectContext?: ProjectRfqContext; // Operations: project-scoped target + mutations
    initialData?: Rfq; // For Edit Mode
}

/**
 * Everything the shared RFQ form needs to operate on a project instead of a tender.
 */
export interface ProjectRfqContext {
    projectId: number;
    projectCode: string | null;
    projectName: string | null;
    teamName: string | null;
    dueDate?: Date | string | null;
    rfqs?: Rfq[];
    create: (payload: CreateProjectRfqDto) => Promise<unknown>;
    update: (id: number, payload: UpdateProjectRfqDto) => Promise<unknown>;
}

export interface RfqDashboardRow {
    tenderId: number;
    tenderNo: string;
    tenderName: string;
    itemName: string;
    rfqTo: string;
    teamMemberName: string;
    status?: number;
    statusName?: string;
    rfqStatus?: string;
    dueDate: Date;
    rfqId: number | null;
    rfqCount?: number;
    responseCount?: number;
}

export interface RfqDashboardRowWithTimer extends RfqDashboardRow {
    vendorOrganizationNames: string | null;
    timer?: {
        remainingSeconds: number;
        status: TimerStatus;
        stepName: string;
    } | null;
}

export type RfqDashboardFilters = {
    tab?: 'pending' | 'sent' | 'rfq-rejected' | 'tender-dnb' | 'responses';
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    search?: string;
    teamId?: number;
};

export interface Rfq {
    id: number;
    /** Null for Operations (project-scoped) RFQs. */
    tenderId: number | null;
    /** Set for Operations RFQs; null for Tendering RFQs. */
    projectId?: number | null;
    createdBy?: number | null;
    /** Resolved sender name (Operations RFQs). */
    createdByName?: string | null;
    project?: {
        id: number;
        projectCode: string | null;
        projectName: string | null;
        teamName: string | null;
    } | null;
    tenderNo: string;
    tenderName: string;
    itemName: string;
    rfqTo: string;
    requestedVendor: string | null;
    requestedOrganization: string | null;
    teamMemberName: string;
    statusName: string;
    dueDate: Date;
    rfqId: number | null;
    responseCount?: number;
    requestedOrganizationNames: string[];
    requestedVendorNames: string[];
    requestedGroups: Array<{
        organizationId: number;
        organizationName: string;
        vendors: Array<{ id: number; name: string; email: string }>;
    }>;
    vendorOrganizations?: Array<{
        organizationId: number;
        organizationName: string;
        vendors: Array<{ id: number; name: string; email: string }>;
    }>;
    tender: any;
    items: RfqItem[];
    documents: RfqDocument[];
    docList: string | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface RfqItem {
    id: number;
    rfqId: number;
    inventoryItemId: number | null;
    itemCode: string | null;
    hsnSac: string | null;
    requirement: string;
    unit: string | null;
    qty: string | null;
}

export interface RfqDocument {
    id: number;
    rfqId: number;
    docType: string;
    path: string;
    metadata: any;
}

export interface CreateRfqDto {
    tenderId: number;
    dueDate?: string;
    docList?: string;
    requestedVendor?: string;
    items: Array<{
        inventoryItemId?: number | null;
        itemCode?: string | null;
        hsnSac?: string | null;
        requirement: string;
        unit?: string;
        qty?: number;
    }>;
    documents?: Array<{
        docType: string;
        path: string;
        metadata?: any;
    }>;
}

export interface UpdateRfqDto {
    dueDate?: string;
    docList?: string;
    requestedVendor?: string;
    items?: Array<{
        inventoryItemId?: number | null;
        itemCode?: string | null;
        hsnSac?: string | null;
        requirement: string;
        unit?: string;
        qty?: number;
    }>;
}

/** Create payload for an Operations (project-scoped) RFQ. */
export interface CreateProjectRfqDto extends Omit<CreateRfqDto, 'tenderId'> {
    projectId: number;
}

export type UpdateProjectRfqDto = UpdateRfqDto;

/** Row of the cross-project Operations RFQ list (GET /project-rfqs/dashboard). */
export interface ProjectRfqDashboardRow {
    rfqId: number;
    projectId: number;
    projectCode: string | null;
    projectName: string | null;
    teamName: string | null;
    batchNo: number;
    itemSummary: string | null;
    itemCount: number;
    sentAt: string | null;
    dueDate: string | null;
    responseCount: number;
    createdBy: number | null;
    createdByName: string | null;
    /** Organisation names requested on this RFQ. */
    vendorOrganizationNames: string[];
}

export type ProjectRfqTab = 'all' | 'awaiting' | 'responded' | 'overdue';

export interface ProjectRfqFilters {
    tab?: ProjectRfqTab;
    page?: number;
    limit?: number;
    search?: string;
    teamId?: number;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
}

export interface ProjectRfqDashboardCounts {
    all: number;
    awaiting: number;
    responded: number;
    overdue: number;
}

/** List row for GET /rfqs/:rfqId/responses or GET /rfqs/responses (all) */
export interface RfqResponseListItem {
    id: number;
    rfqId: number;
    vendorId: number;
    organizationName: string | null;
    vendorName: string | null;
    receiptDatetime: string;
    tenderNo?: string | null;
    tenderName?: string | null;
    itemSummary?: string | null;
    dueDate?: string | null;
    tenderId?: number | null;
}

/** Item row within an RFQ response */
export interface RfqResponseItemRow {
    id: number;
    rfqResponseId: number;
    rfqItemId: number;
    requirement: string;
    unit: string | null;
    qty: string | null;
    unitPrice: string | null;
    totalPrice: string | null;
    createdAt: string;
}

/** Document row within an RFQ response */
export interface RfqResponseDocumentRow {
    id: number;
    rfqResponseId: number;
    docType: string;
    path: string;
    metadata: Record<string, unknown> | null;
    createdAt: string;
}

/** RFQ detail as returned inside RfqResponseDetail (parent RFQ table data) */
export interface RfqDetailForResponse {
    id: number;
    tenderId: number | null;
    projectId?: number | null;
    dueDate: string | null;
    docList: string | null;
    requestedOrganization: string | null;
    requestedVendor: string | null;
    items: RfqItem[];
    documents: RfqDocument[];
}

/** Detail for GET /rfqs/responses/:responseId */
export interface RfqResponseDetail {
    id: number;
    rfqId: number;
    vendorId: number;
    organizationName: string | null;
    vendorName: string | null;
    receiptDatetime: string;
    gstPercentage: string | null;
    gstType: string | null;
    deliveryTime: number | null;
    freightType: string | null;
    notes: string | null;
    createdAt: string;
    updatedAt: string;
    items: RfqResponseItemRow[];
    documents: RfqResponseDocumentRow[];
    /** Parent RFQ table data (header + items + documents) */
    rfq?: RfqDetailForResponse;
}

/** Request body for POST /rfqs/:rfqId/responses */
export interface CreateRfqResponseBodyDto {
    vendorId: number;
    receiptDatetime: string;
    gstPercentage?: number;
    gstType?: string;
    deliveryTime?: number;
    freightType?: string;
    notes?: string;
    items: Array<{
        itemId: number;
        requirement: string;
        unit?: string;
        qty?: number;
        unitPrice?: number;
        totalPrice?: number;
    }>;
    documents?: Array<{ docType: string; path: string; metadata?: any }>;
}

// Re-export form value types
export type { RfqFormValues };

export interface RfqDashboardCounts {
    pending: number;
    sent: number;
    "rfq-rejected": number;
    "tender-dnb": number;
    responses: number;
    total: number;
}
