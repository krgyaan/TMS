import * as React from "react";
import { type Control, type FieldPath, type FieldValues } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FieldWrapper } from "./FieldWrapper";
import { AiIndicatorsContext, type FieldIndicator } from "./AiIndicatorsContext";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

export type SelectOption = { id: string; name: string; description?: string };

type SelectFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = {
    control: Control<TFieldValues>;
    name: TName;
    label: React.ReactNode;
    options: Array<SelectOption | { value: string; label: string }>;
    placeholder: string;
    disabled?: boolean;
    valueType?: 'auto' | 'string' | 'number';
    /** Where an option's `description` renders. Defaults to inline on the right. */
    descriptionPlacement?: 'inline' | 'below';
};

export function SelectField<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>>({
    control,
    name,
    label,
    options,
    placeholder,
    disabled,
    valueType = 'auto',
    descriptionPlacement = 'inline',
}: SelectFieldProps<TFieldValues, TName>) {
    const indicators = React.useContext(AiIndicatorsContext);
    const indicator = indicators?.[name as string];
    const normalizedOptions = React.useMemo<SelectOption[]>(() => (options || []).map(option => ("id" in option ? option : { id: option.value, name: option.label })), [options]);

    return (
        <FieldWrapper control={control} name={name} label={label}>
            {field => (
                <Combobox
                    value={String(field.value ?? "")}
                    onChange={v => {
                        if (v === "") {
                            field.onChange(undefined);
                        } else if (valueType === 'number') {
                            const numValue = Number(v);
                            field.onChange(isNaN(numValue) ? v : numValue);
                        } else if (valueType === 'string') {
                            field.onChange(v);
                        } else {
                            // Preserve string values for enum types (like '0', '1', '2', '3')
                            // Check if the current field value is a string enum (single char) or if the value itself is a single char
                            // This handles cases where tlDecision should be '0' | '1' | '2' | '3' as strings
                            const isStringEnum = v.length === 1 && /^[0-3]$/.test(v);
                            if (isStringEnum || typeof field.value === "string") {
                                field.onChange(v);
                            } else {
                                // Try to convert to number for other numeric fields
                                const numValue = Number(v);
                                const isNumeric = !isNaN(numValue) && v.trim() !== "";
                                field.onChange(isNumeric ? numValue : v);
                            }
                        }
                    }}
                    options={normalizedOptions}
                    placeholder={placeholder}
                    disabled={disabled}
                    aiIndicator={indicator}
                    descriptionPlacement={descriptionPlacement}
                />
            )}
        </FieldWrapper>
    );
}

export function Combobox({
    value,
    onChange,
    options,
    placeholder,
    disabled,
    aiIndicator,
    descriptionPlacement = 'inline',
}: {
    value: string;
    onChange: (v: string) => void;
    options: SelectOption[];
    placeholder: string;
    disabled?: boolean;
    aiIndicator?: FieldIndicator | null;
    descriptionPlacement?: 'inline' | 'below';
}) {
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const inputRef = React.useRef<HTMLInputElement>(null);
    const justClosedRef = React.useRef(false);
    const pointerStartRef = React.useRef<{ x: number; y: number } | null>(null);
    const pointerMovedRef = React.useRef(false);
    const selected = options.find(o => o.id === value);
    const filtered = React.useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter(o => (o.name ?? "").toLowerCase().includes(q) || (o.description ?? "").toLowerCase().includes(q));
    }, [options, query]);

    const closeMenu = React.useCallback(() => {
        justClosedRef.current = true;
        setOpen(false);
        setQuery("");
        window.setTimeout(() => {
            justClosedRef.current = false;
        }, 180);
    }, []);

    // Only allow Radix to close the menu (outside click, Escape); opening happens strictly on deliberate tap/click.
    const handleOpenChange = React.useCallback((nextOpen: boolean) => {
        if (nextOpen) return;
        closeMenu();
    }, [closeMenu]);

    const handleTriggerPointerDown = React.useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
        pointerMovedRef.current = false;
    }, []);

    const handleTriggerPointerMove = React.useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
        const start = pointerStartRef.current;
        if (!start) return;
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
            pointerMovedRef.current = true;
        }
    }, []);

    const handleTriggerPointerCancel = React.useCallback(() => {
        pointerMovedRef.current = true;
        pointerStartRef.current = null;
    }, []);

    const handleTriggerClick = React.useCallback(() => {
        const moved = pointerMovedRef.current;
        pointerStartRef.current = null;
        pointerMovedRef.current = false;
        if (disabled || moved || justClosedRef.current) return;
        setOpen(prev => {
            const next = !prev;
            if (!next) setQuery("");
            return next;
        });
    }, [disabled]);

    React.useEffect(() => {
        if (open) {
            // Delay to ensure content has mounted in the portal before focusing
            const id = setTimeout(() => inputRef.current?.focus(), 0);
            return () => clearTimeout(id);
        }
    }, [open]);

    return (
        <DropdownMenu open={open} onOpenChange={handleOpenChange}>
            <DropdownMenuTrigger asChild disabled={disabled}>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="w-full justify-between min-w-0 touch-pan-y"
                    disabled={disabled}
                    onPointerDown={handleTriggerPointerDown}
                    onPointerMove={handleTriggerPointerMove}
                    onPointerCancel={handleTriggerPointerCancel}
                    onClick={handleTriggerClick}
                >
                    <span className="truncate">{selected ? selected.name : placeholder}</span>
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="ml-2 h-4 w-4 shrink-0 opacity-50"
                    >
                        <polyline points="7 10 12 15 17 10" />
                    </svg>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                className="w-[var(--radix-dropdown-menu-trigger-width)] max-w-[calc(100vw-2rem)] p-0"
                align="start"
                onCloseAutoFocus={e => e.preventDefault()}
            >
                <div className="p-2 border-b">
                    <Input
                        ref={inputRef}
                        placeholder="Search..."
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        onKeyDown={e => e.stopPropagation()}
                        className="h-8 w-full"
                    />
                </div>
                <div className="max-h-64 overflow-auto py-1">
                    {filtered.length === 0 && <div className="text-muted-foreground px-2 py-2 text-sm">No results</div>}
                    {filtered.map(o => {
                        const isSelected = value === o.id;
                        const isCreateNew = o.id === "__create_new__";
                        const isAiSuggested = Boolean(
                            aiIndicator &&
                            aiIndicator.suggestedValue !== undefined &&
                            aiIndicator.suggestedValue !== null &&
                            (String(o.id).trim().toLowerCase() === String(aiIndicator.suggestedValue).trim().toLowerCase() ||
                             String(o.name).trim().toLowerCase() === String(aiIndicator.suggestedValue).trim().toLowerCase())
                        );

                        return (
                            <DropdownMenuItem
                                key={`${o.id}-${o.name}`}
                                onSelect={e => {
                                    e.preventDefault();
                                    const next = isSelected ? "" : o.id;
                                    onChange(next);
                                    closeMenu();
                                }}
                                className={cn("flex items-center justify-between gap-2", isCreateNew && "text-primary font-semibold")}
                            >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        viewBox="0 0 20 20"
                                        fill="currentColor"
                                        className={cn("mr-1 h-4 w-4 shrink-0", isSelected ? "opacity-100" : "opacity-0")}
                                    >
                                        <path
                                            fillRule="evenodd"
                                            d="M16.707 5.293a1 1 0 010 1.414l-7.778 7.778a1 1 0 01-1.414 0L3.293 10.95a1 1 0 011.414-1.414l3.394 3.394 7.071-7.071a1 1 0 011.414 0z"
                                            clipRule="evenodd"
                                        />
                                    </svg>
                                    {descriptionPlacement === "below" ? (
                                        <div className="flex min-w-0 flex-1 flex-col">
                                            <span className="whitespace-normal break-words text-foreground">{o.name}</span>
                                            {o.description && <span className="whitespace-normal break-words text-xs text-muted-foreground">{o.description}</span>}
                                        </div>
                                    ) : (
                                        <span className="flex-1 min-w-0 whitespace-normal break-words text-foreground">{o.name}</span>
                                    )}
                                </div>

                                {descriptionPlacement === "inline" && o.description && (
                                    <span className="shrink-0 max-w-[45%] truncate text-xs text-muted-foreground">
                                        {o.description}
                                    </span>
                                )}

                                {isAiSuggested && (
                                    <span
                                        className={cn(
                                            "shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium select-none shadow-2xs",
                                            aiIndicator?.type === "high"
                                                ? "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700"
                                                : "bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
                                        )}
                                        title={aiIndicator?.message}
                                    >
                                        <Sparkles className="h-2.5 w-2.5" />
                                        <span>AI Suggested {aiIndicator?.confidenceValue ? `(${aiIndicator.confidenceValue})` : ""}</span>
                                    </span>
                                )}
                            </DropdownMenuItem>
                        );
                    })}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export default SelectField;
