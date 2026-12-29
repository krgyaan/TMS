import { useParams, useNavigate } from "react-router-dom";
import { useState, useCallback } from "react";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { useWoStepStatuses } from "@/hooks/api/useWoStepStatuses";
import { ShowPageLayout } from "@/components/layout/ShowPageLayout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { TenderViewPage } from "@/modules/tendering/tenders/TenderViewPage";
import { BasicDetailsSection } from "@/modules/operations/wo-basic-details/components/BasicDetailsSection";
import { WoDetailsSection } from "@/modules/operations/wo-details/components/WoDetailsSection";
import { KickOffSection } from "@/modules/operations/kick-off/components/KickOffSection";
import { ContractAgreementSection } from "@/modules/operations/contract-agreement/components/ContractAgreementSection";
import { PoDashboardSection } from "@/modules/operations/purchase-orders/components/PoDashboardSection";
import { CashFlowSection } from "@/modules/operations/project-dashboard/sections/CashFlowSection";
import { paths } from "@/app/routes/paths";

interface ProjectShowPageProps {
    projectId?: number;
    embedded?: boolean;
}

export default function ProjectShowPage({ projectId: projectIdProp, embedded = false }: ProjectShowPageProps = {}) {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const projectId = projectIdProp ?? parseInt(id || "0");

    const { data: overview } = useProjectOverview(projectId);

    const tenderId = overview?.tender?.id ?? null;
    const woBasicDetailId = overview?.woBasicDetail?.id ?? null;

    const { steps, woDetailId } = useWoStepStatuses(null, woBasicDetailId);
    const [activeTab, setActiveTab] = useState<"operation" | "tendering" | "cash-flow">("operation");

    const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(["basic-details"]));

    const toggleSection = useCallback((id: string) => {
        setExpandedSections((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
    }, []);

    const expandAll = useCallback(() => setExpandedSections(new Set(steps.map((s) => s.id))), [steps]);
    const collapseAll = useCallback(() => setExpandedSections(new Set()), []);

    const renderSectionContent = useCallback((stepId: string) => {
        switch (stepId) {
            case "basic-details":
                return woBasicDetailId ? <BasicDetailsSection woBasicDetailId={woBasicDetailId} /> : null;
            case "wo-details":
                return woDetailId ? <WoDetailsSection woDetailId={woDetailId} /> : null;
            case "kick-off":
                return woDetailId ? <KickOffSection woDetailId={woDetailId} /> : null;
            case "contract-agreement":
                return woDetailId ? <ContractAgreementSection woDetailId={woDetailId} /> : null;
            case "po-dashboard":
                return woDetailId ? <PoDashboardSection woDetailId={woDetailId} /> : null;
            default:
                return null;
        }
    }, [woBasicDetailId, woDetailId]);

    if (!projectId) {
        return (
            <div className="p-8 text-center text-muted-foreground">
                <p>Invalid project ID.</p>
            </div>
        );
    }

    return (
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "operation" | "tendering" | "cash-flow")}>
            <TabsList className="m-auto">
                <TabsTrigger value="operation">Operation Details</TabsTrigger>
                <TabsTrigger value="tendering">Tendering Details</TabsTrigger>
                <TabsTrigger value="cash-flow">Cash Flow</TabsTrigger>
            </TabsList>

            <TabsContent value="operation" className="mt-6">
                {woBasicDetailId ? (
                    <ShowPageLayout
                        steps={steps}
                        expandedSections={expandedSections}
                        onToggleSection={toggleSection}
                        onExpandAll={expandAll}
                        onCollapseAll={collapseAll}
                        onBack={embedded ? undefined : () => navigate(paths.operations.projectDashboard(projectId))}
                        backLabel={embedded ? undefined : "Back to Dashboard"}
                        renderSectionContent={renderSectionContent}
                    />
                ) : (
                    <Card>
                        <CardContent className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                            <p>No work order data linked to this project.</p>
                        </CardContent>
                    </Card>
                )}
            </TabsContent>

            <TabsContent value="tendering" className="mt-6">
                {activeTab === "tendering" && tenderId ? (
                    <TenderViewPage
                        tenderId={tenderId}
                        onBack={embedded ? undefined : () => navigate(paths.operations.projectDashboard(projectId))}
                        backLabel={embedded ? undefined : "Back to Dashboard"}
                    />
                ) : (
                    <Card>
                        <CardContent className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                            <p>No tendering data linked to this project.</p>
                        </CardContent>
                    </Card>
                )}
            </TabsContent>

            <TabsContent value="cash-flow" className="mt-6">
                <CashFlowSection projectId={projectId} />
            </TabsContent>
        </Tabs>
    );
}
