export function parseCsv(text: string): string[][] {
    const records: string[][] = [];
    let record: string[] = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const char = text[i];

        if (inQuotes) {
            if (char === '"') {
                if (text[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += char;
            }
        } else if (char === '"' && field === "") {
            inQuotes = true;
        } else if (char === ",") {
            record.push(field);
            field = "";
        } else if (char === "\n" || char === "\r") {
            if (char === "\r" && text[i + 1] === "\n") i++;
            record.push(field);
            records.push(record);
            record = [];
            field = "";
        } else {
            field += char;
        }
    }

    if (inQuotes) throw new Error("Unclosed quote in CSV");

    if (field !== "" || record.length > 0) {
        record.push(field);
        records.push(record);
    }

    return records;
}

const escapeCsvField = (value: string) =>
    /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

export function toCsv(records: string[][]): string {
    return records.map(record => record.map(escapeCsvField).join(",")).join("\r\n") + "\r\n";
}
