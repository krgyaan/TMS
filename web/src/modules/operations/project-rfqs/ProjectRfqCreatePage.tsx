import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

import { paths } from '@/app/routes/paths';
import { useProjectOverview } from '@/hooks/api/useProjectDashboard';
import {
    useCreateProjectRfq,
    useProjectRfqs,
    useUpdateProjectRfq,
} from '@/hooks/api/useProjectRfqs';
import { RfqForm } from '@/modules/tendering/rfqs/components/RfqForm';
import type { ProjectRfqContext } from '@/modules/tendering/rfqs/helpers/rfq.types';

export default function ProjectRfqCreatePage() {
    const navigate = useNavigate();
    const { projectId: projectIdParam } = useParams<{ projectId: string }>();
    const projectId = projectIdParam ? Number(projectIdParam) : null;

    const { data: overview, isLoading, error } = useProjectOverview(projectId ?? 0);
    const { data: rfqs } = useProjectRfqs(projectId);
    const createProjectRfq = useCreateProjectRfq();
    const updateProjectRfq = useUpdateProjectRfq();

    const context = useMemo<ProjectRfqContext | undefined>(() => {
        const project = overview?.project;
        if (!projectId || !project) return undefined;
        return {
            projectId,
            projectCode: project.projectCode ?? null,
            projectName: project.projectName ?? null,
            teamName: project.teamName ?? null,
            rfqs,
            create: (payload) => createProjectRfq.mutateAsync(payload),
            update: (id, payload) => updateProjectRfq.mutateAsync({ id, data: payload }),
        };
    }, [projectId, overview?.project, rfqs, createProjectRfq, updateProjectRfq]);

    if (!projectId || Number.isNaN(projectId)) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>Invalid project ID</AlertDescription>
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

    if (error || !overview?.project) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>Failed to load project. Please try again.</AlertDescription>
                <Button variant="outline" size="sm" onClick={() => navigate(paths.operations.projectRfqs)}>
                    Go Back
                </Button>
            </Alert>
        );
    }

    return <RfqForm projectContext={context} />;
}
