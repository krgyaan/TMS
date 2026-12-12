import { paths } from "@/app/routes/paths";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { useHrmsAssetDetails, useHrmsAssetHistory } from "@/hooks/api/useHrmsAssets";
import { format } from "date-fns";
import { AlertCircle, ArrowLeft, Calendar, CheckCircle2, Clock, Download, FileText, History, Image as ImageIcon, MapPin, Package, Shield, User, Wrench } from "lucide-react";
import React from "react";
import { useNavigate } from "react-router-dom";
import { ASSET_TYPE } from "../constants";
import { getAssetFileUrl } from "../helpers/asset.mappers";
import { getTypeSpecFields } from "../helpers/typeSpecs";

interface AssetViewProps {
    assetId: number;
}

const InfoField: React.FC<{
    label: string;
    value?: React.ReactNode;
    icon?: React.ReactNode;
    mono?: boolean;
    className?: string;
}> = ({ label, value, icon, mono, className }) => {
    return (
        <div className={className}>
            <p className="text-sm font-medium text-muted-foreground mb-1 flex items-center gap-1.5">
                {icon}
                {label}
            </p>
            <p className={`text-sm ${mono ? "font-mono" : ""} ${!value ? "text-muted-foreground" : ""}`}>{value || "N/A"}</p>
        </div>
    );
};

const DocumentLink: React.FC<{ label: string; url: string }> = ({ label, url }) => {
    return (
        <a
            href={getAssetFileUrl(url)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between p-3 rounded-lg border hover:bg-muted/50 transition-colors group"
        >
            <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">{label}</span>
            </div>
            <Download className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
        </a>
    );
};

const AssetView: React.FC<AssetViewProps> = ({ assetId }) => {
    const navigate = useNavigate();
    const { data: asset, isLoading } = useHrmsAssetDetails(assetId);
    const { data: history = [] } = useHrmsAssetHistory(assetId);

    const formatDate = (date: string | null | undefined) => {
        if (!date) return "N/A";
        try {
            return format(new Date(date), "MMM dd, yyyy");
        } catch {
            return "Invalid Date";
        }
    };

    const getStatusBadge = (status: string | null | undefined) => {
        const statusMap: Record<string, { variant: any; className: string }> = {
            Assigned: { variant: "default", className: "bg-green-800 text-green-100 hover:bg-green-800" },
            Available: { variant: "secondary", className: "bg-blue-800 text-blue-100 hover:bg-blue-800" },
            "Under Repair": { variant: "secondary", className: "bg-yellow-800 text-yellow-100 hover:bg-yellow-800" },
            Damaged: { variant: "destructive", className: "bg-red-800 text-red-100 hover:bg-red-800" },
            Lost: { variant: "destructive", className: "bg-red-800 text-red-100 hover:bg-red-800" },
            Returned: { variant: "secondary", className: "bg-gray-800 text-gray-100 hover:bg-gray-800" },
            Disposed: { variant: "secondary", className: "bg-neutral-800 text-neutral-100 hover:bg-neutral-800" },
        };
        const config = statusMap[status ?? "Available"] ?? statusMap["Available"];
        return (
            <Badge variant={config.variant} className={`${config.className} border-none`}>
                {status ?? "Available"}
            </Badge>
        );
    };

    const getConditionBadge = (condition: string | null | undefined) => {
        const conditionMap: Record<string, string> = {
            New: "bg-green-800 text-green-100",
            Good: "bg-blue-800 text-blue-100",
            Fair: "bg-yellow-800 text-yellow-100",
            Poor: "bg-red-800 text-red-100",
        };
        const className = conditionMap[condition ?? "Good"] ?? conditionMap["Good"];
        return (
            <Badge variant="secondary" className={`${className} border-none`}>
                {condition ?? "Good"}
            </Badge>
        );
    };

    if (isLoading) {
        return (
            <div className="container mx-auto py-6 space-y-6 max-w-6xl">
                <Skeleton className="h-10 w-64" />
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="lg:col-span-2 space-y-6">
                        <Skeleton className="h-64 w-full" />
                        <Skeleton className="h-64 w-full" />
                    </div>
                    <div className="space-y-6">
                        <Skeleton className="h-48 w-full" />
                    </div>
                </div>
            </div>
        );
    }

    if (!asset) {
        return (
            <div className="container mx-auto py-6 max-w-6xl">
                <Card>
                    <CardContent className="flex flex-col items-center justify-center h-64">
                        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
                        <p className="text-lg font-medium">Asset not found</p>
                        <Button variant="outline" className="mt-4" onClick={() => navigate(paths.hrms.assets.list)}>
                            Back to Assets
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <Card>
            <CardHeader className="flex items-center justify-between space-x-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight flex items-center gap-3">
                        <span className="font-mono text-primary">{asset.assetCode}</span>
                        {getStatusBadge(asset.assetStatusLabel)}
                    </h1>
                    <p className="text-muted-foreground mt-1">
                        {asset.assetTypeLabel || asset.assetType} • {asset.brand} {asset.model}
                    </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => navigate(paths.hrms.assets.list)} className="flex items-center space-x-2">
                    <ArrowLeft className="h-4 w-4" />
                    <span>Back</span>
                </Button>
            </CardHeader>

            <CardContent className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Package className="h-5 w-5" /> Asset Information
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-2 gap-6">
                                <InfoField label="Asset Code" value={asset.assetCode} mono />
                                <InfoField label="Asset Type" value={asset.assetTypeLabel || asset.assetType} />
                                <InfoField label="Category" value={asset.assetCategoryLabel || asset.assetCategory} />
                                <InfoField label="Brand" value={asset.brand} />
                                <InfoField label="Model" value={asset.model} />
                                <InfoField label="Serial Number" value={asset.serialNumber} mono />
                                <InfoField label="IMEI Number" value={asset.imeiNumber} mono />
                                <InfoField label="License Key" value={asset.licenseKey} mono />
                                <InfoField label="Asset Value" value={asset.assetValue ? `$${asset.assetValue}` : undefined} />
                                <InfoField label="Condition" value={<span>{getConditionBadge(asset.assetConditionLabel)}</span>} />
                            </div>
                            {asset.specifications && (
                                <>
                                    <Separator className="my-6" />
                                    <div className="space-y-2">
                                        <p className="text-sm font-medium text-muted-foreground">Specifications</p>
                                        <p className="text-sm">{asset.specifications}</p>
                                    </div>
                                </>
                            )}
                            {asset.typeSpecs && Object.keys(asset.typeSpecs).length > 0 && (
                                <>
                                    <Separator className="my-6" />
                                    <div className="space-y-4">
                                        <p className="text-sm font-medium text-muted-foreground">{ASSET_TYPE[asset.assetType] || "Asset"} Details</p>
                                        <div className="grid grid-cols-2 gap-4">
                                            {(() => {
                                                const fields = getTypeSpecFields(asset.assetType);
                                                return fields.map(field => {
                                                    const value = asset.typeSpecs?.[field.key];
                                                    if (!value) return null;
                                                    return <InfoField key={field.key} label={field.label} value={value} />;
                                                });
                                            })()}
                                        </div>
                                    </div>
                                </>
                            )}
                            {asset.accessories && asset.accessories.length > 0 && (
                                <div className="flex flex-col gap-2">
                                    <Separator className="my-4" />
                                    <p className="text-sm font-medium text-muted-foreground">Accessories</p>
                                    <div className="flex flex-wrap gap-2">
                                        {asset.accessories.map((item: string, idx: number) => (
                                            <Badge key={idx} variant="secondary">
                                                {item}
                                            </Badge>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <User className="h-5 w-5" /> Assignment Details
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-2 gap-6">
                                <InfoField label="Assigned To" value={asset.assignedTo || "N/A"} />
                                <InfoField label="Assigned By" value={asset.assignedByName || "N/A"} />
                                <InfoField label="Assigned Date" value={formatDate(asset.assignedDate)} icon={<Calendar className="h-4 w-4" />} />
                                <InfoField label="Expected Return" value={formatDate(asset.expectedReturnDate)} icon={<Calendar className="h-4 w-4" />} />
                                <InfoField label="Location" value={asset.assetLocationLabel || asset.assetLocation} icon={<MapPin className="h-4 w-4" />} />
                                <InfoField label="Status" value={<span>{getStatusBadge(asset.assetStatusLabel)}</span>} />
                            </div>
                            {asset.purpose && (
                                <>
                                    <Separator className="my-6" />
                                    <div className="space-y-2">
                                        <p className="text-sm font-medium text-muted-foreground">Purpose</p>
                                        <p className="text-sm">{asset.purpose}</p>
                                    </div>
                                </>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <Shield className="h-5 w-5" /> Warranty & Insurance
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-2 gap-6">
                                <InfoField label="Warranty From" value={formatDate(asset.warrantyFrom)} />
                                <InfoField label="Warranty To" value={formatDate(asset.warrantyTo)} />
                                <InfoField label="Insurance Details" value={asset.insuranceDetails} className="col-span-2" />
                            </div>
                            {asset.warrantyFrom && asset.warrantyTo && (
                                <div className="mt-4 p-3 bg-muted/50 rounded-lg flex items-start gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 flex-shrink-0" />
                                    <p className="text-sm">Warranty is {new Date(asset.warrantyTo) > new Date() ? "active" : "expired"}</p>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {asset.assetStatus === "returned" && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2">
                                    <FileText className="h-5 w-5" /> Return Information
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-6">
                                    <InfoField label="Return Date" value={formatDate(asset.returnDate)} />
                                    <InfoField label="Return Condition" value={<span>{getConditionBadge(asset.returnConditionLabel)}</span>} />
                                    {asset.deductionAmount && <InfoField label="Deduction Amount" value={`$${asset.deductionAmount}`} />}
                                    {asset.damageRemarks && <InfoField label="Damage Remarks" value={asset.damageRemarks} className="col-span-2" />}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {asset.assetStatus === "damaged" && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2">
                                    <AlertCircle className="h-5 w-5" /> Damage Report
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-6">
                                    <InfoField label="Asset Condition" value={<span>{getConditionBadge(asset.assetConditionLabel)}</span>} />
                                    {asset.damageRemarks && <InfoField label="Damage Description" value={asset.damageRemarks} className="col-span-2" />}
                                    {asset.deductionAmount && <InfoField label="Deduction Amount" value={`$${asset.deductionAmount}`} />}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {asset.assetStatus === "lost" && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2">
                                    <AlertCircle className="h-5 w-5" /> Loss Report
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-6">
                                    {asset.damageRemarks && <InfoField label="Circumstances" value={asset.damageRemarks} className="col-span-2" />}
                                    {asset.deductionAmount && <InfoField label="Deduction Amount" value={`$${asset.deductionAmount}`} />}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {asset.assetStatus === "under_repair" && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2">
                                    <Wrench className="h-5 w-5" /> Repair Details
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-6">
                                    <InfoField label="Current Condition" value={<span>{getConditionBadge(asset.assetConditionLabel)}</span>} />
                                    {asset.damageRemarks && <InfoField label="Repair Description" value={asset.damageRemarks} className="col-span-2" />}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {asset.assetStatus === "disposed" && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2">
                                    <Package className="h-5 w-5" /> Disposal Details
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-2 gap-6">
                                    <InfoField label="Disposal Date" value={formatDate(asset.disposalDate)} />
                                    <InfoField label="Disposal Type" value={asset.disposalTypeLabel || asset.disposalType} />
                                    {asset.disposalAmount && <InfoField label="Disposal Amount" value={`$${asset.disposalAmount}`} />}
                                    {asset.disposalApprovedBy && <InfoField label="Approved By" value={asset.disposalApprovedBy} />}
                                    {asset.disposalReason && <InfoField label="Disposal Reason" value={asset.disposalReason} className="col-span-2" />}
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    {asset.assetPhotos && asset.assetPhotos.length > 0 && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2 text-base">
                                    <ImageIcon className="h-4 w-4" /> Asset Photos
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="grid grid-cols-6 gap-2">
                                    {asset.assetPhotos.map((photo: string, idx: number) => (
                                        <a
                                            key={idx}
                                            href={getAssetFileUrl(photo)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="aspect-square rounded-lg overflow-hidden border hover:opacity-80 transition-opacity"
                                        >
                                            <img src={getAssetFileUrl(photo)} alt={`Asset ${idx + 1}`} className="w-full h-full object-cover" />
                                        </a>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    )}
                </div>

                <div className="space-y-6">
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-base">
                                <FileText className="h-4 w-4" /> Documents
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {asset.purchaseInvoiceUrl && <DocumentLink label="Purchase Invoice" url={asset.purchaseInvoiceUrl} />}
                            {asset.warrantyCardUrl && <DocumentLink label="Warranty Card" url={asset.warrantyCardUrl} />}
                            {asset.assignmentFormUrl && <DocumentLink label="Assignment Form" url={asset.assignmentFormUrl} />}
                            {!asset.purchaseInvoiceUrl && !asset.warrantyCardUrl && !asset.assignmentFormUrl && (
                                <p className="text-sm text-muted-foreground text-center py-4">No documents attached</p>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader>
                            <CardTitle className="text-base">Metadata</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3 text-sm">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Created</span>
                                <span className="font-medium">{formatDate(asset.createdAt)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Last Updated</span>
                                <span className="font-medium">{formatDate(asset.updatedAt)}</span>
                            </div>
                        </CardContent>
                    </Card>

                    {history.length > 0 && (
                        <Card>
                            <CardHeader>
                                <CardTitle className="flex items-center gap-2">
                                    <History className="h-5 w-5" /> Status History
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="space-y-6">
                                    {history.map((entry, idx) => (
                                        <div key={entry.id} className="flex gap-4">
                                            <div className="flex flex-col items-center">
                                                <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 bg-muted">
                                                    <Clock className="w-5 h-5 text-muted-foreground" />
                                                </div>
                                                {idx < history.length - 1 && <div className="w-0.5 h-full bg-border mt-2" />}
                                            </div>
                                            <div className="flex-1 pb-4">
                                                <div className="flex items-center justify-between flex-wrap gap-2">
                                                    <div className="flex items-center gap-2">{getStatusBadge(entry.newStatusLabel || entry.newStatus)}</div>
                                                    <span className="text-sm text-muted-foreground whitespace-nowrap">
                                                        {format(new Date(entry.createdAt), "MMM d, yyyy h:mm a")}
                                                    </span>
                                                </div>
                                                {entry.previousStatus && (
                                                    <p className="text-sm text-muted-foreground mt-1">From: {entry.previousStatusLabel || entry.previousStatus}</p>
                                                )}
                                                {entry.assignedTo && <p className="text-sm text-muted-foreground mt-0.5">Assigned to: {entry.assignedTo}</p>}
                                                {entry.remarks && <p className="text-sm text-muted-foreground mt-2 bg-muted/50 p-2 rounded">{entry.remarks}</p>}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </CardContent>
                        </Card>
                    )}
                </div>
            </CardContent>
        </Card>
    );
};

export default AssetView;
