import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import { DeliveryChallansSection } from "../sections/DeliveryChallansSection";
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
        return (
            <Card>
                <CardHeader>
                    <CardTitle>E-Way Bills</CardTitle>
                    <CardDescription>
                        E-Way Bill management for this project is coming soon.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <p className="text-sm text-muted-foreground">
                        This section will list and manage e-way bills linked to
                        the project's sale invoices and delivery challans.
                    </p>
                </CardContent>
            </Card>
        );
    }

    return <SaleInvoicesSection projectId={projectId} />;
}
