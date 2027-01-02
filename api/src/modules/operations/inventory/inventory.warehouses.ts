import { eq } from "drizzle-orm";
import type { DbInstance } from "@/db";
import { projects } from "@/db/schemas/master/projects.schema";

export const HO_PROJECT_ID = 151;

export type WarehouseType = "ho_main" | "ho_sub" | "project_location";

export const OWN_GSTINS: string[] = ["07AADCV9396C1ZZ"];

export const OWN_ADDRESS_PATTERNS: RegExp[] = [
    /volks\s*energi/i,
    /\bvepl\b/i,
    /mohan\s*co-?op(?:erative)?/i,
    /\bb1\/d8\b/i,
    /mohan\s*estate/i,
];

export function isOwnAddress(source: { shippingAddress?: string | null; shipToName?: string | null }): boolean {
    const text = `${source.shipToName ?? ""}\n${source.shippingAddress ?? ""}`;
    return OWN_ADDRESS_PATTERNS.some(pattern => pattern.test(text));
}

export async function getProjectCode(tx: DbInstance, projectId: number): Promise<string> {
    const project = await tx
        .select({ projectCode: projects.projectCode })
        .from(projects)
        .where(eq(projects.id, projectId))
        .then(rows => rows[0]);
    return project?.projectCode ?? `PROJECT_${projectId}`;
}

/**
 * Legacy helper retained for API compatibility after HO Warehouse cutover.
 * Warehouse classification is now stored directly on `ho_item.warehouse` ('HO' | 'Project').
 */
export async function ensureProjectWarehouses(_tx: DbInstance, projectId: number, _name?: string): Promise<{
    projectLocation: { id: number };
    hoSub: { id: number };
}> {
    return {
        projectLocation: { id: projectId },
        hoSub: { id: projectId },
    };
}

/**
 * Resolves the target warehouse bucket for incoming PO/VWO stock:
 * - HO_PROJECT_ID (151) -> 1 (HO Central WH / 'HO')
 * - Any other project   -> projectId (HO Project WH / 'Project')
 */
export async function resolveEntryWarehouseId(
    _tx: DbInstance,
    projectId: number,
    _shipping: { shippingAddress?: string | null; shipToName?: string | null; shipToGst?: string | null }
): Promise<number> {
    return projectId === HO_PROJECT_ID ? 1 : projectId;
}