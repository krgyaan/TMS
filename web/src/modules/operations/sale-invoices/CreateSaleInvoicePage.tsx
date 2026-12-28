import { useSearchParams } from "react-router-dom";
import { SaleInvoiceForm } from "./SaleInvoiceForm";

export default function CreateSaleInvoicePage() {
    const [searchParams] = useSearchParams();
    return <SaleInvoiceForm mode="create" draftMode={searchParams.get("draft") === "1"} />;
}
