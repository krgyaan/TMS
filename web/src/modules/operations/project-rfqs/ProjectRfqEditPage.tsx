import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

import { paths } from '@/app/routes/paths';
import {
    useCreateProjectRfq,
    useProjectRfq,
    useProjectRfqs,
    useUpdateProjectRfq,
} from '@/hooks/api/useProjectRfqs';
import { RfqForm } from '@/modules/tendering/rfqs/components/RfqForm';
import type { ProjectRfqContext } from '@/modules/tendering/rfqs/helpers/rfq.types';

export default function ProjectRfqEditPage() {
    const navigate = useNavigate();
    const { rfqId: rfqIdParam } = useParams<{ rfqId: string }>();
    const rfqId = rfqIdParam ? Number(rfqIdParam) : null;

    const { data: rfq, isLoading, error } = useProjectRfq(rfqId);
    const projectId = rfq?.projectId ?? null;
    const { data: rfqs } = useProjectRfqs(projectId);
    const createProjectRfq = useCreateProjectRfq();
    const updateProjectRfq = useUpdateProjectRfq();

    const context = useMemo<ProjectRfqContext | undefined>(() => {
        if (!projectId) return undefined;
        return {
            projectId,
            projectCode: rfq?.project?.projectCode ?? null,
            projectName: rfq?.project?.projectName ?? null,
            teamName: rfq?.project?.teamName ?? null,
            rfqs,
            create: (payload) => createProjectRfq.mutateAsync(payload),
            update: (id, payload) => updateProjectRfq.mutateAsync({ id, data: payload }),
        };
    }, [projectId, rfq?.project, rfqs, createProjectRfq, updateProjectRfq]);

    if (!rfqId || Number.isNaN(rfqId)) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>Invalid RFQ ID</AlertDescription>
                <Button variant="outline" size="sm" onClick={() => navigate(paths.operations.projectRfqs)}>
                    Go Back
                </Button>
            </Alert>
        );
    }

    if (isLoading) {
        return (
            <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-64" />
                    <Skeleton className="h-4 w-48 mt-2" />
                </CardHeader>
                <CardContent>
                    <Skeleton className="h-[600px] w-full" />
                </CardContent>
            </Card>
        );
    }

    if (error || !rfq) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>Failed to load project RFQ. Please try again.</AlertDescription>
                <Button variant="outline" size="sm" onClick={() => navigate(paths.operations.projectRfqs)}>
                    Go Back
                </Button>
            </Alert>
        );
    }

    return <RfqForm projectContext={context} initialData={rfq} />;
}
