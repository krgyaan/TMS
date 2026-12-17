import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { VendorSendPayload } from "@/services/api/vendor-dispatch.api";
import { formatWhatsappNumber, normalizeEmailInput, normalizeNumberInput, uniqueStrings } from "../vendorContacts";

interface VendorSendPickerProps {
    value: VendorSendPayload;
    onChange: (value: VendorSendPayload) => void;
    /** Contacts already saved on the PO/VWO (vendor contact person and seller email). */
    emailOptions: Array<string | null | undefined>;
    numberOptions: Array<string | null | undefined>;
    /** Document name used in the question, e.g. "Purchase Order" or "Work Order". */
    docLabel?: string;
    /** Recipient noun used in the question, e.g. "vendor" or "customer". */
    partyLabel?: string;
    /** Entries chosen by the Team Leader: always checked and cannot be removed. */
    lockedEmails?: string[];
    lockedNumbers?: string[];
    disabled?: boolean;
    /** Hide the Yes/No question when the caller has already decided to send. */
    showToggle?: boolean;
}

const toggleItem = (list: string[], item: string) => (list.includes(item) ? list.filter(x => x !== item) : [...list, item]);

interface ContactGroupProps {
    label: string;
    choices: string[];
    selected: string[];
    locked: string[];
    format: (value: string) => string;
    onToggle: (value: string) => void;
    input: string;
    onInputChange: (value: string) => void;
    onAdd: () => void;
    placeholder: string;
    inputType: string;
    disabled: boolean;
}

const ContactGroup: React.FC<ContactGroupProps> = ({
    label,
    choices,
    selected,
    locked,
    format,
    onToggle,
    input,
    onInputChange,
    onAdd,
    placeholder,
    inputType,
    disabled,
}) => (
    <div className="space-y-1.5">
        <Label className="text-xs font-medium">{label}</Label>
        <div className="space-y-1.5 rounded-md border border-border p-2.5">
            {choices.length === 0 && <p className="text-xs text-muted-foreground">None saved. Add one below.</p>}
            {choices.map(choice => {
                const isLocked = locked.includes(choice);
                return (
                    <label key={choice} className="flex cursor-pointer items-center gap-2 text-xs">
                        <Checkbox
                            checked={isLocked || selected.includes(choice)}
                            onCheckedChange={() => onToggle(choice)}
                            disabled={disabled || isLocked}
                        />
                        <span>
                            {format(choice)}
                            {isLocked && <span className="text-muted-foreground"> · added by TL</span>}
                        </span>
                    </label>
                );
            })}
        </div>
        <div className="flex gap-2">
            <Input
                type={inputType}
                value={input}
                placeholder={placeholder}
                onChange={e => onInputChange(e.target.value)}
                onKeyDown={e => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        onAdd();
                    }
                }}
                disabled={disabled}
                className="text-xs"
            />
            <Button type="button" size="sm" variant="outline" onClick={onAdd} disabled={disabled || !input.trim()}>
                Add
            </Button>
        </div>
    </div>
);

export const VendorSendPicker: React.FC<VendorSendPickerProps> = ({
    value,
    onChange,
    emailOptions,
    numberOptions,
    docLabel = "PO",
    partyLabel = "vendor",
    lockedEmails = [],
    lockedNumbers = [],
    disabled = false,
    showToggle = true,
}) => {
    const [extraEmails, setExtraEmails] = useState<string[]>([]);
    const [extraNumbers, setExtraNumbers] = useState<string[]>([]);
    const [emailInput, setEmailInput] = useState("");
    const [numberInput, setNumberInput] = useState("");
    const [error, setError] = useState<string | null>(null);

    const emailChoices = uniqueStrings([
        ...lockedEmails,
        ...emailOptions.map(email => email?.trim().toLowerCase()),
        ...value.emails.map(normalizeEmailInput),
        ...extraEmails,
    ]);
    const numberChoices = uniqueStrings([
        ...lockedNumbers,
        ...numberOptions.map(number => (number ? normalizeNumberInput(number) : null)),
        ...value.numbers.map(normalizeNumberInput),
        ...extraNumbers,
    ]);

    const setSendCopy = (sendCopy: boolean) =>
        onChange(sendCopy ? { ...value, sendCopy: true } : { sendCopy: false, emails: [], numbers: [] });

    const addEmail = () => {
        const email = normalizeEmailInput(emailInput);
        if (!email) {
            setError(`"${emailInput.trim()}" is not a valid email address`);
            return;
        }
        if (lockedEmails.includes(email)) {
            setError(`${email} was already added by the Team Leader`);
            return;
        }
        setExtraEmails(prev => uniqueStrings([...prev, email]));
        if (!value.emails.includes(email)) {
            onChange({ ...value, emails: [...value.emails, email] });
        }
        setEmailInput("");
        setError(null);
    };

    const addNumber = () => {
        const number = normalizeNumberInput(numberInput);
        if (!number) {
            setError(`"${numberInput.trim()}" is not a valid WhatsApp number`);
            return;
        }
        if (lockedNumbers.includes(number)) {
            setError(`${formatWhatsappNumber(number)} was already added by the Team Leader`);
            return;
        }
        setExtraNumbers(prev => uniqueStrings([...prev, number]));
        if (!value.numbers.includes(number)) {
            onChange({ ...value, numbers: [...value.numbers, number] });
        }
        setNumberInput("");
        setError(null);
    };

    return (
        <div className="space-y-3">
            {showToggle && (
                <div className="space-y-1.5">
                    <Label className="text-xs font-medium">Send {docLabel} copy to {partyLabel}?</Label>
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            type="button"
                            size="sm"
                            variant={value.sendCopy ? "default" : "outline"}
                            disabled={disabled}
                            onClick={() => {
                                setError(null);
                                setSendCopy(true);
                            }}
                        >
                            Yes
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant={value.sendCopy ? "outline" : "default"}
                            disabled={disabled}
                            onClick={() => {
                                setError(null);
                                setSendCopy(false);
                            }}
                        >
                            No
                        </Button>
                    </div>
                </div>
            )}

            {value.sendCopy && (
                <div className="space-y-3">
                    <ContactGroup
                        label="Email addresses"
                        choices={emailChoices}
                        selected={value.emails}
                        format={email => email}
                        onToggle={email => onChange({ ...value, emails: toggleItem(value.emails, email) })}
                        locked={lockedEmails}
                        input={emailInput}
                        onInputChange={setEmailInput}
                        onAdd={addEmail}
                        placeholder={partyLabel === "customer" ? "customer@example.com" : "vendor@example.com"}
                        inputType="email"
                        disabled={disabled}
                    />
                    <ContactGroup
                        label="WhatsApp numbers"
                        choices={numberChoices}
                        selected={value.numbers}
                        format={formatWhatsappNumber}
                        onToggle={number => onChange({ ...value, numbers: toggleItem(value.numbers, number) })}
                        locked={lockedNumbers}
                        input={numberInput}
                        onInputChange={setNumberInput}
                        onAdd={addNumber}
                        placeholder="10-digit or with country code"
                        inputType="tel"
                        disabled={disabled}
                    />
                    {error && <p className="text-xs text-destructive">{error}</p>}
                </div>
            )}
        </div>
    );
};
