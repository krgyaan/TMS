import { useParams, useNavigate } from "react-router-dom";
import { useState, useCallback } from "react";
import { useTenderStepStatuses } from "@/hooks/api/useTenderStepStatuses";
import { TenderDetailsSection } from "@/modules/tendering/tenders/components/TenderView";
import { PhysicalDocsSection } from "@/modules/tendering/physical-docs/components/PhysicalDocsView";
import { RfqSection } from "@/modules/tendering/rfqs/components/RfqView";
import { EmdTenderFeeSection } from "@/modules/tendering/emds-tenderfees/components/EmdTenderFeeShow";
import { DocumentChecklistSection } from "@/modules/tendering/checklists/components/DocumentChecklistView";
import { CostingSheetSection } from "./components/CostingSheetView";
import { BidSubmissionSection } from "@/modules/tendering/bid-submissions/components/BidSubmissionView";
import { RaSection } from "@/modules/tendering/ras/components/RaShow";
import { TqTenderSection } from "@/modules/tendering/tq-management/components/TqView";
import { TenderResultSection } from "@/modules/tendering/results/components/TenderResultView";
import { paths } from "@/app/routes/paths";
import { TenderStepsPageLayout } from "@/modules/tendering/components/TenderStepsPageLayout";
import { BasicDetailsSection } from "@/modules/operations/wo-basic-details/components/BasicDetailsSection";
import { EnquiryTenderFlow } from "@/modules/tendering/tenders/components/EnquiryTenderFlow";

// CostingSheet page shows all relevant steps
const STEP_IDS = ["tender-details", "physical-docs", "rfq", "emd-fees", "checklist", "costing", "bid", "tq-management", "ra-management", "result", "basic-details"];

export default function CostingSheetShowPage() {
    const { tenderId: tenderIdParam } = useParams<{ tenderId: string }>();
    const navigate = useNavigate();
    const tenderId = tenderIdParam ? Number(tenderIdParam) : null;

    const { steps: allSteps, tender, basicDetails } = useTenderStepStatuses(tenderId);
    const steps = allSteps.filter(s => STEP_IDS.includes(s.id));

    const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(["costing"]));

    const toggleSection = useCallback((id: string) => {
        setExpandedSections(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);
    const expandAll = useCallback(() => setExpandedSections(new Set(steps.map(s => s.id))), [steps]);
    const collapseAll = useCallback(() => setExpandedSections(new Set()), []);

    const renderSectionContent = useCallback(
        (stepId: string) => {
            switch (stepId) {
                case "tender-details":
                    return <TenderDetailsSection tenderId={tenderId} />;
                case "physical-docs":
                    return <PhysicalDocsSection tenderId={tenderId} />;
                case "rfq":
                    return <RfqSection tenderId={tenderId} />;
                case "emd-fees":
                    return <EmdTenderFeeSection tenderId={tenderId} />;
                case "checklist":
                    return <DocumentChecklistSection tenderId={tenderId} />;
                case "costing":
                    return <CostingSheetSection tenderId={tenderId} />;
                case "bid":
                    return <BidSubmissionSection tenderId={tenderId} />;
                case "tq-management":
                    return <TqTenderSection tenderId={tenderId} />;
                case "ra-management":
                    return <RaSection tenderId={tenderId!} />;
                case "result":
                    return <TenderResultSection tenderId={tenderId} />;
                case "basic-details":
                    if (!basicDetails?.length) return null;
                    return (
                        <div className="space-y-6">
                            {basicDetails.map((wo, idx) => (
                                <div key={wo.id} className="space-y-3">
                                    {basicDetails.length > 1 && (
                                        <h4 className="text-sm font-semibold text-muted-foreground">
                                            Order {idx + 1}
                                            {wo.orderSequence && wo.orderSequence > 1 ? ` · ${wo.orderType === "repeat" ? "R" : "P"}${wo.orderSequence}` : ""}
                                        </h4>
                                    )}
                                    <BasicDetailsSection woBasicDetailId={wo.id} />
                                </div>
                            ))}
                        </div>
                    );
                default:
                    return null;
            }
        },
        [tenderId, basicDetails]
    );

    if (tender?.enquiryId) {
        return (
            <EnquiryTenderFlow
                tenderId={tenderId}
                enquiryId={tender.enquiryId}
                defaultExpanded="costing"
                onBack={() => navigate(paths.tendering.tenders)}
                backLabel="Back to Tenders"
            />
        );
    }

    return (
        <TenderStepsPageLayout
            tenderId={tenderId}
            steps={steps}
            expandedSections={expandedSections}
            onToggleSection={toggleSection}
            onExpandAll={expandAll}
            onCollapseAll={collapseAll}
            onBack={() => navigate(paths.tendering.tenders)}
            backLabel="Back to Tenders"
            renderSectionContent={renderSectionContent}
        />
    );
}
