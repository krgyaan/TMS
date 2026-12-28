import { useRef, type ReactNode } from "react";
import { Banknote, ClipboardList, Eye, FileText, Folder, Hammer, LayoutDashboard, Package, Receipt, ShieldCheck, ShoppingCart, Truck, Wallet, type LucideIcon } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import {
    getWorkspaceSections,
    type WorkspaceSection,
    type WorkspaceTab,
} from "./workspaceNavigation";

interface PrimaryTabMeta {
    id: WorkspaceTab;
    label: string;
    icon: LucideIcon;
}

const PRIMARY_TABS: PrimaryTabMeta[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "po-wo", label: "PO/WO", icon: ShoppingCart },
    { id: "sales-docs", label: "SI / DC / E-Way Bill", icon: Receipt },
    { id: "finance", label: "Finance", icon: Wallet },
    { id: "inventory", label: "Inventory", icon: Package },
    { id: "insurance", label: "Insurance", icon: ShieldCheck },
    { id: "closure", label: "Closure", icon: Folder },
    { id: "rfqs", label: "RFQs", icon: ClipboardList },
    { id: "view-details", label: "View Details", icon: Eye },
];

const SECTION_META: Record<
    WorkspaceSection,
    { label: string; icon: LucideIcon }
> = {
    po: { label: "Purchase Orders", icon: FileText },
    vwo: { label: "Vendor Work Orders", icon: Hammer },
    "sale-invoices": { label: "Sale Invoices", icon: Receipt },
    "delivery-challans": { label: "Delivery Challans", icon: Truck },
    "eway-bills": { label: "E-Way Bills", icon: FileText },
    "purchase-invoices": { label: "Purchase Invoices", icon: FileText },
    payments: { label: "Payment Requests", icon: Wallet },
    "bi-requests": { label: "BI Requests", icon: ShieldCheck },
    imprests: { label: "Employee Imprests", icon: Banknote },
};

interface ProjectWorkspaceTabsProps {
    tab: WorkspaceTab;
    section: WorkspaceSection | null;
    canReadRfq: boolean;
    onSelectTab: (tab: WorkspaceTab) => void;
    onSelectSection: (section: WorkspaceSection) => void;
    header?: ReactNode;
    children?: ReactNode;
}

/**
 * Workspace shell: one sticky container owns the project header and both
 * navigation levels, so there are no competing `top-0` elements. Content is
 * supplied by the page and is mounted only for the active tab/section.
 */
export function ProjectWorkspaceTabs({
    tab,
    section,
    canReadRfq,
    onSelectTab,
    onSelectSection,
    header,
    children,
}: ProjectWorkspaceTabsProps) {
    const sections = getWorkspaceSections(tab, canReadRfq);
    const activeSection = section ?? sections[0];
    const shellRef = useRef<HTMLDivElement>(null);

    const resetScroll = () => {
        if (typeof window === "undefined") return;
        window.requestAnimationFrame(() => {
            shellRef.current?.scrollIntoView({ block: "start" });
        });
    };

    const handleTabChange = (value: string) => {
        onSelectTab(value as WorkspaceTab);
        resetScroll();
    };

    const handleSectionChange = (value: string) => {
        onSelectSection(value as WorkspaceSection);
        resetScroll();
    };

    return (
        <div className="space-y-4 pt-5">
            <div
                ref={shellRef}
                className="sticky top-0 z-20 -mx-4 -mt-4 border-b border-border bg-background px-4 pb-2 pt-2"
            >
                {header}

                <div className="mt-2 space-y-2">
                    <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1">
                        <Tabs value={tab} onValueChange={handleTabChange}>
                            <TabsList
                                className="w-max min-w-full justify-start gap-1"
                                aria-label="Project workspace sections"
                            >
                                {PRIMARY_TABS.filter(
                                    ({ id }) => id !== "rfqs" || canReadRfq,
                                ).map(
                                    ({ id, label, icon: Icon }) => (
                                        <TabsTrigger
                                            key={id}
                                            value={id}
                                            className="flex-none gap-1.5 px-3 data-[state=active]:text-primary dark:data-[state=active]:text-primary"
                                        >
                                            <Icon className="h-4 w-4" />
                                            <span className="text-sm font-medium">
                                                {label}
                                            </span>
                                        </TabsTrigger>
                                    ),
                                )}
                            </TabsList>
                        </Tabs>
                    </div>

                    {sections.length > 0 && activeSection && (
                        <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1">
                            <Tabs
                                value={activeSection}
                                onValueChange={handleSectionChange}
                            >
                                <TabsList
                                    className="w-max justify-start gap-1"
                                    aria-label="Project workspace secondary sections"
                                >
                                    {sections.map(sectionId => {
                                        const {
                                            label,
                                            icon: Icon,
                                        } = SECTION_META[sectionId];

                                        return (
                                            <TabsTrigger
                                                key={sectionId}
                                                value={sectionId}
                                                className="flex-none gap-1.5 px-3 data-[state=active]:text-primary dark:data-[state=active]:text-primary"
                                            >
                                                <Icon className="h-3.5 w-3.5" />
                                                <span className="text-sm">
                                                    {label}
                                                </span>
                                            </TabsTrigger>
                                        );
                                    })}
                                </TabsList>
                            </Tabs>
                        </div>
                    )}
                </div>
            </div>

            <div className="min-w-0">{children}</div>
        </div>
    );
}
