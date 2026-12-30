import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CreditCard, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldWrapper } from "@/components/form/FieldWrapper";
import { handleQueryError } from "@/lib/react-query";
import { useCreateCreditCard } from "@/hooks/api/useCreditCardExpenses";
import { addCreditCardFormSchema, type AddCreditCardFormValues } from "../helpers/creditCardExpenses.schema";

interface AddCardModalProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function AddCardModal({ open, onOpenChange }: AddCardModalProps) {
    const createCardMutation = useCreateCreditCard();

    const form = useForm<AddCreditCardFormValues>({
        resolver: zodResolver(addCreditCardFormSchema),
        defaultValues: { name: "", last4: "" },
    });

    useEffect(() => {
        if (open) {
            form.reset({ name: "", last4: "" });
            createCardMutation.reset();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const saving = createCardMutation.isPending;

    const handleSubmit = async (values: AddCreditCardFormValues) => {
        try {
            await createCardMutation.mutateAsync({
                name: values.name.trim(),
                last4: values.last4.trim(),
            });
            onOpenChange(false);
        } catch {
            // Toast and inline Alert display the error
        }
    };

    return (
        <Dialog open={open} onOpenChange={next => !saving && onOpenChange(next)}>
            <DialogContent className="sm:max-w-[440px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <CreditCard className="h-5 w-5 text-primary" />
                        Add Credit Card
                    </DialogTitle>
                    <DialogDescription>
                        Store only a card label/bank name and its last 4 digits. Never enter full card numbers, CVV, or expiry dates.
                    </DialogDescription>
                </DialogHeader>

                {createCardMutation.error && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>{handleQueryError(createCardMutation.error)}</AlertDescription>
                    </Alert>
                )}

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(handleSubmit)} className="space-y-4">
                        <FieldWrapper control={form.control} name="name" label="Card Label / Bank *">
                            {field => (
                                <Input
                                    {...field}
                                    placeholder="e.g., HDFC Corporate, ICICI Business"
                                    maxLength={120}
                                    disabled={saving}
                                />
                            )}
                        </FieldWrapper>

                        <FieldWrapper control={form.control} name="last4" label="Last 4 Digits *">
                            {field => (
                                <Input
                                    value={field.value}
                                    onChange={e => field.onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
                                    inputMode="numeric"
                                    maxLength={4}
                                    placeholder="e.g., 4821"
                                    className="font-mono tracking-widest"
                                    disabled={saving}
                                />
                            )}
                        </FieldWrapper>

                        <DialogFooter className="pt-2">
                            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                                Cancel
                            </Button>
                            <Button type="submit" disabled={saving}>
                                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Save Card
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
}
