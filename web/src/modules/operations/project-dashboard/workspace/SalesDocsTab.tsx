import { DeliveryChallansSection } from "../sections/DeliveryChallansSection";
import { EwayBillsSection } from "../sections/EwayBillsSection";
import { SaleInvoicesSection } from "../sections/SaleInvoicesSection";
import type { WorkspaceSection } from "./workspaceNavigation";

interface SalesDocsTabProps {
    projectId: number | null;
    section: WorkspaceSection | null;
}

/**
 * SI / DC / E-Way Bill secondary navigation target. Only the selected section
 * is mounted.
 */
export function SalesDocsTab({ projectId, section }: SalesDocsTabProps) {
    if (section === "delivery-challans") {
        return <DeliveryChallansSection projectId={projectId} />;
    }

    if (section === "eway-bills") {
        return <EwayBillsSection projectId={projectId} />;
    }

    return <SaleInvoicesSection projectId={projectId} />;
}
