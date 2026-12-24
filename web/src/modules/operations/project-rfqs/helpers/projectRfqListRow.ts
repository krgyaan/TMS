import type { ProjectRfqDashboardRow, Rfq } from '@/modules/tendering/rfqs/helpers/rfq.types';

export type ProjectRfqStatus = 'awaiting' | 'responded' | 'overdue';

/**
 * Flattened row shared by the Project RFQs global list and the Project Dashboard
 * section, so both grids can use one column definition set.
 */
export interface ProjectRfqListRow {
    rfqId: number;
    projectId: number;
    projectName: string | null;
    projectCode: string | null;
    teamName: string | null;
    batchNo: number;
    requirement: string;
    itemCount: number;
    sentAt: string | Date | null;
    dueDate: string | Date | null;
    responseCount: number;
    vendorNames: string[];
    createdByName: string | null;
    status: ProjectRfqStatus;
}

/** Same rule as the `awaiting` / `responded` / `overdue` tabs. */
export function resolveProjectRfqStatus(
    responseCount: number,
    dueDate: string | Date | null | undefined,
): ProjectRfqStatus {
    if (responseCount > 0) return 'responded';
    if (dueDate && new Date(dueDate).getTime() < Date.now()) return 'overdue';
    return 'awaiting';
}

/** Global list row (GET /project-rfqs/dashboard). */
export function fromDashboardRow(row: ProjectRfqDashboardRow): ProjectRfqListRow {
    return {
        rfqId: row.rfqId,
        projectId: row.projectId,
        projectName: row.projectName,
        projectCode: row.projectCode,
        teamName: row.teamName,
        batchNo: row.batchNo,
        requirement: row.itemSummary ?? '',
        itemCount: row.itemCount,
        sentAt: row.sentAt,
        dueDate: row.dueDate,
        responseCount: row.responseCount,
        vendorNames: row.vendorOrganizationNames ?? [],
        createdByName: row.createdByName,
        status: resolveProjectRfqStatus(row.responseCount, row.dueDate),
    };
}

/** Dashboard row (GET /project-rfqs/project/:projectId); `batchNo` is 1-based. */
export function fromRfq(rfq: Rfq, batchNo: number): ProjectRfqListRow {
    const responseCount = rfq.responseCount ?? 0;

    return {
        rfqId: rfq.id,
        projectId: rfq.projectId ?? 0,
        projectName: rfq.project?.projectName ?? null,
        projectCode: rfq.project?.projectCode ?? null,
        teamName: rfq.project?.teamName ?? null,
        batchNo,
        requirement: rfq.items?.map(item => item.requirement).join(', ') || rfq.itemName || '',
        itemCount: rfq.items?.length ?? 0,
        sentAt: rfq.createdAt ?? null,
        dueDate: rfq.dueDate ?? null,
        responseCount,
        vendorNames: (rfq.vendorOrganizations ?? []).map(org => org.organizationName),
        createdByName: rfq.createdByName ?? null,
        status: resolveProjectRfqStatus(responseCount, rfq.dueDate),
    };
}
