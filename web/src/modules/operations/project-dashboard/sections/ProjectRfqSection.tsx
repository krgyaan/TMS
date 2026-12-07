import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';

import { paths } from '@/app/routes/paths';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectRfqs } from '@/hooks/api/useProjectRfqs';
import { RfqList } from '@/modules/tendering/rfqs/components/RfqView';

interface ProjectRfqSectionProps {
    projectId: number | null;
}

/**
 * Project Dashboard section for Operations RFQs.
 * Only project-scoped RFQs are fetched here — Tendering RFQs never appear.
 */
export function ProjectRfqSection({ projectId }: ProjectRfqSectionProps) {
    const navigate = useNavigate();
    const { hasPermission } = useAuth();
    const canRead = hasPermission('ops.rfqs', 'read');
    const canCreate = hasPermission('ops.rfqs', 'create');
    const { data: rfqs, isLoading } = useProjectRfqs(canRead ? projectId : null);

    if (!projectId || !canRead) return null;

    return (
        <Card>
            <CardHeader className="border-b bg-muted/10">
                <div className="flex items-start justify-between">
                    <div className="space-y-1">
                        <CardTitle>RFQs</CardTitle>
                        <CardDescription>
                            Requirements sent to vendors by the Operation Team, with live response tracking.
                        </CardDescription>
                    </div>
                    <CardAction>
                        {canCreate && (
                            <Button size="sm" onClick={() => navigate(paths.operations.projectRfqCreate(projectId))}>
                                <Plus className="mr-2 h-4 w-4" /> Send RFQ
                            </Button>
                        )}
                    </CardAction>
                </div>
            </CardHeader>
            <CardContent className="pt-6">
                {isLoading ? (
                    <div className="space-y-2">
                        {Array.from({ length: 3 }).map((_, i) => (
                            <Skeleton key={i} className="h-12 w-full" />
                        ))}
                    </div>
                ) : (
                    <RfqList
                        rfqs={rfqs}
                        responseHref={paths.operations.projectRfqResponse}
                        emptyMessage="No RFQ has been sent for this project yet."
                    />
                )}
            </CardContent>
        </Card>
    );
}
