import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { handleQueryError } from "@/lib/react-query";
import { creditCardExpensesService } from "@/services/api/credit-card-expenses.service";
import type { PaginatedResult } from "@/types/api.types";
import type {
    CardSpendReportResult,
    CreateCreditCardExpensePayload,
    CreateCreditCardPayload,
    CreateVoucherUsagePayload,
    CreditCardExpenseListParams,
    CreditCardExpenseRow,
    CreditCardRow,
    CreditCardVoucherRow,
    CreditCardVoucherUsageRow,
    ProjectCostReportResult,
    UpdateCreditCardExpensePayload,
    UpdateVoucherUsagePayload,
    VoucherUsageListParams,
} from "@/modules/accounts/credit-card-expenses/helpers/creditCardExpenses.types";

export const creditCardExpensesKeys = {
    all: ["accounts", "credit-card-expenses"] as const,
    cards: () => [...creditCardExpensesKeys.all, "cards"] as const,
    expenses: (filters?: CreditCardExpenseListParams) => [...creditCardExpensesKeys.all, "expenses", { filters }] as const,
    vouchers: (availableOnly: boolean) => [...creditCardExpensesKeys.all, "vouchers", { availableOnly }] as const,
    voucherUsages: (filters?: VoucherUsageListParams) => [...creditCardExpensesKeys.all, "voucher-usages", { filters }] as const,
    cardSpendReport: () => [...creditCardExpensesKeys.all, "reports", "card-spend"] as const,
    projectCostReport: () => [...creditCardExpensesKeys.all, "reports", "project-cost"] as const,
};

export const useCreditCards = () =>
    useQuery<CreditCardRow[]>({
        queryKey: creditCardExpensesKeys.cards(),
        queryFn: () => creditCardExpensesService.listCards(),
        staleTime: 60 * 1000,
    });

export const useCreateCreditCard = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (payload: CreateCreditCardPayload) => creditCardExpensesService.createCard(payload),
        onSuccess: created => {
            void queryClient.invalidateQueries({ queryKey: creditCardExpensesKeys.all });
            toast.success(`Added card ${created.name} (•••• ${created.last4})`);
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useCreditCardExpenses = (params: CreditCardExpenseListParams = { page: 1, limit: 50 }) =>
    useQuery<PaginatedResult<CreditCardExpenseRow>>({
        queryKey: creditCardExpensesKeys.expenses(params),
        queryFn: () => creditCardExpensesService.listExpenses(params),
        staleTime: 0,
        placeholderData: keepPreviousData,
    });

export const useCreateCreditCardExpense = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (payload: CreateCreditCardExpensePayload) => creditCardExpensesService.createExpense(payload),
        onSuccess: res => {
            void queryClient.invalidateQueries({ queryKey: creditCardExpensesKeys.all });
            if (res.voucher) {
                toast.success(`Voucher "${res.voucher.voucherName}" recorded`);
            } else {
                toast.success("Credit card expense recorded");
            }
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useCreditCardVouchers = (availableOnly = false) =>
    useQuery<CreditCardVoucherRow[]>({
        queryKey: creditCardExpensesKeys.vouchers(availableOnly),
        queryFn: () => creditCardExpensesService.listVouchers(availableOnly),
        staleTime: 0,
    });

export const useCreditCardVoucherUsages = (params: VoucherUsageListParams = { page: 1, limit: 50 }) =>
    useQuery<PaginatedResult<CreditCardVoucherUsageRow>>({
        queryKey: creditCardExpensesKeys.voucherUsages(params),
        queryFn: () => creditCardExpensesService.listVoucherUsages(params),
        staleTime: 0,
        placeholderData: keepPreviousData,
    });

export const useRedeemVoucher = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (payload: CreateVoucherUsagePayload) => creditCardExpensesService.useVoucher(payload),
        onSuccess: res => {
            void queryClient.invalidateQueries({ queryKey: creditCardExpensesKeys.all });
            toast.success(`Voucher "${res.voucherName}" updated — remaining balance: ₹${res.remainingBalance.toLocaleString("en-IN")}`);
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useUpdateCreditCardExpense = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateCreditCardExpensePayload }) =>
            creditCardExpensesService.updateExpense(id, data),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: creditCardExpensesKeys.all });
            toast.success("Entry updated successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useDeleteCreditCardExpense = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => creditCardExpensesService.deleteExpense(id),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: creditCardExpensesKeys.all });
            toast.success("Entry deleted successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useUpdateVoucherUsage = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, data }: { id: number; data: UpdateVoucherUsagePayload }) =>
            creditCardExpensesService.updateVoucherUsage(id, data),
        onSuccess: res => {
            void queryClient.invalidateQueries({ queryKey: creditCardExpensesKeys.all });
            toast.success(`Voucher usage updated — remaining balance: ₹${res.remainingBalance.toLocaleString("en-IN")}`);
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useDeleteVoucherUsage = () => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => creditCardExpensesService.deleteVoucherUsage(id),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: creditCardExpensesKeys.all });
            toast.success("Voucher usage deleted and balance refunded");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useCardSpendReport = () =>
    useQuery<CardSpendReportResult>({
        queryKey: creditCardExpensesKeys.cardSpendReport(),
        queryFn: () => creditCardExpensesService.getCardSpendReport(),
        staleTime: 0,
    });

export const useProjectCostReport = () =>
    useQuery<ProjectCostReportResult>({
        queryKey: creditCardExpensesKeys.projectCostReport(),
        queryFn: () => creditCardExpensesService.getProjectCostReport(),
        staleTime: 0,
    });
