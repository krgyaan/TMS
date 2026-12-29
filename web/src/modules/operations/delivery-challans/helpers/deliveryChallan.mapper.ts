import type { CreateDeliveryChallanDTO } from "./deliveryChallan.types";
import type { DeliveryChallanFormValues } from "./deliveryChallan.schema";

export function formatDateForInput(date: Date | string): string {
    const d = typeof date === "string" ? new Date(date) : date;
    return d.toISOString().split("T")[0];
}

export const formatCurrency = (amount: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);

export function mapDeliveryChallanFormToCreateDTO(
    values: DeliveryChallanFormValues,
    projectId: number,
    woDetailId?: number,
): CreateDeliveryChallanDTO {
    return {
        projectId,
        woDetailId,
        invoiceDate: values.invoiceDate,
        projectManagerName: values.projectManagerName || undefined,
        projectManagerPhone: values.projectManagerPhone || undefined,
        projectManagerEmail: values.projectManagerEmail || undefined,
        billingCustomerName: values.billingCustomerName,
        billingAddress: values.billingAddress,
        billingGst: values.billingGst || undefined,
        billingPin: values.billingPin || undefined,
        billingStateName: values.billingStateName || undefined,
        billingPlaceOfSupply: values.billingPlaceOfSupply || undefined,
        billingContactPerson: values.billingContactPerson || undefined,
        billingPhone: values.billingPhone || undefined,
        billingEmail: values.billingEmail || undefined,
        billingPanNo: values.billingPanNo || undefined,
        billingAddressId: values.selectedBillingAddressId ? Number(values.selectedBillingAddressId) : null,
        shippingCustomerName: values.shippingCustomerName,
        shippingAddress: values.shippingAddress,
        shippingGst: values.shippingGst || undefined,
        shippingPin: values.shippingPin || undefined,
        shippingStateName: values.shippingStateName || undefined,
        shippingPlaceOfSupply: values.shippingPlaceOfSupply || undefined,
        shippingContactPerson: values.shippingContactPerson || undefined,
        shippingPhone: values.shippingPhone || undefined,
        shippingPanNo: values.shippingPanNo || undefined,
        shippingAddressId: values.selectedShippingAddressId ? Number(values.selectedShippingAddressId) : null,
        transporterId: values.transporterId ? Number(values.transporterId) : null,
        transportVia: values.transportVia || undefined,
        dispatchFromName: values.dispatchFromName || undefined,
        dispatchFromAddress: values.dispatchFromAddress || undefined,
        dispatchFromGst: values.dispatchFromGst || undefined,
        dispatchVehicleNo: values.dispatchVehicleNo || undefined,
        dispatchLrNo: values.dispatchLrNo || undefined,
        freight: Number(values.freight || 0),
        otherCharges: Number(values.otherCharges || 0),
        roundOff: Number(values.roundOff || 0),
        items: values.items
            .filter((item) => item.itemDescription && item.qty !== null && item.rate !== null && item.qty > 0)
            .map((item) => ({
                id: item.id,
                lineItemSrNo: item.lineItemSrNo,
                purchaseOrderProductId: item.purchaseOrderProductId,
                inventoryId: item.inventoryId,
                inventoryQuantity: Number(item.qty!) * Number(item.conversionFactor ?? 1),
                inventoryUnit: item.inventoryUnit ?? item.unit,
                conversionFactor: Number(item.conversionFactor ?? 1),
                isBillable: item.isBillable !== false,
                srNo: item.lineItemSrNo > 0 ? item.lineItemSrNo : undefined,
                itemDescription: item.itemDescription,
                qty: item.qty!,
                rate: item.rate!,
                gstRate: item.gstRate,
                discountPercent: item.discountPercent ?? 0,
                unit: item.unit,
                hsnSac: item.hsnSac,
            })),
        remarks: values.remarks || undefined,
    };
}
