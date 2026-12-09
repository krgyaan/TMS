import { useParams } from "react-router-dom";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { isBlockingOverviewError } from "./helpers/overviewDisplay";

import { InventorySection } from "@/modules/operations/inventory/components/InventorySection";

import { InsuranceSection } from "./sections/InsuranceSection";
import { ProjectClosureSection } from "./sections/ProjectClosureSection";
import { ProjectOverviewSection } from "./sections/ProjectOverviewSection";
import { ProjectSummarySheetSection } from "./sections/ProjectSummarySheetSection";
import { FinanceTab } from "./workspace/FinanceTab";
import { ProcurementTab } from "./workspace/ProcurementTab";
import { ProjectWorkspaceHeader } from "./workspace/ProjectWorkspaceHeader";
import { ProjectWorkspaceTabs } from "./workspace/ProjectWorkspaceTabs";
import { useProjectWorkspaceNavigation } from "./workspace/useProjectWorkspaceNavigation";

export default function ProjectDashboardPage() {
    const { projectId: projectIdParam } = useParams<{ projectId: string }>();
    const parsedProjectId = projectIdParam ? Number(projectIdParam) : NaN;
    const projectId =
        Number.isFinite(parsedProjectId) && parsedProjectId > 0
            ? parsedProjectId
            : null;

    const {
        data: overview,
        isError: isOverviewError,
        error: overviewError,
    } = useProjectOverview(projectId ?? 0);
    const overviewBlocking =
        isOverviewError &&
        (isBlockingOverviewError(overviewError) || !overview);
    const insuranceRequired = overviewBlocking
        ? true
        : overview?.project?.insuranceRequired ?? true;

    const { tab, section, canReadRfq, selectTab, selectSection } =
        useProjectWorkspaceNavigation();

    return (
        <ProjectWorkspaceTabs
            tab={tab}
            section={section}
            canReadRfq={canReadRfq}
            onSelectTab={selectTab}
            onSelectSection={selectSection}
            header={<ProjectWorkspaceHeader projectId={projectId} />}
        >
            {/*
             * Remount section-local state (table filters, open dialogs) when the
             * project changes so no previous-project state can bleed through.
             */}
            <div key={projectId ?? 0} className="space-y-6">
                {tab === "overview" && (
                    <>
                        <ProjectOverviewSection projectId={projectId} />
                        <ProjectSummarySheetSection projectId={projectId} />
                    </>
                )}

                {tab === "procurement" && (
                    <ProcurementTab
                        projectId={projectId}
                        section={section}
                        insuranceRequired={insuranceRequired}
                        canReadRfq={canReadRfq}
                    />
                )}

                {tab === "inventory" && (
                    <InventorySection projectId={projectId} />
                )}

                {tab === "finance" && (
                    <FinanceTab projectId={projectId} section={section} />
                )}

                {tab === "insurance" && (
                    <InsuranceSection projectId={projectId} />
                )}

                {tab === "closure" && (
                    <ProjectClosureSection projectId={projectId} />
                )}
            </div>
        </ProjectWorkspaceTabs>
    );
}
