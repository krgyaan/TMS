import { useState } from "react";
import { ChevronDown } from "lucide-react";

import {
    Card,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";

import { ProjectSummarySheetContent } from "./ProjectSummarySheetContent";

interface ProjectSummarySheetSectionProps {
    projectId: number | null;
}

/**
 * Collapsed Summary Sheet header is lightweight. All summary-specific queries
 * (WO detail lookup, relations and approved-PO inventory) live in
 * ProjectSummarySheetContent, which mounts only while the sheet is open.
 */
export const ProjectSummarySheetSection = ({
    projectId,
}: ProjectSummarySheetSectionProps) => {
    const [isOpen, setIsOpen] = useState(false);

    if (!projectId) return null;

    return (
        <Collapsible open={isOpen} onOpenChange={setIsOpen}>
            <Card>
                <CollapsibleTrigger asChild>
                    <button type="button" className="w-full text-left">
                        <CardHeader className="cursor-pointer rounded-t-lg pb-4 transition-colors hover:bg-muted/30">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    <CardTitle className="text-base font-semibold">
                                        Project Summary Sheet
                                    </CardTitle>
                                    <CardDescription>
                                        Billing, shipping, and GST details from
                                        WO configuration
                                    </CardDescription>
                                </div>
                                <ChevronDown
                                    className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200 ${
                                        isOpen ? "rotate-180" : ""
                                    }`}
                                />
                            </div>
                        </CardHeader>
                    </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                    {isOpen && (
                        <ProjectSummarySheetContent projectId={projectId} />
                    )}
                </CollapsibleContent>
            </Card>
        </Collapsible>
    );
};
