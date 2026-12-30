import { useCallback, useMemo, useState } from "react";
import { AlertCircle, CreditCard, ExternalLink, FileX2, Plus, Search, Ticket } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";
import { formatDate } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { fileUploadService } from "@/services/api/file-upload.service";
import {
    useCardSpendReport,
    useCreditCardExpenses,
    useCreditCardVouchers,
    useCreditCardVoucherUsages,
    useProjectCostReport,
} from "@/hooks/api/useCreditCardExpenses";
import { AddCardModal } from "./components/AddCardModal";
import { AddExpenseModal } from "./components/AddExpenseModal";
import { UseVoucherModal } from "./components/UseVoucherModal";
import { EXPENSE_TYPE_LABELS, formatCreditCardLabel } from "./helpers/creditCardExpenses.schema";
import type { CreditCardExpenseType } from "./helpers/creditCardExpenses.types";

const PERMISSION_MODULE = "accounts.fixed-expenses";

type MainTab = "expenses" | "vouchers" | "card-spend" | "project-cost";
type ExpenseTypeFilter = "ALL" | CreditCardExpenseType;

const CreditCardExpensesPage = () => {
    const { canCreate } = useAuth();
    const allowCreate = canCreate(PERMISSION_MODULE);

    const [activeTab, setActiveTab] = useState<MainTab>("expenses");
    const [expenseTypeFilter, setExpenseTypeFilter] = useState<ExpenseTypeFilter>("ALL");
    const [search, setSearch] = useState("");
    const debouncedSearch = useDebouncedSearch(search, 300);

    const [cardModalOpen, setCardModalOpen] = useState(false);
    const [expenseModalOpen, setExpenseModalOpen] = useState(false);
    const [useVoucherState, setUseVoucherState] = useState<{ open: boolean; voucherId: number | null }>({
        open: false,
        voucherId: null,
    });

    const handleSearchChange = useCallback((value: string) => {
        setSearch(value);
    }, []);

    const {
        data: expensesResponse,
        isLoading: isExpensesLoading,
        error: expensesError,
        refetch: refetchExpenses,
    } = useCreditCardExpenses({
        page: 1,
        limit: 100,
        expenseType: expenseTypeFilter === "ALL" ? undefined : expenseTypeFilter,
        search: debouncedSearch || undefined,
    });

    const { data: vouchers = [], isLoading: isVouchersLoading } = useCreditCardVouchers(false);
    const { data: usagesResponse, isLoading: isUsagesLoading } = useCreditCardVoucherUsages({ page: 1, limit: 100 });
    const { data: cardSpendReport, isLoading: isCardReportLoading } = useCardSpendReport();
    const { data: projectCostReport, isLoading: isProjectReportLoading } = useProjectCostReport();

    const expenses = expensesResponse?.data ?? [];
    const totalExpenses = expensesResponse?.meta?.total ?? 0;
    const usages = usagesResponse?.data ?? [];

    const activeVoucherCount = useMemo(() => vouchers.filter(v => v.remainingBalance > 0).length, [vouchers]);

    return (
        <>
            <Card className="min-w-0 overflow-hidden">
                <CardHeader className="flex flex-col gap-3 px-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
                    <div className="space-y-1.5 min-w-0">
                        <CardTitle className="flex flex-wrap items-center gap-2">
                            <CreditCard className="h-5 w-5 text-primary" />
                            Credit Card Expenses &amp; Vouchers
                            <Badge variant="secondary">
                                {totalExpenses} {totalExpenses === 1 ? "entry" : "entries"}
                            </Badge>
                        </CardTitle>
                        <CardDescription>
                            Track corporate credit card charges, voucher balances, and project-level spend without double-counting.
                        </CardDescription>
                    </div>
                    {allowCreate && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <Button variant="outline" size="sm" className="h-10 sm:h-9" onClick={() => setCardModalOpen(true)}>
                                <CreditCard className="mr-1.5 h-4 w-4" />
                                Add Card
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-10 sm:h-9"
                                onClick={() => setUseVoucherState({ open: true, voucherId: null })}
                            >
                                <Ticket className="mr-1.5 h-4 w-4" />
                                Use Voucher
                                {activeVoucherCount > 0 && (
                                    <Badge variant="secondary" className="ml-1.5 text-[11px]">
                                        {activeVoucherCount}
                                    </Badge>
                                )}
                            </Button>
                            <Button size="sm" className="h-10 sm:h-9" onClick={() => setExpenseModalOpen(true)}>
                                <Plus className="mr-1.5 h-4 w-4" />
                                Add Expense
                            </Button>
                        </div>
                    )}
                </CardHeader>

                <CardContent className="px-4 sm:px-6 min-w-0 space-y-4">
                    {expensesError && (
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription className="flex items-center justify-between gap-4">
                                <span>Unable to load credit card expenses: {expensesError.message}</span>
                                <Button variant="outline" size="sm" onClick={() => void refetchExpenses()}>
                                    Retry
                                </Button>
                            </AlertDescription>
                        </Alert>
                    )}

                    <Tabs value={activeTab} onValueChange={v => setActiveTab(v as MainTab)} className="space-y-4">
                        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
                            <TabsTrigger value="expenses" className="text-xs sm:text-sm">
                                Card Expenses
                            </TabsTrigger>
                            <TabsTrigger value="vouchers" className="text-xs sm:text-sm">
                                Vouchers &amp; Usages
                            </TabsTrigger>
                            <TabsTrigger value="card-spend" className="text-xs sm:text-sm">
                                Card Spend Report
                            </TabsTrigger>
                            <TabsTrigger value="project-cost" className="text-xs sm:text-sm">
                                Project Cost Report
                            </TabsTrigger>
                        </TabsList>

                        {/* Tab 1: Card Expenses */}
                        <TabsContent value="expenses" className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <Tabs
                                    value={expenseTypeFilter}
                                    onValueChange={val => setExpenseTypeFilter(val as ExpenseTypeFilter)}
                                    className="w-full sm:w-auto"
                                >
                                    <TabsList className="h-auto flex-wrap justify-start gap-1">
                                        <TabsTrigger value="ALL" className="text-xs sm:text-sm">
                                            All
                                        </TabsTrigger>
                                        <TabsTrigger value="PROJECT_EXPENSE" className="text-xs sm:text-sm">
                                            Project Expense
                                        </TabsTrigger>
                                        <TabsTrigger value="VOUCHER_PURCHASE" className="text-xs sm:text-sm">
                                            Voucher Purchase
                                        </TabsTrigger>
                                    </TabsList>
                                </Tabs>

                                <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-sm">
                                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        type="text"
                                        placeholder="Search card, project, voucher..."
                                        value={search}
                                        onChange={e => handleSearchChange(e.target.value)}
                                        className="pl-8"
                                    />
                                </div>
                            </div>

                            {isExpensesLoading && !expensesResponse ? (
                                <Skeleton className="h-64 w-full" />
                            ) : expenses.length === 0 ? (
                                <div className="flex flex-col items-center justify-center h-56 text-muted-foreground text-center border rounded-lg">
                                    <FileX2 className="h-10 w-10 mb-3" />
                                    <p className="font-medium">No credit card expenses recorded yet</p>
                                    <p className="text-sm mt-1">Click &quot;Add Expense&quot; to record a Project Expense or Voucher Purchase.</p>
                                </div>
                            ) : (
                                <div className="rounded-md border overflow-x-auto">
                                    <Table className="min-w-[780px]">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Date</TableHead>
                                                <TableHead>Credit Card</TableHead>
                                                <TableHead>Type</TableHead>
                                                <TableHead>Project / Voucher</TableHead>
                                                <TableHead className="text-right">Amount</TableHead>
                                                <TableHead>Invoice</TableHead>
                                                <TableHead>Added By</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {expenses.map(row => (
                                                <TableRow key={row.id}>
                                                    <TableCell className="whitespace-nowrap">{formatDate(row.expenseDate)}</TableCell>
                                                    <TableCell className="whitespace-nowrap font-medium">
                                                        {formatCreditCardLabel(row.creditCardName, row.creditCardLast4)}
                                                    </TableCell>
                                                    <TableCell>
                                                        <Badge variant={row.expenseType === "VOUCHER_PURCHASE" ? "secondary" : "outline"}>
                                                            {EXPENSE_TYPE_LABELS[row.expenseType]}
                                                        </Badge>
                                                    </TableCell>
                                                    <TableCell>
                                                        {row.expenseType === "VOUCHER_PURCHASE" ? (
                                                            <div>
                                                                <span className="font-medium">{row.voucherName || "Voucher"}</span>
                                                                {row.voucherRemainingBalance !== null && (
                                                                    <span className="block text-xs text-muted-foreground">
                                                                        Remaining: {formatINR(row.voucherRemainingBalance)}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <span>
                                                                {[row.projectCode, row.projectName].filter(Boolean).join(" — ") || "—"}
                                                            </span>
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                                                        {formatINR(row.amount)}
                                                    </TableCell>
                                                    <TableCell>
                                                        {row.invoiceFile ? (
                                                            <a
                                                                href={fileUploadService.getFileUrl(row.invoiceFile)}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                                            >
                                                                <ExternalLink className="h-3.5 w-3.5" />
                                                                View
                                                            </a>
                                                        ) : (
                                                            <span className="text-xs text-muted-foreground">—</span>
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="text-muted-foreground text-xs">{row.createdByName || "—"}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            )}
                        </TabsContent>

                        {/* Tab 2: Vouchers & Usages */}
                        <TabsContent value="vouchers" className="space-y-6">
                            <div className="space-y-2">
                                <h3 className="text-sm font-semibold">Purchased Vouchers</h3>
                                {isVouchersLoading ? (
                                    <Skeleton className="h-40 w-full" />
                                ) : vouchers.length === 0 ? (
                                    <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
                                        No vouchers purchased yet. Use &quot;Add Expense → Voucher Purchase&quot; to create one.
                                    </div>
                                ) : (
                                    <div className="rounded-md border overflow-x-auto">
                                        <Table className="min-w-[760px]">
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Voucher Name</TableHead>
                                                    <TableHead>Purchased On</TableHead>
                                                    <TableHead>Card</TableHead>
                                                    <TableHead className="text-right">Original</TableHead>
                                                    <TableHead className="text-right">Used</TableHead>
                                                    <TableHead className="text-right">Remaining Balance</TableHead>
                                                    <TableHead className="text-right">Action</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {vouchers.map(v => (
                                                    <TableRow key={v.id}>
                                                        <TableCell className="font-medium">{v.voucherName}</TableCell>
                                                        <TableCell className="whitespace-nowrap">
                                                            {v.purchaseDate ? formatDate(v.purchaseDate) : "—"}
                                                        </TableCell>
                                                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                                                            {v.creditCardName && v.creditCardLast4
                                                                ? formatCreditCardLabel(v.creditCardName, v.creditCardLast4)
                                                                : "—"}
                                                        </TableCell>
                                                        <TableCell className="text-right tabular-nums">{formatINR(v.purchaseAmount)}</TableCell>
                                                        <TableCell className="text-right tabular-nums text-muted-foreground">
                                                            {formatINR(v.usedAmount)}
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            <Badge variant={v.remainingBalance > 0 ? "secondary" : "outline"} className="tabular-nums">
                                                                {formatINR(v.remainingBalance)}
                                                            </Badge>
                                                        </TableCell>
                                                        <TableCell className="text-right">
                                                            {allowCreate && v.remainingBalance > 0 ? (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline"
                                                                    onClick={() => setUseVoucherState({ open: true, voucherId: v.id })}
                                                                >
                                                                    Use
                                                                </Button>
                                                            ) : (
                                                                <span className="text-xs text-muted-foreground">Exhausted</span>
                                                            )}
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </div>
                                )}
                            </div>

                            <div className="space-y-2">
                                <h3 className="text-sm font-semibold">Voucher Usage History</h3>
                                {isUsagesLoading ? (
                                    <Skeleton className="h-40 w-full" />
                                ) : usages.length === 0 ? (
                                    <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
                                        No voucher usages recorded yet.
                                    </div>
                                ) : (
                                    <div className="rounded-md border overflow-x-auto">
                                        <Table className="min-w-[720px]">
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Date Used</TableHead>
                                                    <TableHead>Voucher</TableHead>
                                                    <TableHead>Project Code</TableHead>
                                                    <TableHead className="text-right">Amount Used</TableHead>
                                                    <TableHead>Invoice</TableHead>
                                                    <TableHead>Remarks</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {usages.map(u => (
                                                    <TableRow key={u.id}>
                                                        <TableCell className="whitespace-nowrap">{formatDate(u.usageDate)}</TableCell>
                                                        <TableCell className="font-medium">{u.voucherName}</TableCell>
                                                        <TableCell>
                                                            {[u.projectCode, u.projectName].filter(Boolean).join(" — ") || `Project #${u.projectId}`}
                                                        </TableCell>
                                                        <TableCell className="text-right font-semibold tabular-nums whitespace-nowrap">
                                                            {formatINR(u.amountUsed)}
                                                        </TableCell>
                                                        <TableCell>
                                                            <a
                                                                href={fileUploadService.getFileUrl(u.invoiceFile)}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                                                            >
                                                                <ExternalLink className="h-3.5 w-3.5" />
                                                                View
                                                            </a>
                                                        </TableCell>
                                                        <TableCell className="text-xs text-muted-foreground">{u.remarks || "—"}</TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </div>
                                )}
                            </div>
                        </TabsContent>

                        {/* Tab 3: Card Spend Report (No Double-Counting) */}
                        <TabsContent value="card-spend" className="space-y-3">
                            <p className="text-xs text-muted-foreground">
                                Card Spend counts each Voucher Purchase once when charged to the credit card. Voucher redemptions are excluded here so card spend is never double-counted.
                            </p>
                            {isCardReportLoading ? (
                                <Skeleton className="h-48 w-full" />
                            ) : (cardSpendReport?.data ?? []).length === 0 ? (
                                <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">No active credit cards found.</div>
                            ) : (
                                <div className="rounded-md border overflow-x-auto">
                                    <Table className="min-w-[680px]">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Credit Card</TableHead>
                                                <TableHead className="text-right">Transactions</TableHead>
                                                <TableHead className="text-right">Project Expenses</TableHead>
                                                <TableHead className="text-right">Voucher Purchases</TableHead>
                                                <TableHead className="text-right">Total Card Spend</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {cardSpendReport!.data.map(row => (
                                                <TableRow key={row.creditCardId}>
                                                    <TableCell className="font-medium">
                                                        {formatCreditCardLabel(row.creditCardName, row.creditCardLast4)}
                                                    </TableCell>
                                                    <TableCell className="text-right tabular-nums">{row.transactionCount}</TableCell>
                                                    <TableCell className="text-right tabular-nums">{formatINR(row.projectExpenseTotal)}</TableCell>
                                                    <TableCell className="text-right tabular-nums">{formatINR(row.voucherPurchaseTotal)}</TableCell>
                                                    <TableCell className="text-right font-semibold tabular-nums">
                                                        {formatINR(row.totalCardSpend)}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                        <TableFooter>
                                            <TableRow>
                                                <TableCell colSpan={2} className="font-semibold">
                                                    Total
                                                </TableCell>
                                                <TableCell className="text-right font-semibold tabular-nums">
                                                    {formatINR(cardSpendReport!.summary.totalProjectExpenses)}
                                                </TableCell>
                                                <TableCell className="text-right font-semibold tabular-nums">
                                                    {formatINR(cardSpendReport!.summary.totalVoucherPurchases)}
                                                </TableCell>
                                                <TableCell className="text-right font-bold tabular-nums">
                                                    {formatINR(cardSpendReport!.summary.totalCardSpend)}
                                                </TableCell>
                                            </TableRow>
                                        </TableFooter>
                                    </Table>
                                </div>
                            )}
                        </TabsContent>

                        {/* Tab 4: Project Cost Report (No Double-Counting) */}
                        <TabsContent value="project-cost" className="space-y-3">
                            <p className="text-xs text-muted-foreground">
                                Project Cost counts direct Project Expenses and Voucher Usages assigned to each project. Unallocated Voucher Purchases are excluded until redeemed.
                            </p>
                            {isProjectReportLoading ? (
                                <Skeleton className="h-48 w-full" />
                            ) : (projectCostReport?.data ?? []).length === 0 ? (
                                <div className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
                                    No project-allocated expenses or voucher usages recorded yet.
                                </div>
                            ) : (
                                <div className="rounded-md border overflow-x-auto">
                                    <Table className="min-w-[700px]">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Project</TableHead>
                                                <TableHead className="text-right">Direct Card Expenses</TableHead>
                                                <TableHead className="text-right">Voucher Usages</TableHead>
                                                <TableHead className="text-right">Total Project Cost</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {projectCostReport!.data.map(row => (
                                                <TableRow key={row.projectId}>
                                                    <TableCell className="font-medium">
                                                        {[row.projectCode, row.projectName].filter(Boolean).join(" — ") || `Project #${row.projectId}`}
                                                    </TableCell>
                                                    <TableCell className="text-right tabular-nums">
                                                        {formatINR(row.directCardExpenseTotal)}
                                                    </TableCell>
                                                    <TableCell className="text-right tabular-nums">{formatINR(row.voucherUsageTotal)}</TableCell>
                                                    <TableCell className="text-right font-semibold tabular-nums">
                                                        {formatINR(row.totalProjectCost)}
                                                    </TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                        <TableFooter>
                                            <TableRow>
                                                <TableCell className="font-semibold">Total</TableCell>
                                                <TableCell className="text-right font-semibold tabular-nums">
                                                    {formatINR(projectCostReport!.summary.totalDirectCardExpenses)}
                                                </TableCell>
                                                <TableCell className="text-right font-semibold tabular-nums">
                                                    {formatINR(projectCostReport!.summary.totalVoucherUsages)}
                                                </TableCell>
                                                <TableCell className="text-right font-bold tabular-nums">
                                                    {formatINR(projectCostReport!.summary.totalProjectCost)}
                                                </TableCell>
                                            </TableRow>
                                        </TableFooter>
                                    </Table>
                                </div>
                            )}
                        </TabsContent>
                    </Tabs>
                </CardContent>
            </Card>

            <AddCardModal open={cardModalOpen} onOpenChange={setCardModalOpen} />
            <AddExpenseModal
                open={expenseModalOpen}
                onOpenChange={setExpenseModalOpen}
                onAddCardClick={() => setCardModalOpen(true)}
            />
            <UseVoucherModal
                open={useVoucherState.open}
                onOpenChange={open => setUseVoucherState(prev => ({ ...prev, open }))}
                initialVoucherId={useVoucherState.voucherId}
            />
        </>
    );
};

export default CreditCardExpensesPage;
