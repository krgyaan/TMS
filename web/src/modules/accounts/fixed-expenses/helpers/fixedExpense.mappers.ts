import type { FixedExpenseFormValues } from './fixedExpense.schema';
import type {
    CreateFixedExpenseDto,
    FixedExpenseListRow,
    FixedExpenseResponse,
    UpdateFixedExpenseDto,
} from './fixedExpense.types';

// ===================== UTILITIES =====================

const formatDateString = (value: string | null | undefined): string => {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;

    const date = new Date(value);
    if (isNaN(date.getTime())) return '';
    return date.toISOString().split('T')[0];
};

const emptyToNull = (value: string | null | undefined): string | null => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
};

// ===================== FORM MAPPERS =====================

export const buildFixedExpenseDefaultValues = (): FixedExpenseFormValues => ({
    partyName: '',
    amountType: 'fixed',
    amount: '',
    paymentMode: 'auto_debit',
    selectedBeneficiaryId: '',
    accountName: '',
    accountNumber: '',
    ifscCode: '',
    portalLink: '',
    categoryId: '',
    subCategoryId: '',
    dueDate: '',
    lastDate: '',
    paymentFrequency: 'monthly',
});

export const mapFixedExpenseResponseToForm = (
    response: FixedExpenseResponse | FixedExpenseListRow
): FixedExpenseFormValues => ({
    partyName: response.partyName ?? '',
    amountType: response.amountType ?? 'fixed',
    amount: response.amount ?? '',
    paymentMode: response.paymentMode ?? 'auto_debit',
    selectedBeneficiaryId: '',
    accountName: response.accountName ?? '',
    accountNumber: response.accountNumber ?? '',
    ifscCode: response.ifscCode ?? '',
    portalLink: response.portalLink ?? '',
    categoryId: response.categoryId ? String(response.categoryId) : '',
    subCategoryId: '',
    dueDate: formatDateString(response.dueDate),
    lastDate: formatDateString(response.lastDate),
    paymentFrequency: response.paymentFrequency ?? 'monthly',
});

export const mapFixedExpenseFormToCreateDto = (
    values: FixedExpenseFormValues
): CreateFixedExpenseDto => ({
    partyName: values.partyName.trim(),
    amountType: values.amountType,
    amount: values.amountType === 'variable' ? '0' : values.amount,
    paymentMode: values.paymentMode,
    accountName: emptyToNull(values.accountName),
    accountNumber: emptyToNull(values.accountNumber),
    ifscCode: emptyToNull(values.ifscCode),
    portalLink: emptyToNull(values.portalLink),
    // The subtype row carries the same category, so either id resolves both
    // `type` and `sub_category` on the server.
    categoryId: Number(values.subCategoryId || values.categoryId),
    dueDate: values.dueDate,
    lastDate: emptyToNull(values.lastDate),
    paymentFrequency: values.paymentFrequency,
});

export const mapFixedExpenseFormToUpdateDto = (
    values: FixedExpenseFormValues
): UpdateFixedExpenseDto => ({
    ...mapFixedExpenseFormToCreateDto(values),
});
