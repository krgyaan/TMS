import { RfqResponsePage } from "@/modules/tendering/rfq-response/RfqResponseCreatePage";

/**
 * Operations flavour of the RFQ response capture page.
 * Same engine as Tendering; only navigation targets and header labels differ.
 */
export default function ProjectRfqResponseCreatePage() {
    return <RfqResponsePage variant="project" />;
}
