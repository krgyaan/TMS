import { useEffect, useId, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MONTH_LABELS } from '@/hooks/useYearMonthFilter';

export type ExportPeriod =
    | { mode: 'month-year'; year: number; month: number }
    | { mode: 'date-range'; fromDate: string; toDate: string };

export type ExportPeriodMode = ExportPeriod['mode'];

interface ExportPeriodDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    dateFieldLabel: string;
    initialYear?: number;
    initialMonth?: number;
    exporting?: boolean;
    onExport: (period: ExportPeriod) => void;
}

export function formatExportPeriod(period: ExportPeriod): string {
    if (period.mode === 'month-year') {
        return `${MONTH_LABELS[period.month - 1]} ${period.year}`;
    }
    return `${period.fromDate} to ${period.toDate}`;
}

export function ExportPeriodDialog({
    open,
    onOpenChange,
    title,
    dateFieldLabel,
    initialYear,
    initialMonth,
    exporting = false,
    onExport,
}: ExportPeriodDialogProps) {
    const id = useId();
    const currentYear = new Date().getFullYear();

    const [mode, setMode] = useState<ExportPeriodMode>('month-year');
    const [year, setYear] = useState('');
    const [month, setMonth] = useState('');
    const [fromDate, setFromDate] = useState<Date | undefined>();
    const [toDate, setToDate] = useState<Date | undefined>();
    const [error, setError] = useState('');

    const yearOptions = useMemo(() => {
        const years = new Set<number>();
        for (let y = currentYear; y >= currentYear - 10; y--) {
            years.add(y);
        }
        if (initialYear) {
            years.add(initialYear);
        }
        return Array.from(years).sort((a, b) => b - a);
    }, [currentYear, initialYear]);

    useEffect(() => {
        if (!open) return;

        setMode('month-year');
        setYear(initialYear ? String(initialYear) : '');
        setMonth(initialMonth ? String(initialMonth) : '');
        setFromDate(undefined);
        setToDate(undefined);
        setError('');
    }, [open, initialYear, initialMonth]);

    const handleModeChange = (value: string) => {
        setMode(value as ExportPeriodMode);
        setError('');
    };

    const handleSubmit = () => {
        if (mode === 'month-year') {
            if (!year || !month) {
                setError('Select both month and year.');
                return;
            }
            onExport({ mode: 'month-year', year: Number(year), month: Number(month) });
        } else {
            if (!fromDate || !toDate) {
                setError('Select both From Date and To Date.');
                return;
            }
            const from = format(fromDate, 'yyyy-MM-dd');
            const to = format(toDate, 'yyyy-MM-dd');
            if (from > to) {
                setError('From Date must be on or before To Date.');
                return;
            }
            onExport({ mode: 'date-range', fromDate: from, toDate: to });
        }

        onOpenChange(false);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>
                        Choose the period to export. The date filter uses: {dateFieldLabel}. Search, section and sort
                        selections from the page still apply.
                    </DialogDescription>
                </DialogHeader>

                <div className="grid gap-4 py-2">
                    <RadioGroup
                        value={mode}
                        onValueChange={handleModeChange}
                        className="grid grid-cols-2 gap-3"
                    >
                        <div className="flex items-center gap-2">
                            <RadioGroupItem value="month-year" id={`${id}-month-year`} />
                            <Label htmlFor={`${id}-month-year`} className="cursor-pointer">
                                Month &amp; Year
                            </Label>
                        </div>
                        <div className="flex items-center gap-2">
                            <RadioGroupItem value="date-range" id={`${id}-date-range`} />
                            <Label htmlFor={`${id}-date-range`} className="cursor-pointer">
                                Date Range
                            </Label>
                        </div>
                    </RadioGroup>

                    {mode === 'month-year' ? (
                        <div className="grid grid-cols-2 gap-3">
                            <div className="grid gap-2">
                                <Label htmlFor={`${id}-month`}>Month</Label>
                                <Select
                                    value={month}
                                    onValueChange={(value) => {
                                        setMonth(value);
                                        setError('');
                                    }}
                                >
                                    <SelectTrigger id={`${id}-month`} className="w-full">
                                        <SelectValue placeholder="Select month" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {MONTH_LABELS.map((label, index) => (
                                            <SelectItem key={label} value={String(index + 1)}>
                                                {label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor={`${id}-year`}>Year</Label>
                                <Select
                                    value={year}
                                    onValueChange={(value) => {
                                        setYear(value);
                                        setError('');
                                    }}
                                >
                                    <SelectTrigger id={`${id}-year`} className="w-full">
                                        <SelectValue placeholder="Select year" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {yearOptions.map((option) => (
                                            <SelectItem key={option} value={String(option)}>
                                                {option}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 gap-3">
                            <DatePicker
                                label="From Date"
                                date={fromDate}
                                onChange={(date) => {
                                    setFromDate(date);
                                    setError('');
                                }}
                                placeholder="Select from date"
                            />
                            <DatePicker
                                label="To Date"
                                date={toDate}
                                onChange={(date) => {
                                    setToDate(date);
                                    setError('');
                                }}
                                placeholder="Select to date"
                            />
                        </div>
                    )}

                    {error && <p className="text-sm text-destructive">{error}</p>}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={exporting}>
                        Cancel
                    </Button>
                    <Button onClick={handleSubmit} disabled={exporting}>
                        {exporting ? 'Exporting...' : 'Export Excel'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
