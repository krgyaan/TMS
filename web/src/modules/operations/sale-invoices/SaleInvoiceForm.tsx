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
import { useProjectInventory } from "@/hooks/api/useInventory";
import { useProjectOverview } from "@/hooks/api/useProjectDashboard";
import { useAddWoAddress, useCreateSaleInvoice, useItemCodeReadiness, useUpdateSaleInvoiceFull, useWoBillingData } from "@/hooks/api/useSaleInvoices";
import { useCreateTransporter, useTransporterOptions } from "@/hooks/api/useTransporters";
import { useGetTeamMembers } from "@/hooks/api/useUsers";
import { useCreateWoContact, useWoContactsByBasicDetail } from "@/hooks/api/useWoContacts";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { cn } from "@/lib/utils";
import { getGstStateNameFromGstin, getPanFromGstin } from "@/utils/gst";
import type { User } from "@/types/api.types";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck, ListChecks, Loader2, Plus, Trash2, Truck } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { InventoryItemCombobox } from "./components/InventoryItemCombobox";
import { TransporterDialog, type TransporterPayload } from "./components/TransporterDialog";
import { WoAddressDialog, type WoAddressPayload } from "./components/WoAddressDialog";
import { WoContactDialog, type WoContactFormPayload } from "./components/WoContactDialog";
import { calculateSaleInvoice } from "./helpers/saleInvoice.calculations";
import { formatCurrency, formatDateForInput, mapSaleInvoiceFormToCreateDTO } from "./helpers/saleInvoice.mapper";
import { buildSaleInvoiceFormSchema, stepOneFields, stepTwoFields, type SaleInvoiceFormValues } from "./helpers/saleInvoice.schema";
import type { ProjectInventoryItem } from "./helpers/saleInvoice.types";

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

const isUnmappedBoqRow = (item: any): boolean =>
    item != null &&
    item.inventoryId == null &&
    (item.purchaseOrderProductId == null || Number(item.purchaseOrderProductId) <= 0);

const getApiErrorMessage = (error: any, fallback: string): string => {
    const data = error?.response?.data;
    const message = data?.message ?? data?.error;
    if (Array.isArray(message)) return message.filter(Boolean).join(", ") || fallback;
    if (typeof message === "string" && message.trim()) return message.trim();
    return fallback;
};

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

export interface SaleInvoiceFormProps {
    mode?: "create" | "edit";
    saleInvoice?: any;
}

const EDITABLE_STATUSES = ["draft", "tl_pending", "accounts_pending", "rejected", "changes_requested"];

export function SaleInvoiceForm({ mode = "create", saleInvoice }: SaleInvoiceFormProps) {
    const navigate = useNavigate();
    const { projectId: projectIdParam } = useParams<{ projectId: string }>();
    const existingInvoice = saleInvoice;
    const isEdit = mode === "edit" && Boolean(existingInvoice);
    const editingDraft = isEdit && existingInvoice?.status === "draft";
    const editingFullAllowed =
        editingDraft || ["tl_pending", "rejected"].includes(existingInvoice?.status ?? "");
    const itemMappingLocked = isEdit && !editingFullAllowed;
    const requireItemMapping = isEdit && !editingDraft;
    const saleInvoiceId = existingInvoice?.id != null ? Number(existingInvoice.id) : undefined;
    const projectId = isEdit ? Number(existingInvoice?.projectId ?? 0) : Number(projectIdParam);

    const { data: overview, isLoading: isProjectLoading } = useProjectOverview(projectId);
    const { data: woBillingData, isLoading: isWoDataLoading } = useWoBillingData(projectId || null);
    const {
        data: itemCodeReadiness,
        isLoading: isItemCodeReadinessLoading,
        refetch: refetchItemCodeReadiness,
    } = useItemCodeReadiness(projectId || null);
    const woBasicDetailId = woBillingData?.woBasicDetailId ?? 0;
    const { data: woContacts = [] } = useWoContactsByBasicDetail(woBasicDetailId);
    const createWoContactMutation = useCreateWoContact();
    const { data: inventoryData, isLoading: isInventoryLoading, isError: isInventoryError } = useProjectInventory(projectId || null);
    const { data: teamMembers = [] } = useGetTeamMembers(0);
    const createSIMutation = useCreateSaleInvoice();
    const updateSIMutation = useUpdateSaleInvoiceFull();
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
    const [qtyErrors, setQtyErrors] = useState<Record<number, string>>({});
    const [qtyInputVersion, setQtyInputVersion] = useState<Record<number, number>>({});

    const formSchema = useMemo(
        () => buildSaleInvoiceFormSchema(requireItemMapping),
        [requireItemMapping],
    );

    const form = useForm<SaleInvoiceFormValues>({
        resolver: zodResolver(formSchema) as any,
        defaultValues: defaultFormValues,
        mode: "onChange",
    });

    const { fields, append, remove, replace } = useFieldArray({
        control: form.control,
        name: "items",
    });

    const fv = form.watch();
    const watchedItems = useWatch({ control: form.control, name: "items" });
    const watchedSelectedLineSrNos = useWatch({ control: form.control, name: "selectedLineSrNos" });
    const items = watchedItems ?? fv.items ?? [];
    const selectedLineSrNos = watchedSelectedLineSrNos ?? fv.selectedLineSrNos ?? [];
    const selectedBillingAddressId = fv.selectedBillingAddressId ?? "";
    const selectedShippingAddressId = fv.selectedShippingAddressId ?? "";
    const transporterId = fv.transporterId ?? "";
    const selectedProjectManagerId = fv.selectedProjectManagerId ?? "";
    const activeTeamMembers = useMemo(() => teamMembers.filter((user: User) => user.isActive), [teamMembers]);

    useEffect(() => {
        if (!isEdit || !existingInvoice) return;
        const si = existingInvoice;
        const matchedManager = activeTeamMembers.find(
            (member: User) =>
                (si.projectManagerEmail && member.email === si.projectManagerEmail) ||
                (si.projectManagerName && member.name === si.projectManagerName),
        );
        const invoiceItems = (si.items ?? []).map((item: any) => {
            const stock = item.inventoryId != null
                ? (inventoryData?.items ?? []).find((row) => Number(row.id) === Number(item.inventoryId))
                : undefined;
            const boq = (woBillingData?.billingBoq ?? []).find(
                (row) => Number(row.srNo) === Number(item.lineItemSrNo),
            );
            return {
            id: item.id != null ? Number(item.id) : undefined,
            lineItemSrNo: Number(item.lineItemSrNo ?? 0),
            purchaseOrderProductId:
                item.purchaseOrderProductId != null
                    ? Number(item.purchaseOrderProductId)
                    : item.inventoryId != null
                      ? Number(item.inventoryId)
                      : undefined,
            inventoryId: item.inventoryId != null ? Number(item.inventoryId) : undefined,
            itemDescription: item.itemDescription || boq?.itemDescription || stock?.itemName || "Item",
            itemCode: item.itemCode || stock?.itemCode || boq?.itemCode || "",
            qty: Number(item.quantity ?? 0),
            conversionFactor: Number(item.conversionFactor ?? 1),
            isBillable: item.isBillable !== false,
            inventoryQuantity: item.inventoryQuantity != null ? Number(item.inventoryQuantity) : undefined,
            inventoryUnit: item.inventoryUnit || undefined,
            rate: Number(item.rate ?? 0),
            gstRate: Number(item.gstRate ?? 0),
            discountPercent: Number(item.discountPercent ?? 0),
            unit: item.unit || undefined,
            hsnSac: item.hsnSac || stock?.hsn || boq?.hsnSac || undefined,
            };
        });
        const selectedSrNos: number[] = Array.from(
            new Set<number>(invoiceItems.map((item: any) => Number(item.lineItemSrNo))),
        );
        form.reset({
            ...defaultFormValues,
            invoiceDate: si.invoiceDate ? formatDateForInput(si.invoiceDate) : defaultFormValues.invoiceDate,
            selectedProjectManagerId: matchedManager ? String(matchedManager.id) : "",
            projectManagerName: si.projectManagerName || "",
            projectManagerPhone: si.projectManagerPhone || "",
            projectManagerEmail: si.projectManagerEmail || "",
            selectedLineSrNos: selectedSrNos.length > 0 ? selectedSrNos : [0],
            billingCustomerName: si.billingCustomerName || "",
            billingAddress: si.billingAddress || "",
            billingGst: si.billingGst || "",
            billingPin: si.billingPin || "",
            billingStateName: si.billingStateName || "",
            billingPlaceOfSupply: si.billingPlaceOfSupply || "",
            billingContactPerson: si.billingContactPerson || "",
            billingPhone: si.billingPhone || "",
            billingEmail: si.billingEmail || "",
            billingPanNo: si.billingPanNo || "",
            selectedBillingAddressId: si.billingAddressId != null ? String(si.billingAddressId) : "",
            shippingCustomerName: si.shippingCustomerName || "",
            shippingAddress: si.shippingAddress || "",
            shippingGst: si.shippingGst || "",
            shippingPin: si.shippingPin || "",
            shippingStateName: si.shippingStateName || "",
            shippingPlaceOfSupply: si.shippingPlaceOfSupply || "",
            shippingContactPerson: si.shippingContactPerson || "",
            shippingPhone: si.shippingPhone || "",
            shippingPanNo: si.shippingPanNo || "",
            selectedShippingAddressId: si.shippingAddressId != null ? String(si.shippingAddressId) : "",
            transporterId: si.transporterId != null ? String(si.transporterId) : "",
            transportVia: si.transportVia || "",
            dispatchFromName: si.dispatchFromName || "",
            dispatchFromAddress: si.dispatchFromAddress || "",
            dispatchFromGst: si.dispatchFromGst || "",
            dispatchVehicleNo: si.dispatchVehicleNo || "",
            dispatchLrNo: si.dispatchLrNo || "",
            freight: Number(si.freight ?? 0),
            otherCharges: Number(si.otherCharges ?? 0),
            roundOff: Number(si.roundOff ?? 0),
            remarks: si.remarks || "",
            items: invoiceItems,
        });
    }, [isEdit, existingInvoice, activeTeamMembers, inventoryData, woBillingData, editingDraft, form]);

    const hasBoq = (woBillingData?.billingBoq?.length ?? 0) > 0;
    const boqRows = woBillingData?.billingBoq ?? [];

    const inventoryItems = useMemo<ProjectInventoryItem[]>(
        () =>
            (inventoryData?.items ?? [])
                .map((stock) => ({
                    id: Number(stock.id),
                    inventoryId: Number(stock.id),
                    purchaseOrderProductId: stock.sourcePoProductId == null ? null : Number(stock.sourcePoProductId),
                    poId: stock.sourcePoId == null ? 0 : Number(stock.sourcePoId),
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
                .filter((stock) => stock.remainingQty > 0),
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

    const calculations = calculateSaleInvoice(items, boqRows);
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
        const stateName = getGstStateNameFromGstin(gstin);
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

    const readinessBlocked = !isEdit && Boolean(itemCodeReadiness && itemCodeReadiness.missingBoqItems.length > 0);
    const hasPoReadinessWarnings = Boolean(itemCodeReadiness && itemCodeReadiness.missingPoItems.length > 0);
    const showReadinessBanner = !isEdit && Boolean(itemCodeReadiness && (readinessBlocked || hasPoReadinessWarnings));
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
            if (!current.includes(srNo)) {
                form.setValue("selectedLineSrNos", [...current, srNo]);
                const boq = boqRows.find((row) => Number(row.srNo) === Number(srNo));
                const rows = (form.getValues("items") as any[]) || [];
                if (boq && !rows.some((it) => Number(it?.lineItemSrNo) === Number(srNo))) {
                    const qty = Number(boq.quantity || 0);
                    append({
                        lineItemSrNo: Number(srNo),
                        itemDescription: boq.itemDescription || "BOQ Item",
                        itemCode: boq.itemCode || "",
                        qty,
                        isBillable: true,
                        conversionFactor: 1,
                        inventoryUnit: boq.unit || undefined,
                        rate: Number(boq.rate || 0),
                        gstRate: Number(boq.gstRate || 0),
                        discountPercent: 0,
                        purchaseOrderProductId: undefined,
                        inventoryId: undefined,
                        unit: boq.unit || undefined,
                        hsnSac: boq.hsnSac || undefined,
                    } as any);
                }
            }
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
        const itemCode = (item.itemCode || boq?.itemCode || "").trim();
        const hsnSac = (item.hsnSac || boq?.hsnSac || "").trim();
        const existingRows = form.getValues("items") as any[];
        const placeholderRow = boq
            ? existingRows.find((it) => Number(it?.lineItemSrNo) === srNo && isUnmappedBoqRow(it))
            : undefined;
        const existingDiscount = existingRows.find(
            (it) => Number(it?.lineItemSrNo) === srNo,
        )?.discountPercent;
        const primaryRow = boq
            ? existingRows.find(
                  (it) =>
                      Number(it?.lineItemSrNo) === srNo &&
                      it?.isBillable !== false &&
                      !isUnmappedBoqRow(it),
              )
            : undefined;
        const isComponent = Boolean(boq && primaryRow);
        const preservedRate = Number(
            placeholderRow?.rate ?? primaryRow?.rate ?? (boq ? Number(boq.rate || 0) : item.rate),
        );
        const defaultInvoiceQty = isComponent
            ? Number(primaryRow?.qty ?? boq?.quantity ?? 0)
            : boq
              ? Math.min(
                    Number(placeholderRow?.qty ?? boq.quantity ?? 0),
                    item.remainingQty,
                    Number(boq.quantity || 0),
                )
              : item.remainingQty;
        const remainingRows = placeholderRow
            ? existingRows.filter(
                  (it) =>
                      !(
                          Number(it?.lineItemSrNo) === srNo &&
                          isUnmappedBoqRow(it)
                      ),
              )
            : existingRows;
        replace([
            ...remainingRows,
            {
                lineItemSrNo: srNo,
                itemDescription: boq?.itemDescription ?? item.description,
                itemCode,
                qty: defaultInvoiceQty,
                isBillable: !isComponent,
                conversionFactor: 1,
                inventoryUnit: item.unit || "NOS",
                rate: preservedRate,
                gstRate: boq ? Number(boq.gstRate || 0) : item.gstRate,
                discountPercent: Number(existingDiscount) || 0,
                purchaseOrderProductId: Number(item.purchaseOrderProductId ?? item.id),
                inventoryId: Number(item.id),
                unit: boq?.unit || item.unit || "NOS",
                hsnSac: hsnSac || undefined,
            } as any,
        ]);
        void form.trigger([...stepOneFields]);
    };

    const goNext = async () => {
        if (step === 1) {
            const values = form.getValues();
            const hasSelection = values.items.length > 0 || (hasBoq && values.selectedLineSrNos.length > 0);
            if (!hasSelection) {
                toast.error(
                    hasBoq
                        ? "Select at least one BOQ item or map an inventory item before continuing."
                        : "Map at least one inventory item before continuing.",
                );
                return;
            }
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
        const displayName = contact.name || contact.email || `Contact ${contact.id}`;

        if (side === "billing") {
            setBillingContactId(String(contact.id));
            form.setValue("billingContactPerson", displayName, { shouldDirty: true, shouldValidate: true });
            form.setValue("billingPhone", phone);
            form.setValue("billingEmail", contact.email || "");
        } else {
            setShippingContactId(String(contact.id));
            form.setValue("shippingContactPerson", displayName, { shouldDirty: true, shouldValidate: true });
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

    const handleCreate = async (values: SaleInvoiceFormValues, saveAsDraft: boolean) => {
        if (!saveAsDraft && editingDraft && values.items.length === 0) {
            toast.error("Map at least one PO or inventory item before submitting for review.");
            setStep(1);
            return;
        }
        try {
            const siData = mapSaleInvoiceFormToCreateDTO(values, projectId, woBillingData?.woDetailId);
            siData.asDraft = saveAsDraft;
            if (saveAsDraft && hasBoq) {
                const mappedSrNos = new Set(siData.items.map((item) => Number(item.lineItemSrNo)));
                for (const srNo of values.selectedLineSrNos) {
                    if (mappedSrNos.has(Number(srNo))) continue;
                    const boq = boqRows.find((row) => Number(row.srNo) === Number(srNo));
                    if (!boq) continue;
                    siData.items.push({
                        lineItemSrNo: Number(srNo),
                        purchaseOrderProductId: null,
                        inventoryId: undefined,
                        conversionFactor: 1,
                        isBillable: true,
                        itemDescription: boq.itemDescription || "BOQ Item",
                        qty: Number(boq.quantity || 0),
                        rate: Number(boq.rate || 0),
                        gstRate: Number(boq.gstRate || 0),
                        discountPercent: 0,
                        unit: boq.unit || undefined,
                        hsnSac: boq.hsnSac || undefined,
                    });
                }
            }
            const result = isEdit
                ? await updateSIMutation.mutateAsync({ id: saleInvoiceId!, ...siData })
                : await createSIMutation.mutateAsync(siData);
            if (result.pdfGeneration?.status === "failed") {
                toast.error(`Sale Invoice #${result.invoiceNumber} was saved, but PDF generation failed: ${result.pdfGeneration.message}`);
                navigate(paths.operations.viewSaleInvoice(result.id));
                return;
            }
            toast.success(
                saveAsDraft
                    ? `Sale Invoice #${result.invoiceNumber} saved as Draft.`
                    : isEdit
                      ? `Sale Invoice #${result.invoiceNumber} updated and resubmitted for TL review.`
                      : `Sale Invoice #${result.invoiceNumber} request created with a PDF version.`,
            );
            navigate(isEdit ? paths.operations.viewSaleInvoice(result.id) : paths.operations.saleInvoices);
        } catch (error: any) {
            toast.error(
                getApiErrorMessage(
                    error,
                    `Failed to ${isEdit ? "update" : "create"} sale invoice. Please try again.`,
                ),
            );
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

    const applySchemaErrors = (issues: Array<{ path: (string | number | symbol)[]; message: string }>, fallback: string) => {
        let applied = false;
        for (const issue of issues) {
            const path = issue.path.join(".");
            if (!path) continue;
            form.setError(path as any, { type: "manual", message: issue.message });
            applied = true;
        }
        if (!applied) toast.error(fallback);
    };

    const handleFinalSubmit = () => {
        if (!isEdit || editingDraft) {
            const strict = buildSaleInvoiceFormSchema(true).safeParse(form.getValues());
            if (!strict.success) {
                applySchemaErrors(strict.error.issues, "Please fix the highlighted fields before submitting.");
                toast.error("Map at least one PO or inventory item before submitting for review.");
                const firstKey = strict.error.issues[0]?.path?.[0];
                if (firstKey === "items" || firstKey === "selectedLineSrNos") setStep(1);
                else if (typeof firstKey === "string" && STEP_THREE_ERROR_KEYS.has(firstKey)) setStep(3);
                else setStep(2);
                return;
            }
        }
        form.handleSubmit((values) => handleCreate(values, false), handleCreateError)();
    };

    const handleSaveDraftClick = () => {
        const values = form.getValues();
        const hasDraftSelection =
            values.items.length > 0 ||
            (hasBoq && values.selectedLineSrNos.length > 0);
        if (!hasDraftSelection) {
            toast.error(
                hasBoq
                    ? "Select at least one BOQ item or map an inventory item to save a draft."
                    : "Map at least one inventory item to save a draft.",
            );
            setStep(1);
            return;
        }
        const parsed = buildSaleInvoiceFormSchema(false).safeParse(values);
        if (!parsed.success) {
            applySchemaErrors(parsed.error.issues, "Please fill in all required details before saving the draft.");
            toast.error("Please fill in all required details before saving the draft.");
            return;
        }
        void handleCreate(parsed.data as SaleInvoiceFormValues, true);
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

    const isLoading = isProjectLoading || isWoDataLoading || (!isEdit && isItemCodeReadinessLoading);

    if (isLoading) {
        return (
            <div className="container mx-auto py-6 max-w-6xl">
                <FormSkeleton />
            </div>
        );
    }

    if (isEdit && existingInvoice && !EDITABLE_STATUSES.includes(existingInvoice.status ?? "tl_pending")) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Edit Sale Invoice</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                    <p className="text-sm text-destructive">
                        This sale invoice is in "{existingInvoice.status}" status and cannot be edited. Only pending or rejected invoices can be edited.
                    </p>
                    <Button variant="outline" onClick={() => navigate(-1)}>
                        <ArrowLeft className="mr-2 h-4 w-4" /> Go Back
                    </Button>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle>{isEdit ? "Edit Sale Invoice" : "Request for Sale Invoice"}</CardTitle>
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
                {showReadinessBanner && itemCodeReadiness && (
                    <div className="rounded-lg border border-amber-400 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-200">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-2">
                                <p className="font-semibold">
                                    {readinessBlocked
                                        ? "Sale invoice cannot be created yet"
                                        : "Warning: approved PO items are missing item code or HSN/SAC"}
                                </p>
                                {itemCodeReadiness.missingBoqItems.length > 0 && (
                                    <div className="space-y-1">
                                        <p>
                                            • {itemCodeReadiness.missingBoqItems.length} WO Billing BOQ item
                                            {itemCodeReadiness.missingBoqItems.length > 1 ? "s" : ""} missing Item Master link,
                                            item code, HSN/SAC or unit.
                                        </p>
                                        {itemCodeReadiness.woDetailId != null && (
                                            <Button type="button" size="sm" variant="outline" asChild>
                                                <Link
                                                    to={`/operations/work-order/details/full/${itemCodeReadiness.woDetailId}/edit`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                >
                                                    Open WO Details
                                                </Link>
                                            </Button>
                                        )}
                                    </div>
                                )}
                                {itemCodeReadiness.missingPoItems.length > 0 && (
                                    <p>
                                        Warning: Some approved PO items are missing item code or HSN/SAC.
                                        {!readinessBlocked && " You can still create the invoice."}
                                    </p>
                                )}
                                <p className="text-xs">
                                    {readinessBlocked
                                        ? "Fix the missing WO BOQ details on the linked page, then refresh readiness here before creating the invoice."
                                        : "You can still create the invoice. Update the PO details from the links above when convenient."}
                                </p>
                            </div>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => void refetchItemCodeReadiness()}
                            >
                                Refresh
                            </Button>
                        </div>
                    </div>
                )}
                <StepIndicator current={step} completed={completed} onSelect={goToStep} />
                <Form {...form}>
                    <form onSubmit={onFormSubmit}>
                        {step === 1 && (
                            <div className="space-y-6">
                                {/* BOQ Item List on top of page to choose user to invoice */}
                                <div className="space-y-3">
                                    <div>
                                        <h4 className="font-semibold text-base text-primary flex items-center gap-2">
                                            {hasBoq ? "Line Items From Work Order BOQ" : "Line Items"}
                                        </h4>
                                    </div>
                                    {hasBoq && (
                                        <div className="rounded-md border overflow-hidden">
                                            <Table>
                                                <TableHeader>
                                                    <TableRow>
                                                        <TableHead className="w-[5%]"></TableHead>
                                                        <TableHead className="w-[5%]">SR</TableHead>
                                                        <TableHead className="w-[26%]">Description</TableHead>
                                                        <TableHead className="w-[10%] text-right">Quantity</TableHead>
                                                        <TableHead className="w-[8%]">Unit</TableHead>
                                                        <TableHead className="w-[10%] text-right">Rate</TableHead>
                                                        <TableHead className="w-[7%] text-right">GST %</TableHead>
                                                        <TableHead className="w-[7%] text-right">GST Amount</TableHead>
                                                        <TableHead className="w-[7%] text-right">Total</TableHead>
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
                                                                        disabled={itemMappingLocked}
                                                                        onCheckedChange={(v) => {
                                                                            if (!itemMappingLocked) toggleLine(b.srNo, v === true);
                                                                        }}
                                                                    />
                                                                </TableCell>
                                                                <TableCell className="font-mono text-sm">{b.srNo}</TableCell>
                                                                <TableCell className="text-xs whitespace-normal [overflow-wrap:anywhere]">{b.itemDescription}</TableCell>
                                                                <TableCell className="text-right">{b.quantity}</TableCell>
                                                                <TableCell>{b.unit || "—"}</TableCell>
                                                                <TableCell className="text-right">{formatCurrency(rate)}</TableCell>
                                                                <TableCell className="text-right">{gstRate}%</TableCell>
                                                                <TableCell className="text-right">{formatCurrency(Number(b.gstAmount))}</TableCell>
                                                                <TableCell className="text-right">{formatCurrency(Number(b.totalAmount))}</TableCell>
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

                                {/* Item Mapping: BOQ to Inventory */}
                                <div className="space-y-4">
                                    {groups.map((g) => {
                                        return (
                                        <div key={g.srNo} className="rounded-lg border p-4 space-y-3">
                                            <h5 className="font-semibold text-sm">
                                                {hasBoq ? `Line ${g.srNo}` : "Mapped Items"}
                                                {g.boq ? ` — ${g.boq.itemDescription}` : ""}
                                            </h5>
                                            
                                            {/* Inventory Item List for choose to invoice */}
                                            {!itemMappingLocked && (
                                                <div className="space-y-1.5">
                                                    <label className="text-sm font-medium">Add PO inventory item</label>
                                                    <InventoryItemCombobox
                                                        items={availableInventory}
                                                        onSelect={(inv) => appendToLine(g.srNo, inv)}
                                                        disabled={availableInventory.length === 0}
                                                        placeholder={
                                                            isInventoryLoading
                                                                ? "Loading inventory..."
                                                                : isInventoryError
                                                                  ? "Failed to load inventory"
                                                                  : availableInventory.length === 0
                                                                    ? "No available inventory stock"
                                                                    : "Choose an item to add..."
                                                        }
                                                    />
                                                </div>
                                            )}

                                            <div className="rounded-md border overflow-hidden">
                                                <Table>
                                                    <TableHeader>
                                                        <TableRow>
                                                            <TableHead className="w-[4%]">#</TableHead>
                                                            <TableHead className={hasBoq ? "w-[26%]" : "w-[44%]"}>Description</TableHead>
                                                            <TableHead className="w-[10%]">HSN/SAC</TableHead>
                                                            {/* <TableHead className="w-[7%] text-right">BOQ Qty</TableHead> */}
                                                            <TableHead className="w-[8%] text-right">{hasBoq ? "Invoice Qty *" : "Qty *"}</TableHead>
                                                            <TableHead className="w-[11%] text-right">Conversion</TableHead>
                                                            <TableHead className="w-[9%] text-right">Issue Qty</TableHead>
                                                            <TableHead className="w-[9%] text-right">Rate (₹)</TableHead>
                                                            <TableHead className="w-[7%] text-right">GST %</TableHead>
                                                            {/* <TableHead className="w-[7%] text-right">Disc %</TableHead>
                                                            <TableHead className="w-[8%] text-right">Disc Amt</TableHead> */}
                                                            <TableHead className="w-[11%] text-right">Amount</TableHead>
                                                            <TableHead className="w-[4%]"></TableHead>
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        
                                                        {g.indexes.length === 0 && (
                                                            <TableRow>
                                                                <TableCell
                                                                    colSpan={hasBoq ? 13 : 8}
                                                                    className="text-center py-6 text-sm text-muted-foreground"
                                                                >
                                                                    No PO items mapped to this line yet.
                                                                </TableCell>
                                                            </TableRow>
                                                        )}
                                                        {g.indexes.map((index, rowIndex) => {
                                                            const item = items[index] ?? {};
                                                            const isDraftBoqRow = isUnmappedBoqRow(item);
                                                            const linkedItem = item.inventoryId
                                                                ? inventoryItems.find((i) => i.id === Number(item.inventoryId))
                                                                : item.purchaseOrderProductId
                                                                  ? inventoryItems.find((i) => i.purchaseOrderProductId === Number(item.purchaseOrderProductId))
                                                                  : undefined;
                                                            const qty = Number(item?.qty ?? 0);
                                                            const conversionFactor = Number(item?.conversionFactor ?? 1);
                                                            const invoiceUnit = item.unit || g.boq?.unit || "";
                                                            const stockUnit = item.inventoryUnit || linkedItem?.unit || item.unit || "";
                                                            const isComponentRow = Boolean(g.boq && item.isBillable === false);
                                                            const unitsDiffer =
                                                                invoiceUnit.trim().toUpperCase() !==
                                                                stockUnit.trim().toUpperCase();
                                                            const showConversion = unitsDiffer || isComponentRow;
                                                            const maxByBoq = g.boq ? Number(g.boq.quantity || 0) : Infinity;
                                                            const maxByStock =
                                                                linkedItem && conversionFactor > 0
                                                                    ? linkedItem.remainingQty / conversionFactor
                                                                    : Infinity;
                                                            const maxInvoiceQty = Math.max(0, Math.min(maxByBoq, maxByStock));
                                                            const maxInvoiceQtyLabel = Number.isFinite(maxInvoiceQty)
                                                                ? Number(maxInvoiceQty.toFixed(4))
                                                                : null;
                                                            const rate = Number(item?.rate ?? g.boq?.rate ?? 0);
                                                            const issueQty = qty * conversionFactor;
                                                            const boqRate = g.boq ? Number(g.boq.rate || 0) : null;
                                                            const boqAmount = issueQty * rate;
                                                            const rowCalc = calculations.rowCalcs.get(index);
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
                                                                    {/* {hasBoq && <TableCell />} */}
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        {isComponentRow ? (
                                                                            <div className="pt-2 text-right text-xs text-muted-foreground">
                                                                                Component
                                                                                <p className="text-[10px]">
                                                                                    uses parent BOQ qty
                                                                                </p>
                                                                            </div>
                                                                        ) : (
                                                                            <FieldWrapper
                                                                                control={form.control}
                                                                                name={`items.${index}.qty` as any}
                                                                                label=""
                                                                            >
                                                                                {(fieldProps) => (
                                                                                    <div className="space-y-1">
                                                                                        <NumberInput
                                                                                            key={`qty-${fields[index]?.id ?? index}-${qtyInputVersion[index] ?? 0}`}
                                                                                            value={fieldProps.value}
                                                                                            onChange={(v) => {
                                                                                                const next = Number(v ?? 0);
                                                                                                const issueQty = next * conversionFactor;
                                                                                                const overBoq = !isDraftBoqRow && g.boq && next > Number(g.boq.quantity || 0);
                                                                                                const overStock = !isDraftBoqRow && linkedItem && issueQty > linkedItem.remainingQty;

                                                                                                if (overBoq || overStock) {
                                                                                                    const maxLabel =
                                                                                                        maxInvoiceQtyLabel != null
                                                                                                            ? ` (max ${maxInvoiceQtyLabel}${invoiceUnit ? ` ${invoiceUnit}` : ""})`
                                                                                                            : "";
                                                                                                    const message = overBoq
                                                                                                        ? `Invoice quantity cannot exceed BOQ quantity${maxLabel}`
                                                                                                        : `Issue quantity cannot exceed available inventory (${linkedItem!.remainingQty} ${stockUnit})${maxLabel}`;
                                                                                                    setQtyErrors((prev) => ({ ...prev, [index]: message }));
                                                                                                    setQtyInputVersion((prev) => ({
                                                                                                        ...prev,
                                                                                                        [index]: (prev[index] ?? 0) + 1,
                                                                                                    }));
                                                                                                    toast.error(message);
                                                                                                    return;
                                                                                                }

                                                                                                setQtyErrors((prev) => {
                                                                                                    if (!(index in prev)) return prev;
                                                                                                    const nextErrors = { ...prev };
                                                                                                    delete nextErrors[index];
                                                                                                    return nextErrors;
                                                                                                });
                                                                                                fieldProps.onChange(next > 0 ? next : null);
                                                                                                for (const otherIndex of g.indexes) {
                                                                                                    if (
                                                                                                        otherIndex !== index &&
                                                                                                        (items[otherIndex] as any)?.isBillable === false
                                                                                                    ) {
                                                                                                        form.setValue(
                                                                                                            `items.${otherIndex}.qty` as any,
                                                                                                            next,
                                                                                                            { shouldDirty: true, shouldValidate: true },
                                                                                                        );
                                                                                                    }
                                                                                                }
                                                                                            }}
                                                                                            min={0}
                                                                                            step={0.01}
                                                                                            placeholder="0"
                                                                                            className="h-9 text-right"
                                                                                        />
                                                                                        {isDraftBoqRow && g.boq ? (
                                                                                            <p className="text-[10px] text-right text-muted-foreground">
                                                                                                BOQ Qty: {g.boq.quantity}{" "}
                                                                                                {invoiceUnit}
                                                                                            </p>
                                                                                        ) : maxInvoiceQtyLabel != null && (
                                                                                            <p className="text-[10px] text-right text-muted-foreground">
                                                                                                Max: {maxInvoiceQtyLabel}{" "}
                                                                                                {invoiceUnit}
                                                                                            </p>
                                                                                        )}
                                                                                        {qtyErrors[index] && (
                                                                                            <p className="text-[10px] text-right text-destructive">
                                                                                                {qtyErrors[index]}
                                                                                            </p>
                                                                                        )}
                                                                                    </div>
                                                                                )}
                                                                            </FieldWrapper>
                                                                        )}
                                                                    </TableCell>
                                                                    {hasBoq && (
                                                                        <TableCell className="p-1 align-top pt-2">
                                                                            {showConversion ? (
                                                                                <div className="space-y-1">
                                                                                    <FieldWrapper
                                                                                        control={form.control}
                                                                                        name={`items.${index}.conversionFactor` as any}
                                                                                        label=""
                                                                                    >
                                                                                        {(factorProps) => (
                                                                                            <NumberInput
                                                                                                value={factorProps.value}
                                                                                                onChange={(v) => {
                                                                                                    const nextFactor = Number(v ?? 0);
                                                                                                    if (!Number.isFinite(nextFactor) || nextFactor <= 0) return;
                                                                                                    if (linkedItem && qty * nextFactor > linkedItem.remainingQty) {
                                                                                                        toast.error(
                                                                                                            `Issue quantity cannot exceed available inventory (${linkedItem.remainingQty} ${stockUnit})`,
                                                                                                        );
                                                                                                        return;
                                                                                                    }
                                                                                                    factorProps.onChange(nextFactor);
                                                                                                }}
                                                                                                min={0.000001}
                                                                                                step={1}
                                                                                                placeholder="1"
                                                                                                className="h-9 text-right"
                                                                                            />
                                                                                        )}
                                                                                    </FieldWrapper>
                                                                                    <p className="text-[10px] text-right text-muted-foreground">
                                                                                        {isComponentRow
                                                                                            ? `${conversionFactor} ${stockUnit} per 1 ${invoiceUnit || "BOQ"}`
                                                                                            : `1 ${invoiceUnit || "BOQ"} = ${conversionFactor} ${stockUnit}`}
                                                                                    </p>
                                                                                </div>
                                                                            ) : (
                                                                                <div className="pt-2 text-right text-xs text-muted-foreground">
                                                                                    1 : 1
                                                                                </div>
                                                                            )}
                                                                        </TableCell>
                                                                    )}
                                                                    {hasBoq && (
                                                                        <TableCell className="align-top pt-4 text-right text-sm">
                                                                            {qty * conversionFactor} {stockUnit}
                                                                        </TableCell>
                                                                    )}
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        <FieldWrapper
                                                                            control={form.control}
                                                                            name={`items.${index}.rate` as any}
                                                                            label=""
                                                                        >
                                                                            {(fieldProps) => (
                                                                                <div className="space-y-1">
                                                                                    <NumberInput
                                                                                        value={fieldProps.value}
                                                                                        onChange={fieldProps.onChange}
                                                                                        min={0}
                                                                                        step={0.01}
                                                                                        placeholder="0"
                                                                                        className="h-9 text-right"
                                                                                    />
                                                                                    {hasBoq && boqRate != null && (
                                                                                        <p className="text-[10px] text-right text-muted-foreground">
                                                                                            BOQ: {formatCurrency(boqRate)}
                                                                                        </p>
                                                                                    )}
                                                                                </div>
                                                                            )}
                                                                        </FieldWrapper>
                                                                    </TableCell>
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        {hasBoq ? (
                                                                            <div className="pt-2 text-right text-sm">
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
                                                                    <TableCell colSpan={3} className="p-1 text-right align-top pt-4 font-medium">
                                                                        {hasBoq
                                                                            ? issueQty > 0 && rate > 0
                                                                                ? formatCurrency(boqAmount)
                                                                                : "-"
                                                                            : qty > 0 && rate > 0
                                                                              ? formatCurrency(rowAmount)
                                                                              : "-"}
                                                                    </TableCell>
                                                                    <TableCell className="p-1 align-top pt-2">
                                                                        {!itemMappingLocked && (
                                                                            <Button
                                                                                type="button"
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-8 w-8 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100"
                                                                                onClick={() => remove(index)}
                                                                            >
                                                                                <Trash2 className="h-4 w-4" />
                                                                            </Button>
                                                                        )}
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

                                <div className="flex flex-col items-end gap-1 mr-0 md:mr-10">
                                    <div className="hidden">
                                        <span>Gross</span><span>{formatCurrency(totals.gross)}</span>
                                    </div>
                                    <div className="text-red-500 hidden">
                                        <span>Discount</span><span>-{formatCurrency(totals.discount)}</span>
                                    </div>
                                    <div className="flex justify-between gap-4 w-72">
                                        <span>Subtotal (Pre-GST)</span><span>{formatCurrency(totals.subtotal)}</span>
                                    </div>
                                    <div className="flex justify-between gap-4 w-72">
                                        <span>GST Amount</span><span>{formatCurrency(totals.totalGst)}</span>
                                    </div>
                                    <div className="border-t border-gray-300 pt-2 text-green-500 flex justify-between gap-4 w-72">
                                        <span>Total</span><span>{formatCurrency(totals.subtotal + totals.totalGst)}</span>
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
                                        label={<>Invoice Date <span className="text-destructive">*</span></>}
                                    >
                                        {(field) => <DateInput value={field.value} onChange={field.onChange} />}
                                    </FieldWrapper>
                                </div>

                                <div className="border rounded-lg border-dashed p-4 space-y-4">
                                    <h3 className="text-lg font-semibold flex items-center gap-2">
                                        Project Manager
                                    </h3>
                                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
                                        <SelectField
                                            control={form.control}
                                            name="selectedProjectManagerId"
                                            label={<>Project Manager <span className="text-destructive">*</span></>}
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
                                                Billing Addresses from WO Details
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
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                                            <FieldWrapper
                                                control={form.control}
                                                name="billingCustomerName"
                                                label={<>Customer Name <span className="text-destructive">*</span></>}
                                            >
                                                {(field) => <Input {...field} placeholder="Enter customer name" />}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="billingAddress"
                                                label={<>Address <span className="text-destructive">*</span></>}
                                            >
                                                {(field) => {
                                                    const length = String(field.value ?? "").length;
                                                    return (
                                                        <div className="space-y-1">
                                                            <Textarea
                                                                {...field}
                                                                placeholder="Enter billing address"
                                                                rows={3}
                                                            />
                                                            <p
                                                                className={cn(
                                                                    "text-right text-xs",
                                                                    length > 100
                                                                        ? "text-destructive"
                                                                        : "text-muted-foreground",
                                                                )}
                                                            >
                                                                {length}/100
                                                            </p>
                                                        </div>
                                                    );
                                                }}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="billingGst"
                                                label={<>GST Number <span className="text-destructive">*</span></>}
                                            >
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="27ABCDE1234F1Z5"
                                                        maxLength={15}
                                                        onChange={(e) => {
                                                            const gstin = e.target.value.toUpperCase();
                                                            field.onChange(gstin);
                                                            prefillGstState("billing", gstin);
                                                        }}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="billingPin" label={<>PIN Code <span className="text-destructive">*</span></>}>
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="110044"
                                                        inputMode="numeric"
                                                        maxLength={6}
                                                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="billingStateName" label={<>State Name <span className="text-destructive">*</span></>}>
                                                {(field) => <Input {...field} placeholder="State name" />}
                                            </FieldWrapper>
                                            <div className="space-y-2">
                                                <label className="text-sm font-medium">
                                                    Contact Person <span className="text-destructive">*</span>
                                                </label>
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
                                            <FieldWrapper control={form.control} name="billingPhone" label="Phone Number">
                                                {(field) => <Input {...field} type="tel" inputMode="numeric" placeholder="+91 9876543210" />}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="billingEmail"
                                                label="Email Address"
                                            >
                                                {(field) => <Input {...field} type="email" placeholder="billing@example.com" />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="billingPanNo" label="PAN Number">
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="ABCDE1234F"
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
                                                Shipping Addresses from WO Details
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
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                                            <FieldWrapper
                                                control={form.control}
                                                name="shippingCustomerName"
                                                label={<>Customer Name <span className="text-destructive">*</span></>}
                                            >
                                                {(field) => <Input {...field} placeholder="Enter customer name" />}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="shippingAddress"
                                                label={<>Address <span className="text-destructive">*</span></>}
                                            >
                                                {(field) => {
                                                    const length = String(field.value ?? "").length;
                                                    return (
                                                        <div className="space-y-1">
                                                            <Textarea
                                                                {...field}
                                                                placeholder="Enter shipping address"
                                                                rows={3}
                                                            />
                                                            <p
                                                                className={cn(
                                                                    "text-right text-xs",
                                                                    length > 100
                                                                        ? "text-destructive"
                                                                        : "text-muted-foreground",
                                                                )}
                                                            >
                                                                {length}/100
                                                            </p>
                                                        </div>
                                                    );
                                                }}
                                            </FieldWrapper>
                                            <FieldWrapper
                                                control={form.control}
                                                name="shippingGst"
                                                label={<>GST Number <span className="text-destructive">*</span></>}
                                            >
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="27ABCDE1234F1Z5"
                                                        maxLength={15}
                                                        onChange={(e) => {
                                                            const gstin = e.target.value.toUpperCase();
                                                            field.onChange(gstin);
                                                            prefillGstState("shipping", gstin);
                                                        }}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="shippingPin" label={<>PIN Code <span className="text-destructive">*</span></>}>
                                                {(field) => (
                                                    <Input
                                                        {...field}
                                                        placeholder="110044"
                                                        inputMode="numeric"
                                                        maxLength={6}
                                                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                                    />
                                                )}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="shippingStateName" label={<>State Name <span className="text-destructive">*</span></>}>
                                                {(field) => <Input {...field} placeholder="State name" />}
                                            </FieldWrapper>
                                            <div className="space-y-2">
                                                <label className="text-sm font-medium">
                                                    Contact Person <span className="text-destructive">*</span>
                                                </label>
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
                                                        placeholder="ABCDE1234F"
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
                                            <FieldWrapper control={form.control} name="dispatchVehicleNo" label="Vehicle No.">
                                                {(field) => <Input {...field} placeholder="Vehicle number" />}
                                            </FieldWrapper>
                                            <FieldWrapper control={form.control} name="dispatchLrNo" label="LR No.">
                                                {(field) => <Input {...field} placeholder="LR number" />}
                                            </FieldWrapper>
                                        </div>
                                    </div>
                                    <div className="border rounded-lg border-dashed p-4">
                                        <h3 className="text-lg font-semibold flex items-center gap-2 mb-1">
                                            Dispatch From <span className="text-sm font-normal text-muted-foreground">(optional)</span>
                                        </h3>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                                            <FieldWrapper control={form.control} name="dispatchFromName" label="Name">
                                                {(field) => <Input {...field} placeholder="Dispatch from name" />}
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
                                            <FieldWrapper control={form.control} name="dispatchFromAddress" label="Address">
                                                {(field) => <Textarea {...field} placeholder="Dispatch from address" rows={2} />}
                                            </FieldWrapper>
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
                                        const groupIssueQty = g.indexes.reduce(
                                            (sum, i) =>
                                                sum +
                                                Number(items[i]?.qty || 0) *
                                                    Number(items[i]?.conversionFactor ?? 1),
                                            0,
                                        );
                                        const invoiceUnit = g.boq?.unit || items[g.indexes[0]]?.unit || "";
                                        const inventoryUnit =
                                            items[g.indexes[0]]?.inventoryUnit ||
                                            items[g.indexes[0]]?.unit ||
                                            "";
                                        const groupDiscount = lineCalc?.discountPercent ?? Number(items[g.indexes[0]]?.discountPercent || 0);
                                        return (
                                        <div key={g.srNo} className="rounded-lg border overflow-hidden">
                                            <div className="bg-muted/50 px-4 py-2 flex items-center justify-between gap-3">
                                                <span className="font-medium text-sm">
                                                    {hasBoq ? `Line ${g.srNo} — ${g.boq?.itemDescription ?? ""}` : "Line Items"}
                                                </span>
                                                <span className="text-sm font-medium">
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
                                                        <TableHead className="w-[9%] text-right">{hasBoq ? "Invoice Qty" : "Qty"}</TableHead>
                                                        {hasBoq && <TableHead className="w-[9%] text-right">Issue Qty</TableHead>}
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
                                                            <TableCell colSpan={hasBoq ? 11 : 7} className="text-center py-4 text-muted-foreground text-sm">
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
                                                            <TableCell className="text-right">{g.boq.quantity}{g.boq.unit ? ` ${g.boq.unit}` : ""}</TableCell>
                                                            <TableCell className="text-right">{groupQty}{invoiceUnit ? ` ${invoiceUnit}` : ""}</TableCell>
                                                            <TableCell className="text-right">{groupIssueQty}{inventoryUnit ? ` ${inventoryUnit}` : ""}</TableCell>
                                                            <TableCell className="text-right">
                                                                {formatCurrency(Number(g.boq.rate || 0))}
                                                            </TableCell>
                                                            <TableCell className="text-right">
                                                                {Number(g.boq.gstRate || 0)}%
                                                            </TableCell>
                                                            <TableCell className="text-right text-muted-foreground">
                                                                {groupDiscount}%
                                                            </TableCell>
                                                            <TableCell className="text-right text-muted-foreground">
                                                                {formatCurrency(lineCalc?.discount ?? 0)}
                                                            </TableCell>
                                                            <TableCell className="text-right font-medium">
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
                                                        const rate = Number(item?.rate ?? g.boq?.rate ?? 0);
                                                        const issueQty =
                                                            qty * Number(item?.conversionFactor ?? 1);
                                                        const boqAmount = issueQty * rate;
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
                                                                <TableCell className="text-right">
                                                                    {hasBoq && item.isBillable === false
                                                                        ? "Component"
                                                                        : `${qty} ${item.unit || g.boq?.unit || ""}`}
                                                                </TableCell>
                                                                {hasBoq && (
                                                                    <TableCell className="text-right">
                                                                        {qty * Number(item?.conversionFactor ?? 1)}{" "}
                                                                        {item.inventoryUnit || linkedItem?.unit || item.unit || ""}
                                                                    </TableCell>
                                                                )}
                                                                <TableCell className="text-right">
                                                                    {formatCurrency(rate)}
                                                                </TableCell>
                                                                <TableCell className="text-right">
                                                                    {Number(item?.gstRate || 0)}%
                                                                </TableCell>
                                                                {hasBoq && (
                                                                    <TableCell className="text-right text-muted-foreground">
                                                                        {discountPercent}%
                                                                    </TableCell>
                                                                )}
                                                                {hasBoq && (
                                                                    <TableCell className="text-right text-muted-foreground">
                                                                        {formatCurrency(rowDiscount)}
                                                                    </TableCell>
                                                                )}
                                                                <TableCell className="text-right font-medium">
                                                                    {formatCurrency(hasBoq ? boqAmount : (rowCalc?.taxable ?? 0))}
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
                                                        disabled={itemMappingLocked}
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
                                                        disabled={itemMappingLocked}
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
                                                        disabled={itemMappingLocked}
                                                        className="text-right"
                                                    />
                                                )}
                                            </FieldWrapper>
                                        </div>
                                        <FieldWrapper control={form.control} name="remarks" label="Remarks">
                                            {(field) => (
                                                <Textarea {...field} placeholder="Any additional notes..." rows={3} disabled={itemMappingLocked} />
                                            )}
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
                                            <span className="font-bold text-lg">{formatCurrency(grandTotal)}</span>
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
                                {(!isEdit || editingDraft) && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={handleSaveDraftClick}
                                        disabled={createSIMutation.isPending || updateSIMutation.isPending}
                                        className="min-w-[140px]"
                                    >
                                        Save Draft
                                    </Button>
                                )}
                                {step < 3 ? (
                                    <Button type="button" onClick={goNext} className="min-w-[160px]">
                                        Continue
                                        <ArrowRight className="ml-2 h-4 w-4" />
                                    </Button>
                                ) : (
                                    <Button
                                        type="button"
                                        onClick={handleFinalSubmit}
                                        disabled={createSIMutation.isPending || updateSIMutation.isPending || readinessBlocked}
                                        className="min-w-[200px]"
                                    >
                                        {(createSIMutation.isPending || updateSIMutation.isPending) && (
                                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        )}
                                        {editingDraft
                                            ? "Submit for Review"
                                            : isEdit
                                              ? "Update & Resubmit"
                                              : "Create Sale Invoice"}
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

export default SaleInvoiceForm;
