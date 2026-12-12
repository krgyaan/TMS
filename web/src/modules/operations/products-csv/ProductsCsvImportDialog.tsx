import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { useDropzone, type FileRejection } from "react-dropzone";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
    PRODUCTS_CSV_MAX_BYTES,
    PRODUCTS_CSV_MAX_ROWS,
    describeProductsCsvColumns,
    downloadProductsCsvTemplate,
    parseProductsCsv,
    type ProductsCsvConfig,
    type ProductsCsvResult,
    type ProductsCsvRow,
} from "./productsCsv";

interface ProductsCsvImportDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    config: ProductsCsvConfig;
    onImport: (rows: ProductsCsvRow[]) => void;
}

interface ImportState extends ProductsCsvResult {
    fileName: string;
}

export function ProductsCsvImportDialog({ open, onOpenChange, config, onImport }: ProductsCsvImportDialogProps) {
    const [state, setState] = useState<ImportState | null>(null);
    const columns = describeProductsCsvColumns(config);
    const validRows = state && !state.fileError && state.issues.length === 0 ? state.rows : [];
    const defaultsNote = config.fields.includes("unit") ? "Blank gst_rate means 18. Blank unit means NOS." : "Blank gst_rate means 18.";

    const handleOpenChange = (next: boolean) => {
        if (!next) setState(null);
        onOpenChange(next);
    };

    const readFile = async (file: File) => {
        if (!file.name.toLowerCase().endsWith(".csv")) {
            setState({ fileName: file.name, rows: [], issues: [], fileError: "Only .csv files are accepted. Save your spreadsheet as CSV and try again." });
            return;
        }
        if (file.size > PRODUCTS_CSV_MAX_BYTES) {
            setState({ fileName: file.name, rows: [], issues: [], fileError: "The file is larger than 1 MB." });
            return;
        }

        try {
            const text = await file.text();
            setState({ fileName: file.name, ...parseProductsCsv(text, config) });
        } catch {
            setState({ fileName: file.name, rows: [], issues: [], fileError: "Could not read the file. Try again." });
        }
    };

    const handleDrop = (acceptedFiles: File[], fileRejections: FileRejection[]) => {
        if (fileRejections.length > 0) {
            setState({
                fileName: fileRejections[0].file.name,
                rows: [],
                issues: [],
                fileError: "Drop a single .csv file (up to 1 MB). Save your spreadsheet as CSV and try again.",
            });
            return;
        }
        const file = acceptedFiles[0];
        if (file) void readFile(file);
    };

    const { getRootProps, getInputProps, isDragActive } = useDropzone({
        onDrop: handleDrop,
        multiple: false,
        accept: { "text/csv": [".csv"], "application/vnd.ms-excel": [".csv"] },
    });

    const handleAdd = () => {
        if (validRows.length === 0) return;
        onImport(validRows);
        toast.success(`${validRows.length} item(s) added. Review them and save.`);
        handleOpenChange(false);
    };

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="sm:max-w-5xl">
                <DialogHeader>
                    <DialogTitle>Import items from CSV</DialogTitle>
                    <DialogDescription>
                        Each row becomes one item. If any row has a problem, nothing is added. Row numbers match your spreadsheet, with the header as row 1.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4">
                    <div className="space-y-1 text-sm text-muted-foreground">
                        <p>
                            <span className="font-medium text-foreground">Required:</span> {columns.required.join(", ")}
                        </p>
                        <p>
                            <span className="font-medium text-foreground">Optional:</span> {columns.optional.join(", ")}. {defaultsNote}
                        </p>
                        <p>Up to {PRODUCTS_CSV_MAX_ROWS} items and 1 MB per file. Item code is selected in the form after import.</p>
                    </div>

                    <Button type="button" variant="outline" size="sm" onClick={() => downloadProductsCsvTemplate(config)}>
                        <Download className="mr-2 h-4 w-4" />
                        Download sample CSV
                    </Button>

                    <div
                        {...getRootProps()}
                        className={cn(
                            "cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition-colors hover:border-primary/50 hover:bg-primary/5",
                            isDragActive && "border-primary bg-primary/10"
                        )}
                    >
                        <input {...getInputProps()} />
                        <Upload className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                        <p className="text-sm">{isDragActive ? "Drop here" : "Drag & drop or click to upload"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">.csv • Max 1 MB</p>
                    </div>

                    {state?.fileError && (
                        <p role="alert" className="text-sm text-destructive">
                            {state.fileError}
                        </p>
                    )}

                    {state && state.issues.length > 0 && (
                        <div className="space-y-2">
                            <p className="text-sm text-destructive">
                                {state.issues.length} problem(s) found in {state.fileName}. Nothing was added. Fix these rows and upload the file again.
                            </p>
                            <div className="max-h-64 overflow-y-auto rounded-md border">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead className="w-[15%]">Row</TableHead>
                                            <TableHead className="w-[20%]">Column</TableHead>
                                            <TableHead>Problem</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {state.issues.map((issue, index) => (
                                            <TableRow key={`${issue.row}-${issue.column}-${index}`}>
                                                <TableCell>{issue.row}</TableCell>
                                                <TableCell className="font-mono text-xs">{issue.column}</TableCell>
                                                <TableCell>{issue.message}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </div>
                    )}

                    {validRows.length > 0 && (
                        <div className="space-y-2">
                            <p className="text-sm">
                                {validRows.length} item(s) ready to add from {state?.fileName}.
                            </p>
                            <div className="max-h-64 overflow-y-auto rounded-md border">
                                <Table>
                                    <TableHeader>
                                        <TableRow>
                                            <TableHead>Description</TableHead>
                                            <TableHead className="w-[15%]">HSN/SAC</TableHead>
                                            <TableHead className="w-[10%] text-right">Qty</TableHead>
                                            <TableHead className="w-[12%] text-right">Rate</TableHead>
                                            <TableHead className="w-[10%] text-right">GST %</TableHead>
                                        </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {validRows.map((row, index) => (
                                            <TableRow key={index}>
                                                <TableCell className="whitespace-normal">{row.description}</TableCell>
                                                <TableCell className="font-mono text-xs">{row.hsnSac}</TableCell>
                                                <TableCell className="text-right tabular-nums">{row.qty}</TableCell>
                                                <TableCell className="text-right tabular-nums">{row.rate.toFixed(2)}</TableCell>
                                                <TableCell className="text-right tabular-nums">{row.gstRate}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </div>
                    )}
                </div>

                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                        Cancel
                    </Button>
                    <Button type="button" onClick={handleAdd} disabled={validRows.length === 0}>
                        {validRows.length > 0 ? `Add ${validRows.length} items` : "Add items"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
