import * as path from "path";
import { FileUploadService } from "./file-upload.service";

describe("FileUploadService path resolution", () => {
    const service = new FileUploadService({ withContext: () => ({}) } as never);

    it("resolves generated sale invoice PDFs under uploads", () => {
        expect(service.getAbsolutePath("operations/si/SI-0001.pdf")).toBe(
            path.join(process.cwd(), "uploads", "operations", "si", "SI-0001.pdf")
        );
    });

    it("resolves generated PO and VWO PDFs under uploads", () => {
        expect(service.getAbsolutePath("operations/po/PO0657.pdf")).toBe(
            path.join(process.cwd(), "uploads", "operations", "po", "PO0657.pdf")
        );
        expect(service.getAbsolutePath("operations/vwo/VWO-0001.pdf")).toBe(
            path.join(process.cwd(), "uploads", "operations", "vwo", "VWO-0001.pdf")
        );
    });

    it("keeps existing upload context resolution unchanged", () => {
        expect(service.getAbsolutePath("sap-po/file.pdf")).toBe(
            path.join(process.cwd(), "uploads", "operations", "sap-po", "file.pdf")
        );
    });

    it("rejects path traversal", () => {
        expect(() => service.getAbsolutePath("operations/po/../../secret.pdf")).toThrow("Invalid file path");
    });
});
