import { PurchaseOrdersSection } from "@/modules/operations/purchase-orders/sections/PurchaseOrdersSection";

import { ProjectRfqSection } from "../sections/ProjectRfqSection";
import { VendorWorkOrdersSection } from "../sections/VendorWorkOrdersSection";
import type { WorkspaceSection } from "./workspaceNavigation";

interface ProcurementTabProps {
    projectId: number | null;
    section: WorkspaceSection | null;
    canReadRfq: boolean;
}

/**
 * Procurement secondary navigation target. Only the selected section is
 * mounted. If RFQ is requested without permission, Purchase Orders remains the
 * safe fallback (navigation resolution already normalizes the URL to `po`).
 */
export function ProcurementTab({
    projectId,
    section,
    canReadRfq,
}: ProcurementTabProps) {
    if (section === "rfq" && canReadRfq) {
        return <ProjectRfqSection projectId={projectId} />;
    }

    if (section === "vwo") {
        return <VendorWorkOrdersSection projectId={projectId} />;
    }

    return <PurchaseOrdersSection projectId={projectId} />;
}
