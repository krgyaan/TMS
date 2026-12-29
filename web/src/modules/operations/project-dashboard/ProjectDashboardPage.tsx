import { lazy, Suspense } from "react";
import { useParams } from "react-router-dom";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { useHasWCInsurance } from "@/hooks/api/useProjectInsurance";
import { isBlockingOverviewError } from "./helpers/overviewDisplay";

import { ProjectOverviewSection } from "./sections/ProjectOverviewSection";
import { ProjectSummarySheetSection } from "./sections/ProjectSummarySheetSection";
import { ProjectWorkspaceHeader } from "./workspace/ProjectWorkspaceHeader";
import { ProjectWorkspaceTabs } from "./workspace/ProjectWorkspaceTabs";
import { WCPolicyRequiredNotice } from "./workspace/WCPolicyGate";
import { WorkspaceSectionLoading } from "./workspace/WorkspaceSectionState";
import { useProjectWorkspaceNavigation } from "./workspace/useProjectWorkspaceNavigation";

const ProcurementTab = lazy(() =>
    import("./workspace/ProcurementTab").then(module => ({
        default: module.ProcurementTab,
    })),
);
const FinanceTab = lazy(() =>
    import("./workspace/FinanceTab").then(module => ({
        default: module.FinanceTab,
    })),
);
const SalesDocsTab = lazy(() =>
    import("./workspace/SalesDocsTab").then(module => ({
        default: module.SalesDocsTab,
    })),
);
const ProjectRfqSection = lazy(() =>
    import("./sections/ProjectRfqSection").then(module => ({
        default: module.ProjectRfqSection,
    })),
);
const ProjectShowPage = lazy(() => import("./ProjectShowPage"));
const InventorySection = lazy(() =>
    import("@/modules/operations/inventory/components/InventorySection").then(
        module => ({ default: module.InventorySection }),
    ),
);
const InsuranceSection = lazy(() =>
    import("./sections/InsuranceSection").then(module => ({
        default: module.InsuranceSection,
    })),
);
const ProjectClosureSection = lazy(() =>
    import("./sections/ProjectClosureSection").then(module => ({
        default: module.ProjectClosureSection,
    })),
);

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
    const { hasWC, isLoading: isWCLoading } = useHasWCInsurance(
        projectId ?? 0,
        insuranceRequired,
    );
    const overviewReady =
        projectId !== null && !!overview && !overviewBlocking;
    const wcGateEvaluating =
        overviewReady && insuranceRequired && isWCLoading;
    const wcBlocked =
        overviewReady && insuranceRequired && !isWCLoading && !hasWC;

    const { tab, section, canReadRfq, selectTab, selectSection } =
        useProjectWorkspaceNavigation();

    if (wcBlocked || wcGateEvaluating) {
        return (
            <ProjectWorkspaceTabs
                tab={tab}
                section={section}
                canReadRfq={canReadRfq}
                onSelectTab={selectTab}
                onSelectSection={selectSection}
                header={<ProjectWorkspaceHeader projectId={projectId} showCreate={false} />}
            >
                <div className="space-y-4">
                    {tab === "view-details" ? (
                        <Suspense fallback={<WorkspaceSectionLoading rows={4} />}>
                            <ProjectShowPage projectId={projectId ?? undefined} embedded />
                        </Suspense>
                    ) : wcBlocked ? (
                        <WCPolicyRequiredNotice
                            projectId={projectId!}
                            insuranceRequiredRemark={
                                overview?.project?.insuranceRequiredRemark ?? ""
                            }
                        />
                    ) : (
                        <WorkspaceSectionLoading rows={4} />
                    )}
                </div>
            </ProjectWorkspaceTabs>
        );
    }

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
                <Suspense
                    fallback={<WorkspaceSectionLoading rows={4} />}
                >
                    {tab === "overview" && (
                        <>
                            <ProjectOverviewSection projectId={projectId} />
                            <ProjectSummarySheetSection projectId={projectId} />
                        </>
                    )}

                    {tab === "po-wo" && (
                        <ProcurementTab
                            projectId={projectId}
                            section={section}
                        />
                    )}

                    {tab === "sales-docs" && (
                        <SalesDocsTab projectId={projectId} section={section} />
                    )}

                    {tab === "inventory" && (
                        <InventorySection projectId={projectId} />
                    )}

                    {tab === "finance" && (
                        <FinanceTab projectId={projectId} section={section} />
                    )}

                    {tab === "rfqs" && canReadRfq && (
                        <ProjectRfqSection projectId={projectId} />
                    )}

                    {tab === "view-details" && (
                        <ProjectShowPage projectId={projectId ?? undefined} embedded />
                    )}

                    {tab === "insurance" && (
                        <InsuranceSection projectId={projectId} />
                    )}

                    {tab === "closure" && (
                        <ProjectClosureSection projectId={projectId} />
                    )}
                </Suspense>
            </div>
        </ProjectWorkspaceTabs>
    );
}
