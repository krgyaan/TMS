import { PurchaseOrdersSection } from "@/modules/operations/purchase-orders/sections/PurchaseOrdersSection";

import { VendorWorkOrdersSection } from "../sections/VendorWorkOrdersSection";
import type { WorkspaceSection } from "./workspaceNavigation";

interface ProcurementTabProps {
    projectId: number | null;
    section: WorkspaceSection | null;
}

/**
 * PO/WO secondary navigation target. Only the selected section is mounted.
 */
export function ProcurementTab({
    projectId,
    section,
}: ProcurementTabProps) {
    if (section === "vwo") {
        return <VendorWorkOrdersSection projectId={projectId} />;
    }

    return <PurchaseOrdersSection projectId={projectId} />;
}
