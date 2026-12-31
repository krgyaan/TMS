import { useAuth } from "@/contexts/AuthContext";
import { useProjectList } from "@/hooks/api/useProjectDashboard";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { useTeamFilter } from "@/hooks/useTeamFilter";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { AlertCircle, Check, Search, ShieldAlert } from "lucide-react";
import React, { useMemo, useState } from "react";

export type ProjectPickerKind = "po" | "vwo" | "si" | "dc" | "bi";

export type BiInstrumentType = "BG" | "FDR" | "DD";

interface ProjectPickerDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    kind: ProjectPickerKind;
    onConfirm: (projectId: number, instrumentType?: BiInstrumentType) => void;
}

interface KindConfig {
    title: string;
    description: string;
    confirmLabel: string;
    permissionModules: string[];
}

const KIND_CONFIG: Record<ProjectPickerKind, KindConfig> = {
    po: {
        title: "Add Purchase Order",
        description: "Choose the project for which you want to raise a purchase order.",
        confirmLabel: "Continue to Create PO",
        permissionModules: ["ops.purchase-orders", "accounts.purchase-orders"],
    },
    vwo: {
        title: "Add Vendor Work Order",
        description: "Choose the project for which you want to raise a vendor work order.",
        confirmLabel: "Continue to Create VWO",
        permissionModules: ["ops.vendor-work-orders", "accounts.vendor-work-orders"],
    },
    si: {
        title: "Add Sale Invoice",
        description: "Choose the project for which you want to raise a sale invoice.",
        confirmLabel: "Continue to Create SI",
        permissionModules: ["ops.sale-invoices", "accounts.sale-invoices"],
    },
    dc: {
        title: "Add Delivery Challan",
        description: "Choose the project for which you want to raise a delivery challan.",
        confirmLabel: "Continue to Create DC",
        permissionModules: ["ops.delivery-challans", "accounts.delivery-challans"],
    },
    bi: {
        title: "Add BI Request",
        description: "Choose the project and instrument type for the BI request.",
        confirmLabel: "Continue to Create BI Request",
        permissionModules: ["ops.bi-requests"],
    },
};

const BI_INSTRUMENT_OPTIONS: Array<{ value: BiInstrumentType; label: string }> = [
    { value: "BG", label: "Bank Guarantee" },
    { value: "FDR", label: "FDR" },
    { value: "DD", label: "Demand Draft" },
];

interface ProjectPickerDialogContentProps {
    kind: ProjectPickerKind;
    onOpenChange: (open: boolean) => void;
    onConfirm: (projectId: number, instrumentType?: BiInstrumentType) => void;
}

const ProjectPickerDialogContent: React.FC<ProjectPickerDialogContentProps> = ({
    kind,
    onOpenChange,
    onConfirm,
}) => {
    const config = KIND_CONFIG[kind];
    const { canCreate } = useAuth();
    const { teamId } = useTeamFilter();
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);
    const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
    const [instrumentType, setInstrumentType] = useState<BiInstrumentType | "">("");

    const hasPermission = useMemo(
        () => config.permissionModules.some((module) => canCreate(module)),
        [config.permissionModules, canCreate],
    );

    const { data, isLoading, isError } = useProjectList({
        page: 1,
        limit: 100,
        search: debouncedSearch || undefined,
        teamId: teamId ?? undefined,
    });

    const projects = useMemo(() => (hasPermission ? data?.data ?? [] : []), [data, hasPermission]);

    const canConfirm =
        hasPermission &&
        selectedProjectId !== null &&
        (kind !== "bi" || instrumentType !== "");

    const handleConfirm = () => {
        if (!canConfirm || selectedProjectId === null) return;
        onConfirm(selectedProjectId, kind === "bi" ? (instrumentType as BiInstrumentType) : undefined);
    };

    return (
        <DialogContent className="sm:max-w-lg">
            <DialogHeader>
                <DialogTitle>{config.title}</DialogTitle>
                <DialogDescription>{config.description}</DialogDescription>
            </DialogHeader>

            {!hasPermission ? (
                <Alert variant="destructive">
                    <ShieldAlert className="h-4 w-4" />
                    <AlertDescription>
                        You do not have permission to create this document. Contact your administrator if you
                        believe this is a mistake.
                    </AlertDescription>
                </Alert>
            ) : (
                <div className="space-y-4">
                    {kind === "bi" && (
                        <div className="space-y-2">
                            <Label>Instrument Type</Label>
                            <RadioGroup
                                value={instrumentType}
                                onValueChange={(value) => setInstrumentType(value as BiInstrumentType)}
                                className="grid grid-cols-3 gap-2"
                            >
                                {BI_INSTRUMENT_OPTIONS.map((option) => (
                                    <Label
                                        key={option.value}
                                        htmlFor={`bi-instrument-${option.value}`}
                                        className={cn(
                                            "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm font-normal transition-colors",
                                            instrumentType === option.value
                                                ? "border-primary bg-primary/5 text-foreground"
                                                : "border-input hover:bg-muted/50",
                                        )}
                                    >
                                        <RadioGroupItem
                                            id={`bi-instrument-${option.value}`}
                                            value={option.value}
                                        />
                                        {option.label}
                                    </Label>
                                ))}
                            </RadioGroup>
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label htmlFor="project-picker-search">Project</Label>
                        <div className="relative">
                            <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input
                                id="project-picker-search"
                                type="text"
                                placeholder="Search projects..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="pl-8"
                            />
                        </div>

                        <div className="max-h-64 overflow-y-auto rounded-md border">
                            {isLoading ? (
                                <div className="space-y-2 p-3">
                                    <Skeleton className="h-10 w-full" />
                                    <Skeleton className="h-10 w-full" />
                                    <Skeleton className="h-10 w-full" />
                                </div>
                            ) : isError ? (
                                <div className="flex items-center gap-2 p-4 text-sm text-destructive">
                                    <AlertCircle className="h-4 w-4" />
                                    Projects could not be loaded. Please try again.
                                </div>
                            ) : projects.length === 0 ? (
                                <div className="p-4 text-center text-sm text-muted-foreground">
                                    No projects found.
                                </div>
                            ) : (
                                <ul className="divide-y">
                                    {projects.map((project) => {
                                        const isSelected = selectedProjectId === project.id;
                                        const name =
                                            project.projectName ||
                                            project.poNo ||
                                            `Project #${project.id}`;
                                        const meta = [
                                            project.projectCode,
                                            project.poNo ? `PO/WO ${project.poNo}` : null,
                                            project.teamName,
                                        ]
                                            .filter(Boolean)
                                            .join(" · ");

                                        return (
                                            <li key={project.id}>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedProjectId(project.id)}
                                                    className={cn(
                                                        "flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-muted/50",
                                                        isSelected && "bg-primary/5",
                                                    )}
                                                >
                                                    <span className="min-w-0">
                                                        <span className="block truncate text-sm font-medium">
                                                            {name}
                                                        </span>
                                                        {meta && (
                                                            <span className="block truncate text-xs text-muted-foreground">
                                                                {meta}
                                                            </span>
                                                        )}
                                                    </span>
                                                    {isSelected && (
                                                        <Check className="h-4 w-4 shrink-0 text-primary" />
                                                    )}
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                    Cancel
                </Button>
                {hasPermission && (
                    <Button type="button" onClick={handleConfirm} disabled={!canConfirm}>
                        {config.confirmLabel}
                    </Button>
                )}
            </DialogFooter>
        </DialogContent>
    );
};

export const ProjectPickerDialog: React.FC<ProjectPickerDialogProps> = ({
    open,
    onOpenChange,
    kind,
    onConfirm,
}) => {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {open && (
                <ProjectPickerDialogContent
                    kind={kind}
                    onOpenChange={onOpenChange}
                    onConfirm={onConfirm}
                />
            )}
        </Dialog>
    );
};
