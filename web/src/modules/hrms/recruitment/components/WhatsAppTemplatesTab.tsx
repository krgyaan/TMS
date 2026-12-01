import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Check, Copy, MessageSquare, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { QuickFilter } from "@/components/ui/quick-filter";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import type { WhatsAppTemplate } from "../types";
import { interpolateWhatsAppTemplate } from "../utils";
import { StatusPill } from "./StatusPill";

interface WhatsAppTemplatesTabProps {
    templates: WhatsAppTemplate[];
    loading: boolean;
    search: string;
    onSearchChange: (q: string) => void;
    onFilteredRowsChange?: (rows: WhatsAppTemplate[]) => void;
}

const PREVIEW_VARS = {
    candidateName: "Sandeep Jadhav",
    role: "Site Technician",
    interviewTime: "02-12-2026 at 11:30 AM",
    amount: "[AMOUNT]",
    company: "Pairan / Volks Energie",
} as const;

interface WhatsAppTemplateCardProps {
    template: WhatsAppTemplate;
    showPreview: boolean;
    isCopied: boolean;
    onCopy: (template: WhatsAppTemplate) => void;
}

const WhatsAppTemplateCard = memo(function WhatsAppTemplateCard({
    template,
    showPreview,
    isCopied,
    onCopy,
}: WhatsAppTemplateCardProps) {
    const displayBody = useMemo(
        () =>
            showPreview
                ? interpolateWhatsAppTemplate(template.body, PREVIEW_VARS)
                : template.body,
        [template.body, showPreview]
    );

    return (
        <Card className="flex flex-col justify-between">
            <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                        <CardTitle className="flex items-center gap-1.5 text-sm font-semibold">
                            <MessageSquare className="h-4 w-4 shrink-0 text-primary" />
                            <span>{template.title}</span>
                            {template.isSample && (
                                <Badge
                                    variant="outline"
                                    className="h-4 px-1 text-[10px]"
                                >
                                    SAMPLE
                                </Badge>
                            )}
                        </CardTitle>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <span>Candidate Status:</span>
                            <StatusPill status={template.targetStatus} />
                        </div>
                    </div>

                    <Button
                        type="button"
                        size="sm"
                        variant={isCopied ? "secondary" : "outline"}
                        className="h-8 shrink-0"
                        onClick={() => onCopy(template)}
                        aria-label={`Copy ${template.title}`}
                    >
                        {isCopied ? (
                            <>
                                <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                                Copied
                            </>
                        ) : (
                            <>
                                <Copy className="mr-1.5 h-3.5 w-3.5" />
                                Copy
                            </>
                        )}
                    </Button>
                </div>
            </CardHeader>

            <CardContent className="pt-1">
                <div className="rounded-md border bg-muted/20 p-3 text-xs leading-relaxed whitespace-pre-wrap text-foreground">
                    {displayBody}
                </div>
            </CardContent>
        </Card>
    );
});

/**
 * WhatsApp Templates Tab (Section 7) — O(T) Map status counts & memoized card items.
 */
export const WhatsAppTemplatesTab = memo(function WhatsAppTemplatesTab({
    templates,
    loading,
    search,
    onSearchChange,
    onFilteredRowsChange,
}: WhatsAppTemplatesTabProps) {
    const [statusFilter, setStatusFilter] = useState<string>("All");
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [showPreview, setShowPreview] = useState<boolean>(false);

    const statusOptions = useMemo(() => {
        const countByStatus = new Map<string, number>();
        for (const t of templates) {
            countByStatus.set(
                t.targetStatus,
                (countByStatus.get(t.targetStatus) || 0) + 1
            );
        }
        return [
            { value: "All", label: `All (${templates.length})` },
            ...Array.from(countByStatus.entries()).map(([st, count]) => ({
                value: st,
                label: `${st} (${count})`,
            })),
        ];
    }, [templates]);

    const filteredTemplates = useMemo(() => {
        const q = search.trim().toLowerCase();
        return templates.filter(t => {
            if (statusFilter !== "All" && t.targetStatus !== statusFilter) {
                return false;
            }
            if (!q) return true;
            return (
                t.title.toLowerCase().includes(q) ||
                t.targetStatus.toLowerCase().includes(q) ||
                t.body.toLowerCase().includes(q)
            );
        });
    }, [templates, statusFilter, search]);

    useEffect(() => {
        onFilteredRowsChange?.(filteredTemplates);
    }, [filteredTemplates, onFilteredRowsChange]);

    const handleCopy = useCallback(async (template: WhatsAppTemplate) => {
        try {
            await navigator.clipboard?.writeText(template.body);
            setCopiedId(template.id);
            toast.success(`Copied "${template.title}" to clipboard`);
            setTimeout(() => {
                setCopiedId(prev => (prev === template.id ? null : prev));
            }, 1800);
        } catch {
            toast.error("Unable to access clipboard");
        }
    }, []);

    const handleTogglePreview = useCallback(
        () => setShowPreview(v => !v),
        []
    );

    const handleSearchInputChange = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) =>
            onSearchChange(e.target.value),
        [onSearchChange]
    );

    if (loading) {
        return (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Skeleton className="h-44 w-full" />
                <Skeleton className="h-44 w-full" />
                <Skeleton className="h-44 w-full" />
                <Skeleton className="h-44 w-full" />
            </div>
        );
    }

    return (
        <div className="rec-whatsapp-templates-tab space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="max-w-full overflow-x-auto">
                    <QuickFilter
                        options={statusOptions}
                        value={statusFilter}
                        onChange={setStatusFilter}
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant={showPreview ? "secondary" : "outline"}
                        size="sm"
                        onClick={handleTogglePreview}
                    >
                        {showPreview
                            ? "Showing Sample Preview"
                            : "Preview Placeholders"}
                    </Button>

                    <div className="relative w-full sm:w-72">
                        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input
                            className="pl-9"
                            placeholder="Search templates or status..."
                            aria-label="Search WhatsApp templates"
                            value={search}
                            onChange={handleSearchInputChange}
                        />
                    </div>
                </div>
            </div>

            <div className="rounded-md border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                Supported Placeholders:{" "}
                <code className="font-mono text-foreground">
                    {"{{candidateName}}"}
                </code>
                ,{" "}
                <code className="font-mono text-foreground">{"{{role}}"}</code>,{" "}
                <code className="font-mono text-foreground">
                    {"{{interviewTime}}"}
                </code>
                ,{" "}
                <code className="font-mono text-foreground">
                    {"{{amount}}"}
                </code>
                ,{" "}
                <code className="font-mono text-foreground">
                    {"{{company}}"}
                </code>
                . HR reviews every message before launching WhatsApp (
                <code className="font-mono">wa.me</code>).
            </div>

            {filteredTemplates.length === 0 ? (
                <div className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
                    No WhatsApp templates match your search or status filter.
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {filteredTemplates.map(tpl => (
                        <WhatsAppTemplateCard
                            key={tpl.id}
                            template={tpl}
                            showPreview={showPreview}
                            isCopied={copiedId === tpl.id}
                            onCopy={t => void handleCopy(t)}
                        />
                    ))}
                </div>
            )}
        </div>
    );
});
