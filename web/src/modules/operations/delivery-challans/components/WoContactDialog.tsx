import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

export interface WoContactFormPayload {
    name: string;
    designation?: string;
    phone?: string;
    email?: string;
    departments?: "EIC" | "User" | "C&P" | "Finance";
    organization?: string;
}

interface WoContactDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (data: WoContactFormPayload) => void;
    isLoading?: boolean;
}

export function WoContactDialog({ open, onOpenChange, onSubmit, isLoading = false }: WoContactDialogProps) {
    const [name, setName] = useState("");
    const [designation, setDesignation] = useState("");
    const [phone, setPhone] = useState("");
    const [email, setEmail] = useState("");
    const [department, setDepartment] = useState<WoContactFormPayload["departments"] | "">("");
    const [organization, setOrganization] = useState("");

    useEffect(() => {
        if (open) {
            setName("");
            setDesignation("");
            setPhone("");
            setEmail("");
            setDepartment("");
            setOrganization("");
        }
    }, [open]);

    const canSubmit = name.trim().length > 0;

    const handleSubmit = () => {
        if (!canSubmit) return;

        onSubmit({
            name: name.trim(),
            designation: designation.trim() || undefined,
            phone: phone.trim() || undefined,
            email: email.trim() || undefined,
            departments: department || undefined,
            organization: organization.trim() || undefined,
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Add Contact Person</DialogTitle>
                    <DialogDescription>Saved to this project's WO Details contacts for future use.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="wo-contact-name">
                            Name <span className="text-destructive">*</span>
                        </Label>
                        <Input id="wo-contact-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Contact name" />
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="wo-contact-designation">Designation</Label>
                            <Input
                                id="wo-contact-designation"
                                value={designation}
                                onChange={(e) => setDesignation(e.target.value)}
                                placeholder="e.g. Project Engineer"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="wo-contact-department">Department</Label>
                            <Select value={department || undefined} onValueChange={(value) => setDepartment(value as WoContactFormPayload["departments"])}>
                                <SelectTrigger id="wo-contact-department">
                                    <SelectValue placeholder="Select department" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="EIC">EIC</SelectItem>
                                    <SelectItem value="User">User</SelectItem>
                                    <SelectItem value="C&P">C&amp;P</SelectItem>
                                    <SelectItem value="Finance">Finance</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="wo-contact-phone">Phone</Label>
                            <Input id="wo-contact-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="wo-contact-email">Email</Label>
                            <Input id="wo-contact-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="wo-contact-organization">Organization</Label>
                        <Input
                            id="wo-contact-organization"
                            value={organization}
                            onChange={(e) => setOrganization(e.target.value)}
                            placeholder="Organization (optional)"
                        />
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
                        Cancel
                    </Button>
                    <Button type="button" onClick={handleSubmit} disabled={!canSubmit || isLoading}>
                        {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Save Contact
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
