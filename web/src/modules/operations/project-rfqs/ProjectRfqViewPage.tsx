import { useNavigate, useParams } from 'react-router-dom';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, ArrowLeft, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

import { paths } from '@/app/routes/paths';
import { useProjectOverview } from '@/hooks/api/useProjectDashboard';
import { useProjectRfqs } from '@/hooks/api/useProjectRfqs';
import { useAuth } from '@/contexts/AuthContext';
import { RfqList } from '@/modules/tendering/rfqs/components/RfqView';

export default function ProjectRfqViewPage() {
    const navigate = useNavigate();
    const { projectId: projectIdParam } = useParams<{ projectId: string }>();
    const projectId = projectIdParam ? Number(projectIdParam) : null;
    const { hasPermission } = useAuth();
    const canCreate = hasPermission('ops.rfqs', 'create');

    const { data: overview, isLoading: isProjectLoading, error: projectError } = useProjectOverview(projectId ?? 0);
    const { data: rfqs, isLoading: isRfqLoading, error: rfqError } = useProjectRfqs(projectId);

    const isLoading = isProjectLoading || isRfqLoading;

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
                    <Skeleton className="h-[400px] w-full" />
                </CardContent>
            </Card>
        );
    }

    if (projectError || rfqError || !overview?.project) {
        return (
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>Failed to load project RFQs. Please try again.</AlertDescription>
                <Button variant="outline" size="sm" onClick={() => navigate(paths.operations.projectRfqs)}>
                    Go Back
                </Button>
            </Alert>
        );
    }

    const project = overview.project;

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader className="border-b bg-muted/10">
                    <div className="flex items-start justify-between">
                        <div className="space-y-1">
                            <CardTitle>Project RFQs</CardTitle>
                            <CardDescription>
                                {project.projectName || '—'}
                                {project.projectCode ? ` (${project.projectCode})` : ''}
                                {project.teamName ? ` · ${project.teamName}` : ''}
                            </CardDescription>
                        </div>
                        <CardAction className="flex items-center gap-2">
                            <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                                <ArrowLeft className="mr-2 h-4 w-4" /> Back
                            </Button>
                            {canCreate && (
                                <Button size="sm" onClick={() => navigate(paths.operations.projectRfqCreate(projectId))}>
                                    <Plus className="mr-2 h-4 w-4" /> Send RFQ
                                </Button>
                            )}
                        </CardAction>
                    </div>
                </CardHeader>
                <CardContent className="pt-6">
                    <RfqList
                        rfqs={rfqs}
                        responseHref={paths.operations.projectRfqResponse}
                        emptyMessage="No RFQ has been sent for this project yet."
                    />
                </CardContent>
            </Card>
        </div>
    );
}
