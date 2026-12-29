import { createActionColumnRenderer } from "@/components/data-grid/renderers/ActionColumnRenderer";
import { FileUploader } from "@/components/file-upload";
import { Combobox, type SelectOption } from "@/components/form/SelectField";
import type { ActionItem } from "@/components/ui/ActionMenu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import DataTable from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
    usePaymentRequestsList,
    usePaymentRequestTabCounts,
    useRevertPaymentRequestStatus,
    useUpdatePaymentRequestStatus,
    useUploadPaymentInvoiceAfterPayment,
} from "@/hooks/api/useProjectPaymentRequests";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { handleQueryError } from "@/lib/react-query";
import { usePersistentTableState } from "@/hooks/usePersistentTableState";
import { useTeamFilter } from "@/hooks/useTeamFilter";
import { referenceName } from "@/lib/id-utils";
import { PaymentRequestDetailDialog } from "@/modules/operations/payment-requests/components/PaymentRequestDetailDialog";
import { VendorPaymentDetailsDialog } from "@/modules/operations/vendor-dispatch/components/VendorPaymentDetailsDialog";
import type {
    PaymentRequestListSortField,
    PaymentRequestRow,
    PaymentRequestTab,
} from "@/modules/operations/payment-requests/helpers/paymentRequest.types";
import { computeRowTdsDisplay } from "@/modules/operations/payment-requests/helpers/tds-calculator";
import type { ColDef, ValueFormatterParams } from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import { Ban, Banknote, CheckCircle2, Copy, Eye, RotateCcw, Search, Send, Undo2, Upload } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import { PAYMENT_AGAINST_LABELS, STATUS_CONFIG } from "./constants";

const PAYMENT_REQUEST_TABS: { key: PaymentRequestTab; label: string }[] = [
    { key: "po_approval_pending", label: "PO Approval Pending" },
    { key: "pending", label: "Pending" },
    { key: "maker_done", label: "Maker Done" },
    { key: "payment_done", label: "Payment Done" },
    { key: "rejected", label: "Rejected" },
];

// Fixed-expense categories whose Maker Done requires the invoice breakdown.
const BREAKDOWN_FIXED_EXPENSE_TYPES = ["communication", "loan", "professional", "rent"];

const needsMakerDoneBreakdown = (row: PaymentRequestRow | null): boolean =>
    !!row?.fixedExpenseType && BREAKDOWN_FIXED_EXPENSE_TYPES.includes(row.fixedExpenseType.trim().toLowerCase());

// Loan still requires the amount breakdown, but not the invoice upload.
const isLoanMakerDoneType = (row: PaymentRequestRow | null): boolean =>
    row?.fixedExpenseType?.trim().toLowerCase() === "loan";

const needsEmiMakerDoneBreakdown = (row: PaymentRequestRow | null): boolean =>
    row?.fixedExpenseType?.trim().toLowerCase() === "emi";

interface MakerDoneBreakdownForm {
    basic: string;
    gstPct: string;
    gstAmt: string;
    tdsPct: string;
    tdsAmt: string;
    total: string;
}

const EMPTY_BREAKDOWN_FORM: MakerDoneBreakdownForm = {
    basic: "",
    gstPct: "",
    gstAmt: "",
    tdsPct: "",
    tdsAmt: "",
    total: "",
};

interface MakerDoneEmiForm {
    principal: string;
    interest: string;
    tdsPct: string;
}

const EMPTY_EMI_FORM: MakerDoneEmiForm = {
    principal: "",
    interest: "",
    tdsPct: "",
};

const parseAmountInput = (value: string): number | null => {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
};

const formatAmountInput = (value: number): string => (Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2);

const toCents = (value: number): number => Math.round((value + Number.EPSILON) * 100);

/** EMI TDS is always calculated on the Interest component. */
const calculateEmiTdsAmount = (interest: number, tdsPct: number): number =>
    Math.round((toCents(interest) * tdsPct) / 100) / 100;

const SORTABLE_FIELDS: PaymentRequestListSortField[] = [
    "requestNo",
    "projectName",
    "partyName",
    "paymentAgainst",
    "paymentMode",
    "status",
    "requestedByName",
    "createdAt",
];

/** A revert may only go back to a status the request has already passed through. */
const REVERT_TARGETS: Record<string, string[]> = {
    payment_done: ["maker_done", "pending"],
    maker_done: ["pending"],
    rejected: ["pending"],
};

const CombinedPaymentRequestListPage: React.FC = () => {
    const location = useLocation();
    const { teamId } = useTeamFilter();
    const isOperationsSection = location.pathname.includes("/operations/");
    const section = isOperationsSection ? "operations" : "accounts";
    const effectiveTeamId = isOperationsSection ? teamId : null;

    const {
        activeTab,
        setActiveTab,
        search,
        setSearch,
        debouncedSearch,
        pagination,
        setPagination,
        sortModel,
        handleSortChanged,
        handlePageSizeChange,
    } = usePersistentTableState<PaymentRequestTab>({
        storageKey: `payment-requests-${section}`,
        defaultTab: "pending",
        tabParam: "tab",
        defaultPageSize: 50,
    });

    const validActiveTab: PaymentRequestTab = PAYMENT_REQUEST_TABS.some(t => t.key === activeTab)
        ? activeTab
        : "pending";

    useEffect(() => {
        if (validActiveTab !== activeTab) {
            setActiveTab(validActiveTab);
        }
    }, [activeTab, validActiveTab, setActiveTab]);

    const sort = sortModel[0];
    const sortBy = sort && SORTABLE_FIELDS.includes(sort.colId as PaymentRequestListSortField)
        ? (sort.colId as PaymentRequestListSortField)
        : undefined;

    const { data, isLoading, isFetching } = usePaymentRequestsList({
        page: pagination.pageIndex + 1,
        limit: pagination.pageSize,
        search: debouncedSearch || undefined,
        status: validActiveTab,
        section,
        ...(effectiveTeamId ? { teamId: effectiveTeamId } : {}),
        ...(sortBy && sort ? { sortBy, sortOrder: sort.sort } : {}),
    });

    const { data: tabCounts } = usePaymentRequestTabCounts({
        search: debouncedSearch || undefined,
        section,
        ...(effectiveTeamId ? { teamId: effectiveTeamId } : {}),
    });

    const rows = useMemo(() => data?.data ?? [], [data]);
    const totalRows = data?.meta?.total ?? 0;

    const updateStatusMutation = useUpdatePaymentRequestStatus();

    const [viewingId, setViewingId] = useState<number | null>(null);

    const [makerDoneRow, setMakerDoneRow] = useState<PaymentRequestRow | null>(null);
    const [makerDoneAmount, setMakerDoneAmount] = useState("");
    const [makerDoneBreakdown, setMakerDoneBreakdown] = useState<MakerDoneBreakdownForm>(EMPTY_BREAKDOWN_FORM);
    const [makerDoneEmi, setMakerDoneEmi] = useState<MakerDoneEmiForm>(EMPTY_EMI_FORM);
    const [makerDoneInvoiceFiles, setMakerDoneInvoiceFiles] = useState<string[]>([]);
    const [makerDoneError, setMakerDoneError] = useState("");
    const [paymentDoneRow, setPaymentDoneRow] = useState<PaymentRequestRow | null>(null);
    const [paymentDetailsId, setPaymentDetailsId] = useState<number | null>(null);
    const [paymentDetailsFallback, setPaymentDetailsFallback] = useState<PaymentRequestRow | null>(null);
    const paymentDetailsRow = useMemo(() => {
        if (paymentDetailsId == null) return null;
        const row = rows.find(r => r.id === paymentDetailsId) ?? null;
        // Prefer the refetched row, but fall back to the successful update response
        // so a failed list refetch cannot leave the dialog closed with no explanation.
        return row?.status === "payment_done" ? row : paymentDetailsFallback;
    }, [rows, paymentDetailsId, paymentDetailsFallback]);
    const [utrNumber, setUtrNumber] = useState("");
    const [rejectRow, setRejectRow] = useState<PaymentRequestRow | null>(null);
    const [rejectionReason, setRejectionReason] = useState("");

    const [uploadInvoiceRow, setUploadInvoiceRow] = useState<PaymentRequestRow | null>(null);
    const [uploadInvoiceFiles, setUploadInvoiceFiles] = useState<string[]>([]);
    const [uploadInvoiceError, setUploadInvoiceError] = useState("");
    const uploadInvoiceMutation = useUploadPaymentInvoiceAfterPayment();

    const [revertRow, setRevertRow] = useState<PaymentRequestRow | null>(null);
    const [revertStatus, setRevertStatus] = useState("");
    const [revertRemark, setRevertRemark] = useState("");
    const revertMutation = useRevertPaymentRequestStatus();

    const revertStatusOptions: SelectOption[] = useMemo(
        () =>
            (revertRow ? REVERT_TARGETS[revertRow.status] ?? [] : []).map(key => ({
                id: key,
                name: STATUS_CONFIG[key]?.label ?? key,
            })),
        [revertRow],
    );

    const resetMakerDone = useCallback(() => {
        setMakerDoneRow(null);
        setMakerDoneAmount("");
        setMakerDoneBreakdown(EMPTY_BREAKDOWN_FORM);
        setMakerDoneEmi(EMPTY_EMI_FORM);
        setMakerDoneInvoiceFiles([]);
        setMakerDoneError("");
    }, []);

    const handleView = useCallback((row: PaymentRequestRow) => setViewingId(row.id), []);
    const handleMakerDone = useCallback((row: PaymentRequestRow) => {
        setMakerDoneRow(row);
        setMakerDoneAmount("");
        setMakerDoneBreakdown(
            needsMakerDoneBreakdown(row) && row.fixedExpenseAmountType === "fixed"
                ? { ...EMPTY_BREAKDOWN_FORM, total: formatAmountInput(Number(row.amount ?? 0)) }
                : EMPTY_BREAKDOWN_FORM
        );
        setMakerDoneEmi(EMPTY_EMI_FORM);
        setMakerDoneInvoiceFiles([]);
        setMakerDoneError("");
    }, []);
    const handlePaymentDone = useCallback((row: PaymentRequestRow) => { setPaymentDoneRow(row); setUtrNumber(""); }, []);
    const handleReject = useCallback((row: PaymentRequestRow) => { setRejectRow(row); setRejectionReason(""); }, []);

    const handleUploadInvoice = useCallback((row: PaymentRequestRow) => {
        setUploadInvoiceRow(row);
        setUploadInvoiceFiles([]);
        setUploadInvoiceError("");
    }, []);

    const handleRevert = useCallback((row: PaymentRequestRow) => {
        setRevertRow(row);
        setRevertStatus("");
        setRevertRemark("");
    }, []);

    const CATEGORIES_NEED_INVOICE_AFTER_PAYMENT = useMemo(() => new Set([
        'rent', 'software', 'printing_stationary', 'office_maintenance', 'portal_renewal_charges', 'professional_charges',
        'gem_charges',
    ]), []);

    const confirmUploadInvoice = useCallback(async () => {
        if (!uploadInvoiceRow) return;
        if (uploadInvoiceFiles.length === 0) {
            setUploadInvoiceError("Please upload at least one file");
            return;
        }
        try {
            await uploadInvoiceMutation.mutateAsync({ id: uploadInvoiceRow.id, files: uploadInvoiceFiles });
            toast.success("Invoice uploaded successfully.");
            setUploadInvoiceRow(null);
            setUploadInvoiceFiles([]);
            setUploadInvoiceError("");
        } catch {
            toast.error("Failed to upload invoice.");
        }
    }, [uploadInvoiceRow, uploadInvoiceFiles, uploadInvoiceMutation]);

    const makerDoneNeedsBreakdown = needsMakerDoneBreakdown(makerDoneRow);
    const makerDoneNeedsEmi = needsEmiMakerDoneBreakdown(makerDoneRow);
    const makerDoneFixedAmount = makerDoneNeedsBreakdown && makerDoneRow?.fixedExpenseAmountType === "fixed";
    const makerDoneEmiFixedAmount = makerDoneNeedsEmi && makerDoneRow?.fixedExpenseAmountType === "fixed";

    const updateMakerDoneBreakdown = useCallback(
        (field: keyof MakerDoneBreakdownForm, value: string) => {
            setMakerDoneBreakdown((prev) => {
                const next = { ...prev, [field]: value };
                if (field === "total") return next;

                const basic = parseAmountInput(next.basic);
                const basicNum = basic ?? 0;
                if (field === "basic" || field === "gstPct") {
                    const gstPct = parseAmountInput(next.gstPct);
                    if (gstPct != null) next.gstAmt = formatAmountInput((basicNum * gstPct) / 100);
                }
                if (field === "basic" || field === "tdsPct") {
                    const tdsPct = parseAmountInput(next.tdsPct);
                    if (tdsPct != null) next.tdsAmt = formatAmountInput((basicNum * tdsPct) / 100);
                }
                if (basic != null && !makerDoneFixedAmount) {
                    const gstAmt = parseAmountInput(next.gstAmt) ?? 0;
                    const tdsAmt = parseAmountInput(next.tdsAmt) ?? 0;
                    next.total = formatAmountInput(basic + gstAmt - tdsAmt);
                }
                return next;
            });
        },
        [makerDoneFixedAmount],
    );

    const makerDoneBreakdownTotalsReady = (["basic", "gstAmt", "tdsAmt"] as const).every(
        (key) => parseAmountInput(makerDoneBreakdown[key]) != null
    );
    const makerDoneBreakdownTotal =
        (parseAmountInput(makerDoneBreakdown.basic) ?? 0) +
        (parseAmountInput(makerDoneBreakdown.gstAmt) ?? 0) -
        (parseAmountInput(makerDoneBreakdown.tdsAmt) ?? 0);
    const makerDoneFixedTotalMismatch =
        makerDoneFixedAmount &&
        makerDoneBreakdownTotalsReady &&
        Math.round(makerDoneBreakdownTotal * 100) !== Math.round(makerDoneFixedAmount ? Number(makerDoneRow?.amount ?? 0) * 100 : 0);

    const makerDoneInvoiceRequired = makerDoneNeedsBreakdown && !isLoanMakerDoneType(makerDoneRow);
    const makerDoneBreakdownValid =
        !makerDoneNeedsBreakdown ||
        ((!makerDoneInvoiceRequired || makerDoneInvoiceFiles.length > 0) &&
            (["basic", "gstPct", "gstAmt", "tdsPct", "tdsAmt", "total"] as const).every((key) => {
                const num = parseAmountInput(makerDoneBreakdown[key]);
                return num != null && num >= 0;
            }) &&
            !makerDoneFixedTotalMismatch);

    const makerDoneEmiPrincipal = parseAmountInput(makerDoneEmi.principal);
    const makerDoneEmiInterest = parseAmountInput(makerDoneEmi.interest);
    const makerDoneEmiTdsPct = parseAmountInput(makerDoneEmi.tdsPct);
    const makerDoneEmiTdsAmount =
        makerDoneEmiInterest != null &&
        makerDoneEmiInterest >= 0 &&
        makerDoneEmiTdsPct != null &&
        makerDoneEmiTdsPct >= 0
            ? calculateEmiTdsAmount(makerDoneEmiInterest, makerDoneEmiTdsPct)
            : null;
    const makerDoneEmiTotal =
        makerDoneEmiPrincipal != null &&
        makerDoneEmiPrincipal >= 0 &&
        makerDoneEmiInterest != null &&
        makerDoneEmiInterest >= 0 &&
        makerDoneEmiTdsAmount != null
            ? makerDoneEmiPrincipal + makerDoneEmiInterest - makerDoneEmiTdsAmount
            : null;
    const makerDoneEmiFixedTotalMismatch =
        makerDoneEmiFixedAmount &&
        makerDoneEmiTotal != null &&
        toCents(makerDoneEmiTotal) !== toCents(Number(makerDoneRow?.amount ?? 0));
    const makerDoneEmiValid =
        !makerDoneNeedsEmi ||
        (makerDoneEmiPrincipal != null &&
            makerDoneEmiPrincipal >= 0 &&
            makerDoneEmiInterest != null &&
            makerDoneEmiInterest >= 0 &&
            makerDoneEmiTdsPct != null &&
            makerDoneEmiTdsPct >= 0 &&
            makerDoneEmiTdsAmount != null &&
            makerDoneEmiTotal != null &&
            makerDoneEmiTotal >= 0 &&
            !makerDoneEmiFixedTotalMismatch);

    const confirmMakerDone = useCallback(async () => {
        if (!makerDoneRow) return;
        const isBreakdown = needsMakerDoneBreakdown(makerDoneRow);
        const isEmiBreakdown = needsEmiMakerDoneBreakdown(makerDoneRow);

        if (isBreakdown) {
            if (!isLoanMakerDoneType(makerDoneRow) && makerDoneInvoiceFiles.length === 0) {
                setMakerDoneError("Please upload the invoice");
                return;
            }
            const parsed = {
                basicAmount: parseAmountInput(makerDoneBreakdown.basic),
                gstPercentage: parseAmountInput(makerDoneBreakdown.gstPct),
                gstAmount: parseAmountInput(makerDoneBreakdown.gstAmt),
                tdsPercentage: parseAmountInput(makerDoneBreakdown.tdsPct),
                tdsAmount: parseAmountInput(makerDoneBreakdown.tdsAmt),
                totalAmount: parseAmountInput(makerDoneBreakdown.total),
            };
            if (Object.values(parsed).some((v) => v == null || v < 0)) {
                setMakerDoneError("Please fill all amount fields with non-negative numbers");
                return;
            }
            try {
                await updateStatusMutation.mutateAsync({
                    id: makerDoneRow.id,
                    data: {
                        status: "maker_done",
                        basicAmount: parsed.basicAmount as number,
                        gstPercentage: parsed.gstPercentage as number,
                        gstAmount: parsed.gstAmount as number,
                        tdsPercentage: parsed.tdsPercentage as number,
                        tdsAmount: parsed.tdsAmount as number,
                        totalAmount: parsed.totalAmount as number,
                        uploadInvoice: makerDoneInvoiceFiles,
                    },
                });
                resetMakerDone();
            } catch (err) {
                toast.error(handleQueryError(err));
            }
            return;
        }

        if (isEmiBreakdown) {
            const principal = parseAmountInput(makerDoneEmi.principal);
            const interest = parseAmountInput(makerDoneEmi.interest);
            const tdsPct = parseAmountInput(makerDoneEmi.tdsPct);
            if (principal == null || principal < 0 || interest == null || interest < 0 || tdsPct == null || tdsPct < 0) {
                setMakerDoneError("Please fill Principal, Interest and TDS % with non-negative numbers");
                return;
            }
            const tdsAmount = calculateEmiTdsAmount(interest, tdsPct);
            const totalAmount = Math.round((toCents(principal) + toCents(interest) - toCents(tdsAmount))) / 100;
            if (totalAmount < 0) {
                setMakerDoneError("EMI total cannot be negative");
                return;
            }
            try {
                await updateStatusMutation.mutateAsync({
                    id: makerDoneRow.id,
                    data: {
                        status: "maker_done",
                        principalAmount: principal,
                        interestAmount: interest,
                        tdsPercentage: tdsPct,
                        tdsAmount,
                        totalAmount,
                    },
                });
                resetMakerDone();
            } catch (err) {
                toast.error(handleQueryError(err));
            }
            return;
        }

        const isVariableAmount = makerDoneRow.fixedExpenseAmountType === "variable";
        const amountValue = makerDoneAmount.trim();
        if (isVariableAmount && (!amountValue || Number(amountValue) <= 0)) return;

        try {
            await updateStatusMutation.mutateAsync({
                id: makerDoneRow.id,
                data: {
                    status: "maker_done",
                    ...(isVariableAmount ? { amount: Number(amountValue) } : {}),
                },
            });
            resetMakerDone();
        } catch (err) {
            toast.error(handleQueryError(err));
        }
    }, [
        makerDoneRow,
        makerDoneAmount,
        makerDoneBreakdown,
        makerDoneEmi,
        makerDoneInvoiceFiles,
        updateStatusMutation,
        resetMakerDone,
    ]);

    const confirmPaymentDone = useCallback(async () => {
        if (!paymentDoneRow || !utrNumber.trim()) return;
        try {
            const updated = await updateStatusMutation.mutateAsync({
                id: paymentDoneRow.id,
                data: { status: "payment_done", utrNumber: utrNumber.trim() },
            });
            if (paymentDoneRow.purchaseOrderId != null || paymentDoneRow.vendorWorkOrderId != null) {
                setPaymentDetailsFallback({
                    ...paymentDoneRow,
                    ...(updated as Partial<PaymentRequestRow>),
                    status: "payment_done",
                });
                setPaymentDetailsId(paymentDoneRow.id);
            }
            setPaymentDoneRow(null);
            setUtrNumber("");
        } catch (err) {
            toast.error(handleQueryError(err));
        }
    }, [paymentDoneRow, utrNumber, updateStatusMutation]);

    const confirmReject = useCallback(async () => {
        if (!rejectRow || !rejectionReason.trim()) return;
        try { 
            await updateStatusMutation.mutateAsync(
                { 
                    id: rejectRow.id, 
                    data: { status: "rejected", rejectionReason: rejectionReason.trim() } 
                }
            ); 
            setRejectRow(null); setRejectionReason(""); } catch (err) {
            toast.error(handleQueryError(err));
        }
    }, [rejectRow, rejectionReason, updateStatusMutation]);

    /**
     * Reopens a rejected request so it can re-enter the workflow. Revert is only
     * available in Accounts, so this is the maker/operations way back.
     */
    const handleReopen = useCallback(async (row: PaymentRequestRow) => {
        try {
            await updateStatusMutation.mutateAsync({ id: row.id, data: { status: "pending" } });
            toast.success("Payment request reopened");
        } catch (err) {
            toast.error(handleQueryError(err));
        }
    }, [updateStatusMutation]);

    const confirmRevert = useCallback(async () => {
        if (!revertRow || !revertStatus || !revertRemark.trim()) return;
        const fromStatus = revertRow.status;
        try {
            await revertMutation.mutateAsync({
                id: revertRow.id,
                data: { status: revertStatus, remark: `Status Reverted - ${revertRemark.trim()}` },
            });
            toast.success(
                `Payment request reverted from ${STATUS_CONFIG[fromStatus]?.label ?? fromStatus} to ${STATUS_CONFIG[revertStatus]?.label ?? revertStatus}`
            );
            setRevertRow(null);
            setRevertStatus("");
            setRevertRemark("");
        } catch (err) {
            toast.error(handleQueryError(err));
        }
    }, [revertRow, revertStatus, revertRemark, revertMutation]);

    const actions: ActionItem<PaymentRequestRow>[] = useMemo(() => {
        // Requests waiting on PO/VWO approval are read-only everywhere.
        const canAct = (row: PaymentRequestRow) => row.status !== "po_approval_pending";

        return [
            { label: "View Details", icon: <Eye className="h-4 w-4" />, onClick: handleView },
            { label: "Maker Done", icon: <CheckCircle2 className="h-4 w-4" />, onClick: handleMakerDone, visible: (row) => canAct(row) && row.status === "pending" },
            { label: "Payment Done", icon: <Banknote className="h-4 w-4" />, onClick: handlePaymentDone, visible: (row) => canAct(row) && row.status === "maker_done" },
            {
                label: "Send Payment Details",
                icon: <Send className="h-4 w-4" />,
                onClick: (row) => {
                    setPaymentDetailsFallback(null);
                    setPaymentDetailsId(row.id);
                },
                visible: (row) => canAct(row) && row.status === "payment_done" && (row.purchaseOrderId != null || row.vendorWorkOrderId != null),
            },
            {
                label: "Upload Invoice",
                icon: <Upload className="h-4 w-4" />,
                onClick: handleUploadInvoice,
                visible: (row) => canAct(row) && row.status !== "rejected" && (row.fixedExpenseId != null || CATEGORIES_NEED_INVOICE_AFTER_PAYMENT.has(row.paymentAgainst)),
            },
            { label: "Reject", icon: <Ban className="h-4 w-4" />, onClick: handleReject, className: "text-red-600", visible: (row) => canAct(row) && (row.status === "pending" || row.status === "maker_done") },
            { label: "Reopen", icon: <Undo2 className="h-4 w-4" />, onClick: handleReopen, visible: (row) => canAct(row) && row.status === "rejected" },
            {
                label: "Revert",
                icon: <RotateCcw className="h-4 w-4" />,
                onClick: handleRevert,
                visible: (row) => canAct(row) && !isOperationsSection && ["rejected", "payment_done", "maker_done"].includes(row.status),
            },
        ];
    }, [handleView, handleMakerDone, handlePaymentDone, handleUploadInvoice, handleReject, handleReopen, handleRevert, CATEGORIES_NEED_INVOICE_AFTER_PAYMENT, isOperationsSection]);

    const columns = useMemo<ColDef<PaymentRequestRow>[]>(() => [
        {
            field: "requestNo",
            headerName: "Request No",
            sortable: true,
            filter: true,
            width: 260,
            flex: 1,
            cellRenderer: (p: CustomCellRendererProps<PaymentRequestRow>) => (
                <TooltipProvider>
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span>{referenceName(p.value)}</span>
                        </TooltipTrigger>
                        <TooltipContent>{p.value}</TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            ),
        },
        {
            field: "projectName",
            headerName: "Project Name",
            sortable: true,
            filter: true,
            width: 200,
            cellRenderer: ({ value }: CustomCellRendererProps<PaymentRequestRow>) => {
                if (!value) return <span className="text-muted-foreground">Maker Request</span>;
                return <span className="capitalize">{value}</span>;
            },
        },
        { 
            field: "partyName", 
            headerName: "Party Name", 
            sortable: true, 
            filter: true, 
            flex: 1, 
            minWidth: 150,
            cellRenderer: ({ value, data }: CustomCellRendererProps<PaymentRequestRow>) => {
                if (value) {
                    return <span className="capitalize">{value.toLowerCase()}</span>;
                }
                if (!data?.portalLink) return null;
                return (
                    <button
                        type="button"
                        onClick={async () => {
                            await navigator.clipboard.writeText(data?.portalLink ?? "No Link");
                            toast.success(`Portal link copied to clipboard - ${data?.portalLink ?? "No Link"}`);
                        }}
                        className="flex items-center gap-1 text-blue-600 hover:text-blue-800"
                        title={data?.portalLink ?? "No Link"}
                    >
                        <Copy size={16} />
                        <span>Copy Link</span>
                    </button>
                );
            },

        },
        {
            field: "fromAccount",
            headerName: "From Account",
            sortable: true,
            filter: true,
            width: 150,
            cellRenderer: ({ value }: CustomCellRendererProps<PaymentRequestRow>) => (
                <span className="font-mono">{value || "—"}</span>
            ),
        },
        {
            field: "netPayable" as keyof PaymentRequestRow,
            headerName: "Net Payable",
            sortable: false,
            valueGetter: (p) =>
                p.data
                    ? needsMakerDoneBreakdown(p.data) || needsEmiMakerDoneBreakdown(p.data)
                        ? Number(p.data.amount ?? 0)
                        : computeRowTdsDisplay(p.data).netPayable
                    : 0,
            valueFormatter: (p: ValueFormatterParams) => formatINR(p.value),
        },
        {
            field: "paymentAgainst",
            headerName: "Category",
            sortable: true,
            filter: true,
            width: 140,
            valueFormatter: (p: ValueFormatterParams<PaymentRequestRow>) =>
                PAYMENT_AGAINST_LABELS[p.value] || p.value || "-",
        },
        {
            field: "paymentMode",
            headerName: "Mode",
            sortable: true,
            filter: true,
            maxWidth: 80,
            cellRenderer: (p: CustomCellRendererProps<PaymentRequestRow>) => {
                const mode = p.value === 'BANK_TRANSFER' ? "NEFT" : p.value === 'AUTO_DEBIT' ? "Auto Debit" : p.value?.toLowerCase();
                return <span className="capitalize">{mode}</span>;
            },
        },
        {
            field: "status",
            headerName: "Status",
            sortable: true,
            filter: true,
            width: 130,
            cellRenderer: (p: CustomCellRendererProps<PaymentRequestRow>) => {
                const config = STATUS_CONFIG[p.value] || { label: p.value, color: "" };
                return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${config.color}`}>{config.label}</span>;
            },
        },
        {
            field: "requestedByName",
            headerName: "Requested By",
            sortable: true,
            filter: true,
            width: 150,
        },
        {
            field: "createdAt",
            headerName: "Created At",
            sortable: true,
            filter: true,
            width: 130,
            valueFormatter: (p: ValueFormatterParams<PaymentRequestRow>) => formatDateTime(p.value),
        },
        {
            headerName: "",
            filter: false,
            sortable: false,
            cellRenderer: createActionColumnRenderer<PaymentRequestRow>(actions),
            width: 80,
            pinned: "right" as const,
        },
    ], [actions]);

    return (
        <>
            <Card>
                <CardHeader className="pb-4">
                    <div className="flex justify-between items-center gap-2">
                        <CardTitle className="text-base font-semibold">Payment Requests</CardTitle>
                    </div>
                    <CardDescription>{totalRows} request{totalRows !== 1 ? "s" : ""} found</CardDescription>
                    <Tabs value={validActiveTab} onValueChange={(v) => setActiveTab(v as PaymentRequestTab)}>
                        <TabsList className="m-auto mb-0">
                            {PAYMENT_REQUEST_TABS.map((tab) => (
                                <TabsTrigger
                                    key={tab.key}
                                    value={tab.key}
                                    className="data-[state=active]:shadow-md flex items-center gap-1"
                                >
                                    <span className="font-semibold text-sm">{tab.label}</span>
                                    <Badge variant="secondary" className="text-xs">
                                        {tabCounts?.[tab.key] ?? 0}
                                    </Badge>
                                </TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>
                </CardHeader>
                <CardContent className="pt-0">
                    <div className="flex justify-end">
                        <div className="relative mb-4">
                            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="text"
                                placeholder="Search request no, party, project, PO/VWO ..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="pl-8 w-80"
                            />
                        </div>
                    </div>
                    {isLoading ? (
                        <Skeleton className="h-64 w-full rounded-lg" />
                    ) : (
                        <DataTable
                            data={rows}
                            columnDefs={columns}
                            loading={isFetching}
                            manualPagination
                            rowCount={totalRows}
                            paginationState={pagination}
                            onPaginationChange={setPagination}
                            onPageSizeChange={handlePageSizeChange}
                            showTotalCount
                            showLengthChange
                            gridOptions={{
                                domLayout: "autoHeight",
                                onSortChanged: handleSortChanged,
                            }}
                        />
                    )}
                </CardContent>
            </Card>
            {/* View Modal */}
            <PaymentRequestDetailDialog
                viewingId={viewingId}
                onClose={() => setViewingId(null)}
            />


            {/* Maker Done Dialog */}
            <Dialog open={makerDoneRow !== null} onOpenChange={(open) => { if (!open) resetMakerDone(); }}>
                <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Confirm Maker Done</DialogTitle>
                        <DialogDescription>Mark this request as "Maker Done"?</DialogDescription>
                    </DialogHeader>
                    {makerDoneRow &&
                        <div className="space-y-3 py-2">
                            <p><strong>Request No:</strong> {makerDoneRow.requestNo}</p>
                            <p><strong>Party:</strong> {makerDoneRow.partyName}</p>
                            <p><strong>Amount:</strong> {formatINR(makerDoneRow.amount)}</p>
                            {makerDoneNeedsBreakdown ? (
                                <div className="space-y-3 pt-1">
                                    <div className="space-y-1">
                                        <Label>
                                            Upload Invoice
                                            {makerDoneInvoiceRequired && (
                                                <span className="text-destructive"> *</span>
                                            )}
                                        </Label>
                                        <FileUploader
                                            label="Invoice"
                                            context="tender-documents"
                                            value={makerDoneInvoiceFiles}
                                            onChange={(files) => {
                                                setMakerDoneInvoiceFiles(files);
                                                setMakerDoneError("");
                                            }}
                                        />
                                        {!makerDoneInvoiceRequired && (
                                            <p className="text-xs text-muted-foreground">
                                                Optional for Loan.
                                            </p>
                                        )}
                                        {makerDoneInvoiceRequired && makerDoneInvoiceFiles.length === 0 && (
                                            <p className="text-xs text-muted-foreground">
                                                At least one invoice file is required.
                                            </p>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-basic">
                                                Basic Amount (₹) <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-basic"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneBreakdown.basic}
                                                onChange={(e) => updateMakerDoneBreakdown("basic", e.target.value)}
                                                placeholder="0.00"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-gst-pct">
                                                GST % <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-gst-pct"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneBreakdown.gstPct}
                                                onChange={(e) => updateMakerDoneBreakdown("gstPct", e.target.value)}
                                                placeholder="e.g. 18"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-gst-amt">
                                                GST Amount (₹) <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-gst-amt"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneBreakdown.gstAmt}
                                                onChange={(e) => updateMakerDoneBreakdown("gstAmt", e.target.value)}
                                                placeholder="Auto-calculated"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-tds-pct">
                                                TDS % <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-tds-pct"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneBreakdown.tdsPct}
                                                onChange={(e) => updateMakerDoneBreakdown("tdsPct", e.target.value)}
                                                placeholder="e.g. 10"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-tds-amt">
                                                TDS Amount (₹) <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-tds-amt"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneBreakdown.tdsAmt}
                                                onChange={(e) => updateMakerDoneBreakdown("tdsAmt", e.target.value)}
                                                placeholder="Auto-calculated"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-total">
                                                Total (₹) <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-total"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneBreakdown.total}
                                                onChange={(e) => updateMakerDoneBreakdown("total", e.target.value)}
                                                placeholder="Basic + GST − TDS"
                                                readOnly={makerDoneFixedAmount}
                                                className={makerDoneFixedAmount ? "bg-muted" : undefined}
                                            />
                                            {makerDoneFixedAmount && (
                                                <p className="text-xs text-muted-foreground">
                                                    Fixed expense amount (locked).
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    {makerDoneFixedTotalMismatch && makerDoneRow && (
                                        <p className="text-xs text-destructive">
                                            <span className="mr-1 font-semibold">*</span>
                                            Breakdown total {formatINR(makerDoneBreakdownTotal)} does not match the fixed amount{" "}
                                            {formatINR(Number(makerDoneRow.amount ?? 0))}. Adjust Basic / GST / TDS so the
                                            total matches.
                                        </p>
                                    )}
                                    {makerDoneError && (
                                        <p className="text-sm text-destructive">{makerDoneError}</p>
                                    )}
                                </div>
                            ) : makerDoneNeedsEmi ? (
                                <div className="space-y-3 pt-1">
                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-emi-principal">
                                                Principal (₹) <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-emi-principal"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneEmi.principal}
                                                onChange={(e) => {
                                                    setMakerDoneEmi((prev) => ({ ...prev, principal: e.target.value }));
                                                    setMakerDoneError("");
                                                }}
                                                placeholder="0.00"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-emi-interest">
                                                Interest (₹) <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-emi-interest"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneEmi.interest}
                                                onChange={(e) => {
                                                    setMakerDoneEmi((prev) => ({ ...prev, interest: e.target.value }));
                                                    setMakerDoneError("");
                                                }}
                                                placeholder="0.00"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-emi-tds-pct">
                                                TDS % <span className="text-destructive">*</span>
                                            </Label>
                                            <Input
                                                id="maker-emi-tds-pct"
                                                type="number"
                                                min="0"
                                                step="0.01"
                                                value={makerDoneEmi.tdsPct}
                                                onChange={(e) => {
                                                    setMakerDoneEmi((prev) => ({ ...prev, tdsPct: e.target.value }));
                                                    setMakerDoneError("");
                                                }}
                                                placeholder="e.g. 10"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="maker-emi-tds-amt">
                                                TDS Amount (₹)
                                            </Label>
                                            <Input
                                                id="maker-emi-tds-amt"
                                                type="number"
                                                value={
                                                    makerDoneEmiTdsAmount != null
                                                        ? formatAmountInput(makerDoneEmiTdsAmount)
                                                        : ""
                                                }
                                                placeholder="Interest × TDS %"
                                                readOnly
                                                className="bg-muted"
                                            />
                                        </div>
                                        <div className="space-y-1 col-span-2">
                                            <Label htmlFor="maker-emi-total">
                                                Total (₹)
                                            </Label>
                                            <Input
                                                id="maker-emi-total"
                                                type="number"
                                                value={
                                                    makerDoneEmiTotal != null
                                                        ? formatAmountInput(makerDoneEmiTotal)
                                                        : ""
                                                }
                                                placeholder="Principal + Interest − TDS"
                                                readOnly
                                                className="bg-muted"
                                            />
                                            {makerDoneEmiFixedAmount && (
                                                <p className="text-xs text-muted-foreground">
                                                    Fixed expense amount (locked).
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    {makerDoneEmiFixedTotalMismatch && makerDoneRow && makerDoneEmiTotal != null && (
                                        <p className="text-xs text-destructive">
                                            <span className="mr-1 font-semibold">*</span>
                                            EMI total {formatINR(makerDoneEmiTotal)} does not match the fixed amount{" "}
                                            {formatINR(Number(makerDoneRow.amount ?? 0))}. Adjust Principal / Interest / TDS so the
                                            total matches.
                                        </p>
                                    )}
                                    {makerDoneError && (
                                        <p className="text-sm text-destructive">{makerDoneError}</p>
                                    )}
                                </div>
                            ) : makerDoneRow.fixedExpenseAmountType === "variable" && (
                                <div className="space-y-1 pt-2">
                                    <Label htmlFor="maker-done-amount">
                                        Amount (₹) <span className="text-destructive">*</span>
                                    </Label>
                                    <Input
                                        id="maker-done-amount"
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={makerDoneAmount}
                                        onChange={(e) => setMakerDoneAmount(e.target.value)}
                                        placeholder="Enter the actual amount"
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        This fixed expense has a variable amount.
                                    </p>
                                </div>
                            )}
                        </div>
                    }
                    <DialogFooter>
                        <Button variant="outline" onClick={resetMakerDone}>Cancel</Button>
                        <Button
                            onClick={confirmMakerDone}
                            disabled={
                                updateStatusMutation.isPending ||
                                (makerDoneNeedsBreakdown
                                    ? !makerDoneBreakdownValid
                                    : makerDoneNeedsEmi
                                      ? !makerDoneEmiValid
                                      : makerDoneRow?.fixedExpenseAmountType === "variable" &&
                                        (!makerDoneAmount.trim() || Number(makerDoneAmount) <= 0))
                            }
                        >
                            {updateStatusMutation.isPending ? "Updating..." : "Confirm"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Payment Done Dialog */}
            <Dialog open={paymentDoneRow !== null} onOpenChange={(open) => { if (!open) { setPaymentDoneRow(null); setUtrNumber(""); } }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Payment Done</DialogTitle>
                        <DialogDescription>Enter the UTR number to confirm payment completion</DialogDescription>
                    </DialogHeader>
                    {paymentDoneRow &&
                        <div className="space-y-4 py-2">
                            <div className="space-y-1">
                                <p className="text-sm"><strong>Request No:</strong> {paymentDoneRow.requestNo}</p>
                                <p className="text-sm"><strong>Party:</strong> {paymentDoneRow.partyName}</p>
                                <p className="text-sm"><strong>Amount:</strong> {formatINR(paymentDoneRow.amount)}</p>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="utr">UTR Number <span className="text-destructive">*</span></Label>
                                <Input id="utr" value={utrNumber} onChange={(e) => setUtrNumber(e.target.value)} placeholder="e.g. SBIN1234567890" className="font-mono" />
                            </div>
                        </div>
                    }
                    <DialogFooter>
                        <Button variant="outline" onClick={() => { setPaymentDoneRow(null); setUtrNumber(""); }}>Cancel</Button>
                        <Button onClick={confirmPaymentDone} disabled={!utrNumber.trim() || updateStatusMutation.isPending}>{updateStatusMutation.isPending ? "Submitting..." : "Submit"}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <VendorPaymentDetailsDialog
                payment={paymentDetailsRow}
                onClose={() => {
                    setPaymentDetailsId(null);
                    setPaymentDetailsFallback(null);
                }}
            />

            {/* Reject Dialog */}
            <Dialog open={rejectRow !== null} onOpenChange={(open) => { if (!open) { setRejectRow(null); setRejectionReason(""); } }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Reject Request</DialogTitle>
                        <DialogDescription>Provide a reason for rejecting this request</DialogDescription>
                    </DialogHeader>
                    {rejectRow &&
                        <div className="space-y-4 py-2">
                            <div className="space-y-1">
                                <p className="text-sm"><strong>Request No:</strong> {rejectRow.requestNo}</p>
                                <p className="text-sm"><strong>Party:</strong> {rejectRow.partyName}</p>
                                <p className="text-sm"><strong>Amount:</strong> {formatINR(rejectRow.amount)}</p>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="reject-reason">Reason for Rejection <span className="text-destructive">*</span></Label>
                                <Textarea id="reject-reason" value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} placeholder="Explain why this request is rejected..." rows={3} />
                            </div>
                        </div>
                    }
                    <DialogFooter>
                        <Button variant="outline" onClick={() => { setRejectRow(null); setRejectionReason(""); }}>Cancel</Button>
                        <Button variant="destructive" onClick={confirmReject} disabled={!rejectionReason.trim() || updateStatusMutation.isPending}>{updateStatusMutation.isPending ? "Rejecting..." : "Reject"}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Upload Invoice after Payment Dialog */}
            <Dialog open={uploadInvoiceRow !== null} onOpenChange={(open) => { if (!open) { setUploadInvoiceRow(null); setUploadInvoiceFiles([]); setUploadInvoiceError(""); } }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Upload Invoice after Payment</DialogTitle>
                        <DialogDescription>Upload the invoice for this request after payment has been made</DialogDescription>
                    </DialogHeader>
                    {uploadInvoiceRow &&
                        <div className="space-y-4 py-2">
                            <div className="space-y-1">
                                <p className="text-sm"><strong>Request No:</strong> {uploadInvoiceRow.requestNo}</p>
                                <p className="text-sm"><strong>Party:</strong> {uploadInvoiceRow.partyName}</p>
                                <p className="text-sm"><strong>Amount:</strong> {formatINR(uploadInvoiceRow.amount)}</p>
                            </div>
                            <div className="space-y-1">
                                <FileUploader
                                    label="Upload Invoice"
                                    context="tender-documents"
                                    value={uploadInvoiceFiles}
                                    onChange={(files) => { setUploadInvoiceFiles(files); setUploadInvoiceError(""); }}
                                />
                                {uploadInvoiceError && (
                                    <p className="text-sm text-destructive">{uploadInvoiceError}</p>
                                )}
                            </div>
                        </div>
                    }
                    <DialogFooter>
                        <Button variant="outline" onClick={() => { setUploadInvoiceRow(null); setUploadInvoiceFiles([]); setUploadInvoiceError(""); }}>Cancel</Button>
                        <Button onClick={confirmUploadInvoice} disabled={uploadInvoiceMutation.isPending}>
                            {uploadInvoiceMutation.isPending ? "Uploading..." : "Submit"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Revert Status Dialog */}
            <Dialog open={revertRow !== null} onOpenChange={(open) => { if (!open) { setRevertRow(null); setRevertStatus(""); setRevertRemark(""); } }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Revert Payment Request</DialogTitle>
                        <DialogDescription>Change the status of this payment request</DialogDescription>
                    </DialogHeader>
                    {revertRow &&
                        <div className="space-y-4 py-2">
                            <div className="space-y-1">
                                <p className="text-sm"><strong>Request No:</strong> {revertRow.requestNo}</p>
                                <p className="text-sm"><strong>Party:</strong> {revertRow.partyName}</p>
                                <p className="text-sm"><strong>Amount:</strong> {formatINR(revertRow.amount)}</p>
                                <p className="text-sm"><strong>Current Status:</strong> <Badge variant="outline" className={STATUS_CONFIG[revertRow.status]?.color || ""}>{STATUS_CONFIG[revertRow.status]?.label || revertRow.status}</Badge></p>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="revert-status">New Status <span className="text-destructive">*</span></Label>
                                <Combobox
                                    value={revertStatus}
                                    onChange={setRevertStatus}
                                    options={revertStatusOptions}
                                    placeholder="Select status..."
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="revert-remark">Remark <span className="text-destructive">*</span></Label>
                                <Textarea id="revert-remark" value={revertRemark} onChange={(e) => setRevertRemark(e.target.value)} placeholder="Explain why this request is being reverted..." rows={3} />
                            </div>
                        </div>
                    }
                    <DialogFooter>
                        <Button variant="outline" onClick={() => { setRevertRow(null); setRevertStatus(""); setRevertRemark(""); }}>Cancel</Button>
                        <Button onClick={confirmRevert} disabled={!revertStatus || !revertRemark.trim() || revertMutation.isPending}>
                            {revertMutation.isPending ? "Reverting..." : "Revert"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
};

export default CombinedPaymentRequestListPage;
