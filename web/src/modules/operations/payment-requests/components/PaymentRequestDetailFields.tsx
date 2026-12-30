import React from "react";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { formatINR } from "@/hooks/useINRFormatter";
import { fileUploadService } from "@/services/api/file-upload.service";
import { purchaseOrderApi } from "@/services/api/purchase-order.api";
import { vendorWorkOrderApi } from "@/services/api/vendor-work-order.api";
import type { PaymentRequestRow } from "@/modules/operations/payment-requests/helpers/paymentRequest.types";
import { computeTdsDisplay } from "@/modules/operations/payment-requests/helpers/tds-calculator";
import { PAYMENT_AGAINST_LABELS, PAYMENT_MODE_LABELS, STATUS_CONFIG } from "../constants";
import {
    CHEQUE_DELIVERY_METHODS,
    CHEQUE_DELIVERY_OPTIONS,
    CHEQUE_PURPOSE,
} from "@/modules/tendering/emds-tenderfees/constants";

const optionLabel = (options: Array<{ value: string; label: string }>, value?: string | null) =>
    options.find((option) => option.value === value)?.label ?? value ?? "—";

// Fixed-expense categories whose Maker Done captured the Basic / GST / TDS breakdown.
const BREAKDOWN_FIXED_EXPENSE_TYPES = ["communication", "loan", "professional", "rent"];

interface PaymentRequestDetailFieldsProps {
    detail: PaymentRequestRow;
}

export const PaymentRequestDetailFields: React.FC<PaymentRequestDetailFieldsProps> = ({ detail }) => {
    const hasMakerDoneBreakdown =
        !!detail.fixedExpenseType &&
        BREAKDOWN_FIXED_EXPENSE_TYPES.includes(detail.fixedExpenseType.trim().toLowerCase()) &&
        detail.basicAmount != null;
    const hasEmiMakerDoneBreakdown =
        detail.fixedExpenseType?.trim().toLowerCase() === "emi" &&
        (detail.principalAmount != null || detail.interestAmount != null);

    return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-4 py-4">
        <div className="col-span-2">
            <Label className="text-muted-foreground text-xs">Request No</Label>
            <p className="font-mono font-medium">{detail.requestNo}</p>
        </div>
        <div>
            <Label className="text-muted-foreground text-xs">Project</Label>
            <p>{detail.projectName || "—"}</p>
        </div>
        <div>
            <Label className="text-muted-foreground text-xs">Party Name</Label>
            <p>{detail.partyName}</p>
        </div>
        <div>
            <Label className="text-muted-foreground text-xs">From Account</Label>
            <p className="font-mono">{detail.fromAccount || "—"}</p>
        </div>
        <div>
            <Label className="text-muted-foreground text-xs">Amount</Label>
            <p className="font-medium">{formatINR(detail.amount)}</p>
        </div>
        {hasMakerDoneBreakdown && (
            <div className="col-span-2 space-y-2">
                <Label className="text-muted-foreground text-xs">Amount Breakdown</Label>
                <div className="bg-muted/50 rounded-lg p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Basic Amount:</span>
                        <span>{formatINR(detail.basicAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">
                            GST{detail.gstPercentage != null ? ` @ ${Number(detail.gstPercentage)}%` : ""}:
                        </span>
                        <span>{formatINR(detail.gstAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between text-destructive">
                        <span className="text-muted-foreground">
                            TDS{detail.tdsPercentage != null ? ` @ ${Number(detail.tdsPercentage)}%` : ""}:
                        </span>
                        <span>-{formatINR(detail.actualTdsDeducted || 0)}</span>
                    </div>
                    <div className="border-t my-1.5" />
                    <div className="flex justify-between font-medium">
                        <span>Total:</span>
                        <span>{formatINR(detail.amount)}</span>
                    </div>
                    <div className="flex justify-between font-semibold">
                        <span>Net Payable:</span>
                        <span className="text-green-500">{formatINR(detail.amount)}</span>
                    </div>
                </div>
            </div>
        )}
        {hasEmiMakerDoneBreakdown && (
            <div className="col-span-2 space-y-2">
                <Label className="text-muted-foreground text-xs">EMI Breakdown</Label>
                <div className="bg-muted/50 rounded-lg p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Principal:</span>
                        <span>{formatINR(detail.principalAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Interest:</span>
                        <span>{formatINR(detail.interestAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between text-destructive">
                        <span className="text-muted-foreground">
                            TDS{detail.tdsPercentage != null ? ` @ ${Number(detail.tdsPercentage)}%` : ""}:
                        </span>
                        <span>-{formatINR(detail.actualTdsDeducted || 0)}</span>
                    </div>
                    <div className="border-t my-1.5" />
                    <div className="flex justify-between font-medium">
                        <span>Total:</span>
                        <span>{formatINR(detail.amount)}</span>
                    </div>
                    <div className="flex justify-between font-semibold">
                        <span>Net Payable:</span>
                        <span className="text-green-500">{formatINR(detail.amount)}</span>
                    </div>
                </div>
            </div>
        )}
        {!hasMakerDoneBreakdown && !hasEmiMakerDoneBreakdown && (() => {
            const actualTds = Number(detail.actualTdsDeducted ?? 0);
            const prTdsPct = Number(detail.tdsPercentage ?? 0);
            if (prTdsPct <= 0 && actualTds <= 0) return null;

            const isFinal = detail.status === "payment_done";
            const isPo = detail.purchaseOrderId != null;
            const documentPct = isPo ? Number(detail.poTdsPercentage ?? prTdsPct) : Number(detail.vwoTdsPercentage ?? prTdsPct);
            const documentCap = isPo ? Number(detail.poTdsAmount ?? 0) : Number(detail.vwoTdsAmount ?? 0);
            const alreadyDeducted = Number((isPo ? detail.poTdsAlreadyDeducted : detail.vwoTdsAlreadyDeducted) ?? 0);
            const alreadyPaid = Number((isPo ? detail.poOtherPaidAmount : detail.vwoOtherPaidAmount) ?? 0);
            const ratePct = documentCap > 0 ? documentPct : prTdsPct;

            const { tdsAmount: displayTds, netPayable: displayNet, capped } = computeTdsDisplay({
                amount: Number(detail.amount),
                tdsPercentage: ratePct,
                actualTds,
                isFinal,
                documentCap,
                alreadyDeducted,
                alreadyPaid,
            });

            return (
                <div className="col-span-2 mt-2">
                    <Label className="text-muted-foreground text-xs">Net Payable</Label>
                    <p className="font-medium text-green-500">{formatINR(displayNet)}</p>
                    <Label className="text-muted-foreground text-xs font-mono">
                        {isFinal
                            ? `TDS Deducted${ratePct > 0 ? ` (capped @ ${ratePct}%)` : ""} (-${formatINR(displayTds)}) = Net Payable ${formatINR(displayNet)}`
                            : `TDS @ ${ratePct}% (est.) (-${formatINR(displayTds)}) = Net Payable ${formatINR(displayNet)}`}
                    </Label>
                    {capped && (
                        <p className="text-[11px] text-amber-600">
                            Capped to the {isFinal ? "document" : "remaining document"} TDS amount.
                        </p>
                    )}
                </div>
            );
        })()}
        {detail.paymentAgainst === "gem_charges" && Number(detail.gemChargesPreGstAmount ?? 0) > 0 && (
            <div className="col-span-2 space-y-2">
                <Label className="text-muted-foreground text-xs">GeM Charges Breakdown</Label>
                <div className="bg-muted/50 rounded-lg p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Pre-GST:</span>
                        <span>{formatINR(detail.gemChargesPreGstAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">GST @ 18%:</span>
                        <span>{formatINR(detail.gemChargesGstAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between font-medium">
                        <span>Total Payable:</span>
                        <span>{formatINR(detail.gemChargesTotalPayable || 0)}</span>
                    </div>
                    <div className="flex justify-between text-destructive">
                        <span>TDS @ 2% (pre-GST):</span>
                        <span>-{formatINR(detail.gemChargesTdsAmount || 0)}</span>
                    </div>
                    <div className="border-t my-1.5" />
                    <div className="flex justify-between font-semibold">
                        <span>Net Payable:</span>
                        <span className="text-green-500">{formatINR(detail.gemChargesNetPayable || 0)}</span>
                    </div>
                </div>
            </div>
        )}
        {detail.paymentMode !== "CHEQUE" && (
            <>
                <div>
                    <Label className="text-muted-foreground text-xs">Account Number</Label>
                    <p className="font-mono">{detail.accountNumber}</p>
                </div>
                <div>
                    <Label className="text-muted-foreground text-xs">Bank Name</Label>
                    <p>{detail.bankName || "—"}</p>
                </div>
                <div>
                    <Label className="text-muted-foreground text-xs">IFSC</Label>
                    <p className="font-mono">{detail.ifsc}</p>
                </div>
            </>
        )}
        <div>
            <Label className="text-muted-foreground text-xs">Payment Against</Label>
            <p>{PAYMENT_AGAINST_LABELS[detail.paymentAgainst] || detail.paymentAgainst}</p>
        </div>
        <div>
            <Label className="text-muted-foreground text-xs">Payment Mode</Label>
            <p>{PAYMENT_MODE_LABELS[detail.paymentMode] || detail.paymentMode?.replaceAll('_', ' ').toLowerCase() || "—"}</p>
        </div>
        {detail.portalLink && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Portal Link</Label>
                <p className="text-blue-600 underline break-all">{detail.portalLink}</p>
            </div>
        )}
        {detail.paymentMode === "CHEQUE" && detail.chequeDetails && (
            <div className="col-span-2 space-y-2">
                <Label className="text-muted-foreground text-xs">Cheque Details</Label>
                <div className="bg-muted/50 rounded-lg p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Purpose:</span>
                        <span className="font-medium">{optionLabel(CHEQUE_PURPOSE, detail.chequeDetails.chequePurpose)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Cheque in Favour of:</span>
                        <span className="font-medium">{detail.chequeDetails.chequeFavouring || "—"}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Cheque Date:</span>
                        <span className="font-medium">
                            {detail.chequeDetails.chequeDate
                                ? new Date(detail.chequeDetails.chequeDate).toLocaleDateString()
                                : "Blank cheque"}
                        </span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Cheque Needed In:</span>
                        <span className="font-medium">{optionLabel(CHEQUE_DELIVERY_OPTIONS, detail.chequeDetails.chequeNeededIn)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Delivery Method:</span>
                        <span className="font-medium">{optionLabel(CHEQUE_DELIVERY_METHODS, detail.chequeDetails.chequeDeliveryMethod)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Account to be Debited:</span>
                        <span className="font-medium">{detail.chequeDetails.chequeAccount || "—"}</span>
                    </div>
                    {detail.chequeDetails.chequeDeliveryMethod === "HANDOVER" && (
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Cheque Handover to:</span>
                            <span className="font-medium">{detail.chequeDetails.chequeHandoverTo || "—"}</span>
                        </div>
                    )}
                    {detail.chequeDetails.chequeDeliveryMethod === "COURIER" && (
                        <>
                            <div className="border-t my-1.5" />
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Courier Name:</span>
                                <span className="font-medium">{detail.chequeDetails.chequeCourierName || "—"}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Courier Phone:</span>
                                <span className="font-medium">{detail.chequeDetails.chequeCourierPhone || "—"}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Courier Address:</span>
                                <span className="font-medium text-right">
                                    {[
                                        detail.chequeDetails.chequeCourierAddressLine1,
                                        detail.chequeDetails.chequeCourierAddressLine2,
                                        detail.chequeDetails.chequeCourierCity,
                                        detail.chequeDetails.chequeCourierState,
                                        detail.chequeDetails.chequeCourierPincode,
                                    ]
                                        .filter(Boolean)
                                        .join(", ") || "—"}
                                </span>
                            </div>
                        </>
                    )}
                </div>
            </div>
        )}
        {detail.purchaseOrderId && (
            <div className="col-span-2 space-y-2">
                <Label className="text-muted-foreground text-xs">PO Details</Label>
                <div className="bg-muted/50 rounded-lg p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">PO Number:</span>
                        <span className="font-medium break-all">{detail.poNumber || `#${detail.purchaseOrderId}`}</span>
                    </div>
                    {detail.poFile && (
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">PO File:</span>
                            <a href={fileUploadService.getFileUrl(detail.poFile)} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">Download PO</a>
                        </div>
                    )}
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Total (Pre-GST):</span>
                        <span>{formatINR(detail.poTotalAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">GST Amount:</span>
                        <span>{formatINR(detail.poTotalGstAmt || 0)}</span>
                    </div>
                    <div className="flex justify-between font-medium">
                        <span>Grand Total:</span>
                        <span>{formatINR(detail.poGrandTotal || 0)}</span>
                    </div>
                    {detail.poTdsPercentage && Number(detail.poTdsPercentage) > 0 && (
                        <>
                            <div className="border-t my-1.5" />
                            <div className="flex justify-between text-destructive">
                                <span>TDS @ {Number(detail.poTdsPercentage)}%:</span>
                                <span>-{formatINR(detail.poTdsAmount || 0)}</span>
                            </div>
                            <div className="flex justify-between font-semibold">
                                <span>Amount After TDS:</span>
                                <span>{formatINR(detail.poAmountAfterTds || 0)}</span>
                            </div>
                        </>
                    )}
                    <div className="border-t my-1.5" />
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Payment Requested:</span>
                        <span>{formatINR(detail.poTotalPaymentRequested || 0)}</span>
                    </div>
                    <div className="flex justify-between pl-2 text-muted-foreground">
                        <span>Maker Done:</span>
                        <span>{formatINR(detail.poTotalMakerDone || 0)}</span>
                    </div>
                    <div className="flex justify-between pl-2 text-muted-foreground">
                        <span>Payment Done:</span>
                        <span>{formatINR(detail.poTotalPaymentDone || 0)}</span>
                    </div>
                    {(() => {
                        const cap = Number(detail.poGrandTotal || 0);
                        const remaining = cap - Number(detail.poTotalPaymentRequested || 0);
                        return (
                            <div className={`flex justify-between font-medium ${remaining < 0 ? "text-destructive" : ""}`}>
                                <span>Remaining:</span>
                                <span>{formatINR(remaining)}</span>
                            </div>
                        );
                    })()}
                    <div className="pt-2">
                        <a
                            href={purchaseOrderApi.getPurchaseOrderPdfUrl(detail.purchaseOrderId)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 underline text-xs"
                        >
                            View Latest PO PDF
                        </a>
                    </div>
                </div>
            </div>
        )}
        {detail.vendorWorkOrderId && (
            <div className="col-span-2 space-y-2">
                <Label className="text-muted-foreground text-xs">VWO Details</Label>
                <div className="bg-muted/50 rounded-lg p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">VWO Number:</span>
                        <span className="font-medium break-all">{detail.vwoNumber || `#${detail.vendorWorkOrderId}`}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Total (Pre-GST):</span>
                        <span>{formatINR(detail.vwoTotalAmount || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">GST Amount:</span>
                        <span>{formatINR(detail.vwoTotalGstAmt || 0)}</span>
                    </div>
                    <div className="flex justify-between font-medium">
                        <span>Grand Total:</span>
                        <span>{formatINR(detail.vwoGrandTotal || 0)}</span>
                    </div>
                    {detail.vwoTdsPercentage && Number(detail.vwoTdsPercentage) > 0 && (
                        <>
                            <div className="border-t my-1.5" />
                            <div className="flex justify-between text-destructive">
                                <span>TDS @ {Number(detail.vwoTdsPercentage)}%:</span>
                                <span>-{formatINR(detail.vwoTdsAmount || 0)}</span>
                            </div>
                            <div className="flex justify-between font-semibold">
                                <span>Amount After TDS:</span>
                                <span>{formatINR(detail.vwoAmountAfterTds || 0)}</span>
                            </div>
                        </>
                    )}
                    <div className="border-t my-1.5" />
                    <div className="flex justify-between">
                        <span className="text-muted-foreground">Payment Requested:</span>
                        <span>{formatINR(detail.vwoTotalPaymentRequested || 0)}</span>
                    </div>
                    <div className="flex justify-between pl-2 text-muted-foreground">
                        <span>Maker Done:</span>
                        <span>{formatINR(detail.vwoTotalMakerDone || 0)}</span>
                    </div>
                    <div className="flex justify-between pl-2 text-muted-foreground">
                        <span>Payment Done:</span>
                        <span>{formatINR(detail.vwoTotalPaymentDone || 0)}</span>
                    </div>
                    {(() => {
                        const cap = Number(detail.vwoGrandTotal || 0);
                        const remaining = cap - Number(detail.vwoTotalPaymentRequested || 0);
                        return (
                            <div className={`flex justify-between font-medium ${remaining < 0 ? "text-destructive" : ""}`}>
                                <span>Remaining:</span>
                                <span>{formatINR(remaining)}</span>
                            </div>
                        );
                    })()}
                    <div className="pt-2">
                        <a
                            href={vendorWorkOrderApi.getPdfDownloadUrl(detail.vendorWorkOrderId)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 underline text-xs"
                        >
                            View Latest VWO PDF
                        </a>
                    </div>
                </div>
            </div>
        )}
        <div>
            <Label className="text-muted-foreground text-xs">Status</Label>
            <Badge variant="outline" className={STATUS_CONFIG[detail.status]?.color || ""}>
                {STATUS_CONFIG[detail.status]?.label || detail.status}
            </Badge>
        </div>
        <div>
            <Label className="text-muted-foreground text-xs">Requested By</Label>
            <p>{detail.requestedByName || "—"}</p>
        </div>
        <div>
            <Label className="text-muted-foreground text-xs">Created At</Label>
            <p>{formatDateTime(detail.createdAt)}</p>
        </div>
        {detail.utrNumber && (
            <div>
                <Label className="text-muted-foreground text-xs">UTR Number</Label>
                <p className="font-mono">{detail.utrNumber}</p>
            </div>
        )}
        {detail.rejectionReason && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Rejection Reason</Label>
                <p className="text-red-600">{detail.rejectionReason}</p>
            </div>
        )}
        {detail.remark && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Remark</Label>
                <p>{detail.remark}</p>
            </div>
        )}
        {(detail.poFile || detail.uploadedInvoiceFile) && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Uploaded Files</Label>
                <div className="flex gap-2 mt-1">
                    {detail.poFile && (
                        <a href={fileUploadService.getFileUrl(detail.poFile)} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">
                            PO File
                        </a>
                    )}
                    {detail.uploadedInvoiceFile && (
                        <a href={fileUploadService.getFileUrl(detail.uploadedInvoiceFile)} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">
                            Invoice File
                        </a>
                    )}
                </div>
            </div>
        )}
        {detail.billFiles && detail.billFiles.length > 0 && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Bill / Proof Files</Label>
                <div className="flex flex-wrap gap-2 mt-1">
                    {detail.billFiles.map((f, i) => (
                        <a key={i} href={fileUploadService.getFileUrl(f)} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">File {i + 1}</a>
                    ))}
                </div>
            </div>
        )}
        {detail.uploadInvoice?.length > 0 && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Upload Invoice</Label>
                <div className="flex flex-wrap gap-2 mt-1">
                    {detail.uploadInvoice.map((f, i) => (
                        <a key={i} href={fileUploadService.getFileUrl(f)} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">File {i + 1}</a>
                    ))}
                </div>
            </div>
        )}
        {detail.uploadPI?.length > 0 && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Upload PI</Label>
                <div className="flex flex-wrap gap-2 mt-1">
                    {detail.uploadPI.map((f, i) => (
                        <a key={i} href={fileUploadService.getFileUrl(f)} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">File {i + 1}</a>
                    ))}
                </div>
            </div>
        )}
        {detail.uploadInvoiceAfterPayment?.length > 0 && (
            <div className="col-span-2">
                <Label className="text-muted-foreground text-xs">Upload Invoice after Payment</Label>
                <div className="flex flex-wrap gap-2 mt-1">
                    {detail.uploadInvoiceAfterPayment.map((f, i) => (
                        <a key={i} href={fileUploadService.getFileUrl(f)} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 underline">File {i + 1}</a>
                    ))}
                </div>
            </div>
        )}
    </div>
    );
};
