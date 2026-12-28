import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { paths } from "@/app/routes/paths";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { projectsDashboardKeys } from "@/hooks/api/useProjectDashboard";
import { projectMasterService } from "@/services/api/projects-master.service";

interface WCPolicyRequirementSwitchProps {
    projectId: number;
    insuranceRequired: boolean;
    insuranceRequiredRemark?: string;
    disabled?: boolean;
}

/**
 * Admin-only control for the project's WC policy requirement. Kept in one
 * place so it can be rendered below the dashboard WC warning as well as in the
 * Insurance section (where it can be re-enabled after being disabled).
 */
export function WCPolicyRequirementSwitch({
    projectId,
    insuranceRequired,
    insuranceRequiredRemark = "",
    disabled = false,
}: WCPolicyRequirementSwitchProps) {
    const queryClient = useQueryClient();
    const { user } = useAuth();
    const canToggle =
        user?.role?.name === "Admin" || user?.role?.name === "Super User";

    const [remarkOpen, setRemarkOpen] = useState(false);
    const [pendingValue, setPendingValue] = useState<boolean | null>(null);
    const [remark, setRemark] = useState(insuranceRequiredRemark);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setRemark(insuranceRequiredRemark);
    }, [insuranceRequiredRemark]);

    useEffect(() => {
        if (!disabled) return;
        setRemarkOpen(false);
        setPendingValue(null);
        setRemark(insuranceRequiredRemark);
    }, [disabled, insuranceRequiredRemark]);

    if (!canToggle) return null;

    const handleToggle = async (checked: boolean) => {
        if (checked) {
            setSaving(true);
            try {
                await projectMasterService.update(projectId, {
                    insuranceRequired: true,
                    insuranceRequiredRemark: null,
                });
                await queryClient.invalidateQueries({
                    queryKey: projectsDashboardKeys.overview(projectId),
                });
                toast.success("Insurance requirement enabled");
            } catch {
                toast.error("Failed to update insurance requirement");
            } finally {
                setSaving(false);
            }
            return;
        }

        setPendingValue(false);
        setRemarkOpen(true);
    };

    const handleRemarkConfirm = async () => {
        if (pendingValue === null) return;
        setSaving(true);
        try {
            await projectMasterService.update(projectId, {
                insuranceRequired: false,
                insuranceRequiredRemark: remark || null,
            });
            await queryClient.invalidateQueries({
                queryKey: projectsDashboardKeys.overview(projectId),
            });
            setRemarkOpen(false);
            setPendingValue(null);
            toast.success("Insurance requirement disabled");
        } catch {
            toast.error("Failed to update insurance requirement");
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <div className="flex w-fit items-center gap-2 rounded-md border px-3 py-1.5">
                <span className="text-xs font-medium whitespace-nowrap text-muted-foreground">
                    WC Policy Required
                </span>
                <Switch
                    checked={insuranceRequired}
                    onCheckedChange={(checked) => void handleToggle(checked)}
                    disabled={saving || disabled}
                />
            </div>

            <Dialog
                open={remarkOpen}
                onOpenChange={(open) => {
                    if (!open) {
                        setRemarkOpen(false);
                        setPendingValue(null);
                        setRemark(insuranceRequiredRemark);
                    }
                }}
            >
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Disable WC Policy Requirement</DialogTitle>
                        <DialogDescription>
                            Disabling this will allow PO, VWO, and payment
                            requests without an active WC insurance policy.
                            Please provide a remark.
                        </DialogDescription>
                    </DialogHeader>
                    <Input
                        placeholder="Reason for disabling WC policy requirement (optional)"
                        value={remark}
                        onChange={(e) => setRemark(e.target.value)}
                        maxLength={500}
                    />
                    <DialogFooter>
                        <Button
                            variant="outline"
                            onClick={() => {
                                setRemarkOpen(false);
                                setPendingValue(null);
                                setRemark(insuranceRequiredRemark);
                            }}
                        >
                            Cancel
                        </Button>
                        <Button
                            onClick={() => void handleRemarkConfirm()}
                            disabled={saving}
                        >
                            {saving ? "Saving..." : "Confirm"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

interface WCPolicyRequiredNoticeProps {
    projectId: number;
    insuranceRequiredRemark?: string;
}

/**
 * Shown instead of the project workspace tabs until an active WC policy is
 * added (or an admin disables the requirement).
 */
export function WCPolicyRequiredNotice({
    projectId,
    insuranceRequiredRemark,
}: WCPolicyRequiredNoticeProps) {
    const navigate = useNavigate();

    return (
        <div className="space-y-4">
            <div className="group relative overflow-hidden rounded-2xl border border-border bg-card p-5 transition-all hover:shadow-sm">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive shadow-sm">
                        <ShieldCheck className="h-6 w-6" />
                    </div>
                    <div className="flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                            <h2 className="text-lg font-bold">
                                WC Insurance Required
                            </h2>
                            <Badge
                                variant="destructive"
                                className="h-5 px-1.5 text-[10px] font-bold uppercase tracking-wider"
                            >
                                Action Required
                            </Badge>
                        </div>
                        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                            This project does not have an active WC (Workers
                            Compensation) insurance policy. Please add a WC
                            policy to access the project workspace.
                        </p>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        className="gap-2 self-start sm:self-auto"
                        onClick={() =>
                            navigate(
                                paths.operations.raiseProjectInsuranceForm(
                                    projectId,
                                ),
                            )
                        }
                    >
                        <Plus className="h-4 w-4" />
                        Add WC Insurance Policy
                    </Button>
                </div>
                <div className="absolute -right-10 -bottom-6 pointer-events-none text-foreground opacity-[0.03]">
                    <AlertCircle size={120} />
                </div>
            </div>

            <WCPolicyRequirementSwitch
                projectId={projectId}
                insuranceRequired={true}
                insuranceRequiredRemark={insuranceRequiredRemark}
            />
        </div>
    );
}
