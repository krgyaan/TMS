import { AlertTriangle, ExternalLink } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { Candidate } from "../types";
import { StatusPill } from "./StatusPill";

interface DuplicateCandidateDialogProps {
    duplicate: Candidate | null;
    onCancel: () => void;
    onOpenExistingRecord: (candidate: Candidate) => void;
}

/**
 * Duplicate Candidate Popup (Section 6 Step 1):
 * "On Email or Contact No., if a match exists show a popup 'Candidate already exists'
 * with Candidate Code, Current Stage, and Role, and buttons Open Existing Record and Cancel."
 */
export function DuplicateCandidateDialog({
    duplicate,
    onCancel,
    onOpenExistingRecord,
}: DuplicateCandidateDialogProps) {
    return (
        <Dialog open={Boolean(duplicate)} onOpenChange={open => !open && onCancel()}>
            <DialogContent className="sm:max-w-[480px] p-0 gap-0 overflow-hidden">
                <DialogHeader className="px-6 pt-6 pb-4">
                    <div className="flex items-start gap-4">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                            <AlertTriangle className="h-5 w-5" />
                        </div>
                        <div className="space-y-1 flex-1">
                            <DialogTitle className="text-lg">
                                Candidate already exists
                            </DialogTitle>
                            <DialogDescription className="text-sm">
                                A candidate with a matching Email or Contact No. is already in
                                the Recruitment Tracker.
                            </DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <Separator />

                {duplicate && (
                    <div className="px-6 py-5 space-y-3 text-sm">
                        <div className="grid grid-cols-2 gap-3 rounded-md border bg-muted/20 p-3.5">
                            <div>
                                <div className="text-xs text-muted-foreground">
                                    Candidate Code
                                </div>
                                <div className="mt-0.5 font-mono font-bold text-primary">
                                    {duplicate.candidateCode}
                                </div>
                            </div>
                            <div>
                                <div className="text-xs text-muted-foreground">
                                    Candidate Name
                                </div>
                                <div className="mt-0.5 font-semibold">
                                    {duplicate.candidateName}
                                </div>
                            </div>
                            <div>
                                <div className="text-xs text-muted-foreground">
                                    Current Stage
                                </div>
                                <div className="mt-1 flex items-center gap-1.5">
                                    <StatusPill status={duplicate.currentStatus} />
                                </div>
                            </div>
                            <div>
                                <div className="text-xs text-muted-foreground">Role</div>
                                <div className="mt-0.5 font-medium">
                                    {duplicate.appliedRole}
                                </div>
                            </div>
                            <div>
                                <div className="text-xs text-muted-foreground">Email</div>
                                <div className="mt-0.5 truncate text-xs">
                                    {duplicate.email}
                                </div>
                            </div>
                            <div>
                                <div className="text-xs text-muted-foreground">
                                    Contact No.
                                </div>
                                <div className="mt-0.5 font-mono text-xs">
                                    {duplicate.contactNo}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                <Separator />

                <DialogFooter className="px-6 py-4 bg-muted/30">
                    <div className="flex w-full items-center justify-end gap-2">
                        <Button type="button" variant="outline" onClick={onCancel}>
                            Cancel
                        </Button>
                        {duplicate && (
                            <Button
                                type="button"
                                onClick={() => onOpenExistingRecord(duplicate)}
                            >
                                <ExternalLink className="mr-1.5 h-4 w-4" />
                                Open Existing Record
                            </Button>
                        )}
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
