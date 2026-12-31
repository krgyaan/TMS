import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, Check, Search, ShieldCheck } from "lucide-react";
import { paths } from "@/app/routes/paths";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { PermissionSelector } from "@/components/PermissionSelector";
import { usePermissions } from "@/hooks/api/usePermissions";
import { useBulkAssignUserPermissions } from "@/hooks/api/useUserPermissions";
import { useUsers } from "@/hooks/api/useUsers";
import type { UserPermission } from "@/types/api.types";

type ActionMode = "grant" | "deny";

export default function BulkAssignPermissionsPage() {
    const navigate = useNavigate();
    const { data: users = [], isLoading: usersLoading, error: usersError, refetch: refetchUsers } = useUsers();
    const { data: permissions = [], isLoading: permissionsLoading, error: permissionsError, refetch: refetchPermissions } = usePermissions();
    const bulkAssign = useBulkAssignUserPermissions();

    const [selectedUserIds, setSelectedUserIds] = useState<Set<number>>(new Set());
    const [selectedPermissionIds, setSelectedPermissionIds] = useState<Set<number>>(new Set());
    const [userQuery, setUserQuery] = useState("");
    const [actionMode, setActionMode] = useState<ActionMode>("grant");

    const loading = usersLoading || permissionsLoading;
    const error = usersError || permissionsError;

    const filteredUsers = useMemo(() => {
        const q = userQuery.trim().toLowerCase();
        if (!q) return users;
        return users.filter(user => {
            const haystack = [
                user.name,
                user.email,
                user.username,
                user.profile?.employeeCode,
                user.team?.name,
                user.role?.name,
            ]
                .filter(Boolean)
                .join(" ")
                .toLowerCase();
            return haystack.includes(q);
        });
    }, [users, userQuery]);

    const allVisibleSelected =
        filteredUsers.length > 0 && filteredUsers.every(user => selectedUserIds.has(user.id));

    const toggleUser = (userId: number) => {
        setSelectedUserIds(prev => {
            const next = new Set(prev);
            if (next.has(userId)) next.delete(userId);
            else next.add(userId);
            return next;
        });
    };

    const toggleAllVisible = () => {
        setSelectedUserIds(prev => {
            const next = new Set(prev);
            if (allVisibleSelected) {
                filteredUsers.forEach(user => next.delete(user.id));
            } else {
                filteredUsers.forEach(user => next.add(user.id));
            }
            return next;
        });
    };

    const handlePermissionChange = (permissionId: number, granted: boolean) => {
        setSelectedPermissionIds(prev => {
            const next = new Set(prev);
            if (granted) next.add(permissionId);
            else next.delete(permissionId);
            return next;
        });
    };

    const selectedPermissions: UserPermission[] = useMemo(
        () =>
            permissions
                .filter(permission => selectedPermissionIds.has(permission.id))
                .map(permission => ({
                    id: 0,
                    permissionId: permission.id,
                    module: permission.module,
                    action: permission.action,
                    description: permission.description ?? null,
                    granted: true,
                })),
        [permissions, selectedPermissionIds]
    );

    const canSubmit = selectedUserIds.size > 0 && selectedPermissionIds.size > 0 && !bulkAssign.isPending;

    const handleSubmit = async () => {
        if (!canSubmit) return;
        try {
            await bulkAssign.mutateAsync({
                userIds: Array.from(selectedUserIds),
                permissions: Array.from(selectedPermissionIds).map(permissionId => ({
                    permissionId,
                    granted: actionMode === "grant",
                })),
            });
            navigate(paths.master.users);
        } catch {
            // Error toast is handled by the mutation hook.
        }
    };

    if (loading) {
        return (
            <Card>
                <CardHeader>
                    <Skeleton className="h-8 w-64" />
                    <Skeleton className="h-4 w-80 mt-2" />
                </CardHeader>
                <CardContent>
                    <Skeleton className="h-96 w-full" />
                </CardContent>
            </Card>
        );
    }

    if (error) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Bulk Assign Permissions</CardTitle>
                    <CardDescription>Assign permissions to multiple users</CardDescription>
                </CardHeader>
                <CardContent>
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                            Failed to load data: {error.message}
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    refetchUsers();
                                    refetchPermissions();
                                }}
                                className="ml-2"
                            >
                                Retry
                            </Button>
                        </AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5" />
                    <div>
                        <CardTitle>Bulk Assign Permissions</CardTitle>
                        <CardDescription>
                            Assign one or more permissions to one or more users. Existing unrelated overrides are preserved.
                        </CardDescription>
                    </div>
                </div>
                <CardAction>
                    <Button variant="outline" onClick={() => navigate(paths.master.users)}>
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back to users
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent>
                <div className="space-y-6">
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-sm font-semibold">Users</p>
                                <p className="text-xs text-muted-foreground">
                                    {selectedUserIds.size} selected of {users.length}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={toggleAllVisible}
                                    disabled={filteredUsers.length === 0}
                                >
                                    {allVisibleSelected ? "Clear visible" : "Select all visible"}
                                </Button>
                                {selectedUserIds.size > 0 && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setSelectedUserIds(new Set())}
                                    >
                                        Clear all
                                    </Button>
                                )}
                            </div>
                        </div>

                        <div className="relative">
                            <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                value={userQuery}
                                onChange={e => setUserQuery(e.target.value)}
                                placeholder="Search users by name, email, team or role..."
                                className="h-8 pl-8 text-sm"
                            />
                        </div>

                        <ScrollArea className="h-56 rounded-md border p-2">
                            {filteredUsers.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">No users match your search</p>
                            ) : (
                                <div className="space-y-1">
                                    {filteredUsers.map(user => (
                                        <label
                                            key={user.id}
                                            className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-accent/50"
                                        >
                                            <Checkbox
                                                checked={selectedUserIds.has(user.id)}
                                                onCheckedChange={() => toggleUser(user.id)}
                                            />
                                            <span className="min-w-0 flex-1 truncate">
                                                {user.name}
                                                <span className="ml-1 text-xs text-muted-foreground">
                                                    {user.email ? `(${user.email})` : ""}
                                                </span>
                                            </span>
                                            {user.role?.name && (
                                                <span className="shrink-0 text-xs text-muted-foreground">{user.role.name}</span>
                                            )}
                                        </label>
                                    ))}
                                </div>
                            )}
                        </ScrollArea>
                    </div>

                    <div className="space-y-2">
                        <div>
                            <p className="text-sm font-semibold">Permissions</p>
                            <p className="text-xs text-muted-foreground">
                                {selectedPermissionIds.size} selected. Click a checkbox to include or exclude a permission.
                            </p>
                        </div>
                        <div className="rounded-md border p-3 pr-4">
                            <PermissionSelector
                                permissions={permissions}
                                selectedPermissions={selectedPermissions}
                                onChange={handlePermissionChange}
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <p className="text-sm font-semibold">Action</p>
                        <div className="flex gap-2">
                            <Button
                                type="button"
                                size="sm"
                                variant={actionMode === "grant" ? "default" : "outline"}
                                onClick={() => setActionMode("grant")}
                            >
                                {actionMode === "grant" && <Check className="mr-1 h-3.5 w-3.5" />}
                                Grant
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={actionMode === "deny" ? "default" : "outline"}
                                onClick={() => setActionMode("deny")}
                            >
                                {actionMode === "deny" && <Check className="mr-1 h-3.5 w-3.5" />}
                                Deny
                            </Button>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {actionMode === "grant"
                                ? "Selected users will be explicitly granted these permissions."
                                : "Selected users will be explicitly denied these permissions."}
                        </p>
                    </div>

                    <div className="flex justify-end gap-2 border-t pt-4">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => navigate(paths.master.users)}
                            disabled={bulkAssign.isPending}
                        >
                            Cancel
                        </Button>
                        <Button type="button" onClick={handleSubmit} disabled={!canSubmit}>
                            {bulkAssign.isPending
                                ? "Assigning..."
                                : `${actionMode === "grant" ? "Grant" : "Deny"} ${selectedPermissionIds.size} permission(s) to ${selectedUserIds.size} user(s)`}
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
