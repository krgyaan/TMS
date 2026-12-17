import { BiRequestsSection } from "../sections/BiRequestsSection";
import { EmployeeImprestsSection } from "../sections/EmployeeImprestsSection";
import { PaymentRequestsSection } from "../sections/PaymentRequestsSection";
import { PurchaseInvoicesSection } from "../sections/PurchaseInvoicesSection";
import { SaleInvoicesSection } from "../sections/SaleInvoicesSection";
import type { WorkspaceSection } from "./workspaceNavigation";

interface FinanceTabProps {
    projectId: number | null;
    section: WorkspaceSection | null;
}

/**
 * Finance secondary navigation target. Only the selected section is mounted.
 */
export function FinanceTab({ projectId, section }: FinanceTabProps) {
    if (section === "purchase-invoices") {
        return <PurchaseInvoicesSection projectId={projectId} />;
    }

    if (section === "payments") {
        return <PaymentRequestsSection projectId={projectId} />;
    }

    if (section === "bi-requests") {
        return <BiRequestsSection projectId={projectId} />;
    }

    if (section === "imprests") {
        return <EmployeeImprestsSection projectId={projectId} />;
    }

    return <SaleInvoicesSection projectId={projectId} />;
}
