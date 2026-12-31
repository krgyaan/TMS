import { paths } from "@/app/routes/paths";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { useCreatePurchaseInvoice } from "@/hooks/api/usePurchaseInvoices";
import { usePurchaseOrderDetails } from "@/hooks/api/usePurchaseOrders";
import { useVendorWorkOrderDetails } from "@/hooks/api/useVendorWorkOrders";
import { ArrowLeft, AlertCircle, RefreshCw } from "lucide-react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { PurchaseInvoiceForm, type LinkedDocumentInfo, type PurchaseInvoiceFormSubmitContext } from "./PurchaseInvoiceForm";
import { formatDateForInput, mapPurchaseInvoiceFormToCreateDTO } from "./helpers/purchaseInvoice.mapper";
import type { PurchaseInvoiceFormValues } from "./helpers/purchaseInvoice.schema";

export default function UploadPurchaseInvoice() {
    const navigate = useNavigate();
    const { projectId: projectIdParam } = useParams<{ projectId: string }>();
    const projectId = Number(projectIdParam);
    const [searchParams] = useSearchParams();

    const poId = Number(searchParams.get("poId") || 0);
    const vwoId = Number(searchParams.get("vwoId") || 0);
    const linkedType = poId > 0 ? "po" : vwoId > 0 ? "vwo" : null;
    const linkedId = linkedType === "po" ? poId : linkedType === "vwo" ? vwoId : 0;

    const { isLoading: isProjectLoading } = useProjectOverview(projectId);
    const {
        data: poDetails,
        isLoading: isPoLoading,
        isError: isPoError,
        refetch: refetchPo,
    } = usePurchaseOrderDetails(linkedType === "po" ? linkedId : 0);
    const {
        data: vwoDetails,
        isLoading: isVwoLoading,
        isError: isVwoError,
        refetch: refetchVwo,
    } = useVendorWorkOrderDetails(linkedType === "vwo" ? linkedId : 0);

    const createPIMutation = useCreatePurchaseInvoice();

    const selectedDoc = linkedType === "po" ? poDetails : linkedType === "vwo" ? vwoDetails : null;
    const isLinkedLoading = linkedType === "po" ? isPoLoading : linkedType === "vwo" ? isVwoLoading : false;
    const isLinkedError = linkedType === "po" ? isPoError : linkedType === "vwo" ? isVwoError : false;

    const handleSubmit = async (
        values: PurchaseInvoiceFormValues,
        context: PurchaseInvoiceFormSubmitContext,
    ) => {
        try {
            const dto = mapPurchaseInvoiceFormToCreateDTO(values, projectId, {
                itemsEdited: context.itemsEdited,
                chargesEdited: context.chargesEdited,
            });
            const result = await createPIMutation.mutateAsync(dto);
            toast.success(`Purchase Invoice #${result.invoiceNo} uploaded and sent for Accounts approval.`);
            navigate(paths.operations.projectDashboard(projectId));
        } catch {
            toast.error("Failed to create purchase invoice. Please try again.");
        }
    };

    if (!linkedType) {
        return (
            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <div>
                            <CardTitle>Upload Purchase Invoice</CardTitle>
                            <CardDescription className="mt-2">
                                Open this form from a Purchase Order or Vendor Work Order.
                            </CardDescription>
                        </div>
                        <CardAction>
                            <Button variant="outline" size="sm" type="button" onClick={() => navigate(-1)}>
                                <ArrowLeft className="h-4 w-4 mr-2" />
                                Go Back
                            </Button>
                        </CardAction>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground flex items-center gap-2">
                        <AlertCircle className="h-4 w-4" />
                        No Purchase Order or Vendor Work Order was selected. Use the Upload Invoice action on a PO or VWO.
                    </div>
                </CardContent>
            </Card>
        );
    }

    if (isProjectLoading || isLinkedLoading) {
        return (
            <div className="container mx-auto py-6 max-w-5xl">
                <div className="space-y-6">
                    {[1, 2, 3].map(i => (
                        <Skeleton key={i} className="h-32 w-full rounded-lg" />
                    ))}
                </div>
            </div>
        );
    }

    if (isLinkedError || !selectedDoc) {
        return (
            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <div>
                            <CardTitle>Upload Purchase Invoice</CardTitle>
                            <CardDescription className="mt-2">
                                Could not load the linked {linkedType === "po" ? "Purchase Order" : "Vendor Work Order"}.
                            </CardDescription>
                        </div>
                        <CardAction>
                            <Button variant="outline" size="sm" type="button" onClick={() => navigate(-1)}>
                                <ArrowLeft className="h-4 w-4 mr-2" />
                                Go Back
                            </Button>
                        </CardAction>
                    </div>
                </CardHeader>
                <CardContent>
                    <div className="space-y-4">
                        <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground flex items-center gap-2">
                            <AlertCircle className="h-4 w-4" />
                            The linked {linkedType === "po" ? "Purchase Order" : "Vendor Work Order"} could not be loaded.
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                                if (linkedType === "po") void refetchPo();
                                else void refetchVwo();
                            }}
                        >
                            <RefreshCw className="h-4 w-4 mr-2" />
                            Try again
                        </Button>
                    </div>
                </CardContent>
            </Card>
        );
    }

    const products = (selectedDoc.products || []) as any[];
    const docCharges = (selectedDoc.extraCharges || []) as any[];

    const defaultValues: PurchaseInvoiceFormValues = {
        invoiceNo: "",
        category: String(selectedDoc.category ?? ""),
        partyName: String(selectedDoc.sellerName ?? ""),
        valuePreGst: null,
        gstAmount: null,
        invoiceDate: formatDateForInput(new Date()),
        invoiceFile: [],
        selectedPoId: linkedType === "po" ? String(linkedId) : "",
        selectedVwoId: linkedType === "vwo" ? String(linkedId) : "",
        items: products.map(p => ({
            sourceLineId: p.id != null ? Number(p.id) : undefined,
            received: false,
            description: String(p.description ?? ""),
            hsnSac: p.hsnSac ? String(p.hsnSac) : "",
            qty: null,
            rate: Number(p.rate ?? 0),
            gstRate: Number(p.gstRate ?? 18),
            unit: String(p.unit ?? "NOS"),
        })),
        extraCharges: docCharges.map(c => ({
            label: String(c.label ?? ""),
            amount: Number(c.taxableAmount ?? 0),
            gstRate: Number(c.gstRate ?? 18),
        })),
    };

    const linkedDocument: LinkedDocumentInfo =
        linkedType === "po"
            ? {
                  type: "po",
                  number: String((selectedDoc as any).poNumber ?? ""),
                  date: String((selectedDoc as any).poDate ?? ""),
                  partyName: String((selectedDoc as any).sellerName ?? ""),
              }
            : {
                  type: "vwo",
                  number: String((selectedDoc as any).woNumber ?? ""),
                  date: String((selectedDoc as any).woDate ?? ""),
                  partyName: String((selectedDoc as any).sellerName ?? ""),
              };

    return (
        <PurchaseInvoiceForm
            key={`${linkedType}:${linkedId}`}
            mode="upload"
            title="Upload Purchase Invoice"
            linkedDocument={linkedDocument}
            defaultValues={defaultValues}
            selectedDoc={selectedDoc}
            onSubmit={handleSubmit}
            onCancel={() => navigate(-1)}
            isSubmitting={createPIMutation.isPending}
            submitLabel="Create Invoice"
            pendingLabel="Creating..."
        />
    );
}
