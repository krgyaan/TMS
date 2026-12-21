import { paths } from "@/app/routes/paths";
import { DateInput } from "@/components/form/DateInput";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { SelectField } from "@/components/form/SelectField";
import { AsyncSelectField } from "@/components/form/AsyncSelectField";
import { MultiSelectField } from "@/components/form/MultiSelectField";
import { FileUploader } from "@/components/file-upload";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { usePurchaseOrderDetails, useUpdatePurchaseOrder, useCreatePoParty } from "@/hooks/api/usePurchaseOrders";
import { useSellerSelectOptions, useShipToSelectOptions } from "@/hooks/useSelectOptions";
import { useSellerContactPerson } from "@/hooks/useSellerContactPerson";
import { useSellerGstSelection } from "@/hooks/useSellerGstSelection";
import { formatVendorName } from "@/lib/vendorName";
import { useGetTeamMembers } from "@/hooks/api/useUsers";
import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertCircle, ArrowLeft, Building2, Calendar, FileText, Hash, Info, Loader2, Mail, MapPin, Phone, Save, UserCheck, UserPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ProductsField } from "../components/ProductsField";
import { TermsField } from "../components/TermsField";
import { formatDateForInput, mapFormToUpdateDTO } from "../helpers/purchaseOrder.mapper";
import type { CreatePartyDTO } from "../helpers/purchaseOrder.types";
import { purchaseOrderFormSchema, type PurchaseOrderFormValues } from "../helpers/purchaseOrder.schema";
import { PartyFormDialog, type CreatePartyPayload } from "@/modules/master/vendor-master/components/PartyFormDialog";

const defaultFormValues: PurchaseOrderFormValues = {
    poType: "new",
    piAttachments: [],
    category: "",
    poDate: "",
    sellerId: "",
    sellerGstId: "",
    sellerName: "",
    sellerEmail: "",
    sellerAddress: "",
    sellerGstNo: "",
    sellerPanNo: "",
    sellerMsmeNo: "",
    sellerCinNo: "",
    contactPersonName: "",
    contactPersonPhone: "",
    contactPersonEmail: "",
    vendorPersonId: "",
    vendorContactPersonName: "",
    vendorContactPersonPhone: "",
    vendorContactPersonEmail: "",
    partyId: "",
    selectedUserId: "",
    selectedCertRecipients: [],
    shipToName: "",
    shippingAddress: "",
    shipToGst: "",
    shipToPan: "",
    products: [],
    quotationNo: "",
    quotationDate: "",
    technicalSpecsAttachments: [],
    accessoriesPackagingListAttachments: [],
    termsAndConditions: [],
    remarks: "",
};

const FormSkeleton = () => (
    <div className="space-y-6">
        <div className="flex items-center gap-4">
            <Skeleton className="h-10 w-10 rounded" />
            <div className="space-y-2">
                <Skeleton className="h-6 w-64" />
                <Skeleton className="h-4 w-48" />
            </div>
        </div>
        {[1, 2, 3].map(i => (
            <div key={i} className="rounded-lg border p-6 space-y-4">
                <Skeleton className="h-6 w-40" />
                <div className="grid grid-cols-3 gap-4">
                    {[1, 2, 3].map(j => (
                        <div key={j} className="space-y-2">
                            <Skeleton className="h-4 w-24" />
                            <Skeleton className="h-10 w-full" />
                        </div>
                    ))}
                </div>
            </div>
        ))}
    </div>
);

const NotFound = ({ message, onBack }: { message: string; onBack: () => void }) => (
    <div className="container mx-auto py-6 max-w-6xl">
        <Card className="border-destructive/50">
            <CardContent className="flex flex-col items-center justify-center py-16">
                <AlertCircle className="h-16 w-16 text-destructive mb-4" />
                <h2 className="text-xl font-semibold mb-2">Not Found</h2>
                <p className="text-muted-foreground mb-6">{message}</p>
                <Button onClick={onBack} variant="outline">
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Go Back
                </Button>
            </CardContent>
        </Card>
    </div>
);

export default function EditPurchaseOrderPage() {
    const navigate = useNavigate();
    const { projectId: projectIdParam, poId } = useParams<{ projectId: string; poId: string }>();
    const purchaseOrderId = Number(poId);

    const { data: poData, isLoading: isPOLoading, isError: isPOError, error: poError } = usePurchaseOrderDetails(purchaseOrderId);
    const projectId = Number(projectIdParam) || poData?.projectId;

    const updatePOMutation = useUpdatePurchaseOrder();
    const createPartyMutation = useCreatePoParty();

    const [isAddPartyOpen, setIsAddPartyOpen] = useState(false);
    const [isShipToPartyOpen, setIsShipToPartyOpen] = useState(false);
    const [partyCreationType, setPartyCreationType] = useState<"seller" | "ship_to">("seller");
    const [autoSelectSellerId, setAutoSelectSellerId] = useState<string | null>(null);

    const form = useForm<PurchaseOrderFormValues>({
        resolver: zodResolver(purchaseOrderFormSchema),
        defaultValues: defaultFormValues,
    });
    const selectedSellerId = form.watch("sellerId");
    const selectedSellerGstId = form.watch("sellerGstId");
    const selectedPartyId = form.watch("partyId");

    // The document's saved seller/ship-to snapshot must win over master data on
    // Edit. These refs record which selection the master values were applied
    // for, so a refetch (or the hydration reset) cannot overwrite user edits.
    const autoFilledSellerRef = useRef<string | null>(null);
    const autoFilledPartyRef = useRef<string | null>(null);

    // Server-searched pickers. Each owns its query (debounced inside), and pins
    // the current id so the row behind it is always in the response no matter
    // what is typed - otherwise the auto-fill effect below loses its row.
    const { options: sellerOptions, rows: sellerRows, onSearch: onSellerSearch, isLoading: isSellerLoading } = useSellerSelectOptions(selectedSellerId);
    const { options: partyOptions, rows: shipToRows, onSearch: onShipToSearch, isLoading: isShipToLoading } = useShipToSelectOptions(selectedPartyId);

    const { data: teamMembers = [] } = useGetTeamMembers(0); // all active team members across teams
    const selectedUserId = form.watch("selectedUserId");
    const activeTeamMembers = useMemo(() => (teamMembers || []).filter((u: any) => u.isActive), [teamMembers]);

    const selectedSellerRow = sellerRows.find(p => String(p.id) === selectedSellerId);

    const { sellerPersons, seedInitialSelection: seedVendorPerson } = useSellerContactPerson(form, {
        autoSelectFirstOnLoad: false,
        autoSelectFirstForSellerId: autoSelectSellerId,
    });
    const { sellerGsts, isLoading: isSellerGstsLoading, seedInitialSelection: seedSellerGst } = useSellerGstSelection(form, {
        autoSelectFirstForSellerId: autoSelectSellerId,
        fallbackAddress:
            autoSelectSellerId && autoSelectSellerId === selectedSellerId
                ? selectedSellerRow?.address || ""
                : undefined,
    });

    const sellerPersonOptions = useMemo(() => sellerPersons.map(p => ({ id: String(p.id), name: p.name || "Unnamed person" })), [sellerPersons]);
    const sellerGstOptions = useMemo(
        () =>
            sellerGsts.map(g => ({
                id: String(g.id),
                name: g.gstNo || "No GSTIN",
                description: [g.gstState, g.address].filter(Boolean).join(" · ") || undefined,
            })),
        [sellerGsts],
    );

    useEffect(() => {
        if (!selectedSellerId || selectedSellerId === "__create_new__") return;
        if (autoFilledSellerRef.current === selectedSellerId) return;
        const party = sellerRows.find(p => String(p.id) === selectedSellerId);
        if (!party) return;
        autoFilledSellerRef.current = selectedSellerId;
        form.setValue("sellerName", formatVendorName(party.name || ""));
        if (autoSelectSellerId !== selectedSellerId) {
            form.setValue("sellerAddress", party.address || "");
        }
        form.setValue("sellerPanNo", party.pan || "");
        form.setValue("sellerMsmeNo", party.msme || "");
        // Contact person is deliberately not written here: the seller effect used
        // to fill the same fields as "Quick Fill from Team Member", and whichever
        // ran last won. Vendor-side contact now lives in vendorContactPerson* and
        // is handled by useSellerContactPerson.
    }, [selectedSellerId, sellerRows, form, autoSelectSellerId]);

    useEffect(() => {
        if (!selectedPartyId || selectedPartyId === "__create_new__") return;
        if (autoFilledPartyRef.current === selectedPartyId) return;
        const party = shipToRows.find(p => String(p.id) === selectedPartyId);
        if (!party) return;
        autoFilledPartyRef.current = selectedPartyId;
        form.setValue("shipToName", party.name || "");
        form.setValue("shippingAddress", party.address || "");
        form.setValue("shipToGst", party.gstNo || "");
        form.setValue("shipToPan", party.pan || "");
    }, [selectedPartyId, shipToRows, form]);

    useEffect(() => {
        if (!selectedUserId) return;
        const user = teamMembers.find((u: any) => String(u.id) === selectedUserId);
        if (!user) return;
        form.setValue("contactPersonName", user.name || "");
        form.setValue("contactPersonEmail", user.email || "");
        form.setValue("contactPersonPhone", user.mobile || "");
    }, [selectedUserId, teamMembers, form]);

    useEffect(() => {
        if (!poData) return;
        // Mark the document's own selection as already applied before resetting,
        // so the master-data effects below never replace the saved snapshot.
        autoFilledSellerRef.current = poData.sellerOrganizationId ? String(poData.sellerOrganizationId) : null;
        autoFilledPartyRef.current = poData.shipToPartyId ? String(poData.shipToPartyId) : null;
        seedSellerGst(poData.sellerGstId);
        seedVendorPerson(poData.vendorPersonId);
        form.reset({
            poType: poData.poType || "new",
            piAttachments: poData.piAttachments ? (typeof poData.piAttachments === "string" ? JSON.parse(poData.piAttachments) : poData.piAttachments) : [],
            category: poData.category || "",
            poDate: formatDateForInput(poData.poDate),
            sellerId: poData.sellerOrganizationId ? String(poData.sellerOrganizationId) : "",
            sellerGstId: poData.sellerGstId ? String(poData.sellerGstId) : "",
            sellerName: poData.sellerName || "",
            sellerEmail: poData.sellerEmail || "",
            sellerAddress: poData.sellerAddress || "",
            sellerGstNo: poData.sellerGstNo || "",
            sellerPanNo: poData.sellerPanNo || "",
            sellerMsmeNo: poData.sellerMsmeNo || "",
            sellerCinNo: poData.sellerCinNo || "",
            contactPersonName: poData.contactPersonName || "",
            contactPersonPhone: poData.contactPersonPhone || "",
            contactPersonEmail: poData.contactPersonEmail || "",
            vendorPersonId: poData.vendorPersonId ? String(poData.vendorPersonId) : "",
            vendorContactPersonName: poData.vendorContactPersonName || "",
            vendorContactPersonPhone: poData.vendorContactPersonPhone || "",
            vendorContactPersonEmail: poData.vendorContactPersonEmail || "",
            partyId: poData.shipToPartyId ? String(poData.shipToPartyId) : "",
            selectedUserId: "",
            selectedCertRecipients: poData.certRecipients?.map(String) ?? (poData.certRecipient ? [String(poData.certRecipient)] : []),
            shipToName: poData.shipToName || "",
            shippingAddress: poData.shippingAddress || "",
            shipToGst: poData.shipToGst || "",
            shipToPan: poData.shipToPan || "",
            products: (poData.products || []).map((p: any) => ({
                inventoryItemId: p.inventoryItemId ?? null,
                itemCode: p.itemCode || "",
                hsnSac: p.hsnSac || "",
                description: p.description || "",
                qty: Number(p.qty) || null,
                rate: p.rate != null ? Number(p.rate) : null,
                gstRate: p.gstRate != null ? Number(p.gstRate) : 18,
                unit: p.unit || "",
            })),
            quotationNo: poData.quotationNo || "",
            quotationDate: poData.quotationDate ? formatDateForInput(poData.quotationDate) : "",
            technicalSpecsAttachments: poData.technicalSpecsAttachments
                ? typeof poData.technicalSpecsAttachments === "string"
                    ? JSON.parse(poData.technicalSpecsAttachments)
                    : poData.technicalSpecsAttachments
                : [],
            accessoriesPackagingListAttachments: poData.accessoriesPackagingListAttachments
                ? typeof poData.accessoriesPackagingListAttachments === "string"
                    ? JSON.parse(poData.accessoriesPackagingListAttachments)
                    : poData.accessoriesPackagingListAttachments
                : [],
            termsAndConditions: poData.termsAndConditions
                ? typeof poData.termsAndConditions === "string"
                    ? JSON.parse(poData.termsAndConditions)
                    : poData.termsAndConditions
                : [],
            remarks: poData.remarks || "",
        });
    }, [poData, form, seedSellerGst, seedVendorPerson]);

    const handleAddNewParty = async (partyData: CreatePartyPayload) => {
        if (!partyData.name.trim()) {
            toast.error("Party name is required");
            return;
        }
        try {
            const dto: CreatePartyDTO = {
                name: partyData.name.trim(),
                alias: partyCreationType === "ship_to" ? partyData.alias || undefined : undefined,
                email: partyData.email || undefined,
                address: partyData.address || undefined,
                gstNo: partyData.gstNo || undefined,
                pan: partyData.pan || undefined,
                msme: partyData.msme || undefined,
                type: partyCreationType,
                contact_person: partyData.contact_person || undefined,
                mobile_number: partyData.mobile_number || undefined,
            };
            const created = await createPartyMutation.mutateAsync(dto);
            // Select the just-created (or de-duplicated) party so the user does
            // not add the same seller again from the picker.
            if (created?.id != null) {
                const createdId = String(created.id);
                if (partyCreationType === "seller") {
                    setAutoSelectSellerId(createdId);
                    form.setValue("sellerId", createdId);
                    form.setValue("sellerName", formatVendorName(created.name || partyData.name));
                } else {
                    form.setValue("partyId", createdId);
                }
            }
            toast.success(`Party "${partyData.name}" has been added successfully.`);
            setIsAddPartyOpen(false);
            setIsShipToPartyOpen(false);
        } catch (error: any) {
            toast.error(error?.message || "Failed to add party. Please try again.");
        }
    };

    const handleSubmit = async (values: PurchaseOrderFormValues) => {
        try {
            const updateData = mapFormToUpdateDTO(values);
            await updatePOMutation.mutateAsync({ id: purchaseOrderId, data: updateData });
            toast.success(`PO #${poData?.poNumber} has been updated successfully.`);
            navigate(paths.operations.projectDashboard(projectId));
        } catch (error: any) {
            console.error("[PO Edit] Failed to update PO:", error);
            toast.error(error?.message || "Failed to update purchase order. Please try again.");
        }
    };

    if (isPOLoading) {
        return (
            <div className="container mx-auto py-6 max-w-6xl">
                <FormSkeleton />
            </div>
        );
    }

    if (isPOError || !poData) {
        return <NotFound message={poError?.message || "The purchase order you're looking for doesn't exist or has been removed."} onBack={() => navigate(-1)} />;
    }

    if (poData.poApproved === true) {
        return (
            <Card>
                <CardHeader>
                    <div className="flex items-center justify-between">
                        <div>
                            <CardTitle>Edit Purchase Order</CardTitle>
                            <CardDescription className="mt-2">
                                <Badge variant="outline">{poData.poNumber || "N/A"}</Badge>
                            </CardDescription>
                        </div>
                        <CardAction>
                            <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
                                <ArrowLeft className="h-4 w-4 mr-1" /> Go Back
                            </Button>
                        </CardAction>
                    </div>
                </CardHeader>
                <CardContent>
                    <Alert variant="default" className="border-yellow-400 bg-yellow-50 dark:bg-yellow-950/20">
                        <AlertCircle className="h-5 w-5 text-yellow-600" />
                        <AlertTitle>Approved Purchase Order</AlertTitle>
                        <AlertDescription>This PO has been approved and cannot be edited. If changes are needed, please coordinate with the Accounts team.</AlertDescription>
                    </Alert>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>Edit Purchase Order</CardTitle>
                        <CardDescription className="mt-2">
                            <div className="flex items-center gap-3">
                                <Badge variant="outline">{poData?.poNumber || "N/A"}</Badge>
                                <Badge variant="secondary">
                                    Created At {new Date(poData?.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                                </Badge>
                            </div>
                        </CardDescription>
                    </div>
                    <CardAction>
                        <Button variant="outline" size="sm" type="button" onClick={() => navigate(-1)} className="flex items-center space-x-2">
                            <ArrowLeft className="h-4 w-4" />
                            <span>Go Back</span>
                        </Button>
                    </CardAction>
                </div>
            </CardHeader>
            <CardContent className="space-y-8">
                {poData.poApproved === false && (
                    <Alert variant="default" className="border-blue-400 bg-blue-50 dark:bg-blue-950/20">
                        <Info className="h-5 w-5 text-blue-600" />
                        <AlertTitle>Re-approval Required</AlertTitle>
                        <AlertDescription>This PO was rejected by Accounts. After saving your changes, it will be sent for re-approval.</AlertDescription>
                    </Alert>
                )}
                <Form {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit)}>
                        {/* ── PO Details ── */}
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-start">
                            <div className="space-y-2">
                                <Label className="flex items-center gap-2">
                                    <Hash className="h-3.5 w-3.5 text-muted-foreground" />
                                    PO Number
                                </Label>
                                <Input value={poData?.poNumber || "N/A"} disabled className="bg-muted font-mono" />
                            </div>
                            <div className="space-y-2">
                                <Label className="flex items-center gap-2">
                                    <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                                    Project Name
                                </Label>
                                <Input value={poData?.projectName || ""} disabled className="bg-muted" />
                            </div>
                            <SelectField
                                control={form.control}
                                name="category"
                                label={
                                    <>
                                        <FileText className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                        Category <span className="text-destructive">*</span>
                                    </>
                                }
                                options={[
                                    { id: "Supply", name: "Supply" },
                                    { id: "Service", name: "Service" },
                                    { id: "Freight", name: "Freight" },
                                    { id: "Admin/Misc.", name: "Admin/Misc." },
                                    { id: "Buyback/Sale", name: "Buyback/Sale" },
                                    { id: "GEM Charges", name: "GEM Charges" },
                                ]}
                                placeholder="Select category..."
                            />
                            <FieldWrapper
                                control={form.control}
                                name="poDate"
                                label={
                                    <>
                                        <Calendar className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                        PO Date <span className="text-destructive">*</span>
                                    </>
                                }
                            >
                                {field => <DateInput value={field.value} onChange={field.onChange} />}
                            </FieldWrapper>
                        </div>

                        {poData?.poType === "pi" && poData?.piAttachments && (
                            <div className="mt-4 rounded-lg border p-3 space-y-1">
                                <p className="text-sm font-medium">Invoice Copy</p>
                                {(() => {
                                    const attachments = typeof poData.piAttachments === "string" ? JSON.parse(poData.piAttachments) : poData.piAttachments;
                                    return Array.isArray(attachments) && attachments.length > 0 ? (
                                        <ul className="space-y-1">
                                            {attachments.map((path: string, i: number) => (
                                                <li key={i} className="text-sm text-muted-foreground flex items-center gap-2">
                                                    <FileText className="h-4 w-4" />
                                                    {path.split("/").pop()}
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="text-sm text-muted-foreground">No invoice copy uploaded</p>
                                    );
                                })()}
                            </div>
                        )}

                        <div className="flex flex-col md:flex-row gap-6 mt-6">
                            {/* ── Seller Information ── */}
                            <div className="border rounded-lg border-primary border-dashed p-2 my-3 w-full md:w-1/2">
                                <div className="flex items-center justify-between mb-4">
                                    <h3 className="text-lg font-semibold flex items-center gap-2">
                                        <Building2 className="h-5 w-5" />
                                        Seller Information
                                    </h3>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        type="button"
                                        onClick={() => {
                                            setPartyCreationType("seller");
                                            setIsAddPartyOpen(true);
                                        }}
                                    >
                                        <UserPlus className="mr-2 h-4 w-4" />
                                        Add New Seller
                                    </Button>
                                </div>
                                <PartyFormDialog
                                    title="Add New Seller"
                                    description="Add a new party to use as a seller."
                                    showAlias={false}
                                    variant="seller"
                                    open={isAddPartyOpen}
                                    onOpenChange={open => {
                                        setIsAddPartyOpen(open);
                                        if (open) setPartyCreationType("seller");
                                    }}
                                    onSubmit={handleAddNewParty}
                                    isLoading={createPartyMutation.isPending}
                                />
                                <div className="space-y-4">
                                    <AsyncSelectField
                                        control={form.control}
                                        name="sellerId"
                                        label="Select Existing Seller"
                                        options={sellerOptions}
                                        placeholder="Choose a seller..."
                                        onSearch={onSellerSearch}
                                        isLoading={isSellerLoading}
                                    />
                                    {selectedSellerId && selectedSellerId !== "" && (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                                            <FieldWrapper
                                                control={form.control}
                                                name="sellerName"
                                                label={
                                                    <>
                                                        Seller Name <span className="text-destructive">*</span>
                                                    </>
                                                }
                                            >
                                                {field => (
                                                    <Input
                                                        {...field}
                                                        placeholder="Enter seller name"
                                                        onBlur={() => {
                                                            field.onChange(formatVendorName(field.value));
                                                            field.onBlur();
                                                        }}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="sellerAddress"
                                                label={
                                                    <>
                                                        <MapPin className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                        Seller Address
                                                    </>
                                                }
                                            >
                                                {field => <Textarea {...field} placeholder="Enter complete address" rows={2} />}
                                            </FieldWrapper>
                                            <SelectField
                                                control={form.control}
                                                name="sellerGstId"
                                                label="GST Registration"
                                                options={sellerGstOptions}
                                                placeholder={
                                                    isSellerGstsLoading
                                                        ? "Loading GSTs..."
                                                        : sellerGsts.length === 0
                                                          ? "No GSTs saved for this vendor"
                                                          : "Select a GST..."
                                                }
                                                disabled={sellerGsts.length === 0}
                                                valueType="string"
                                            />
                                            <FieldWrapper control={form.control} name="sellerGstNo" label="GST Number">
                                                {field => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. 27ABCDE1234F1Z5"
                                                        className="font-mono"
                                                        maxLength={15}
                                                        onChange={e => field.onChange(e.target.value.toUpperCase())}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="sellerPanNo" label="PAN Number">
                                                {field => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. ABCDE1234F"
                                                        className="font-mono"
                                                        maxLength={10}
                                                        onChange={e => field.onChange(e.target.value.toUpperCase())}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="sellerMsmeNo" label="MSME Number">
                                                {field => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. UDYAM-XX-00-0000000"
                                                        className="font-mono"
                                                        onChange={e => field.onChange(e.target.value.toUpperCase())}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="sellerEmail"
                                                label={
                                                    <>
                                                        <Mail className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                        Seller Email
                                                    </>
                                                }
                                            >
                                                {field => <Input {...field} type="email" placeholder="seller@example.com" />}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="sellerCinNo"
                                                label={
                                                    <>
                                                        <Building2 className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                        Seller CIN Number
                                                    </>
                                                }
                                            >
                                                {field => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. U74999KA2020PTC123456"
                                                        className="font-mono"
                                                        onChange={e => field.onChange(e.target.value.toUpperCase())}
                                                    />
                                                )}
                                            </FieldWrapper>
                                        </div>
                                    )}
                                </div>
                            </div>
                            {/* ── Ship To Details ── */}
                            <div className="border rounded-lg border-sidebar-primary-foreground border-dashed p-2 my-3 w-full md:w-1/2">
                                <div className="flex items-center justify-between mb-4">
                                    <h3 className="text-lg font-semibold flex items-center gap-2">
                                        <MapPin className="h-5 w-5" />
                                        Ship To Details
                                    </h3>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        type="button"
                                        onClick={() => {
                                            setPartyCreationType("ship_to");
                                            setIsShipToPartyOpen(true);
                                        }}
                                    >
                                        <UserPlus className="mr-2 h-4 w-4" />
                                        Add New Ship To
                                    </Button>
                                </div>
                                <PartyFormDialog
                                    title="Add New Ship To"
                                    description="Add a new party to use as a shipping destination."
                                    showAlias
                                    open={isShipToPartyOpen}
                                    onOpenChange={open => {
                                        setIsShipToPartyOpen(open);
                                        if (open) setPartyCreationType("ship_to");
                                    }}
                                    onSubmit={handleAddNewParty}
                                    isLoading={createPartyMutation.isPending}
                                />
                                <p className="text-sm text-muted-foreground mb-4">Delivery destination information</p>
                                <AsyncSelectField
                                    control={form.control}
                                    name="partyId"
                                    label="Select Destination"
                                    options={partyOptions}
                                    placeholder="Choose shipping destination..."
                                    onSearch={onShipToSearch}
                                    isLoading={isShipToLoading}
                                />
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <FieldWrapper
                                        control={form.control}
                                        name="shipToName"
                                        label={
                                            <>
                                                Ship To Name <span className="text-destructive">*</span>
                                            </>
                                        }
                                    >
                                        {field => <Input {...field} placeholder="Enter recipient name" />}
                                    </FieldWrapper>
                                    <FieldWrapper
                                        control={form.control}
                                        name="shippingAddress"
                                        label={
                                            <>
                                                <MapPin className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                Shipping Address <span className="text-destructive">*</span>
                                            </>
                                        }
                                    >
                                        {field => <Textarea {...field} placeholder="Enter complete shipping address" rows={3} />}
                                    </FieldWrapper>
                                    <FieldWrapper control={form.control} name="shipToGst" label="GST Number">
                                        {field => (
                                            <Input
                                                {...field}
                                                placeholder="e.g. 27ABCDE1234F1Z5"
                                                className="font-mono"
                                                maxLength={15}
                                                onChange={e => field.onChange(e.target.value.toUpperCase())}
                                            />
                                        )}
                                    </FieldWrapper>
                                    <FieldWrapper control={form.control} name="shipToPan" label="PAN Number">
                                        {field => (
                                            <Input
                                                {...field}
                                                placeholder="e.g. ABCDE1234F"
                                                className="font-mono"
                                                maxLength={10}
                                                onChange={e => field.onChange(e.target.value.toUpperCase())}
                                            />
                                        )}
                                    </FieldWrapper>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-6 my-6">
                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-3">Vendor Contact Person</p>
                                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                                    <SelectField
                                        control={form.control}
                                        name="vendorPersonId"
                                        label={
                                            <>
                                                <Building2 className="h-3.5 w-3.5 inline mr-1" />
                                                Vendor Contact Person
                                            </>
                                        }
                                        options={sellerPersonOptions}
                                        placeholder={sellerPersons.length ? "Select vendor contact person..." : "No persons saved for this vendor"}
                                        disabled={!selectedSellerGstId && sellerGsts.length > 0}
                                    />
                                    <FieldWrapper control={form.control} name="vendorContactPersonName" label="Vendor Contact Name">
                                        {field => <Input {...field} placeholder="Enter vendor contact name" />}
                                    </FieldWrapper>
                                    <FieldWrapper
                                        control={form.control}
                                        name="vendorContactPersonPhone"
                                        label={
                                            <>
                                                <Phone className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                Vendor Contact Phone
                                            </>
                                        }
                                    >
                                        {field => <Input {...field} placeholder="e.g. +91-9876543210" />}
                                    </FieldWrapper>
                                    <FieldWrapper
                                        control={form.control}
                                        name="vendorContactPersonEmail"
                                        label={
                                            <>
                                                <Mail className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                Vendor Contact Email
                                            </>
                                        }
                                    >
                                        {field => <Input {...field} type="email" placeholder="contact@example.com" />}
                                    </FieldWrapper>
                                </div>
                            </div>

                            <div>
                                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-3">Our Contact Person (printed on the PO)</p>
                                <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                                    <SelectField
                                        control={form.control}
                                        name="selectedUserId"
                                        label={
                                            <>
                                                <UserCheck className="h-3.5 w-3.5 inline mr-1" />
                                                Quick Fill from Team Member
                                            </>
                                        }
                                        options={activeTeamMembers.map((u: any) => ({ id: String(u.id), name: u.name }))}
                                        placeholder="Select a user to auto-fill contact details..."
                                    />
                                    <FieldWrapper control={form.control} name="contactPersonName" label="Our Contact Name">
                                        {field => <Input {...field} placeholder="Enter contact person name" />}
                                    </FieldWrapper>
                                    <FieldWrapper
                                        control={form.control}
                                        name="contactPersonPhone"
                                        label={
                                            <>
                                                <Phone className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                Our Contact Phone
                                            </>
                                        }
                                    >
                                        {field => <Input {...field} placeholder="e.g. +91-9876543210" />}
                                    </FieldWrapper>
                                    <FieldWrapper
                                        control={form.control}
                                        name="contactPersonEmail"
                                        label={
                                            <>
                                                <Mail className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                Our Contact Email
                                            </>
                                        }
                                    >
                                        {field => <Input {...field} type="email" placeholder="contact@example.com" />}
                                    </FieldWrapper>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 my-6">
                            <div className="space-y-1">
                                <MultiSelectField
                                    control={form.control}
                                    name="selectedCertRecipients"
                                    label="Test Certificate Recipients"
                                    options={activeTeamMembers.map((u: any) => ({ value: String(u.id), label: `${u.name} (${u.email})` }))}
                                    placeholder="Select recipients for test certificate..."
                                />
                                <p className="text-xs text-muted-foreground">Select the team members who should receive the test certificate and invoice via email</p>
                            </div>
                        </div>

                        {/* ── Products ── */}
                        <ProductsField control={form.control} />

                        {/* ── Additional Details ── */}
                        <div className="border rounded-lg border-secondary border-dashed p-4 space-y-6 mt-6">
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-6 items-start">
                                <FieldWrapper control={form.control} name="quotationNo" label="Quotation Number">
                                    {field => <Input {...field} placeholder="e.g. QTN-2024-001" />}
                                </FieldWrapper>
                                <FieldWrapper control={form.control} name="quotationDate" label="Quotation Date">
                                    {field => <DateInput value={field.value} onChange={field.onChange} />}
                                </FieldWrapper>
                            </div>

                            <TermsField control={form.control} />

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
                                <FileUploader
                                    label="Technical Specifications Attachments"
                                    context="tender-documents"
                                    value={form.watch("technicalSpecsAttachments")}
                                    onChange={paths => form.setValue("technicalSpecsAttachments", paths)}
                                />
                                <FileUploader
                                    label="Accessories / Packaging List Attachments"
                                    context="tender-documents"
                                    value={form.watch("accessoriesPackagingListAttachments")}
                                    onChange={paths => form.setValue("accessoriesPackagingListAttachments", paths)}
                                />
                                <FieldWrapper control={form.control} name="remarks" label="Remarks">
                                    {field => <Textarea {...field} placeholder="Any additional notes or remarks..." rows={3} />}
                                </FieldWrapper>
                            </div>
                        </div>

                        {/* ── Footer ── */}
                        <div className="flex items-center justify-end gap-4 mt-3">
                            <div className="flex items-center gap-4">
                                <Button type="button" variant="outline" onClick={() => navigate(-1)}>
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={updatePOMutation.isPending} className="min-w-[160px]">
                                    {updatePOMutation.isPending ? (
                                        <>
                                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                            Saving...
                                        </>
                                    ) : (
                                        <>
                                            <Save className="mr-2 h-4 w-4" />
                                            Save Changes
                                        </>
                                    )}
                                </Button>
                            </div>
                        </div>
                    </form>
                </Form>
            </CardContent>
        </Card>
    );
}