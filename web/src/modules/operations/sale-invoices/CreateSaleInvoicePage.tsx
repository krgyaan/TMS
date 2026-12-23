import { paths } from "@/app/routes/paths";
import { AsyncSelectField } from "@/components/form/AsyncSelectField";
import { DateInput } from "@/components/form/DateInput";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { NumberInput } from "@/components/form/NumberInput";
import { SelectField } from "@/components/form/SelectField";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { useProjectInventory } from "@/hooks/api/useInventory";
import { useAddWoAddress, useCreateSaleInvoice, useItemCodeReadiness, useWoBillingData } from "@/hooks/api/useSaleInvoices";
import { useGetTeamMembers } from "@/hooks/api/useUsers";
import { useCreateTransporter, useTransporterOptions } from "@/hooks/api/useTransporters";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { cn } from "@/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowLeft, ArrowRight, Building2, CheckCircle2, ClipboardCheck, FileText, ListChecks, Loader2, Mail, MapPin, Plus, UserCheck, Truck, Trash2 } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import type { User } from "@/types/api.types";
import { InventoryItemCombobox } from "./components/InventoryItemCombobox";
import { TransporterDialog, type TransporterPayload } from "./components/TransporterDialog";
import { WoAddressDialog, type WoAddressPayload } from "./components/WoAddressDialog";
import { useWoContactsByBasicDetail, useCreateWoContact } from "@/hooks/api/useWoContacts";
import { formatCurrency, formatDateForInput, getGstStateName, getPanFromGstin, mapSaleInvoiceFormToCreateDTO } from "./helpers/saleInvoice.mapper";
import { calculateSaleInvoice } from "./helpers/saleInvoice.calculations";
import { saleInvoiceFormSchema, stepOneFields, stepTwoFields, type SaleInvoiceFormValues } from "./helpers/saleInvoice.schema";
import type { ProjectInventoryItem } from "./helpers/saleInvoice.types";
import { WoContactDialog, type WoContactFormPayload } from "./components/WoContactDialog";

const STEPS = [
    { id: 1, title: "Map Items", icon: ListChecks },
    { id: 2, title: "Addresses", icon: Truck },
    { id: 3, title: "Review", icon: ClipboardCheck },
] as const;

const defaultFormValues: SaleInvoiceFormValues = {
    invoiceDate: formatDateForInput(new Date()),
    selectedProjectManagerId: "",
    projectManagerName: "",
    projectManagerPhone: "",
    projectManagerEmail: "",
    selectedLineSrNos: [],
    billingCustomerName: "",
    billingAddress: "",
    billingGst: "",
    billingPin: "",
    billingStateName: "",
    billingPlaceOfSupply: "",
    billingContactPerson: "",
    billingPhone: "",
    billingEmail: "",
    billingPanNo: "",
    shippingCustomerName: "",
    shippingAddress: "",
    shippingGst: "",
    shippingPin: "",
    shippingStateName: "",
    shippingPlaceOfSupply: "",
    shippingContactPerson: "",
    shippingPhone: "",
    shippingPanNo: "",
    selectedBillingAddressId: "",
    selectedShippingAddressId: "",
    transporterId: "",
    transportVia: "",
    dispatchFromName: "",
    dispatchFromAddress: "",
    dispatchFromGst: "",
    dispatchVehicleNo: "",
    dispatchLrNo: "",
    freight: 0,
    otherCharges: 0,
    roundOff: 0,
    items: [],
    remarks: "",
};

const GST_OPTIONS = [
    { value: "0", label: "0%" },
    { value: "5", label: "5%" },
    { value: "12", label: "12%" },
    { value: "18", label: "18%" },
    { value: "28", label: "28%" },
];

const STEP_TWO_ERROR_KEYS = new Set([
    "invoiceDate",
    "billingCustomerName",
    "billingAddress",
    "billingGst",
    "billingPin",
    "billingStateName",
    "billingPlaceOfSupply",
    "billingContactPerson",
    "billingPhone",
    "billingEmail",
    "billingPanNo",
    "shippingCustomerName",
    "shippingAddress",
    "shippingGst",
    "shippingPin",
    "shippingStateName",
    "shippingPlaceOfSupply",
    "shippingContactPerson",
    "shippingPhone",
    "shippingPanNo",
    "selectedBillingAddressId",
    "selectedShippingAddressId",
    "transporterId",
    "transportVia",
    "dispatchFromName",
    "dispatchFromAddress",
    "dispatchFromGst",
    "dispatchVehicleNo",
    "dispatchLrNo",
]);

const extractPin = (address?: string | null): string => /\b([1-9][0-9]{5})\b/.exec(address || "")?.[1] ?? "";

const STEP_THREE_ERROR_KEYS = new Set(["freight", "otherCharges", "roundOff", "remarks"]);

interface StepIndicatorProps {
    current: number;
    completed: number[];
    onSelect: (step: number) => void;
}

function StepIndicator({ current, completed, onSelect }: StepIndicatorProps) {
    return (
        <div className="flex items-center justify-center gap-0">
            {STEPS.map((step, i) => {
                const isDone = completed.includes(step.id) && step.id !== current;
                const isActive = step.id === current;
                const Icon = step.icon;
                const canSelect = step.id === current || step.id < current || completed.includes(step.id - 1);

                return (
                    <Fragment key={step.id}>
                        <button
                            type="button"
                            onClick={() => onSelect(step.id)}
                            disabled={!canSelect}
                            className={cn("flex flex-col items-center gap-1", canSelect ? "cursor-pointer" : "cursor-default")}
                            aria-current={isActive ? "step" : undefined}
                        >
                            <div
                                className={cn(
                                    "flex items-center justify-center w-9 h-9 rounded-full border-2 transition-colors duration-300",
                                    isDone
                                        ? "bg-primary border-primary text-primary-foreground"
                                        : isActive
                                          ? "border-primary text-primary bg-primary/10"
                                          : "border-border text-muted-foreground bg-background",
                                )}
                            >
                                {isDone ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                            </div>
                            <span
                                className={cn(
                                    "text-[10px] font-medium hidden sm:block transition-colors",
                                    isActive ? "text-primary" : isDone ? "text-muted-foreground" : "text-muted-foreground/60",
                                )}
                            >
                                {step.title}
                            </span>
                        </button>
                        {i < STEPS.length - 1 && (
                            <div
                                className={cn(
                                    "h-0.5 w-12 sm:w-20 mb-4 mx-1 transition-colors duration-500",
                                    completed.includes(step.id) ? "bg-primary" : "bg-border",
                                )}
                            />
                        )}
                    </Fragment>
                );
            })}
        </div>
    );
}

const FormSkeleton = () => (
    <div className="space-y-6">
        <div className="flex items-center gap-4">
            <Skeleton className="h-10 w-10 rounded" />
            <div className="space-y-2">
                <Skeleton className="h-6 w-64" />
                <Skeleton className="h-4 w-48" />
            </div>
        </div>
        {[1, 2, 3].map((i) => (
            <div key={i} className="rounded-lg border p-6 space-y-4">
                <Skeleton className="h-6 w-40" />
                <div className="grid grid-cols-3 gap-4">
                    {[1, 2, 3].map((j) => (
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

export default function CreateSaleInvoicePage() {
    const navigate = useNavigate();
    const { projectId: projectIdParam } = useParams<{ projectId: string }>();
    const projectId = Number(projectIdParam);

    const { data: overview, isLoading: isProjectLoading } = useProjectOverview(projectId);
    const { data: woBillingData, isLoading: isWoDataLoading } = useWoBillingData(projectId);
    const { data: itemCodeReadiness, isLoading: isItemCodeReadinessLoading } = useItemCodeReadiness(projectId);
    const woBasicDetailId = woBillingData?.woBasicDetailId ?? 0;
    const { data: woContacts = [] } = useWoContactsByBasicDetail(woBasicDetailId);
    const createWoContactMutation = useCreateWoContact();
    const { data: inventoryData } = useProjectInventory(projectId);
    const { data: teamMembers = [] } = useGetTeamMembers(0);
    const createSIMutation = useCreateSaleInvoice();
    const addWoAddressMutation = useAddWoAddress();
    const createTransporterMutation = useCreateTransporter();

    const [step, setStep] = useState(1);
    const [completed, setCompleted] = useState<number[]>([]);
    const [woAddrDialog, setWoAddrDialog] = useState<"billing" | "shipping" | null>(null);
    const [isTransporterDialogOpen, setIsTransporterDialogOpen] = useState(false);
    const [contactDialogSide, setContactDialogSide] = useState<"billing" | "shipping" | null>(null);
    const [billingContactId, setBillingContactId] = useState("");
    const [shippingContactId, setShippingContactId] = useState("");
    const [transporterQuery, setTransporterQuery] = useState("");

    const form = useForm<SaleInvoiceFormValues>({
        resolver: zodResolver(saleInvoiceFormSchema) as any,
        defaultValues: defaultFormValues,
        mode: "onChange",
    });

    const { fields, append, remove } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const fv = form.watch();
    const items = fv.items ?? [];
    const selectedLineSrNos = fv.selectedLineSrNos ?? [];
    const selectedBillingAddressId = fv.selectedBillingAddressId ?? "";
    const selectedShippingAddressId = fv.selectedShippingAddressId ?? "";
    const transporterId = fv.transporterId ?? "";
    const selectedProjectManagerId = fv.selectedProjectManagerId ?? "";
    const activeTeamMembers = useMemo(() => teamMembers.filter((user: User) => user.isActive), [teamMembers]);

    const hasBoq = (woBillingData?.billingBoq?.length ?? 0) > 0;
    const boqRows = woBillingData?.billingBoq ?? [];

    const inventoryItems = useMemo<ProjectInventoryItem[]>(
        () =>
            (inventoryData?.items ?? [])
                .map((stock) => ({
                    id: stock.id,
                    inventoryId: stock.id,
                    purchaseOrderProductId: stock.sourcePoProductId ?? null,
                    poId: stock.sourcePoId ?? 0,
                    poNumber: stock.sourcePoNumber ?? "—",
                    warehouseName: stock.warehouseName,
                    warehouseType: stock.warehouseType,
                    description: stock.itemName,
                    itemCode: stock.itemCode ?? null,
                    hsnSac: stock.hsn,
                    unit: stock.unit || "NOS",
                    qty: stock.qty,
                    rate: stock.price,
                    gstRate: Number(stock.gstRate ?? 0),
                    remainingQty: stock.availableQty ?? Math.max(0, stock.remainingQty - Number(stock.reservedQty ?? 0)),
                }))
                .filter((stock) => stock.remainingQty > 0 && Boolean(stock.itemCode?.trim())),
        [inventoryData],
    );

    const usedProductIds = useMemo(() => {
        const set = new Set<number>();
        items.forEach((it) => {
            if (it?.inventoryId) set.add(Number(it.inventoryId));
            else if (it?.purchaseOrderProductId) set.add(Number(it.purchaseOrderProductId));
        });
        return set;
    }, [items]);

    const availableInventory = useMemo(
        () => inventoryItems.filter((i) => !usedProductIds.has(i.id)),
        [inventoryItems, usedProductIds],
    );

    const calculations = useMemo(() => calculateSaleInvoice(items, boqRows), [items, boqRows]);
    const totals = calculations.totals;

    const grandTotal =
        totals.subtotal +
        totals.totalGst +
        Number(fv.freight || 0) +
        Number(fv.otherCharges || 0) +
        Number(fv.roundOff || 0);

    const groups = useMemo(() => {
        const srNos = hasBoq ? boqRows.filter((b) => selectedLineSrNos.includes(b.srNo)).map((b) => b.srNo) : [0];
        return srNos.map((srNo) => {
            const boq = hasBoq ? (boqRows.find((b) => b.srNo === srNo) ?? null) : null;
            const indexes: number[] = [];
            items.forEach((it, i) => {
                if (Number(it?.lineItemSrNo) === srNo) indexes.push(i);
            });
            return { srNo, boq, indexes };
        });
    }, [hasBoq, boqRows, selectedLineSrNos, items]);

    const billingAddressOptions = useMemo(
        () =>
            (woBillingData?.billingAddresses ?? []).map((a) => ({
                id: String(a.id),
                name: a.customerName,
                description: a.address,
            })),
        [woBillingData],
    );

    const shippingAddressOptions = useMemo(
        () =>
            (woBillingData?.shippingAddresses ?? []).map((a) => ({
                id: String(a.id),
                name: a.customerName,
                description: a.address,
            })),
        [woBillingData],
    );

    const debouncedTransporterQuery = useDebouncedSearch(transporterQuery);
    const transporterIdList = transporterId ? [Number(transporterId)] : [];
    const { data: transporterRows, isLoading: isTransporterLoading } = useTransporterOptions(
        debouncedTransporterQuery,
        transporterIdList,
    );
    const transporterOptions = useMemo(
        () =>
            (transporterRows ?? []).map((t) => ({
                id: String(t.id),
                name: t.name,
                description: [t.gstNo, t.phone].filter(Boolean).join(" · ") || undefined,
            })),
        [transporterRows],
    );
    const selectedTransporter = transporterRows?.find((t) => String(t.id) === transporterId);

    const prefillGstState = useCallback((side: "billing" | "shipping", gstin: string, force = false) => {
        const stateName = getGstStateName(gstin);
        if (!stateName) return;
        const stateField = side === "billing" ? "billingStateName" : "shippingStateName";
        const placeField = side === "billing" ? "billingPlaceOfSupply" : "shippingPlaceOfSupply";
        if (force || !form.getFieldState(stateField).isDirty) form.setValue(stateField, stateName);
        if (force || !form.getFieldState(placeField).isDirty) form.setValue(placeField, stateName);
    }, [form]);

    useEffect(() => {
        const user = activeTeamMembers.find((member) => String(member.id) === selectedProjectManagerId);
        if (!user) return;
        form.setValue("projectManagerName", user.name || "");
        form.setValue("projectManagerPhone", user.mobile || "");
        form.setValue("projectManagerEmail", user.email || "");
    }, [activeTeamMembers, selectedProjectManagerId, form]);

    const lastAppliedBillingRef = useRef("");
    useEffect(() => {
        if (!selectedBillingAddressId) {
            lastAppliedBillingRef.current = "";
            return;
        }
        if (!woBillingData) return;
        const addr = woBillingData.billingAddresses?.find((a) => String(a.id) === selectedBillingAddressId);
        if (!addr) return;
        const key = `billing:${selectedBillingAddressId}`;
        if (lastAppliedBillingRef.current === key) return;
        lastAppliedBillingRef.current = key;
        form.setValue("billingCustomerName", addr.customerName || "");
        form.setValue("billingAddress", addr.address || "");
        form.setValue("billingPin", extractPin(addr.address));
        form.setValue("billingGst", addr.gst || "");
        form.setValue("billingPanNo", getPanFromGstin(addr.gst || ""));
        prefillGstState("billing", addr.gst || "", true);
    }, [selectedBillingAddressId, woBillingData, form, prefillGstState]);

    const lastAppliedShippingRef = useRef("");
    useEffect(() => {
        if (!selectedShippingAddressId) {
            lastAppliedShippingRef.current = "";
            return;
        }
        if (!woBillingData) return;
        const addr = woBillingData.shippingAddresses?.find((a) => String(a.id) === selectedShippingAddressId);
        if (!addr) return;
        const key = `shipping:${selectedShippingAddressId}`;
        if (lastAppliedShippingRef.current === key) return;
        lastAppliedShippingRef.current = key;
        form.setValue("shippingCustomerName", addr.customerName || "");
        form.setValue("shippingAddress", addr.address || "");
        form.setValue("shippingPin", extractPin(addr.address));
        form.setValue("shippingGst", addr.gst || "");
        form.setValue("shippingPanNo", getPanFromGstin(addr.gst || ""));
        prefillGstState("shipping", addr.gst || "", true);
    }, [selectedShippingAddressId, woBillingData, form, prefillGstState]);

    useEffect(() => {
        if (isWoDataLoading || hasBoq) return;
        if (selectedLineSrNos.length > 0) return;
        form.setValue("selectedLineSrNos", [0]);
    }, [isWoDataLoading, hasBoq, selectedLineSrNos, form]);

    useEffect(() => {
        window.scrollTo({ top: 0 });
    }, [step]);

    useEffect(() => {
        if (isItemCodeReadinessLoading || !itemCodeReadiness) return;
        if (!itemCodeReadiness.ready) {
            navigate(`/operations/project-dashboard/${projectId}/sale-invoice/item-codes`, { replace: true });
        }
    }, [isItemCodeReadinessLoading, itemCodeReadiness, navigate, projectId]);

    const formErrors = form.formState.errors as any;
    const selectedLinesError = formErrors?.selectedLineSrNos?.message as string | undefined;
    const itemsRootError = formErrors?.items?.message as string | undefined;

    const rowErrorMessages = (index: number): string[] => {
        const row = formErrors?.items?.[index];
        if (!row) return [];
        return [row.lineItemSrNo?.message, row.purchaseOrderProductId?.message, row.itemCode?.message].filter(Boolean) as string[];
    };

    const toggleLine = (srNo: number, checked: boolean) => {
        const current = (form.getValues("selectedLineSrNos") || []) as number[];
        if (checked) {
            if (!current.includes(srNo)) form.setValue("selectedLineSrNos", [...current, srNo]);
        } else {
            form.setValue("selectedLineSrNos", current.filter((s) => s !== srNo));
            const rows = (form.getValues("items") as any[]) || [];
            const toRemove = rows
                .map((it, i) => ({ sr: Number(it?.lineItemSrNo), i }))
                .filter((x) => x.sr === srNo)
                .map((x) => x.i)
                .sort((a, b) => b - a);
            toRemove.forEach((i) => remove(i));
        }
        void form.trigger([...stepOneFields]);
    };

    const appendToLine = (srNo: number, item: ProjectInventoryItem) => {
        if (usedProductIds.has(item.id)) return;
        const boq = hasBoq ? boqRows.find((b) => b.srNo === srNo) : undefined;
        const itemCode = (boq?.itemCode || item.itemCode || "").trim();
        if (!itemCode) {
            toast.error("Select a PO item with an item code before adding it to the invoice.");
            return;
        }
        const hsnSac = (item.hsnSac || boq?.hsnSac || "").trim();
        const existingDiscount = (form.getValues("items") as any[]).find(
            (it) => Number(it?.lineItemSrNo) === srNo,
        )?.discountPercent;
        append({
            lineItemSrNo: srNo,
            itemDescription: boq?.itemDescription ?? item.description,
            itemCode,
            qty: item.remainingQty,
            inventoryQuantity: item.remainingQty,
            conversionFactor: 1,
            inventoryUnit: item.unit || "NOS",
            rate: boq ? Number(boq.rate || 0) : item.rate,
            gstRate: boq ? Number(boq.gstRate || 0) : item.gstRate,
            discountPercent: Number(existingDiscount) || 0,
            purchaseOrderProductId: item.purchaseOrderProductId ?? item.id,
            inventoryId: item.id,
            unit: item.unit || "NOS",
            hsnSac: hsnSac || undefined,
        } as any);
        void form.trigger([...stepOneFields]);
    };

    const setGroupDiscount = (srNo: number, value: number) => {
        const clamped = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
        (form.getValues("items") as any[]).forEach((item, index) => {
            if (Number(item?.lineItemSrNo) === srNo) {
                form.setValue(`items.${index}.discountPercent` as any, clamped, {
                    shouldDirty: true,
                    shouldValidate: true,
                });
            }
        });
    };

    const goNext = async () => {
        if (step === 1) {
            const ok = await form.trigger([...stepOneFields]);
            if (!ok) {
                toast.error("Please fix the highlighted fields before continuing.");
                return;
            }
            setCompleted((c) => (c.includes(1) ? c : [...c, 1]));
            setStep(2);
        } else if (step === 2) {
            const ok = await form.trigger([...stepTwoFields]);
            if (!ok) {
                toast.error("Please fill in all required address details.");
                return;
            }
            setCompleted((c) => (c.includes(2) ? c : [...c, 2]));
            setStep(3);
        }
    };

    const goBack = () => setStep((s) => Math.max(1, s - 1));

    const goToStep = (target: number) => {
        if (target === step) return;
        if (target < step || completed.includes(target - 1)) setStep(target);
    };

    const contactOptions = useMemo(
        () =>
            (woContacts ?? []).map((contact) => ({
                id: String(contact.id),
                name: contact.name || contact.email || `Contact ${contact.id}`,
                description:
                    [contact.designation, contact.organization, contact.phone || contact.phones?.[0]].filter(Boolean).join(" · ") ||
                    undefined,
            })),
        [woContacts],
    );

    const applyContact = (side: "billing" | "shipping", contact: (typeof woContacts)[number]) => {
        const phone = contact.phone || contact.phones?.[0] || "";

        if (side === "billing") {
            setBillingContactId(String(contact.id));
            form.setValue("billingContactPerson", contact.name || "");
            form.setValue("billingPhone", phone);
            form.setValue("billingEmail", contact.email || "");
        } else {
            setShippingContactId(String(contact.id));
            form.setValue("shippingContactPerson", contact.name || "");
            form.setValue("shippingPhone", phone);
        }
    };

    const handleContactSelect = (side: "billing" | "shipping", contactId: string) => {
        if (side === "billing") setBillingContactId(contactId);
        else setShippingContactId(contactId);

        const contact = (woContacts ?? []).find((item) => String(item.id) === contactId);
        if (contact) applyContact(side, contact);
    };

    const handleAddWoContact = async (data: WoContactFormPayload) => {
        if (!woBasicDetailId) {
            toast.error("No WO Details record is linked to this project.");
            return;
        }

        try {
            const created = await createWoContactMutation.mutateAsync({ woBasicDetailId, ...data });
            if (contactDialogSide) applyContact(contactDialogSide, created);
            setContactDialogSide(null);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Failed to save contact person");
        }
    };

    const handleCreate = async (values: SaleInvoiceFormValues) => {
        try {
            const siData = mapSaleInvoiceFormToCreateDTO(values, projectId, woBillingData?.woDetailId);
            const result = await createSIMutation.mutateAsync(siData);
            if (result.pdfGeneration?.status === "failed") {
                toast.error(`Sale Invoice #${result.invoiceNumber} was created, but PDF generation failed: ${result.pdfGeneration.message}`);
                navigate(paths.operations.viewSaleInvoice(result.id));
                return;
            }
            toast.success(`Sale Invoice #${result.invoiceNumber} request created with a PDF version.`);
            navigate(paths.operations.saleInvoices);
        } catch (error: any) {
            toast.error(error?.message || "Failed to create sale invoice. Please try again.");
        }
    };

    const handleCreateError = (errs: Record<string, any>) => {
        const keys = Object.keys(errs);
        const target = keys.some((k) => k === "items" || k === "selectedLineSrNos")
            ? 1
            : keys.some((k) => STEP_THREE_ERROR_KEYS.has(k))
              ? 3
              : keys.some((k) => STEP_TWO_ERROR_KEYS.has(k))
                ? 2
                : 2;
        setCompleted((c) => c.filter((s) => s < target));
        setStep(target);
        toast.error("Some fields need attention. Taking you back to fix them.");
    };

    const handleFinalSubmit = () => {
        form.handleSubmit(handleCreate, handleCreateError)();
    };

    const onFormSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (step === 3) handleFinalSubmit();
        else void goNext();
    };

    const handleAddWoAddress = async (type: "billing" | "shipping", data: WoAddressPayload) => {
        const woDetailId = woBillingData?.woDetailId;
        if (!woDetailId) {
            toast.error("Work order details are not available for this project.");
            return;
        }
        try {
            const created = await addWoAddressMutation.mutateAsync({ type, woDetailId, ...data });
            if (created?.id != null) {
                form.setValue(type === "billing" ? "selectedBillingAddressId" : "selectedShippingAddressId", String(created.id));
            }
            toast.success(`${type === "billing" ? "Billing" : "Shipping"} address added.`);
            setWoAddrDialog(null);
        } catch (error: any) {
            toast.error(error?.message || "Failed to add address. Please try again.");
        }
    };

    const handleCreateTransporter = async (data: TransporterPayload) => {
        try {
            const created = await createTransporterMutation.mutateAsync({
                name: data.name,
                gstNo: data.gstNo || null,
                phone: data.phone || null,
                address: data.address || null,
            });
            if (created?.id != null) form.setValue("transporterId", String(created.id));
            toast.success(`Transporter "${created.name}" added.`);
            setIsTransporterDialogOpen(false);
        } catch (error: any) {
            toast.error(error?.message || "Failed to add transporter. Please try again.");
        }
    };

    const groupAmount = (indexes: number[]) => {
        const srNo = Number(items[indexes[0]]?.lineItemSrNo ?? 0);
        return calculations.lines.get(srNo)?.taxable ?? 0;
    };

    const isLoading = isProjectLoading || isWoDataLoading || isItemCodeReadinessLoading || Boolean(itemCodeReadiness && !itemCodeReadiness.ready);

    if (isLoading) {
        return (
            <div className="container mx-auto py-6 max-w-6xl">
                <FormSkeleton />
            </div>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>Request for Sale Invoice</CardTitle>
                        {overview?.project?.projectName && (
                            <p className="text-sm text-muted-foreground mt-1">{overview.project.projectName}</p>
                        )}
                    </div>
                    <CardAction>
                        <Button
                            variant="outline"
                            size="sm"
                            type="button"
                            onClick={() => navigate(-1)}
                            className="flex items-center space-x-2"
                        >
                            <ArrowLeft className="h-4 w-4" />
                            <span>Go Back</span>
                        </Button>
                    </CardAction>
                </div>
            </CardHeader>
            <CardContent className="space-y-8">
                <StepIndicator current={step} completed={completed} onSelect={goToStep} />
                <Form {...form}>
                    <form onSubmit={onFormSubmit}>
                        {step === 1 && (
                            <div className="space-y-6">
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between flex-wrap gap-3">
                                        <div>
                                            <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                                                <FileText className="h-4 w-4" />
                                                {hasBoq ? "WO Billing BOQ Line Items" : "Line Items"}
                                            </h4>
                                            <p className="text-sm text-muted-foreground">
                                                {hasBoq
                                                    ? "Select the billing lines to invoice, then map approved PO inventory to each line."
                                                    : "This project has no WO Billing BOQ — map approved PO inventory directly."}
                                            </p>
                                        </div>
                                        <Badge variant="secondary">
                                            {fields.length} {fields.length === 1 ? "item" : "items"} mapped
                                        </Badge>
                                    </div>

                                    {hasBoq && (
                                        <div className="rounded-md border overflow-hidden">
                                            <Table>
                                                <TableHeader>
                                                    <TableRow>
                                                        <TableHead className="w-[5%]"></TableHead>
                                                        <TableHead className="w-[5%]">SR</TableHead>
                                                        <TableHead className="w-[26%]">Description</TableHead>
                                                        <TableHead className="w-[10%] text-right">BOQ Qty</TableHead>
                                                        <TableHead className="w-[8%]">Unit</TableHead>
                                                        <TableHead className="w-[10%] text-right">Rate</TableHead>
                                                        <TableHead className="w-[7%] text-right">GST %</TableHead>
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {boqRows.map((b) => {
                                                        const checked = selectedLineSrNos.includes(b.srNo);
                                                        const rate = Number(b.rate || 0);
                                                        const gstRate = Number(b.gstRate || 0);
                                                        return (
                                                            <TableRow
                                                                key={b.id}
                                                                className={cn(checked && "bg-primary/5 hover:bg-primary/10")}
                                                            >
                                                                <TableCell>
                                                                    <Checkbox
                                                                        checked={checked}
                                                                        onCheckedChange={(v) => toggleLine(b.srNo, v === true)}
                                                                    />
                                                                </TableCell>
                                                                <TableCell className="font-mono text-sm">{b.srNo}</TableCell>
                                                                <TableCell className="text-xs whitespace-normal [overflow-wrap:anywhere]">{b.itemDescription}</TableCell>
                                                                <TableCell className="text-right tabular-nums">{b.quantity}</TableCell>
                                                                <TableCell>{b.unit || "—"}</TableCell>
                                                                <TableCell className="text-right tabular-nums">
                                                                    {formatCurrency(rate)}
                                                                </TableCell>
                                                                <TableCell className="text-right tabular-nums">{gstRate}%</TableCell>
                                                            </TableRow>
                                                        );
                                                    })}
                                                    {boqRows.length === 0 && (
                                                        <TableRow>
                                                            <TableCell colSpan={7} className="text-center py-6 text-muted-foreground">
                                                                No billing BOQ lines found.
                                                            </TableCell>
                                                        </TableRow>
                                                    )}
                                                </TableBody>
                                            </Table>
                                        </div>
                                    )}

                                    {selectedLinesError && (
                                        <p className="text-sm text-destructive flex items-start gap-1.5">
                                            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                                            {selectedLinesError}
                                        </p>
                                    )}
                                    {!selectedLinesError && itemsRootError && (
                                        <p className="text-sm text-destructive flex items-start gap-1.5">
                                            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                                            {itemsRootError}
                                        </p>
                                    )}
                                </div>

                                <div className="space-y-4">
                                    {groups.map((g) => {
                                        const lineCalc = calculations.lines.get(g.srNo);
                                        const groupQty = g.indexes.reduce(
                                            (sum, i) => sum + Number(items[i]?.qty || 0),
                                            0,
                                        );
                                        const boqRate = lineCalc?.rate ?? Number(g.boq?.rate || 0);
                                        const groupDiscount = lineCalc?.discountPercent ?? Number(items[g.indexes[0]]?.discountPercent || 0);
                                        const groupDiscountAmount = lineCalc?.discount ?? 0;
                                        const mappedLineGross =
                                            (lineCalc?.qty ?? 0) > 0 ? lineCalc!.gross : null;
                                        return (
                                        <div key={g.srNo} className="rounded-lg border p-4 space-y-3">
                                            <div className="flex items-start justify-between gap-3 flex-wrap">
                                                <div>
                                                    <h5 className="font-semibold text-sm">
                                                        {hasBoq ? `Line ${g.srNo}` : "Mapped Items"}
                                                        {g.boq ? ` — ${g.boq.itemDescription}` : ""}
                                                    </h5>
                                                    {g.boq && (
                                                        <p className="text-xs text-muted-foreground">
                                                            BOQ Qty {g.boq.quantity}{g.boq.unit ? ` ${g.boq.unit}` : ""} · Rate{" "}
                                                            {formatCurrency(boqRate)} · Billed {lineCalc?.qty ?? groupQty}
                                                            {mappedLineGross != null && ` = ${formatCurrency(mappedLineGross)}`}
                                                        </p>
                                                    )}
                                                </div>
                                                <Badge variant="outline">
                                                    {g.indexes.length} mapped · {formatCurrency(groupAmount(g.indexes))}
                                                </Badge>
                                            </div>

                                            <div className="space-y-1.5">
                                                <label className="text-sm font-medium">Add PO inventory item</label>
                                                <InventoryItemCombobox
                                                    items={availableInventory}
                                                    onSelect={(inv) => appendToLine(g.srNo, inv)}
                                                    disabled={availableInventory.length === 0}
                                                    placeholder={
                                                        availableInventory.length === 0
                                                            ? "All available PO items are mapped"
                                                            : "Choose an item to add..."
                                                    }
                                                />
                                            </div>

                                            <div className="rounded-md border overflow-hidden">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow>
                                                            <TableHead className="w-[4%]">#</TableHead>
                                                            <TableHead className={hasBoq ? "w-[26%]" : "w-[44%]"}>Description</TableHead>
                                                            <TableHead className="w-[10%]">HSN/SAC</TableHead>
                                                            {hasBoq && <TableHead className="w-[8%] text-right">BOQ Qty</TableHead>}
                                                            <TableHead className="w-[8%] text-right">{hasBoq ? "Mapped Qty *" : "Qty *"}</TableHead>
                                                            <TableHead className="w-[9%] text-right">Rate (₹)</TableHead>
                                                            <TableHead className="w-[7%] text-right">GST %</TableHead>
                                                            {hasBoq && <TableHead className="w-[7%] text-right">Disc %</TableHead>}
                                                            {hasBoq && <TableHead className="w-[8%] text-right">Disc Amt</TableHead>}
                                                            <TableHead className="w-[11%] text-right">Amount</TableHead>
                                                            <TableHead className="w-[4%]"></TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {hasBoq && g.boq && g.indexes.length > 0 && (
                                                            <TableRow className="bg-muted/40 hover:bg-muted/50">
                                                                <TableCell />
                                                                <TableCell className="text-sm font-medium">
                                                                    <span className="inline-flex items-center gap-1.5">
                                                                        {g.boq.itemDescription}
                                                                        <Badge variant="secondary" className="text-[10px]">BOQ</Badge>
                                                                    </span>
                                                                </TableCell>
                                                                <TableCell className="font-mono text-xs text-muted-foreground">{g.boq.hsnSac || "—"}</TableCell>
                                                                <TableCell className="text-right tabular-nums">{g.boq.quantity}{g.boq.unit ? ` ${g.boq.unit}` : ""}</TableCell>
                                                                <TableCell className="text-right tabular-nums">{groupQty}</TableCell>
                                                                <TableCell className="text-right tabular-nums">
                                                                    {formatCurrency(boqRate)}
                                                                </TableCell>
                                                                <TableCell className="text-right tabular-nums">
                                                                    {Number(g.boq.gstRate || 0)}%
                                                                </TableCell>
                                                                <TableCell className="p-1 text-right">
                                                                    <NumberInput
                                                                        value={groupDiscount}
                                                                        onChange={(v) => setGroupDiscount(g.srNo, Number(v ?? 0))}
                                                                        min={0}
                                                                        max={100}
                                                                        step={0.01}
                                                                        placeholder="0"
                                                                        className="h-8 text-right"
                                                                    />
                                                                </TableCell>
                                                                <TableCell className="text-right tabular-nums text-muted-foreground">
                                                                    {formatCurrency(groupDiscountAmount)}
                                                                </TableCell>
                                                                <TableCell className="text-right tabular-nums font-medium">
                                                                    {formatCurrency(lineCalc?.taxable ?? 0)}
                                                                </TableCell>
                                                                <TableCell />
                                                            </TableRow>
                                                        )}
                                                        {g.indexes.length === 0 && (
                                                            <TableRow>
                                                                <TableCell
                                                                    colSpan={hasBoq ? 11 : 8}
                                                                    className="text-center py-6 text-sm text-muted-foreground"
                                                                >
                                                                    No PO items mapped to this line yet.
                                                                </TableCell>
                                                            </TableRow>
                                                        )}
                                                        {g.indexes.map((index, rowIndex) => {
                                                            const item = items[index] ?? {};
                                                            const linkedItem = item.inventoryId
                                                                ? inventoryItems.find((i) => i.id === Number(item.inventoryId))
                                                                : item.purchaseOrderProductId
                                                                  ? inventoryItems.find((i) => i.purchaseOrderProductId === Number(item.purchaseOrderProductId))
                                                                  : undefined;
                                                            const qty = Number(item?.qty ?? 0);
                                                            const rate = Number(item?.rate ?? 0);
                                                            const discountPercent = Number(item?.discountPercent ?? 0);
                                                            const rowCalc = calculations.rowCalcs.get(index);
                                                            const rowDiscount = rowCalc?.discount ?? 0;
                                                            const rowAmount = rowCalc?.taxable ?? 0;
                                                            const rowIssues = rowErrorMessages(index);
                                                            return (
                                                                <TableRow key={fields[index]?.id ?? index} className="group">
                                                                    <TableCell className="text-muted-foreground font-medium align-top pt-4">
                                                                        {rowIndex + 1}
                                                                    </TableCell>
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        <p className="text-sm">{linkedItem?.description ?? item.itemDescription}</p>
                                                                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                                            {linkedItem?.itemCode && (
                                                                                <Badge variant="outline" className="text-[10px] font-mono">
                                                                                    {linkedItem.itemCode}
                                                                                </Badge>
                                                                            )}
                                                                            {linkedItem && (
                                                                                <Badge
                                                                                    variant="secondary"
                                                                                    className="text-[10px] font-mono"
                                                                                >
                                                                                    PO: {linkedItem.poNumber}
                                                                                </Badge>
                                                                            )}
                                                                            {linkedItem && (
                                                                                <span className="text-[10px] text-muted-foreground">
                                                                                    Remaining: {linkedItem.remainingQty}{" "}
                                                                                    {linkedItem.unit || "NOS"}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        {rowIssues.map((msg) => (
                                                                            <p key={msg} className="text-xs text-destructive mt-1">
                                                                                {msg}
                                                                            </p>
                                                                        ))}
                                                                    </TableCell>
                                                                    <TableCell className="p-1 align-top pt-4 font-mono text-xs text-muted-foreground">
                                                                        {item.hsnSac || linkedItem?.hsnSac || g.boq?.hsnSac || "—"}
                                                                    </TableCell>
                                                                    {hasBoq && <TableCell />}
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        <FieldWrapper
                                                                            control={form.control}
                                                                            name={`items.${index}.qty` as any}
                                                                            label=""
                                                                        >
                                                                            {(fieldProps) => (
                                                                                <NumberInput
                                                                                    value={fieldProps.value}
                                                                                    onChange={(v) => {
                                                                                        const next = Number(v ?? 0);
                                                                                        if (linkedItem && next > linkedItem.remainingQty) {
                                                                                            toast.error(
                                                                                                `Quantity cannot exceed remaining PO qty (${linkedItem.remainingQty})`,
                                                                                            );
                                                                                            return;
                                                                                        }
                                                                                        fieldProps.onChange(v);
                                                                                        if (item.inventoryId) {
                                                                                            form.setValue(
                                                                                                `items.${index}.inventoryQuantity` as any,
                                                                                                next > 0 ? next : undefined,
                                                                                                { shouldDirty: true, shouldValidate: true },
                                                                                            );
                                                                                        }
                                                                                    }}
                                                                                    min={0}
                                                                                    step={0.01}
                                                                                    placeholder="0"
                                                                                    className="h-9 text-right"
                                                                                />
                                                                            )}
                                                                        </FieldWrapper>
                                                                    </TableCell>
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        {hasBoq ? (
                                                                            <div className="pt-2 text-right text-sm tabular-nums">
                                                                                {formatCurrency(rate)}
                                                                            </div>
                                                                        ) : (
                                                                            <FieldWrapper
                                                                                control={form.control}
                                                                                name={`items.${index}.rate` as any}
                                                                                label=""
                                                                            >
                                                                                {(fieldProps) => (
                                                                                    <NumberInput
                                                                                        value={fieldProps.value}
                                                                                        onChange={fieldProps.onChange}
                                                                                        min={0}
                                                                                        step={0.01}
                                                                                        placeholder="0"
                                                                                        className="h-9 text-right"
                                                                                    />
                                                                                )}
                                                                            </FieldWrapper>
                                                                        )}
                                                                    </TableCell>
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        {hasBoq ? (
                                                                            <div className="pt-2 text-right text-sm tabular-nums">
                                                                                {Number(item?.gstRate || 0)}%
                                                                            </div>
                                                                        ) : (
                                                                            <SelectField
                                                                                control={form.control}
                                                                                name={`items.${index}.gstRate` as any}
                                                                                label=""
                                                                                options={GST_OPTIONS}
                                                                                placeholder="GST"
                                                                            />
                                                                        )}
                                                                    </TableCell>
                                                                    {hasBoq && (
                                                                        <TableCell className="pt-4 text-right text-sm tabular-nums text-muted-foreground">
                                                                            {discountPercent}%
                                                                        </TableCell>
                                                                    )}
                                                                    {hasBoq && (
                                                                        <TableCell className="pt-4 text-right text-sm tabular-nums text-muted-foreground">
                                                                            {formatCurrency(rowDiscount)}
                                                                        </TableCell>
                                                                    )}
                                                                    <TableCell className="p-1 text-right align-top pt-4 font-medium tabular-nums">
                                                                        {qty > 0 && rate > 0 ? formatCurrency(rowAmount) : "-"}
                                                                    </TableCell>
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        <Button
                                                                            type="button"
                                                                            variant="ghost"
                                                                            size="icon"
                                                                            className="h-8 w-8 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100"
                                                                            onClick={() => remove(index)}
                                                                        >
                                                                            <Trash2 className="h-4 w-4" />
                                                                        </Button>
                                                                    </TableCell>
                                                                </TableRow>
                                                            );
                                                        })}
                                                    </TableBody>
                                                </Table>
                                            </div>
                                        </div>
                                        );
                                    })}
                                </div>

                                <div className="rounded-lg border bg-muted/30 p-4 flex flex-wrap justify-between gap-6">
                                    <div>
                                        <p className="text-xs text-muted-foreground">Gross</p>
                                        <p className="font-semibold tabular-nums">{formatCurrency(totals.gross)}</p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-muted-foreground">Discount</p>
                                        <p className="font-semibold tabular-nums text-destructive">
                                            -{formatCurrency(totals.discount)}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-muted-foreground">Subtotal (Pre-GST)</p>
                                        <p className="font-semibold tabular-nums">{formatCurrency(totals.subtotal)}</p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-muted-foreground">GST</p>
                                        <p className="font-semibold tabular-nums text-blue-600">
                                            {formatCurrency(totals.totalGst)}
                                        </p>
                                    </div>
                                    <div>
                                        <p className="text-xs text-muted-foreground">Total</p>
                                        <p className="font-bold tabular-nums">
                                            {formatCurrency(totals.subtotal + totals.totalGst)}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}

                        {step === 2 && (
                            <div className="space-y-6">
                                <div className="max-w-xs">
                                    <FieldWrapper
                                        control={form.control}
                                        name="invoiceDate"
                                        label={
                                            <>
                                                Invoice Date <span className="text-destructive">*</span>
                                            </>
                                        }
                                    >
                                        {(field) => <DateInput value={field.value} onChange={field.onChange} />}
                                    </FieldWrapper>
                                </div>

                                <div className="border rounded-lg border-dashed p-4 space-y-4">
                                    <h3 className="text-lg font-semibold flex items-center gap-2">
                                        <UserCheck className="h-5 w-5" />
                                        Project Manager
                                    </h3>
                                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
                                        <SelectField
                                            control={form.control}
                                            name="selectedProjectManagerId"
                                            label="Quick Fill from User"
                                            options={activeTeamMembers.map((user: User) => ({
                                                id: String(user.id),
                                                name: user.name || user.email || `User ${user.id}`,
                                            }))}
                                            placeholder="Select a project manager..."
                                            valueType="string"
                                        />
                                        <FieldWrapper control={form.control} name="projectManagerName" label="Name">
                                            {(field) => <Input {...field} placeholder="Project manager name" />}
                                        </FieldWrapper>
                                        <FieldWrapper control={form.control} name="projectManagerPhone" label="Phone">
                                            {(field) => <Input {...field} placeholder="Phone number" />}
                                        </FieldWrapper>
                                        <FieldWrapper control={form.control} name="projectManagerEmail" label="Email">
                                            {(field) => <Input {...field} type="email" placeholder="Email address" />}
                                        </FieldWrapper>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                    <div className="border rounded-lg border-primary border-dashed p-4 space-y-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="text-lg font-semibold flex items-center gap-2">
                                                <Building2 className="h-5 w-5" />
                                                Billing Address
                                            </h3>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setWoAddrDialog("billing")}
                                                disabled={!woBillingData?.woDetailId}
                                            >
                                                <Plus className="mr-2 h-4 w-4" />
                                                Add New
                                            </Button>
                                        </div>
                                        <SelectField
                                            control={form.control}
                                            name="selectedBillingAddressId"
                                            label="Saved billing addresses"
                                            options={billingAddressOptions}
                                            placeholder="Choose an address..."
                                            valueType="string"
                                        />
                                        <p className="text-xs text-muted-foreground">
                                            Pick a saved address or add a new one — details below are pre-filled and stay editable.
                                        </p>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                                            <FieldWrapper
                                                control={form.control}
                                                name="billingCustomerName"
                                                label={
                                                    <>
                                                        Customer Name <span className="text-destructive">*</span>
                                                    </>
                                                }
                                            >
                                                {(field) => <Input {...field} placeholder="Enter customer name" />}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="billingAddress"
                                                label={
                                                    <>
                                                        Address <span className="text-destructive">*</span>
                                                    </>
                                                }
                                            >
                                                {(field) => <Textarea {...field} placeholder="Enter billing address" rows={3} />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="billingGst" label="GST Number">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. 27ABCDE1234F1Z5"
                                                        className="font-mono"
                                                        maxLength={15}
                                                        onChange={(e) => {
                                                            const gstin = e.target.value.toUpperCase();
                                                            field.onChange(gstin);
                                                            prefillGstState("billing", gstin);
                                                        }}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="billingPin" label="PIN Code">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. 110044"
                                                        inputMode="numeric"
                                                        maxLength={6}
                                                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="billingStateName" label="State Name">
                                                {(field) => <Input {...field} placeholder="State name" />}
                                            </FieldWrapper>
                                            <div className="space-y-2">
                                                <label className="text-sm font-medium">Contact Person</label>
                                                <div className="flex gap-2">
                                                    <Select
                                                        value={billingContactId}
                                                        onValueChange={(value) => handleContactSelect("billing", value)}
                                                        disabled={!woBasicDetailId}
                                                    >
                                                        <SelectTrigger className="flex-1">
                                                            <SelectValue placeholder={woBasicDetailId ? "Select WO contact" : "No WO contacts linked"} />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {contactOptions.map((contact) => (
                                                                <SelectItem key={contact.id} value={contact.id}>
                                                                    {contact.name}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => setContactDialogSide("billing")}
                                                        disabled={!woBasicDetailId}
                                                    >
                                                        <Plus className="mr-1 h-4 w-4" />
                                                        Add
                                                    </Button>
                                                </div>
                                            </div>
                                            <FieldWrapper control={form.control} name="billingPhone" label="Phone No">
                                                {(field) => <Input {...field} type="tel" placeholder="Phone number" />}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="billingEmail"
                                                label={
                                                    <>
                                                        <Mail className="h-3.5 w-3.5 inline mr-1 text-muted-foreground" />
                                                        Email
                                                    </>
                                                }
                                            >
                                                {(field) => <Input {...field} type="email" placeholder="billing@example.com" />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="billingPanNo" label="PAN Number">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. ABCDE1234F"
                                                        className="font-mono"
                                                        maxLength={10}
                                                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                                                    />
                                                )}
                                            </FieldWrapper>
                                        </div>
                                    </div>

                                    <div className="border rounded-lg border-dashed p-4 space-y-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="text-lg font-semibold flex items-center gap-2">
                                                <MapPin className="h-5 w-5" />
                                                Shipping Address
                                            </h3>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setWoAddrDialog("shipping")}
                                                disabled={!woBillingData?.woDetailId}
                                            >
                                                <Plus className="mr-2 h-4 w-4" />
                                                Add New
                                            </Button>
                                        </div>
                                        <SelectField
                                            control={form.control}
                                            name="selectedShippingAddressId"
                                            label="Saved shipping addresses"
                                            options={shippingAddressOptions}
                                            placeholder="Choose an address..."
                                            valueType="string"
                                        />
                                        <p className="text-xs text-muted-foreground">
                                            Delivery destination — pick a saved address or add a new one.
                                        </p>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                                            <FieldWrapper
                                                control={form.control}
                                                name="shippingCustomerName"
                                                label={
                                                    <>
                                                        Customer Name <span className="text-destructive">*</span>
                                                    </>
                                                }
                                            >
                                                {(field) => <Input {...field} placeholder="Enter customer name" />}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="shippingAddress"
                                                label={
                                                    <>
                                                        Address <span className="text-destructive">*</span>
                                                    </>
                                                }
                                            >
                                                {(field) => <Textarea {...field} placeholder="Enter shipping address" rows={3} />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="shippingGst" label="GST Number">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. 27ABCDE1234F1Z5"
                                                        className="font-mono"
                                                        maxLength={15}
                                                        onChange={(e) => {
                                                            const gstin = e.target.value.toUpperCase();
                                                            field.onChange(gstin);
                                                            prefillGstState("shipping", gstin);
                                                        }}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="shippingPin" label="PIN Code">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. 110044"
                                                        inputMode="numeric"
                                                        maxLength={6}
                                                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="shippingStateName" label="State Name">
                                                {(field) => <Input {...field} placeholder="State name" />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="shippingPlaceOfSupply" label="Place of Supply">
                                                {(field) => <Input {...field} placeholder="Place of supply" />}
                                            </FieldWrapper>
                                            <div className="space-y-2">
                                                <label className="text-sm font-medium">Contact Person</label>
                                                <div className="flex gap-2">
                                                    <Select
                                                        value={shippingContactId}
                                                        onValueChange={(value) => handleContactSelect("shipping", value)}
                                                        disabled={!woBasicDetailId}
                                                    >
                                                        <SelectTrigger className="flex-1">
                                                            <SelectValue placeholder={woBasicDetailId ? "Select WO contact" : "No WO contacts linked"} />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            {contactOptions.map((contact) => (
                                                                <SelectItem key={contact.id} value={contact.id}>
                                                                    {contact.name}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={() => setContactDialogSide("shipping")}
                                                        disabled={!woBasicDetailId}
                                                    >
                                                        <Plus className="mr-1 h-4 w-4" />
                                                        Add
                                                    </Button>
                                                </div>
                                            </div>
                                            <FieldWrapper control={form.control} name="shippingPhone" label="Phone No">
                                                {(field) => <Input {...field} type="tel" placeholder="Phone number" />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="shippingPanNo" label="PAN Number">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. ABCDE1234F"
                                                        className="font-mono"
                                                        maxLength={10}
                                                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                                                    />
                                                )}
                                            </FieldWrapper>
                                        </div>
                                    </div>
                                </div>


                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="border rounded-lg border-dashed p-4 space-y-4">
                                        <div className="flex items-center justify-between gap-2">
                                            <h3 className="text-lg font-semibold flex items-center gap-2">
                                                <Truck className="h-5 w-5" />
                                                Transporter
                                            </h3>
                                            <Button type="button" variant="outline" size="sm" onClick={() => setIsTransporterDialogOpen(true)}>
                                                <Plus className="mr-2 h-4 w-4" />
                                                Add New
                                            </Button>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                                            <AsyncSelectField
                                                control={form.control}
                                                name="transporterId"
                                                label="Select transporter"
                                                options={transporterOptions}
                                                placeholder="Choose a transporter..."
                                                onSearch={setTransporterQuery}
                                                isLoading={isTransporterLoading}
                                                valueType="string"
                                            />
                                            <FieldWrapper control={form.control} name="transportVia" label="Transport Via">
                                                {(field) => <Input {...field} placeholder="Road, rail, air, etc." />}
                                            </FieldWrapper>
                                            <p className="text-sm text-muted-foreground md:col-span-2">
                                                Transporter details are stored with the invoice at creation time. Vehicle and LR numbers can
                                                still be edited below.
                                            </p>
                                        </div>
                                    </div>
                                    <div className="border rounded-lg border-dashed p-4">
                                        <h3 className="text-lg font-semibold flex items-center gap-2 mb-1">
                                            <Truck className="h-5 w-5" />
                                            Dispatch From <span className="text-sm font-normal text-muted-foreground">(optional)</span>
                                        </h3>
                                        <div className="space-y-4 mt-4">
                                            <FieldWrapper control={form.control} name="dispatchFromName" label="Name">
                                                {(field) => <Input {...field} placeholder="Dispatch from name" />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="dispatchFromAddress" label="Address">
                                                {(field) => <Textarea {...field} placeholder="Dispatch from address" rows={2} />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="dispatchFromGst" label="GST">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="e.g. 27ABCDE1234F1Z5"
                                                        className="font-mono"
                                                        maxLength={15}
                                                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <div className="grid grid-cols-2 gap-4">
                                                <FieldWrapper control={form.control} name="dispatchVehicleNo" label="Vehicle No.">
                                                    {(field) => <Input {...field} placeholder="Vehicle number" />}
                                                </FieldWrapper>
                                                <FieldWrapper control={form.control} name="dispatchLrNo" label="LR No.">
                                                    {(field) => <Input {...field} placeholder="LR number" />}
                                                </FieldWrapper>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            <div className="space-y-6">
                                <div>
                                    <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                                        <ClipboardCheck className="h-4 w-4" />
                                        Review & Totals
                                    </h4>
                                    <p className="text-sm text-muted-foreground">
                                        Check the mapped lines, addresses and totals before creating the invoice request.
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <div className="rounded-lg border p-4 space-y-1">
                                        <p className="text-xs font-medium text-muted-foreground uppercase">Billing</p>
                                        <p className="text-sm font-medium">{fv.billingCustomerName || "—"}</p>
                                        <p className="text-xs text-muted-foreground break-words">{fv.billingAddress || "—"}</p>
                                        {fv.billingGst && <p className="text-xs font-mono">{fv.billingGst}</p>}
                                    </div>
                                    <div className="rounded-lg border p-4 space-y-1">
                                        <p className="text-xs font-medium text-muted-foreground uppercase">Shipping</p>
                                        <p className="text-sm font-medium">{fv.shippingCustomerName || "—"}</p>
                                        <p className="text-xs text-muted-foreground break-words">{fv.shippingAddress || "—"}</p>
                                        {fv.shippingGst && <p className="text-xs font-mono">{fv.shippingGst}</p>}
                                    </div>
                                    <div className="rounded-lg border p-4 space-y-1">
                                        <p className="text-xs font-medium text-muted-foreground uppercase">Transporter & Dispatch</p>
                                        <p className="text-sm font-medium">{selectedTransporter?.name || "No transporter selected"}</p>
                                        {(fv.dispatchVehicleNo || fv.dispatchLrNo) && (
                                            <p className="text-xs text-muted-foreground">
                                                {fv.dispatchVehicleNo && `Vehicle: ${fv.dispatchVehicleNo}`}
                                                {fv.dispatchVehicleNo && fv.dispatchLrNo && " · "}
                                                {fv.dispatchLrNo && `LR: ${fv.dispatchLrNo}`}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    {groups.map((g) => {
                                        const lineCalc = calculations.lines.get(g.srNo);
                                        const groupQty = g.indexes.reduce(
                                            (sum, i) => sum + Number(items[i]?.qty || 0),
                                            0,
                                        );
                                        const groupDiscount = lineCalc?.discountPercent ?? Number(items[g.indexes[0]]?.discountPercent || 0);
                                        return (
                                        <div key={g.srNo} className="rounded-lg border overflow-hidden">
                                            <div className="bg-muted/50 px-4 py-2 flex items-center justify-between gap-3">
                                                <span className="font-medium text-sm">
                                                    {hasBoq ? `Line ${g.srNo} — ${g.boq?.itemDescription ?? ""}` : "Line Items"}
                                                </span>
                                                <span className="text-sm font-medium tabular-nums">
                                                    {formatCurrency(groupAmount(g.indexes))}
                                                </span>
                                            </div>
                                            <Table>
                                                <TableHeader>
                                                    <TableRow>
                                                        <TableHead className="w-[6%]">SR</TableHead>
                                                        <TableHead className={hasBoq ? "w-[24%]" : "w-[44%]"}>Description</TableHead>
                                                        <TableHead className="w-[11%]">HSN/SAC</TableHead>
                                                        {hasBoq && <TableHead className="w-[8%] text-right">BOQ Qty (ref)</TableHead>}
                                                        <TableHead className="w-[9%] text-right">{hasBoq ? "Mapped Qty" : "Qty"}</TableHead>
                                                        <TableHead className="w-[10%] text-right">Rate</TableHead>
                                                        <TableHead className="w-[7%] text-right">GST</TableHead>
                                                        {hasBoq && <TableHead className="w-[7%] text-right">Disc %</TableHead>}
                                                        {hasBoq && <TableHead className="w-[8%] text-right">Disc Amt</TableHead>}
                                                        <TableHead className="w-[13%] text-right">Amount</TableHead>
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {g.indexes.length === 0 && (
                                                        <TableRow>
                                                            <TableCell colSpan={hasBoq ? 10 : 7} className="text-center py-4 text-muted-foreground text-sm">
                                                                No items mapped to this line.
                                                            </TableCell>
                                                        </TableRow>
                                                    )}
                                                    {hasBoq && g.boq && g.indexes.length > 0 && (
                                                        <TableRow className="bg-muted/30">
                                                            <TableCell className="font-mono text-sm">{g.srNo}</TableCell>
                                                            <TableCell className="text-sm font-medium">
                                                                <span className="inline-flex items-center gap-1.5">
                                                                    {g.boq.itemDescription}
                                                                    <Badge variant="secondary" className="text-[10px]">BOQ</Badge>
                                                                </span>
                                                            </TableCell>
                                                            <TableCell className="font-mono text-xs text-muted-foreground">{g.boq.hsnSac || "—"}</TableCell>
                                                            <TableCell className="text-right tabular-nums">{g.boq.quantity}{g.boq.unit ? ` ${g.boq.unit}` : ""}</TableCell>
                                                            <TableCell className="text-right tabular-nums">{groupQty}</TableCell>
                                                            <TableCell className="text-right tabular-nums">
                                                                {formatCurrency(Number(g.boq.rate || 0))}
                                                            </TableCell>
                                                            <TableCell className="text-right tabular-nums">
                                                                {Number(g.boq.gstRate || 0)}%
                                                            </TableCell>
                                                            <TableCell className="text-right tabular-nums text-muted-foreground">
                                                                {groupDiscount}%
                                                            </TableCell>
                                                            <TableCell className="text-right tabular-nums text-muted-foreground">
                                                                {formatCurrency(lineCalc?.discount ?? 0)}
                                                            </TableCell>
                                                            <TableCell className="text-right tabular-nums font-medium">
                                                                {formatCurrency(lineCalc?.taxable ?? 0)}
                                                            </TableCell>
                                                        </TableRow>
                                                    )}
                                                    {g.indexes.map((index) => {
                                                        const item = items[index] ?? {};
                                                        const linkedItem = item.inventoryId
                                                            ? inventoryItems.find((i) => i.id === Number(item.inventoryId))
                                                            : item.purchaseOrderProductId
                                                              ? inventoryItems.find((i) => i.purchaseOrderProductId === Number(item.purchaseOrderProductId))
                                                              : undefined;
                                                        const qty = Number(item?.qty ?? 0);
                                                        const rate = Number(item?.rate ?? 0);
                                                        const discountPercent = Number(item?.discountPercent ?? 0);
                                                        const rowCalc = calculations.rowCalcs.get(index);
                                                        const rowDiscount = rowCalc?.discount ?? 0;
                                                        return (
                                                            <TableRow key={fields[index]?.id ?? index}>
                                                                <TableCell className="font-mono text-sm">{g.srNo || "—"}</TableCell>
                                                                <TableCell className="text-sm">
                                                                    <span className="block">{linkedItem?.description ?? item.itemDescription}</span>
                                                                    {linkedItem && (
                                                                        <Badge variant="secondary" className="text-[10px] font-mono mt-1">
                                                                            PO: {linkedItem.poNumber}
                                                                        </Badge>
                                                                    )}
                                                                </TableCell>
                                                                <TableCell className="font-mono text-xs text-muted-foreground">
                                                                    {item.hsnSac || linkedItem?.hsnSac || g.boq?.hsnSac || "—"}
                                                                </TableCell>
                                                                {hasBoq && <TableCell />}
                                                                <TableCell className="text-right tabular-nums">
                                                                    {qty} {item.unit || ""}
                                                                </TableCell>
                                                                <TableCell className="text-right tabular-nums">
                                                                    {formatCurrency(rate)}
                                                                </TableCell>
                                                                <TableCell className="text-right tabular-nums">
                                                                    {Number(item?.gstRate || 0)}%
                                                                </TableCell>
                                                                {hasBoq && (
                                                                    <TableCell className="text-right tabular-nums text-muted-foreground">
                                                                        {discountPercent}%
                                                                    </TableCell>
                                                                )}
                                                                {hasBoq && (
                                                                    <TableCell className="text-right tabular-nums text-muted-foreground">
                                                                        {formatCurrency(rowDiscount)}
                                                                    </TableCell>
                                                                )}
                                                                <TableCell className="text-right tabular-nums font-medium">
                                                                    {formatCurrency(rowCalc?.taxable ?? 0)}
                                                                </TableCell>
                                                            </TableRow>
                                                        );
                                                    })}
                                                </TableBody>
                                            </Table>
                                        </div>
                                        );
                                    })}
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                    <div className="rounded-lg border p-4 space-y-4">
                                        <h4 className="font-semibold text-sm">Additional Charges & Notes</h4>
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                            <FieldWrapper control={form.control} name="freight" label="Freight (₹)">
                                                {(field) => (
                                                    <NumberInput
                                                        value={field.value}
                                                        onChange={field.onChange}
                                                        min={0}
                                                        step={0.01}
                                                        placeholder="0"
                                                        className="text-right"
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="otherCharges" label="Other Charges (₹)">
                                                {(field) => (
                                                    <NumberInput
                                                        value={field.value}
                                                        onChange={field.onChange}
                                                        min={0}
                                                        step={0.01}
                                                        placeholder="0"
                                                        className="text-right"
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="roundOff" label="Round Off (₹)">
                                                {(field) => (
                                                    <NumberInput
                                                        value={field.value}
                                                        onChange={field.onChange}
                                                        step={0.01}
                                                        placeholder="0"
                                                        className="text-right"
                                                    />
                                                )}
                                            </FieldWrapper>
                                        </div>
                                        <FieldWrapper control={form.control} name="remarks" label="Remarks">
                                            {(field) => <Textarea {...field} placeholder="Any additional notes..." rows={3} />}
                                        </FieldWrapper>
                                    </div>

                                    <div className="rounded-lg border p-4 space-y-2 h-fit">
                                        <h4 className="font-semibold text-sm mb-2">Totals</h4>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-muted-foreground">Gross</span>
                                            <span className="tabular-nums">{formatCurrency(totals.gross)}</span>
                                        </div>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-muted-foreground">Discount</span>
                                            <span className="tabular-nums text-destructive">
                                                -{formatCurrency(totals.discount)}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-muted-foreground">Subtotal (Pre-GST)</span>
                                            <span className="tabular-nums">{formatCurrency(totals.subtotal)}</span>
                                        </div>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-muted-foreground">GST</span>
                                            <span className="tabular-nums text-blue-600">
                                                {formatCurrency(totals.totalGst)}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-muted-foreground">Freight</span>
                                            <span className="tabular-nums">{formatCurrency(Number(fv.freight || 0))}</span>
                                        </div>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-muted-foreground">Other Charges</span>
                                            <span className="tabular-nums">{formatCurrency(Number(fv.otherCharges || 0))}</span>
                                        </div>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-muted-foreground">Round Off</span>
                                            <span className="tabular-nums">{formatCurrency(Number(fv.roundOff || 0))}</span>
                                        </div>
                                        <div className="border-t pt-2 flex items-center justify-between">
                                            <span className="font-bold">Grand Total</span>
                                            <span className="font-bold text-lg tabular-nums">{formatCurrency(grandTotal)}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="flex items-center justify-between gap-4 pt-6 mt-8 border-t">
                            <div>
                                {step > 1 ? (
                                    <Button type="button" variant="outline" onClick={goBack}>
                                        <ArrowLeft className="mr-2 h-4 w-4" />
                                        Back
                                    </Button>
                                ) : (
                                    <Button type="button" variant="ghost" onClick={() => navigate(-1)}>
                                        Cancel
                                    </Button>
                                )}
                            </div>
                            <div className="flex items-center gap-3">
                                {step < 3 ? (
                                    <Button type="button" onClick={goNext} className="min-w-[160px]">
                                        Continue
                                        <ArrowRight className="ml-2 h-4 w-4" />
                                    </Button>
                                ) : (
                                    <Button
                                        type="button"
                                        onClick={handleFinalSubmit}
                                        disabled={createSIMutation.isPending}
                                        className="min-w-[200px]"
                                    >
                                        {createSIMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                        Create Sale Invoice
                                    </Button>
                                )}
                            </div>
                        </div>
                    </form>
                </Form>

                <WoAddressDialog
                    open={woAddrDialog === "billing"}
                    onOpenChange={(open) => {
                        if (!open) setWoAddrDialog(null);
                    }}
                    type="billing"
                    onSubmit={(data) => void handleAddWoAddress("billing", data)}
                    isLoading={addWoAddressMutation.isPending}
                />
                <WoAddressDialog
                    open={woAddrDialog === "shipping"}
                    onOpenChange={(open) => {
                        if (!open) setWoAddrDialog(null);
                    }}
                    type="shipping"
                    onSubmit={(data) => void handleAddWoAddress("shipping", data)}
                    isLoading={addWoAddressMutation.isPending}
                />
                <TransporterDialog
                    open={isTransporterDialogOpen}
                    onOpenChange={setIsTransporterDialogOpen}
                    onSubmit={(data) => void handleCreateTransporter(data)}
                    isLoading={createTransporterMutation.isPending}
                />
                <WoContactDialog
                    open={contactDialogSide !== null}
                    onOpenChange={(open) => {
                        if (!open) setContactDialogSide(null);
                    }}
                    onSubmit={(data) => void handleAddWoContact(data)}
                    isLoading={createWoContactMutation.isPending}
                />
            </CardContent>
        </Card>
    );
}
