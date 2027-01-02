import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useWoDetailWithRelations } from "@/hooks/api/useWoDetails";
import { AlertCircle, ArrowLeft, Loader2, Send } from "lucide-react";
import { useState } from "react";
import { WoReviewDetails } from "../WoReviewDetails";

interface Page8ReviewProps {
    woDetailId: number | null;
    onSubmit: () => Promise<void>;
    onBack: () => void;
}

export function Page8Review({ woDetailId, onSubmit, onBack }: Page8ReviewProps) {
    const { data: detail, isLoading } = useWoDetailWithRelations(woDetailId || 0);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);

    const handleSubmit = async () => {
        if (!woDetailId) return;
        setIsSubmitting(true);
        setSubmitError(null);
        try {
            await onSubmit();
        } catch (error: any) {
            const blockers = error?.response?.data?.blockers;
            setSubmitError(
                Array.isArray(blockers) && blockers.length > 0
                    ? blockers.join(". ")
                    : "Failed to submit for review. Please try again."
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    if (isLoading || !detail) {
        return (
            <div className="flex items-center justify-center rounded-xl border p-12">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        );
    }

    const skipped = detail.skippedPages || [];
    const missingPages = [1, 2, 3, 4, 5, 6, 7].filter(
        (page) => !(detail.completedPages || []).includes(page)
    );

    return (
        <div className="space-y-6 px-6">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-bold">Review & Submit</h2>
                    <p className="text-sm text-muted-foreground">
                        Review all data before submitting for TL review
                    </p>
                </div>
                <Button variant="outline" onClick={onBack}>
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Back to Edit
                </Button>
            </div>

            {missingPages.length > 0 && (
                <Alert>
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Complete all steps before submitting</AlertTitle>
                    <AlertDescription>
                        <p>
                            Steps {missingPages.join(", ")} must be completed before
                            submitting for TL review.
                        </p>
                        {skipped.length > 0 && (
                            <p className="mt-1">
                                Skipped steps do not count as completed. Reopen and submit
                                steps {skipped.join(", ")}.
                            </p>
                        )}
                    </AlertDescription>
                </Alert>
            )}

            {submitError && (
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Error</AlertTitle>
                    <AlertDescription>{submitError}</AlertDescription>
                </Alert>
            )}

            <WoReviewDetails detail={detail} />

            <div className="flex justify-between pt-4 border-t">
                <Button variant="outline" onClick={onBack}>
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Back to Edit
                </Button>

                <Button
                    onClick={handleSubmit}
                    disabled={isSubmitting || missingPages.length > 0}
                    size="lg"
                >
                    {isSubmitting ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                        <Send className="mr-2 h-4 w-4" />
                    )}
                    {isSubmitting ? "Submitting..." : "Submit for TL Review"}
                </Button>
            </div>
        </div>
    );
}
