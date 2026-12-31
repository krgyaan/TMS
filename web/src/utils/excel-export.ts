import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

export type ExcelValue = string | number | Date | null | undefined;

export type ExcelColumnType = 'text' | 'number' | 'percent' | 'date';

export interface ExcelColumn<T> {
    header: string;
    value: (row: T) => ExcelValue;
    type?: ExcelColumnType;
    width?: number;
}

export interface ExcelSheet {
    name: string;
    sheet: XLSX.WorkSheet;
}

const NUMBER_FORMAT = '#,##0.00';
const PERCENT_FORMAT = '0.##"%"';
const DATE_FORMAT = 'dd-mm-yyyy';

function parseDate(value: ExcelValue): Date | string {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? '' : value;
    }
    if (typeof value !== 'string') {
        return '';
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return '';
    }

    // Date-only strings are interpreted as local dates so the calendar date
    // does not shift when the workbook is opened in another timezone.
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
    if (dateOnly) {
        const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
        return Number.isNaN(date.getTime()) ? trimmed : date;
    }

    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? trimmed : parsed;
}

function parseNumber(value: ExcelValue): number | string {
    if (value === null || value === undefined) {
        return '';
    }
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : '';
    }
    if (typeof value === 'string') {
        const trimmed = value.trim().replace(/,/g, '');
        if (!trimmed) {
            return '';
        }
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : value;
    }
    return '';
}

function normalizeValue(value: ExcelValue, type: ExcelColumnType): string | number | Date {
    if (type === 'number' || type === 'percent') {
        return parseNumber(value);
    }
    if (type === 'date') {
        return parseDate(value);
    }
    if (value === null || value === undefined) {
        return '';
    }
    return value instanceof Date ? value.toISOString() : String(value);
}

function getColumnFormat(type: ExcelColumnType | undefined): string | undefined {
    switch (type) {
        case 'number':
            return NUMBER_FORMAT;
        case 'percent':
            return PERCENT_FORMAT;
        case 'date':
            return DATE_FORMAT;
        default:
            return undefined;
    }
}

/** Builds a worksheet with a header row, typed cells, column widths and autofilter. */
export function buildTableSheet<T>(columns: ExcelColumn<T>[], rows: T[]): XLSX.WorkSheet {
    const header = columns.map((column) => column.header);
    const body = rows.map((row) => columns.map((column) => normalizeValue(column.value(row), column.type ?? 'text')));

    const sheet = XLSX.utils.aoa_to_sheet([header, ...body], { cellDates: true });

    sheet['!cols'] = columns.map((column) => ({
        wch: column.width ?? Math.max(14, column.header.length + 2),
    }));

    if (columns.length > 0) {
        sheet['!autofilter'] = {
            ref: XLSX.utils.encode_range({
                s: { r: 0, c: 0 },
                e: { r: rows.length, c: columns.length - 1 },
            }),
        };
    }

    columns.forEach((column, columnIndex) => {
        const format = getColumnFormat(column.type);
        if (!format) {
            return;
        }
        for (let rowIndex = 1; rowIndex <= rows.length; rowIndex++) {
            const address = XLSX.utils.encode_cell({ r: rowIndex, c: columnIndex });
            const cell = sheet[address] as XLSX.CellObject | undefined;
            if (cell && (cell.t === 'n' || cell.t === 'd')) {
                cell.z = format;
            }
        }
    });

    return sheet;
}

/** Builds a free-form worksheet (used for summary blocks). */
export function buildRowsSheet(rows: ExcelValue[][], widths: number[] = []): XLSX.WorkSheet {
    const normalized = rows.map((row) =>
        row.map((value) => (value instanceof Date || typeof value === 'number' ? value : value === null || value === undefined ? '' : String(value)))
    );
    const sheet = XLSX.utils.aoa_to_sheet(normalized, { cellDates: true });

    if (widths.length > 0) {
        sheet['!cols'] = widths.map((wch) => ({ wch }));
    }

    return sheet;
}

export function downloadExcelWorkbook(filename: string, sheets: ExcelSheet[]): void {
    const workbook = XLSX.utils.book_new();
    for (const { name, sheet } of sheets) {
        XLSX.utils.book_append_sheet(workbook, sheet, name);
    }

    const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array', cellDates: true });
    saveAs(
        new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        filename
    );
}

export function getExportFilename(prefix: string): string {
    return `${prefix}_${new Date().toISOString().slice(0, 10)}.xlsx`;
}
