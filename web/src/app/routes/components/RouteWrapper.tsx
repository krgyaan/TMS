import React, { Suspense } from 'react';
import { Navigate } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertCircle } from 'lucide-react';
import { ErrorBoundary } from 'react-error-boundary';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';

// Loading component
function RouteLoader() {
    return (
        <div className="space-y-4 p-6">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-96" />
            <Skeleton className="h-96 w-full" />
        </div>
    );
}

// Error fallback
function RouteErrorFallback({ error, resetErrorBoundary }: any) {
    return (
        <div className="p-6">
            <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertTitle>Something went wrong</AlertTitle>
                <AlertDescription className="mt-2">
                    <p className="text-sm">{error?.message || 'An unexpected error occurred'}</p>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={resetErrorBoundary}
                        className="mt-4"
                    >
                        Try again
                    </Button>
                </AlertDescription>
            </Alert>
        </div>
    );
}

// Main wrapper
export function RouteWrapper({
    children,
    permission,
    requireMasterWrite = false,
    adminOnly = false,
    redirectTo = "/",
}: {
    children: React.ReactNode;
    permission?: { module: string; action: string };
    requireMasterWrite?: boolean;
    adminOnly?: boolean;
    redirectTo?: string;
}) {
    const { hasPermission, canWriteMasterData, isAdmin, isSuperUser } = useAuth();

    if (permission && !hasPermission(permission.module, permission.action)) {
        return <Navigate to={redirectTo} replace />;
    }

    if (requireMasterWrite && !canWriteMasterData) {
        return <Navigate to={redirectTo} replace />;
    }

    if (adminOnly && !(isAdmin || isSuperUser)) {
        return <Navigate to={redirectTo} replace />;
    }

    return (
        <ErrorBoundary FallbackComponent={RouteErrorFallback}>
            <Suspense fallback={<RouteLoader />}>
                {children}
            </Suspense>
        </ErrorBoundary>
    );
}
