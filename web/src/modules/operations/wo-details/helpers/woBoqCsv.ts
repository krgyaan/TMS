import type { ProductsCsvRow } from "../../products-csv/productsCsv";
import type { BOQItem } from "./woDetail.types";

export const isBlankBoqItem = (item?: BOQItem | null) =>
    item?.id == null &&
    item?.inventoryItemId == null &&
    !item?.itemCode?.trim() &&
    !item?.itemDescription?.trim() &&
    !item?.hsnSac?.trim() &&
    !item?.unit?.trim() &&
    (item?.quantity == null || item.quantity === 0) &&
    (item?.rate == null || item.rate === 0) &&
    (item?.gstRate == null || item.gstRate === 0) &&
    (item?.amount == null || item.amount === 0) &&
    (item?.gstAmount == null || item.gstAmount === 0) &&
    (item?.totalAmount == null || item.totalAmount === 0);

export function mapProductsCsvRowsToBoqItems(rows: ProductsCsvRow[], firstSrNo: number): BOQItem[] {
    return rows.map((row, index) => ({
        srNo: firstSrNo + index,
        inventoryItemId: null,
        itemCode: "",
        itemDescription: row.description,
        hsnSac: row.hsnSac,
        quantity: row.qty,
        unit: row.unit,
        rate: row.rate,
        gstRate: row.gstRate,
    }));
}
