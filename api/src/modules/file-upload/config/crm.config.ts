import { MB, DOCS, OFFICE, type FileConfig } from "./common";

/**
 * CRM module contexts (lead followups).
 * All files stored under uploads/crm/.
 */
export const crmConfigs: Record<string, FileConfig> = {
    "lead-followups": {
        maxFiles: 5,
        maxSizeBytes: MB(10),
        allowedMimeTypes: [...DOCS, ...OFFICE],
        allowedExtensions: [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".doc", ".docx", ".xls", ".xlsx"],
        imageQuality: 85,
    },
    "site-visit": {
        maxFiles: 10,
        maxSizeBytes: MB(25),
        allowedMimeTypes: [...DOCS, ...OFFICE],
        allowedExtensions: [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".doc", ".docx", ".xls", ".xlsx"],
    },
};
