import React from "react";
import { formatDateTime } from "@/hooks/useFormatedDate";
import { useVendorDispatchStatus } from "@/hooks/api/useVendorDispatch";
import type { VendorDocType } from "@/services/api/vendor-dispatch.api";
import { formatWhatsappNumber } from "../vendorContacts";

interface VendorCopyPreviewProps {
    docType: VendorDocType;
    id: number;
}

/** Read-only view for Accounts: the recipients were chosen by the TL and cannot be changed here. */
export const VendorCopyPreview: React.FC<VendorCopyPreviewProps> = ({ docType, id }) => {
    const { data: status } = useVendorDispatchStatus(docType, id);
    if (!status) return null;

    const hasSaved = status.savedEmails.length + status.savedNumbers.length > 0;

    return (
        <div className="space-y-2 rounded-md border border-border p-3 text-xs">
            <p className="text-sm font-medium">Vendor copy</p>
            {status.copySentAt ? (
                <p>The copy was already sent to the vendor on {formatDateTime(status.copySentAt)}.</p>
            ) : hasSaved ? (
                <>
                    <p className="text-muted-foreground">
                        Chosen by the Team Leader. After Accounts approval the copy is sent from the creator's mailbox. Recipients cannot be changed here.
                    </p>
                    <ul className="list-disc space-y-0.5 pl-4">
                        {status.savedEmails.map(email => (
                            <li key={email}>{email}</li>
                        ))}
                        {status.savedNumbers.map(number => (
                            <li key={number}>WhatsApp {formatWhatsappNumber(number)}</li>
                        ))}
                    </ul>
                    <p className="text-muted-foreground">
                        CC: accounts@volksenergie.in, Admin and Team Leader of the team.
                    </p>
                </>
            ) : (
                <p className="text-muted-foreground">The Team Leader did not choose any vendor recipients. Nothing will be sent automatically.</p>
            )}
        </div>
    );
};
