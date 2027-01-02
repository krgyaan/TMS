import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { paths } from '@/app/routes/paths';
import { useWoAcceptanceDetails, useSubmitAcceptanceDecision } from '@/hooks/api/useWoAcceptance';
import { useWoDetailWithRelations } from '@/hooks/api/useWoDetails';
import { WoAcceptanceForm } from './components/WoAcceptanceForm';
import { WoReviewDetails } from './components/WoReviewDetails';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Card, CardContent } from '@/components/ui/card';
import { AlertCircle } from 'lucide-react';
import type { WoAcceptanceFormValues } from './helpers/wo-acceptance.types';
import type { WoAcceptanceDecisionDto } from '@/modules/operations/types/wo.types';

const WoAcceptancePage: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const woDetailId = id ? parseInt(id, 10) : 0;

    const { data: details, isLoading, error } = useWoAcceptanceDetails(woDetailId);
    const { data: woDetail, isLoading: isWoDetailLoading, error: woDetailError } = useWoDetailWithRelations(woDetailId);
    const { mutate: submitDecision, isPending: isSubmitting } = useSubmitAcceptanceDecision();

    const handleSubmit = (values: WoAcceptanceFormValues) => {
        const dto: WoAcceptanceDecisionDto = {
            decision: values.decision,
            remarks: values.remarks,
            amendments: values.amendments?.map(am => ({
                pageNo: am.pageNo || '',
                clauseNo: am.clauseNo || '',
                currentStatement: am.currentStatement || '',
                correctedStatement: am.correctedStatement || '',
            })),
            initiateFollowUp: values.initiateFollowUp === 'true',
            oeSiteVisitId: values.oeSiteVisitId ? parseInt(values.oeSiteVisitId, 10) : null,
            oeDocsPrepId: values.oeDocsPrepId ? parseInt(values.oeDocsPrepId, 10) : null,
            signedWoFilePath: values.signedWoFilePath,
        };

        submitDecision({ woDetailId, data: dto }, {
            onSuccess: () => {
                navigate(paths.operations.woDetailAcceptanceListPage);
            }
        });
    };

    if (isLoading || isWoDetailLoading) {
        return (
            <div className="p-8 space-y-6 max-w-5xl mx-auto">
                <Skeleton className="h-40 w-full rounded-xl" />
                <Skeleton className="h-[500px] w-full rounded-xl" />
            </div>
        );
    }

    if (error || woDetailError || !details || !woDetail) {
        const loadError = error ?? woDetailError;
        return (
            <div className="p-8 max-w-5xl mx-auto">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Error</AlertTitle>
                    <AlertDescription>
                        {loadError instanceof Error ? loadError.message : 'Failed to load WO acceptance details. Please ensure the WO ID is valid.'}
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    const { detail, oeAmendments, acceptance } = details;

    return (
        <div className="space-y-6">
            <Card>
                <CardContent className="p-0">
                    <Accordion type="single" collapsible defaultValue="wo-review">
                        <AccordionItem value="wo-review" className="border-b-0">
                            <AccordionTrigger className="px-6 hover:no-underline">
                                <div className="space-y-1">
                                    <span className="text-lg font-semibold">WO Details for Review</span>
                                    <span className="block text-sm font-normal text-muted-foreground">
                                        Review all data before making the acceptance decision.
                                    </span>
                                </div>
                            </AccordionTrigger>
                            <AccordionContent className="px-6">
                                <WoReviewDetails detail={woDetail} />
                            </AccordionContent>
                        </AccordionItem>
                    </Accordion>
                </CardContent>
            </Card>

            <WoAcceptanceForm
                initialData={{
                    projectName: detail.projectName,
                    woNumber: detail.woNumber,
                    projectCode: detail.projectCode,
                    clientName: detail.clientName,
                    oeAmendments: oeAmendments || [],
                    acceptanceDecision: acceptance?.decision ?? null,
                    acceptanceRemarks: acceptance?.decisionRemarks ?? null,
                    signedWoFilePath: acceptance?.signedWoFilePath ?? null,
                }}
                onSubmit={handleSubmit}
                onCancel={() => navigate(-1)}
                isSubmitting={isSubmitting}
            />
        </div>
    );
};

export default WoAcceptancePage;
