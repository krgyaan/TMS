import { useNavigate, useParams } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDeliveryChallan } from "@/hooks/api/useDeliveryChallans";
import { AlertCircle } from "lucide-react";
import { DeliveryChallanForm } from "./DeliveryChallanForm";

export default function EditDeliveryChallanPage() {
    const { dcId } = useParams<{ dcId: string }>();
    const navigate = useNavigate();
    const deliveryChallanId = Number(dcId);
    const { data: invoice, isLoading, error } = useDeliveryChallan(Number.isFinite(deliveryChallanId) ? deliveryChallanId : null);

    if (isLoading) {
        return (
            <div className="container mx-auto max-w-6xl space-y-4 py-6">
                <Skeleton className="h-10 w-64" />
                <Skeleton className="h-[32rem] w-full" />
            </div>
        );
    }

    if (error || !invoice) {
        return (
            <div className="container mx-auto max-w-6xl py-6">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                        <span>{error instanceof Error ? error.message : "Delivery challan not found."}</span>
                        <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                            Go Back
                        </Button>
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    return <DeliveryChallanForm key={invoice.id} mode="edit" deliveryChallan={invoice} />;
}
