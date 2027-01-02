import React from "react";
import { CheckCheck, CheckCircle, CheckCircle2, Clock, FileText, Landmark, XCircle } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { useAllVendorWorkOrders, useVendorWorkOrderApprovalCounts } from "@/hooks/api/useVendorWorkOrders";
import { useLocation } from "react-router-dom";
import VendorWorkOrderListPage from "@/modules/operations/vendor-work-orders/VendorWorkOrderListPage";

type VwoTab = "tlPending" | "accountsPending" | "approved" | "rejected" | "closed" | "invoicePending" | "readyToClose";

interface TabConfig {
    key: VwoTab;
    label: string;
    icon: React.ReactNode;
    status: string | undefined;
}

const VendorWorkOrderTabsPage: React.FC = () => {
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

    const defaultTab: VwoTab = "tlPending";
    const storageKey = isAccounts ? "vendor-work-orders-accounts" : "vendor-work-orders-operations";

    const { activeTab, setActiveTab, search, setSearch } = usePersistentTableState<VwoTab>({
        storageKey,
        defaultTab,
    });

    const validActiveTab: VwoTab = tabsConfig.some((t) => t.key === activeTab) ? activeTab : defaultTab;

    React.useEffect(() => {
        if (validActiveTab !== activeTab) {
            setActiveTab(validActiveTab);
        }
    }, [activeTab, validActiveTab, setActiveTab]);

    const currentTab = tabsConfig.find((t) => t.key === validActiveTab) ?? tabsConfig[0];

    const { data: counts } = useVendorWorkOrderApprovalCounts(section);
    const { data: vwoData } = useAllVendorWorkOrders(currentTab.status, section);

    const workOrders = vwoData ?? [];

    return (
        <Tabs value={validActiveTab} onValueChange={(value) => setActiveTab(value as VwoTab)}>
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
                        <VendorWorkOrderListPage
                            workOrders={workOrders}
                            search={search}
                            onSearchChange={setSearch}
                        />
                    )}
                </TabsContent>
            ))}
        </Tabs>
    );
};

export default VendorWorkOrderTabsPage;