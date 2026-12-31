import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePurchaseInvoiceTabCounts } from "@/hooks/api/usePurchaseInvoices";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import type { PurchaseInvoiceApprovalStatus } from "@/modules/operations/purchase-invoices/helpers/purchaseInvoice.types";
import { CheckCircle, Clock, XCircle } from "lucide-react";
import React from "react";
import { useLocation } from "react-router-dom";
import PurchaseInvoiceListPage from "./PurchaseInvoiceListPage";

const TABS: Array<{
    key: PurchaseInvoiceApprovalStatus;
    label: string;
    icon: React.ReactNode;
}> = [
    { key: "pending", label: "Pending Approval", icon: <Clock className="h-4 w-4" /> },
    { key: "approved", label: "Approved", icon: <CheckCircle className="h-4 w-4" /> },
    { key: "rejected", label: "Rejected", icon: <XCircle className="h-4 w-4" /> },
];

const PurchaseInvoiceTabsPage: React.FC = () => {
    const location = useLocation();
    const isAccounts = location.pathname.includes("/accounts/");
    const { activeTab, setActiveTab } = usePersistentTableState<PurchaseInvoiceApprovalStatus>({
        storageKey: isAccounts ? "purchase-invoices-accounts" : "purchase-invoices-operations",
        defaultTab: "pending",
    });
    const validTab = TABS.some((tab) => tab.key === activeTab) ? activeTab : "pending";
    const { data: counts } = usePurchaseInvoiceTabCounts();

    return (
        <Tabs value={validTab} onValueChange={(value) => setActiveTab(value as PurchaseInvoiceApprovalStatus)}>
            <TabsList className="m-auto mb-4">
                {TABS.map((tab) => (
                    <TabsTrigger
                        key={tab.key}
                        value={tab.key}
                        className="data-[state=active]:shadow-md flex items-center gap-1"
                    >
                        {tab.icon}
                        <span className="font-semibold text-sm">{tab.label}</span>
                        <Badge variant="secondary" className="text-xs">
                            {counts?.[tab.key] ?? 0}
                        </Badge>
                    </TabsTrigger>
                ))}
            </TabsList>
            {TABS.map((tab) => (
                <TabsContent key={tab.key} value={tab.key} className="m-0 data-[state=inactive]:hidden">
                    {validTab === tab.key && <PurchaseInvoiceListPage status={tab.key} />}
                </TabsContent>
            ))}
        </Tabs>
    );
};

export default PurchaseInvoiceTabsPage;
