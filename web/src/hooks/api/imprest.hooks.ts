import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { saveAs } from "file-saver";
import { toast } from "sonner";
import { imprestService } from "@/services/api";
import { projectsDashboardKeys } from "./useProjectDashboard";
import type { CreateImprestCreditPayload, EmployeeImprestSummary } from "@/modules/imprest/helpers/imprest-admin.types";
import type {
    EmployeeImprestDashboard,
    EmployeeImprestTransactionRow,
    ImprestPaymentHistoryRow,
    ImprestVoucherListResponse,
    LedgerOptionsPage,
    TallyJournalPreview,
    TallyLedgerSyncResult,
    TallyReconcileResult,
    UpdateImprestPayload,
    VoucherLedgerReview,
    VoucherLedgerSaveEntry,
} from "@/modules/imprest/helpers/imprest.types";

/** Shared helper: extract a human-friendly message + optional status from an axios-like error. */
const extractError = (err: unknown): { status?: number; message: string } => {
    const ax = err as { response?: { status?: number; data?: { message?: string | string[] } } };
    const raw = ax?.response?.data?.message;
    const text = Array.isArray(raw) ? raw.filter(Boolean).join(", ") : raw ?? "";
    return { status: ax?.response?.status, message: text };
};

const mapImprestError = (err: unknown, verb: string): string => {
    const { status, message } = extractError(err);
    if (status === 403 && /locked|approved by accounts/i.test(message)) {
        return `Week locked: ${message}`;
    }
    if (status === 409) {
        return `Amount mismatch: ${message}`;
    }
    if (status === 400 && /cannot create an already-approved/i.test(message)) {
        return "Use the Approve button after saving.";
    }
    return message || `Something went wrong during ${verb}.`;
};

/* ---------------- QUERY KEYS ---------------- */

export const imprestKeys = {
    root: ["employee-imprest"] as const,
    list: (userId?: number) => [...imprestKeys.root, "list", userId ?? "me"] as const,
    detail: (id: number) => [...imprestKeys.root, "detail", id] as const,
    transactions: (userId?: number) => [...imprestKeys.root, "transactions", userId ?? "me"] as const,
};

export const imprestVoucherKeys = {
    root: ["imprest-vouchers"] as const,
    list: (userId?: number) => [...imprestVoucherKeys.root, "list", userId ?? "all"] as const,
    detail: (params: { userId: number; from: string; to: string }) => [...imprestVoucherKeys.root, "detail", params] as const,
};

export const imprestVoucherLedgerKeys = {
    root: ["imprest-voucher-ledgers"] as const,
    review: (voucherId: number) => [...imprestVoucherLedgerKeys.root, "review", voucherId] as const,
    options: (query: string) => [...imprestVoucherLedgerKeys.root, "options", query] as const,
    journalPreview: (voucherId: number) => [...imprestVoucherLedgerKeys.root, "journal-preview", voucherId] as const,
};

export const imprestPaymentHistoryKeys = {
    all: ["imprest-payment-history"] as const,
    byUser: (userId: number) => ["imprest-payment-history", userId] as const,
    list: (userId?: number) => [...imprestPaymentHistoryKeys.all, userId ?? "all"] as const,
};

export const imprestSummaryKeys = {
    root: ["employee-imprest-summary"] as const,
};

/** Imprest rows and approved totals are embedded in the Project Dashboard. */
const invalidateProjectDashboardImprests = (
    qc: ReturnType<typeof useQueryClient>,
) => {
    qc.invalidateQueries({ queryKey: projectsDashboardKeys.all });
};

/* ---------------- IMPREST LIST ---------------- */

export const useImprestList = (userId?: number, params?: { page?: number; limit?: number; search?: string }) => {
    return useQuery<EmployeeImprestDashboard>({
        queryKey: [...imprestKeys.list(userId), { params }],

        queryFn: () => {
            if (userId) {
                return imprestService.getUserDashboard(userId, params);
            }
            return imprestService.getMyDashboard(params);
        },

        placeholderData: keepPreviousData,

        // Enable:
        // - When viewing own page (userId undefined)
        // - When viewing another user (valid userId number)
        enabled: userId === undefined || typeof userId === "number",
    });
};

/* ---------------- TRANSACTIONS ---------------- */

export const useImprestTransactions = (userId?: number) => {
    return useQuery<EmployeeImprestTransactionRow[]>({
        queryKey: imprestKeys.transactions(userId),

        queryFn: () => {
            if (userId) {
                return imprestService.getUserTransactions(userId);
            }
            return imprestService.getMyTransactions();
        },

        enabled: userId === undefined || typeof userId === "number",
    });
};

/* ---------------- CREATE ---------------- */

export const useCreateImprest = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: ({ data, filenames }: { data: Record<string, unknown>; filenames?: string[] }) => imprestService.create({ data, filenames }),
        onSuccess: () => {
            toast.success("Imprest created successfully");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            invalidateProjectDashboardImprests(qc);
        },
        onError: (e) => {
            toast.error(`Failed to create imprest: ${mapImprestError(e, "create")}`);
        },
    });
};

/* ---------------- DELETE ---------------- */

export const useDeleteImprest = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => imprestService.remove(id),

        onSuccess: () => {
            toast.success("Deleted successfully");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            invalidateProjectDashboardImprests(qc);
        },

        onError: (e) => toast.error(mapImprestError(e, "delete")),
    });
};

/* ---------------- APPROVE (toggle) ---------------- */

export const useApproveImprest = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => imprestService.approveToggle(id),

        onSuccess: () => {
            toast.success("Approval status updated");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            invalidateProjectDashboardImprests(qc);
        },

        onError: (e) => toast.error(mapImprestError(e, "approval")),
    });
};

/* ---------------- TALLY (toggle) ---------------- */

export const useTallyImprest = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => imprestService.tallyToggle(id),

        onSuccess: () => {
            toast.success("Tally status updated");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
        },

        onError: () => toast.error("Failed to update tally status"),
    });
};

/* ---------------- PROOF (toggle) ---------------- */

export const useProofImprest = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => imprestService.proofToggle(id),

        onSuccess: () => {
            toast.success("Proof status updated");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            invalidateProjectDashboardImprests(qc);
        },

        onError: () => toast.error("Failed to update proof status"),
    });
};

/* ---------------- REMARK ---------------- */

export const useAddImprestAccRemark = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: ({ id, remark }: { id: number; remark: string }) => imprestService.addAccRemark(id, remark),

        onSuccess: () => {
            toast.success("Remark added successfully");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
        },

        onError: () => toast.error("Failed to add remark"),
    });
};

/* ---------------- UPLOAD PROOFS ---------------- */

export const useUploadImprestProofs = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: ({ id, filenames }: { id: number; filenames: string[] }) => imprestService.uploadProofs(id, filenames),

        onSuccess: () => {
            toast.success("Proofs uploaded");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            invalidateProjectDashboardImprests(qc);
        },

        onError: (e) => toast.error(mapImprestError(e, "proof upload")),
    });
};

/* ---------------- VOUCHERS ---------------- */

export const useImprestVoucherList = (userId?: number, params?: { page?: number; limit?: number; search?: string; fy?: number }) => {
    return useQuery<ImprestVoucherListResponse>({
        queryKey: [...imprestVoucherKeys.list(userId), { params }],
        queryFn: () => imprestService.getVouchers({ userId, ...params }),
        placeholderData: keepPreviousData,
        enabled: userId === undefined || typeof userId === "number",
    });
};

export const useImprestVoucherView = (params: { userId: number; from: string; to: string }) => {
    return useQuery({
        queryKey: imprestVoucherKeys.detail(params),
        queryFn: () => imprestService.getVoucherView(params),
        placeholderData: keepPreviousData,
        enabled: !!params.userId && !!params.from && !!params.to,
    });
};

/**
 * ==========================
 * PAYMENT HISTORY (BY USER)
 * ==========================
 */
export const useImprestPaymentHistory = (userId?: number) => {
    return useQuery<ImprestPaymentHistoryRow[]>({
        queryKey: imprestPaymentHistoryKeys.list(userId),
        queryFn: () => imprestService.getPaymentHistory(userId),
        placeholderData: keepPreviousData,
    });
};

/**
 * ==========================
 * DELETE PAYMENT HISTORY
 * ==========================
 */
export const useDeleteImprestPaymentHistory = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (id: number) => imprestService.deletePaymentHistory(id),
        onSuccess: () => {
            queryClient.invalidateQueries({
                queryKey: imprestPaymentHistoryKeys.all,
                exact: false,
            });
        },
    });
};

export const useAccountApproveVoucher = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (payload: { id: number; remark?: string; approve: boolean }) => imprestService.accountApproveVoucher(payload),

        onSuccess: () => {
            toast.success("Voucher updated successfully");
            qc.invalidateQueries({ queryKey: imprestVoucherKeys.root });
            qc.invalidateQueries({ queryKey: imprestVoucherLedgerKeys.root });
            qc.invalidateQueries({ queryKey: imprestKeys.root });
        },

        onError: (e) => toast.error(mapImprestError(e, "accounts approval")),
    });
};

export const useAdminApproveVoucher = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (payload: { id: number; remark?: string; approve: boolean }) => imprestService.adminApproveVoucher(payload),

        onSuccess: () => {
            toast.success("Voucher updated successfully");
            qc.invalidateQueries({ queryKey: imprestVoucherKeys.root });
            qc.invalidateQueries({ queryKey: imprestVoucherLedgerKeys.root });
            qc.invalidateQueries({ queryKey: imprestKeys.root });
        },

        onError: (e) => toast.error(mapImprestError(e, "CEO approval")),
    });
};

export const useUpdateImprest = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateImprestPayload }) => imprestService.update(id, data),

        onSuccess: () => {
            toast.success("Updated successfully");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            invalidateProjectDashboardImprests(qc);
        },

        onError: (e) => {
            toast.error(`Failed to update imprest: ${mapImprestError(e, "update")}`);
        },
    });
};

export const useCreditImprest = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (data: CreateImprestCreditPayload) => imprestService.credit(data),

        onSuccess: () => {
            toast.success("Transfer recorded successfully");
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            qc.invalidateQueries({ queryKey: imprestPaymentHistoryKeys.all });
            invalidateProjectDashboardImprests(qc);
        },

        onError: () => toast.error("Failed to record transfer"),
    });
};


export const useImprestDetail = (id: number) => {
    return useQuery({
        queryKey: imprestKeys.detail(id),
        queryFn: () => imprestService.getById(id),
        enabled: !!id && id > 0,
    });
};

export const useDeleteImprestProof = () => {
    const qc = useQueryClient();
    
    return useMutation({
        mutationFn: ({ id, filename }: { id: number; filename: string }) => 
            imprestService.deleteProof(id, filename),
        onSuccess: (_, variables) => {
            toast.success("Proof deleted successfully");
            qc.invalidateQueries({ queryKey: imprestKeys.detail(variables.id) });
            qc.invalidateQueries({ queryKey: imprestKeys.root });
            invalidateProjectDashboardImprests(qc);
        },
        onError: (e) => toast.error(mapImprestError(e, "proof deletion")),
    });
};

/* ---------------- ADMIN SUMMARY ---------------- */

export const useEmployeeImprestSummary = () => {
    return useQuery<EmployeeImprestSummary[]>({
        queryKey: imprestSummaryKeys.root,
        queryFn: () => imprestService.getSummary(),
    });
};

/* ---------------- VOUCHER LEDGER REVIEW ---------------- */

export const useVoucherLedgerReview = (voucherId?: number) => {
    return useQuery<VoucherLedgerReview>({
        queryKey: imprestVoucherLedgerKeys.review(voucherId ?? 0),
        queryFn: () => imprestService.getVoucherLedgerReview(voucherId!),
        enabled: typeof voucherId === "number" && voucherId > 0,
    });
};

export const useVoucherJournalPreview = (voucherId?: number) => {
    return useQuery<TallyJournalPreview>({
        queryKey: imprestVoucherLedgerKeys.journalPreview(voucherId ?? 0),
        queryFn: () => imprestService.getVoucherJournalPreview(voucherId!),
        enabled: typeof voucherId === "number" && voucherId > 0,
        staleTime: 0,
        refetchOnWindowFocus: false,
        // While the worker is posting, poll until a terminal sync status appears.
        refetchInterval: query => {
            const status = query.state.data?.syncStatus;

            return status === "queued" || status === "processing" ? 3000 : false;
        },
    });
};

export const usePostVoucherToTally = (voucherId: number) => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: () => imprestService.postVoucherToTally(voucherId),
        onSuccess: async result => {
            if (result.status === "queued") {
                toast.success(result.message || "Voucher queued for Tally posting");
            } else if (result.status === "posted" || result.status === "skipped") {
                toast.success(result.status === "posted" ? "Voucher posted to Tally" : "Voucher was already posted");
            } else if (result.status === "posted_optional") {
                toast.success("Created as an optional voucher in Tally; regularize it in the Day Book");
            } else if (result.status === "unknown_outcome") {
                toast.warning(result.message);
            } else {
                toast.error(result.message || "Voucher posting failed");
            }

            // Keep the mutation pending until the preview reflects the new
            // sync status, so the post button cannot re-enable on stale data.
            await Promise.all([
                qc.invalidateQueries({ queryKey: imprestVoucherLedgerKeys.root }),
                qc.invalidateQueries({ queryKey: imprestVoucherKeys.root }),
                qc.invalidateQueries({ queryKey: imprestKeys.root }),
            ]);
        },
        onError: (err: unknown) => {
            const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            toast.error(message || "Failed to post voucher to Tally");
        },
    });
};

export const useSyncTallyLedgers = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: () => imprestService.syncTallyLedgers(),
        onSuccess: result => {
            const parts: string[] = [];
            if (result.inserted) parts.push(`${result.inserted} added`);
            if (result.updated) parts.push(`${result.updated} updated`);
            if (result.reactivated) parts.push(`${result.reactivated} reactivated`);
            if (result.deactivated) parts.push(`${result.deactivated} deactivated`);

            toast.success(parts.length > 0 ? `Tally ledgers synced: ${parts.join(", ")}` : "Tally ledgers are already up to date");

            if (result.conflicts.length > 0) {
                toast.warning(`${result.conflicts.length} Tally ledger conflict(s) skipped`);
            }

            qc.invalidateQueries({ queryKey: imprestVoucherLedgerKeys.root });
        },
        onError: (err: unknown) => {
            const message = extractError(err).message;
            toast.error(message || "Failed to sync Tally ledgers");
        },
    });
};

export const useReconcileTallyVouchers = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: () => imprestService.reconcileTallyVouchers(),
        onSuccess: async results => {
            const posted = results.filter(result => result.status === "posted").length;
            const postedOptional = results.filter(result => result.status === "posted_optional").length;
            const failed = results.filter(result => result.status === "failed").length;

            if (results.length === 0) {
                toast.success("No Tally vouchers needed reconciliation");
            } else if (failed > 0) {
                toast.warning(`Tally reconciliation finished: ${posted} posted, ${postedOptional} optional, ${failed} failed`);
            } else {
                toast.success(`Tally reconciliation finished: ${posted} posted, ${postedOptional} optional`);
            }

            await Promise.all([
                qc.invalidateQueries({ queryKey: imprestVoucherLedgerKeys.root }),
                qc.invalidateQueries({ queryKey: imprestVoucherKeys.root }),
                qc.invalidateQueries({ queryKey: imprestKeys.root }),
                qc.invalidateQueries({ queryKey: imprestSummaryKeys.root }),
            ]);
        },
        onError: (err: unknown) => {
            const message = extractError(err).message;
            toast.error(message || "Failed to reconcile Tally vouchers");
        },
    });
};

export const useSaveVoucherLedgers = (voucherId: number) => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (entries: VoucherLedgerSaveEntry[]) => imprestService.saveVoucherLedgers(voucherId, entries),
        onSuccess: data => {
            qc.setQueryData(imprestVoucherLedgerKeys.review(voucherId), data);
            toast.success("Tally ledgers saved");
        },
        onError: (err: unknown) => {
            const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            toast.error(message || "Failed to save Tally ledgers");
        },
    });
};

export const useDownloadVoucherPdf = () => {
    return useMutation({
        mutationFn: (payload: { voucherId: number; voucherCode: string }) => imprestService.downloadVoucherPdf(payload.voucherId),
        onSuccess: (blob, payload) => {
            const safeCode = payload.voucherCode.replace(/[^a-zA-Z0-9._-]+/g, "-");
            saveAs(blob, `Imprest-Voucher-${safeCode}.pdf`);
        },
        onError: () => {
            toast.error("Failed to download voucher PDF");
        },
    });
};

export const useInfiniteLedgerOptions = (query: string, enabled: boolean) => {
    return useInfiniteQuery<LedgerOptionsPage>({
        queryKey: imprestVoucherLedgerKeys.options(query),
        queryFn: ({ pageParam }) => imprestService.searchLedgerOptions({ q: query, page: Number(pageParam), limit: 50 }),
        initialPageParam: 1,
        getNextPageParam: lastPage => {
            const loaded = lastPage.page * lastPage.limit;

            return loaded < lastPage.total ? lastPage.page + 1 : undefined;
        },
        enabled,
        staleTime: 30_000,
    });
};

export const useCreateImprestCredit = () => {
    const qc = useQueryClient();

    return useMutation({
        mutationFn: (data: CreateImprestCreditPayload) => imprestService.credit(data),

        onSuccess: (_, variables) => {
            toast.success("Imprest paid successfully");

            qc.invalidateQueries({ queryKey: imprestSummaryKeys.root });

            qc.invalidateQueries({
                queryKey: ["imprest-payment-history", variables.userId],
            });
        },

        onError: (err: Error) => {
            const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            toast.error(message || "Failed to pay imprest. Please try again.");
        },
    });
};
