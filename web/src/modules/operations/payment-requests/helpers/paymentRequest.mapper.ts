import type { ChequeDetails, CreatePaymentRequestDTO, UpdatePaymentRequestDTO } from "./paymentRequest.types";
import type { PaymentRequestFormValues } from "./paymentRequest.schema";

function toChequeDetails(values: PaymentRequestFormValues): ChequeDetails {
    return {
        chequePurpose: values.cheque.chequePurpose,
        chequeFavouring: values.cheque.chequeFavouring,
        chequeDate: values.cheque.chequeDate || null,
        chequeNeededIn: values.cheque.chequeNeededIn,
        chequeDeliveryMethod: values.cheque.chequeDeliveryMethod,
        chequeAccount: values.cheque.chequeAccount,
        chequeHandoverTo: values.cheque.chequeHandoverTo || undefined,
        chequeCourierName: values.cheque.chequeCourierName || undefined,
        chequeCourierPhone: values.cheque.chequeCourierPhone || undefined,
        chequeCourierAddressLine1: values.cheque.chequeCourierAddressLine1 || undefined,
        chequeCourierAddressLine2: values.cheque.chequeCourierAddressLine2 || undefined,
        chequeCourierCity: values.cheque.chequeCourierCity || undefined,
        chequeCourierState: values.cheque.chequeCourierState || undefined,
        chequeCourierPincode: values.cheque.chequeCourierPincode || undefined,
    };
}

export function mapPaymentRequestFormToCreateDTO(
    values: PaymentRequestFormValues,
    projectId: number,
    projectName?: string,
): CreatePaymentRequestDTO {
    const dto: CreatePaymentRequestDTO = {
        projectId,
        projectName: projectName || undefined,
        beneficiaryId: values.selectedBeneficiaryId ? Number(values.selectedBeneficiaryId) : undefined,
        paymentMode: values.paymentMode,
        amount: values.amount!,
        paymentAgainst: values.paymentAgainst,
        purchaseOrderId: values.selectedPoId ? Number(values.selectedPoId) : undefined,
        vendorWorkOrderId: values.selectedVwoId ? Number(values.selectedVwoId) : undefined,
        poFile: values.poFile?.length ? values.poFile[0] : undefined,
        remark: values.remark || undefined,
    };

    if (values.paymentMode === "BANK_TRANSFER") {
        dto.partyName = values.partyName;
        dto.accountNumber = values.accountNumber;
        dto.bankName = values.bankName || undefined;
        dto.ifsc = values.ifsc;
        dto.fromAccount = "AU_8316";
    } else if (values.paymentMode === "PORTAL") {
        dto.portalLink = values.portalLink || undefined;
    } else if (values.paymentMode === "CHEQUE") {
        // Mirror the cheque favouring into partyName so lists/notifications
        // show a payee without a beneficiary record.
        dto.partyName = values.cheque.chequeFavouring;
        dto.chequeDetails = toChequeDetails(values);
    }

    return dto;
}

export function mapPaymentRequestFormToUpdateDTO(
    values: PaymentRequestFormValues,
): UpdatePaymentRequestDTO {
    const dto: UpdatePaymentRequestDTO = {
        beneficiaryId: values.selectedBeneficiaryId ? Number(values.selectedBeneficiaryId) : undefined,
        paymentMode: values.paymentMode,
        amount: values.amount!,
        paymentAgainst: values.paymentAgainst,
        purchaseOrderId: values.selectedPoId ? Number(values.selectedPoId) : undefined,
        vendorWorkOrderId: values.selectedVwoId ? Number(values.selectedVwoId) : undefined,
        poFile: values.poFile?.length ? values.poFile[0] : undefined,
        remark: values.remark || undefined,
    };

    if (values.paymentMode === "BANK_TRANSFER") {
        dto.partyName = values.partyName;
        dto.accountNumber = values.accountNumber;
        dto.bankName = values.bankName || undefined;
        dto.ifsc = values.ifsc;
    } else if (values.paymentMode === "PORTAL") {
        dto.portalLink = values.portalLink || undefined;
    } else if (values.paymentMode === "CHEQUE") {
        dto.partyName = values.cheque.chequeFavouring;
        dto.chequeDetails = toChequeDetails(values);
    }

    return dto;
}
