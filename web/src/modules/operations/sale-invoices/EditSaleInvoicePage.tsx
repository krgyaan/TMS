import { useNavigate, useParams } from "react-router-dom";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSaleInvoice } from "@/hooks/api/useSaleInvoices";
import { AlertCircle } from "lucide-react";
import { SaleInvoiceForm } from "./SaleInvoiceForm";

export default function EditSaleInvoicePage() {
    const { siId } = useParams<{ siId: string }>();
    const navigate = useNavigate();
    const saleInvoiceId = Number(siId);
    const { data: invoice, isLoading, error } = useSaleInvoice(Number.isFinite(saleInvoiceId) ? saleInvoiceId : null);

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
                        <span>{error instanceof Error ? error.message : "Sale invoice not found."}</span>
                        <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                            Go Back
                        </Button>
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    return <SaleInvoiceForm key={invoice.id} mode="edit" saleInvoice={invoice} />;
}
