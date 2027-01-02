import React from "react";
import { CheckCheck, CheckCircle, CheckCircle2, Clock, FileText, Landmark, XCircle } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { useAllPurchaseOrders, usePurchaseOrderApprovalCounts } from "@/hooks/api/usePurchaseOrders";
import { useLocation } from "react-router-dom";
import PurchaseOrderListPage from "./PurchaseOrderListPage";

type PoTab = "tlPending" | "accountsPending" | "approved" | "rejected" | "closed" | "invoicePending" | "readyToClose";

interface TabConfig {
    key: PoTab;
    label: string;
    icon: React.ReactNode;
    status: string | undefined;
}

const PurchaseOrderTabsPage: React.FC = () => {
    const location = useLocation();
    const isAccountsSection = location.pathname.includes("/accounts/");
    const section = isAccountsSection ? "accounts" : "operations";

    const isAccounts = isAccountsSection;

    const tabsConfig: TabConfig[] = [
        { key: "tlPending", label: "TL Pending", icon: <Clock className="h-4 w-4" />, status: "tl-pending" },
        { key: "accountsPending", label: "A/c Pending", icon: <Landmark className="h-4 w-4" />, status: "accounts-pending" },
        { key: "approved", label: "Approved", icon: <CheckCircle className="h-4 w-4" />, status: "approved" },
        { key: "rejected", label: "Rejected", icon: <XCircle className="h-4 w-4" />, status: "rejected" },
        { key: "closed", label: "Closed", icon: <CheckCircle2 className="h-4 w-4" />, status: "closed" },
        { key: "invoicePending", label: "Invoice Pending", icon: <FileText className="h-4 w-4" />, status: "invoice-pending" },
        ...(isAccounts
            ? [{ key: "readyToClose" as const, label: "Ready to Close", icon: <CheckCheck className="h-4 w-4" />, status: "ready-to-close" }]
            : []),
    ];

    const defaultTab: PoTab = "tlPending";
    const storageKey = isAccounts ? "purchase-orders-accounts" : "purchase-orders-operations";

    const { activeTab, setActiveTab, search, setSearch } = usePersistentTableState<PoTab>({
        storageKey,
        defaultTab,
    });

    const validActiveTab: PoTab = tabsConfig.some((t) => t.key === activeTab) ? activeTab : defaultTab;

    React.useEffect(() => {
        if (validActiveTab !== activeTab) {
            setActiveTab(validActiveTab);
        }
    }, [activeTab, validActiveTab, setActiveTab]);

    const currentTab = tabsConfig.find((t) => t.key === validActiveTab) ?? tabsConfig[0];

    const { data: counts } = usePurchaseOrderApprovalCounts(section);
    const { data: poData } = useAllPurchaseOrders(currentTab.status, section);

    const purchaseOrders = poData?.purchaseOrders ?? [];

    return (
        <Tabs value={validActiveTab} onValueChange={(value) => setActiveTab(value as PoTab)}>
            <TabsList className="m-auto mb-4">
                {tabsConfig.map((tab) => (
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
            {tabsConfig.map((tab) => (
                <TabsContent key={tab.key} value={tab.key} className="m-0 data-[state=inactive]:hidden">
                    {validActiveTab === tab.key && (
                        <PurchaseOrderListPage
                            purchaseOrders={purchaseOrders}
                            search={search}
                            onSearchChange={setSearch}
                        />
                    )}
                </TabsContent>
            ))}
        </Tabs>
    );
};

export default PurchaseOrderTabsPage;