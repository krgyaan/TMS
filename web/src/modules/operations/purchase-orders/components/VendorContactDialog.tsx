import { useEffect, useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface VendorContactPayload {
    name: string;
    mobile?: string;
    email?: string;
}

interface VendorContactDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (data: VendorContactPayload) => void;
    isLoading?: boolean;
}

export function VendorContactDialog({
    open,
    onOpenChange,
    onSubmit,
    isLoading = false,
}: VendorContactDialogProps) {
    const [name, setName] = useState("");
    const [phone, setPhone] = useState("");
    const [email, setEmail] = useState("");

    useEffect(() => {
        if (!open) return;
        setName("");
        setPhone("");
        setEmail("");
    }, [open]);

    const hasContactMethod = phone.trim().length > 0 || email.trim().length > 0;
    const canSubmit = name.trim().length > 0 && hasContactMethod;

    const handleSubmit = () => {
        if (!canSubmit) return;
        onSubmit({
            name: name.trim(),
            mobile: phone.trim() || undefined,
            email: email.trim() || undefined,
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[460px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <UserPlus className="h-5 w-5" />
                        Add Vendor Contact
                    </DialogTitle>
                    <DialogDescription>
                        Saved to this seller's contact persons for future use.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                    <div className="space-y-2">
                        <Label htmlFor="vendor-contact-name">
                            Name <span className="text-destructive">*</span>
                        </Label>
                        <Input
                            id="vendor-contact-name"
                            value={name}
                            onChange={event => setName(event.target.value)}
                            placeholder="Contact person name"
                        />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="vendor-contact-phone">Phone</Label>
                            <Input
                                id="vendor-contact-phone"
                                type="tel"
                                value={phone}
                                onChange={event => setPhone(event.target.value)}
                                placeholder="e.g. +91-9876543210"
                                maxLength={22}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="vendor-contact-email">Email</Label>
                            <Input
                                id="vendor-contact-email"
                                type="email"
                                value={email}
                                onChange={event => setEmail(event.target.value)}
                                placeholder="contact@example.com"
                            />
                        </div>
                    </div>
                    {!hasContactMethod && (
                        <p className="text-xs text-destructive">
                            Enter either phone or email.
                        </p>
                    )}
                </div>

                <DialogFooter>
                    <Button
                        type="button"
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                        disabled={isLoading}
                    >
                        Cancel
                    </Button>
                    <Button type="button" onClick={handleSubmit} disabled={!canSubmit || isLoading}>
                        {isLoading ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Adding...
                            </>
                        ) : (
                            <>
                                <UserPlus className="mr-2 h-4 w-4" />
                                Add Contact
                            </>
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
