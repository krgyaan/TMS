import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useInventoryItemLookup } from "@/hooks/api/useInventoryItems";
import { cn } from "@/lib/utils";
import type { InventoryItemLookup } from "@/types/inventory-item.types";
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface ItemCodeComboboxProps {
    value?: string | null;
    onSelect: (item: InventoryItemLookup | null) => void;
    disabled?: boolean;
    placeholder?: string;
    /** Set to false where an item code must be selected. */
    allowClear?: boolean;
}

/**
 * Shared Item Master picker for line items (WO BOQ, RFQ, PO).
 * Backed by the read-only /inventory-items/lookup feed.
 */
export function ItemCodeCombobox({ value, onSelect, disabled, placeholder = "Select item code", allowClear = true }: ItemCodeComboboxProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [search, setSearch] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    const justClosedRef = useRef(false);
    const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
    const pointerMovedRef = useRef(false);

    const closeMenu = () => {
        justClosedRef.current = true;
        setOpen(false);
        setQuery("");
        window.setTimeout(() => {
            justClosedRef.current = false;
        }, 180);
    };

    // Only allow Radix to close the menu (outside click, Escape); opening happens strictly on deliberate tap/click.
    const handleOpenChange = (nextOpen: boolean) => {
        if (nextOpen) return;
        closeMenu();
    };

    const handleTriggerPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
        pointerMovedRef.current = false;
    };

    const handleTriggerPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
        const start = pointerStartRef.current;
        if (!start) return;
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
            pointerMovedRef.current = true;
        }
    };

    const handleTriggerPointerCancel = () => {
        pointerMovedRef.current = true;
        pointerStartRef.current = null;
    };

    const handleTriggerClick = () => {
        const moved = pointerMovedRef.current;
        pointerStartRef.current = null;
        pointerMovedRef.current = false;
        if (disabled || moved || justClosedRef.current) return;
        setOpen(prev => {
            const next = !prev;
            if (!next) setQuery("");
            return next;
        });
    };

    useEffect(() => {
        const timer = window.setTimeout(() => setSearch(query.trim()), 300);
        return () => window.clearTimeout(timer);
    }, [query]);

    useEffect(() => {
        if (open) {
            const id = window.setTimeout(() => inputRef.current?.focus(), 0);
            return () => window.clearTimeout(id);
        }
    }, [open]);

    const { data, isLoading, isError } = useInventoryItemLookup({
        search,
        limit: 50,
    });
    const items = data?.data ?? [];

    return (
        <DropdownMenu open={open} onOpenChange={handleOpenChange}>
            <DropdownMenuTrigger asChild disabled={disabled}>
                <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={open}
                    className="h-8 w-full justify-between px-2 text-xs font-normal touch-pan-y"
                    disabled={disabled}
                    onPointerDown={handleTriggerPointerDown}
                    onPointerMove={handleTriggerPointerMove}
                    onPointerCancel={handleTriggerPointerCancel}
                    onClick={handleTriggerClick}
                >
                    <span className={cn("truncate text-left", !value && "text-muted-foreground")}>
                        {value || placeholder}
                    </span>
                    <ChevronDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                className="w-[var(--radix-dropdown-menu-trigger-width)] max-w-[calc(100vw-2rem)] p-0"
                align="start"
                onCloseAutoFocus={e => e.preventDefault()}
            >
                <div className="border-b p-2">
                    <Input
                        ref={inputRef}
                        placeholder="Search by item code, name or HSN..."
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => event.stopPropagation()}
                        className="h-8 w-full text-xs"
                    />
                </div>
                <div className="max-h-64 overflow-y-auto py-1">
                    {value && allowClear && (
                        <DropdownMenuItem
                            className="text-xs text-muted-foreground"
                            onSelect={e => {
                                e.preventDefault();
                                onSelect(null);
                                closeMenu();
                            }}
                        >
                            Clear selection
                        </DropdownMenuItem>
                    )}
                    {isLoading && (
                        <div className="px-3 py-2 text-xs text-muted-foreground">Loading items...</div>
                    )}
                    {isError && (
                        <div className="px-3 py-2 text-xs text-destructive">
                            Unable to load item master. Please retry.
                        </div>
                    )}
                    {!isLoading && !isError && items.length === 0 && (
                        <div className="px-3 py-2 text-xs text-muted-foreground">No results</div>
                    )}
                    {items.map((item) => (
                        <DropdownMenuItem
                            key={item.id}
                            className="items-start whitespace-normal px-3 py-2"
                            onSelect={e => {
                                e.preventDefault();
                                onSelect(item);
                                closeMenu();
                            }}
                        >
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-xs">{item.itemCode}</span>
                                    <span className="truncate text-sm">{item.itemName}</span>
                                </div>
                                <div className="mt-0.5 flex flex-wrap gap-2 text-xs text-muted-foreground">
                                    {item.hsnCode && <span>HSN/SAC: {item.hsnCode}</span>}
                                    <span>{item.unit}</span>
                                </div>
                            </div>
                        </DropdownMenuItem>
                    ))}
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export default ItemCodeCombobox;
