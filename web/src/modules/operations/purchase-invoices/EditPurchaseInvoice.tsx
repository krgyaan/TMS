import { paths } from "@/app/routes/paths";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePurchaseOrderDetails } from "@/hooks/api/usePurchaseOrders";
import { usePurchaseInvoiceDetails, useUpdatePurchaseInvoice } from "@/hooks/api/usePurchaseInvoices";
import { useVendorWorkOrderDetails } from "@/hooks/api/useVendorWorkOrders";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { PurchaseInvoiceForm, type LinkedDocumentInfo } from "./PurchaseInvoiceForm";
import { mapPurchaseInvoiceFormToUpdateDTO } from "./helpers/purchaseInvoice.mapper";
import type { PurchaseInvoiceFormValues } from "./helpers/purchaseInvoice.schema";

export default function EditPurchaseInvoice() {
    const navigate = useNavigate();
    const { projectId: projectIdParam, piId: piIdParam } = useParams<{ projectId: string; piId: string }>();
    const projectId = Number(projectIdParam);
    const piId = Number(piIdParam);
    const { data: invoice, isLoading } = usePurchaseInvoiceDetails(piId);
    const updateMutation = useUpdatePurchaseInvoice();

    const poId = invoice?.purchaseOrderId ? Number(invoice.purchaseOrderId) : 0;
    const vwoId = invoice?.vendorWorkOrderId ? Number(invoice.vendorWorkOrderId) : 0;
    const {
        data: poDetails,
        isLoading: isPoLoading,
    } = usePurchaseOrderDetails(poId);
    const {
        data: vwoDetails,
        isLoading: isVwoLoading,
    } = useVendorWorkOrderDetails(vwoId);

    const isLinkedLoading = (poId > 0 && isPoLoading) || (vwoId > 0 && isVwoLoading);

    const handleSubmit = async (values: PurchaseInvoiceFormValues) => {
        try {
            const data = mapPurchaseInvoiceFormToUpdateDTO(values);
            await updateMutation.mutateAsync({ id: piId, data });
            toast.success("Purchase Invoice updated successfully.");
            navigate(paths.operations.projectDashboard(projectId));
        } catch (err) {
            const apiMessage = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            toast.error(typeof apiMessage === "string" ? apiMessage : "Failed to update purchase invoice.");
        }
    };

    if (isLoading || isLinkedLoading) {
        return (
            <div className="container mx-auto py-6 max-w-4xl">
                <div className="space-y-6">
                    {[1, 2, 3].map(i => (
                        <Skeleton key={i} className="h-32 w-full rounded-lg" />
                    ))}
                </div>
            </div>
        );
    }

    if (!invoice) {
        return null;
    }

    if (invoice.approvalStatus !== "approved") {
        return (
            <Card className="mx-auto max-w-2xl">
                <CardHeader>
                    <CardTitle>Purchase Invoice is not editable yet</CardTitle>
                    <CardDescription>
                        Invoice {invoice.invoiceNo} is awaiting Accounts approval. Pending and rejected invoices are read-only;
                        edit and delete become available after approval.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Button type="button" variant="outline" onClick={() => navigate(-1)}>
                        Go Back
                    </Button>
                </CardContent>
            </Card>
        );
    }

    const defaultValues: PurchaseInvoiceFormValues = {
        invoiceNo: invoice.invoiceNo || "",
        category: invoice.category || "",
        partyName: invoice.partyName || "",
        valuePreGst: invoice.valuePreGst != null ? Number(invoice.valuePreGst) : 0,
        gstAmount: invoice.gstAmount != null ? Number(invoice.gstAmount) : 0,
        invoiceDate: invoice.invoiceDate || "",
        invoiceFile: invoice.invoiceFile ? [invoice.invoiceFile] : [],
        selectedPoId: invoice.purchaseOrderId ? String(invoice.purchaseOrderId) : "",
        selectedVwoId: invoice.vendorWorkOrderId ? String(invoice.vendorWorkOrderId) : "",
        items: [],
        extraCharges: [],
    };

    const linkedDocument: LinkedDocumentInfo | null = poDetails
        ? {
              type: "po",
              number: String((poDetails as any).poNumber ?? ""),
              date: String((poDetails as any).poDate ?? ""),
              partyName: String((poDetails as any).sellerName ?? invoice.partyName ?? ""),
          }
        : vwoDetails
          ? {
                type: "vwo",
                number: String((vwoDetails as any).woNumber ?? ""),
                date: String((vwoDetails as any).woDate ?? ""),
                partyName: String((vwoDetails as any).sellerName ?? invoice.partyName ?? ""),
            }
          : {
                type: invoice.purchaseOrderId ? "po" : "vwo",
                number: "",
                date: "",
                partyName: invoice.partyName || "",
            };

    return (
        <PurchaseInvoiceForm
            mode="edit"
            title="Edit Purchase Invoice"
            linkedDocument={linkedDocument}
            defaultValues={defaultValues}
            onSubmit={handleSubmit}
            onCancel={() => navigate(-1)}
            isSubmitting={updateMutation.isPending}
            submitLabel="Update Invoice"
            pendingLabel="Updating..."
        />
    );
}
