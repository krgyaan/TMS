import type { ImprestProof, ProofItem } from "./imprest.types";
import { fileUploadService } from "@/services/api/file-upload.service";

const UPLOADS_BASE_URL = (import.meta.env.VITE_UPLOADS_URL as string | undefined) || "/uploads/employee-imprest";

/** Build the full URL for an uploaded imprest proof file. */
export const imprestFileUrl = (file: string): string => {
    if (file.includes("/")) return fileUploadService.getFileUrl(file);
    return `${UPLOADS_BASE_URL}/${file}`;
};

export const isPdfFile = (file: string): boolean => file.toLowerCase().endsWith(".pdf");

/** Classify a proof filename for preview rendering. */
export const getFileType = (filename: string): "image" | "pdf" | "document" => {
    const ext = filename.split(".").pop()?.toLowerCase();
    if (["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(ext || "")) return "image";
    if (ext === "pdf") return "pdf";
    return "document";
};

/** Drop query strings and fragments so the extension check sees the real name. */
const fileNameFromUrl = (url: string): string => url.split(/[?#]/, 1)[0] ?? url;

/**
 * Backend stores proofs as filenames; normalize them into ProofItems
 * for the lightbox / proof viewer. Also tolerates legacy object entries.
 * Entries with neither a name nor a URL are dropped rather than mapped to a
 * bogus upload path.
 */
export const mapProofFiles = (files: (string | ImprestProof)[]): ProofItem[] =>
    (Array.isArray(files) ? files : [])
        .map((file): ProofItem | null => {
            if (typeof file === "string") {
                const name = file.trim();

                if (!name) {
                    return null;
                }

                const kind = getFileType(name);

                return {
                    type: kind === "document" ? "file" : kind,
                    url: imprestFileUrl(name),
                    name,
                };
            }

            const rawName = file?.name?.trim() ?? "";
            const rawUrl = file?.url?.trim() ?? "";

            if (!rawName && !rawUrl) {
                return null;
            }

            const name = rawName || fileNameFromUrl(rawUrl);
            const kind = file?.type || getFileType(name);

            return {
                type: kind === "document" ? "file" : kind,
                url: rawUrl || imprestFileUrl(name),
                name,
            };
        })
        .filter((proof): proof is ProofItem => proof !== null && Boolean(proof.url));
