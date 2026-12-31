import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Copy, Loader2, Pencil, Plus, Search, ShieldAlert, Trash2, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import {
    useCreateItemTemplate,
    useDeactivateItemTemplate,
    useItemTemplates,
    useUpdateItemTemplate,
} from "@/hooks/api/useInventoryItems";
import { UNIT_OPTIONS } from "./helpers/inventoryItem.config";
import { paths } from "@/app/routes/paths";
import type { CatalogConversionPair, ItemTemplateFieldRecord, ItemTemplatePayload, ItemTemplateRecord } from "@/types/inventory-item.types";

const controlClass = "h-9 w-full rounded-md border border-slate-400 bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-slate-600";

type OptionDraft = { value: string; codeToken: string; helper?: string };
type ConversionMode = "manual" | "fixed" | "formula";
type ConversionDraft = {
    from: string;
    to: string;
    mode: ConversionMode;
    factor: string;
    formula: string;
    conditionField: string;
    conditionValue: string;
};
const compactControlClass = "h-8 rounded-md border border-slate-400 bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-slate-600";

type FieldHsnOverrideDraft = { fieldValue: string; hsnCode: string };
type FieldDraft = ItemTemplateFieldRecord & {
    optionDrafts: OptionDraft[];
    showCondition?: boolean;
    showHsnOverrides?: boolean;
    hsnOverrides?: FieldHsnOverrideDraft[];
};
type TemplateFormState = Omit<ItemTemplatePayload, "fields"> & {
    fields: FieldDraft[];
    conversionDrafts: ConversionDraft[];
};

const emptyConversionDraft = (defaultFrom = ""): ConversionDraft => ({
    from: defaultFrom,
    to: "",
    mode: "manual",
    factor: "",
    formula: "",
    conditionField: "",
    conditionValue: "",
});

const parseConversionsToDrafts = (
    rawPairs?: string | null,
    pairsByField?: Record<string, Record<string, CatalogConversionPair[]>> | null,
): ConversionDraft[] => {
    const drafts: ConversionDraft[] = [];
    if (pairsByField && Object.keys(pairsByField).length) {
        for (const [fieldKey, byValue] of Object.entries(pairsByField)) {
            for (const [fieldValue, pairs] of Object.entries(byValue || {})) {
                for (const pair of pairs || []) {
                    drafts.push({
                        from: pair.from,
                        to: pair.to,
                        mode: pair.formula ? "formula" : pair.factor !== undefined ? "fixed" : "manual",
                        factor: pair.factor !== undefined ? String(pair.factor) : "",
                        formula: pair.formula || "",
                        conditionField: fieldKey,
                        conditionValue: fieldValue,
                    });
                }
            }
        }
        return drafts;
    }
    if (!rawPairs?.trim() || rawPairs.trim().toUpperCase() === "NONE") return [];
    for (const entry of rawPairs.split(",").map(s => s.trim()).filter(Boolean)) {
        const arrowIdx = entry.indexOf("->");
        if (arrowIdx < 0) continue;
        const from = entry.slice(0, arrowIdx).trim();
        const rest = entry.slice(arrowIdx + 2).trim();
        const eqIdx = rest.indexOf("=");
        if (eqIdx < 0) {
            if (from && rest) drafts.push({ from, to: rest, mode: "manual", factor: "", formula: "", conditionField: "", conditionValue: "" });
            continue;
        }
        const to = rest.slice(0, eqIdx).trim();
        const spec = rest.slice(eqIdx + 1).trim();
        if (!from || !to) continue;
        if (spec.toLowerCase().startsWith("formula:")) {
            drafts.push({ from, to, mode: "formula", factor: "", formula: spec.slice("formula:".length).trim(), conditionField: "", conditionValue: "" });
        } else {
            drafts.push({ from, to, mode: "fixed", factor: spec, formula: "", conditionField: "", conditionValue: "" });
        }
    }
    return drafts;
};

const serializeConversionDrafts = (drafts: ConversionDraft[]): {
    conversionPairs: string | null;
    conversionPairsByField: Record<string, Record<string, CatalogConversionPair[]>> | null;
    error?: string;
} => {
    const active = drafts.filter(d => d.from.trim() || d.to.trim());
    if (!active.length) return { conversionPairs: "NONE", conversionPairsByField: null };

    const conditional = active.filter(d => d.conditionField.trim() && d.conditionValue.trim());
    const unconditional = active.filter(d => !d.conditionField.trim() || !d.conditionValue.trim());

    for (const d of active) {
        if (!d.from.trim() || !d.to.trim()) return { conversionPairs: "NONE", conversionPairsByField: null, error: "Each conversion rule needs both From and To units." };
        if (d.from.trim() === d.to.trim()) return { conversionPairs: "NONE", conversionPairsByField: null, error: `Conversion From and To units cannot both be "${d.from.trim()}".` };
        if (d.mode === "fixed") {
            const num = Number(d.factor);
            if (!Number.isFinite(num) || num <= 0) return { conversionPairs: "NONE", conversionPairsByField: null, error: `Fixed factor for ${d.from} → ${d.to} must be a positive number.` };
        }
        if (d.mode === "formula" && !d.formula.trim()) {
            return { conversionPairs: "NONE", conversionPairsByField: null, error: `Enter a formula for ${d.from} → ${d.to}.` };
        }
    }

    if (conditional.length) {
        const fieldKeys = [...new Set(conditional.map(d => d.conditionField.trim()))];
        if (fieldKeys.length > 1) {
            return { conversionPairs: "NONE", conversionPairsByField: null, error: "Conditional conversions must all use the same specification field." };
        }
        const byField: Record<string, Record<string, CatalogConversionPair[]>> = { [fieldKeys[0]]: {} };
        for (const d of conditional) {
            const val = d.conditionValue.trim();
            const pair: CatalogConversionPair = {
                from: d.from.trim(),
                to: d.to.trim(),
                ...(d.mode === "fixed" ? { factor: Number(d.factor) } : {}),
                ...(d.mode === "formula" ? { formula: d.formula.trim() } : {}),
            };
            byField[fieldKeys[0]][val] = [...(byField[fieldKeys[0]][val] || []), pair];
        }
        return { conversionPairs: null, conversionPairsByField: byField };
    }

    const encoded = unconditional
        .map(d => {
            const base = `${d.from.trim()}->${d.to.trim()}`;
            if (d.mode === "fixed") return `${base}=${Number(d.factor)}`;
            if (d.mode === "formula") return `${base}=formula:${d.formula.trim()}`;
            return base;
        })
        .join(", ");
    return { conversionPairs: encoded || "NONE", conversionPairsByField: null };
};

const toCamelKey = (label: string): string => {
    const cleaned = label.replace(/\([^)]*\)/g, "").replace(/[^A-Za-z0-9 ]+/g, " ").trim();
    if (!cleaned) return "";
    return cleaned
        .split(/\s+/)
        .map((word, idx) => (idx === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()))
        .join("");
};

const parseOptionsToDrafts = (raw?: string | null): OptionDraft[] => {
    if (!raw?.trim()) return [{ value: "", codeToken: "" }];
    const parsed = raw
        .split(";")
        .map(s => s.trim())
        .filter(Boolean)
        .map(entry => {
            const [mainPart, helperPart] = entry.split("||");
            const doubleColon = mainPart.indexOf("::");
            if (doubleColon >= 0) {
                return {
                    value: mainPart.slice(0, doubleColon).trim(),
                    codeToken: mainPart.slice(doubleColon + 2).trim(),
                    helper: helperPart?.trim(),
                };
            }
            if (/^\d+:\d+$/.test(mainPart.trim())) {
                return { value: mainPart.trim(), codeToken: "", helper: helperPart?.trim() };
            }
            const colon = mainPart.indexOf(":");
            return {
                value: (colon >= 0 ? mainPart.slice(0, colon) : mainPart).trim(),
                codeToken: colon >= 0 ? mainPart.slice(colon + 1).trim() : "",
                helper: helperPart?.trim(),
            };
        });
    return parsed.length ? parsed : [{ value: "", codeToken: "" }];
};

const serializeDraftsToOptions = (drafts: OptionDraft[]): string | null => {
    const valid = drafts.filter(d => d.value.trim());
    if (!valid.length) return null;
    return valid
        .map(d => {
            const val = d.value.trim();
            const tok = d.codeToken.trim();
            const sep = val.includes(":") ? "::" : ":";
            const base = tok ? `${val}${sep}${tok}` : val;
            return d.helper?.trim() ? `${base}||${d.helper.trim()}` : base;
        })
        .join("; ");
};

const parseSimpleShowWhen = (raw?: string | null): { mode: "always" | "simple" | "advanced"; field: string; value: string } => {
    const trimmed = raw?.trim() || "";
    if (!trimmed) return { mode: "always", field: "", value: "" };
    if (trimmed.includes(";")) return { mode: "advanced", field: "", value: "" };
    const match = trimmed.match(/^showWhen:\s*([A-Za-z][A-Za-z0-9_]*)=(.*)$/);
    if (!match) return { mode: "advanced", field: "", value: "" };
    return { mode: "simple", field: match[1], value: match[2].trim() };
};

const emptyField = (): FieldDraft => ({
    fieldKey: "",
    label: "",
    kind: "select",
    isRequired: true,
    options: "",
    optionDrafts: [{ value: "", codeToken: "" }],
    minValue: null,
    minExclusive: false,
    maxValue: null,
    isInteger: false,
    suffix: "",
    listColumn: null,
    visibilityRules: "",
    showCondition: false,
    showHsnOverrides: false,
    hsnOverrides: [],
});

const emptyForm = (): TemplateFormState => ({
    itemGroup: "Common",
    category: "",
    itemName: "",
    codeTemplate: "",
    defaultHsn: "",
    defaultHsnByField: null,
    defaultUnit: "Nos.",
    unitOptions: "Nos.",
    conversionPairs: "NONE",
    conversionPairsByField: null,
    pending: false,
    hsnNotApplicable: false,
    isActive: true,
    fields: [],
    conversionDrafts: [],
});

export default function ItemCatalogManagePage() {
    const navigate = useNavigate();
    const { isAdmin, isSuperUser, canCreate, canUpdate, canDelete } = useAuth();
    const { data: templates = [], isLoading, error, refetch } = useItemTemplates();
    const createTemplate = useCreateItemTemplate();
    const updateTemplate = useUpdateItemTemplate();
    const deactivateTemplate = useDeactivateItemTemplate();

    const [search, setSearch] = useState("");
    const [categoryFilter, setCategoryFilter] = useState<string>("");
    const [editingId, setEditingId] = useState<number | "new" | null>(null);
    const [form, setForm] = useState<TemplateFormState>(emptyForm());
    const [keyEditedManually, setKeyEditedManually] = useState<Record<number, boolean>>({});
    const [formError, setFormError] = useState<string | null>(null);
    const [newCategoryMode, setNewCategoryMode] = useState(false);

    const categories = useMemo(
        () => [...new Set(templates.map(t => t.category))].sort(),
        [templates],
    );

    const filteredTemplates = useMemo(() => {
        const q = search.trim().toLowerCase();
        return templates.filter(t => {
            if (categoryFilter && t.category !== categoryFilter) return false;
            if (!q) return true;
            return (
                t.itemName.toLowerCase().includes(q)
                || t.category.toLowerCase().includes(q)
                || (t.codeTemplate || "").toLowerCase().includes(q)
                || (t.defaultHsn || "").toLowerCase().includes(q)
            );
        });
    }, [templates, categoryFilter, search]);

    const codeTemplateValidation = useMemo(() => {
        const tpl = (form.codeTemplate || "").trim();
        if (!tpl) return { unknownKeys: [] as string[], caseMismatches: [] as { templateKey: string; fieldKey: string }[], samples: ["ITM-0001 (auto sequence)"] };

        const templateKeys = [...tpl.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(match => match[1]);
        const definedFields = form.fields.filter(f => f.fieldKey.trim());
        const findField = (key: string) =>
            definedFields.find(f => f.fieldKey.trim() === key)
            ?? definedFields.find(f => f.fieldKey.trim().toLowerCase() === key.toLowerCase());

        const unknownKeys = [...new Set(templateKeys.filter(key => !findField(key)))];
        const caseMismatches: { templateKey: string; fieldKey: string }[] = [];
        for (const key of new Set(templateKeys)) {
            const exact = definedFields.find(f => f.fieldKey.trim() === key);
            if (!exact) {
                const ci = definedFields.find(f => f.fieldKey.trim().toLowerCase() === key.toLowerCase());
                if (ci) caseMismatches.push({ templateKey: key, fieldKey: ci.fieldKey.trim() });
            }
        }

        const numberSampleAt = (field: FieldDraft, fieldIndex: number, variant: number): string => {
            const keyLower = `${field.fieldKey} ${field.label}`.toLowerCase();
            let presets: number[];
            if (keyLower.includes("thick")) presets = [2, 3, 5];
            else if (keyLower.includes("lip")) presets = [20, 25, 0];
            else if (keyLower.includes("width")) presets = [100, 150, 75];
            else if (keyLower.includes("height")) presets = [50, 60, 75];
            else if (keyLower.includes("length")) presets = [300, 600, 1000];
            else if (keyLower.includes("dia")) presets = [250, 300, 400];
            else if (keyLower.includes("ton")) presets = [1.5, 2, 3];
            else if (keyLower.includes("star")) presets = [3, 5, 4];
            else if (keyLower.includes("volt")) presets = [12, 24, 48];
            else if (keyLower.includes("watt")) presets = [540, 450, 600];
            else if (keyLower.includes("cfm")) presets = [2000, 3500, 5000];
            else if (keyLower.includes("btu")) presets = [18000, 24000, 12000];
            else if (keyLower.includes("amp") || keyLower.includes("current")) presets = [10, 20, 40];
            else {
                const fallbackPools = [
                    [100, 150, 75],
                    [50, 60, 120],
                    [20, 25, 40],
                    [2, 3, 5],
                    [300, 450, 600],
                ];
                presets = fallbackPools[fieldIndex % fallbackPools.length];
            }

            const min = field.minValue !== null && field.minValue !== undefined && field.minValue !== "" ? Number(field.minValue) : undefined;
            const max = field.maxValue !== null && field.maxValue !== undefined && field.maxValue !== "" ? Number(field.maxValue) : undefined;
            let value = presets[variant % presets.length];
            if (min !== undefined && Number.isFinite(min)) {
                const floor = field.minExclusive ? min + (field.isInteger ? 1 : 0.5) : min;
                if (value < floor) value = floor + variant * (field.isInteger ? 1 : 0.5);
            }
            if (max !== undefined && Number.isFinite(max) && value > max) {
                const floor = min !== undefined && Number.isFinite(min) ? (field.minExclusive ? min + 1 : min) : 1;
                value = Math.max(floor, max - variant);
            }
            const rounded = field.isInteger ? Math.round(value) : Number(value.toFixed(2));
            return String(rounded);
        };

        const textSampleAt = (variant: number): string => ["STD", "HEAVY", "PRO"][variant % 3];

        const buildSampleCode = (sampleValues: Record<string, string>) => {
            const fieldVisibleInSample = (field: FieldDraft) => {
                const rule = parseSimpleShowWhen(field.visibilityRules);
                if (rule.mode === "simple" && rule.field && rule.value) {
                    return sampleValues[rule.field] === rule.value;
                }
                return true;
            };
            const SENTINEL = "\u0000";
            const segments = tpl.split("/").flatMap(segment => {
                const matches = [...segment.matchAll(/\{([A-Za-z0-9_]+)\}/g)];
                if (!matches.length) return [segment];
                let omittedCount = 0;
                const replaced = segment.replace(/\{([A-Za-z0-9_]+)\}/g, (fullMatch, key: string, offset: number) => {
                    const field = findField(key);
                    if (!field) return `{${key}}`;
                    if (!fieldVisibleInSample(field)) {
                        omittedCount++;
                        return SENTINEL;
                    }
                    const realKey = field.fieldKey.trim();
                    const chosen = sampleValues[realKey];
                    let token: string;
                    if (field.kind === "select") {
                        const opt = field.optionDrafts.find(o => o.value.trim() === chosen) || field.optionDrafts.find(o => o.value.trim());
                        const rawToken = opt?.codeToken?.trim() || opt?.value?.trim() || `{${key}}`;
                        token = rawToken.replace(/\s+/g, "-").replace(/[^A-Za-z0-9.+%:_-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "") || `{${key}}`;
                    } else {
                        token = chosen || (field.kind === "number" ? "100" : "STD");
                    }
                    const cleanSuffix = field.suffix?.trim().replace(/\s+/g, "");
                    if (cleanSuffix) {
                        const afterText = segment.slice(offset + fullMatch.length);
                        if (!afterText.toLowerCase().startsWith(cleanSuffix.toLowerCase()) && !token.toLowerCase().endsWith(cleanSuffix.toLowerCase())) {
                            token = `${token}${cleanSuffix}`;
                        }
                    }
                    return token;
                });
                if (omittedCount === matches.length) return [];
                if (omittedCount === 0) return [replaced];
                const cleaned = replaced
                    .replace(new RegExp(`([xX-])${SENTINEL}(?=[xX-]|$)`, "g"), "")
                    .replace(new RegExp(`${SENTINEL}([xX-])`, "g"), "")
                    .replace(new RegExp(SENTINEL, "g"), "")
                    .replace(/^[xX-]+|[xX-]+$/g, "");
                return cleaned ? [cleaned] : [];
            });
            return segments.join("/");
        };

        const samples: string[] = [];
        const addUnique = (code: string) => {
            if (code && !samples.includes(code) && samples.length < 3) {
                samples.push(code);
            }
        };

        const maxVariants = 6;
        for (let variant = 0; variant < maxVariants && samples.length < 3; variant++) {
            const values: Record<string, string> = {};
            definedFields.forEach((field, fieldIndex) => {
                const key = field.fieldKey.trim();
                if (field.kind === "select") {
                    const opts = field.optionDrafts.map(o => o.value.trim()).filter(Boolean);
                    values[key] = opts.length ? opts[variant % opts.length] : "";
                } else if (field.kind === "number") {
                    values[key] = numberSampleAt(field, fieldIndex, variant);
                } else {
                    values[key] = textSampleAt(variant);
                }
            });
            addUnique(buildSampleCode(values));
        }

        return { unknownKeys, caseMismatches, samples: samples.length ? samples : [tpl] };
    }, [form.codeTemplate, form.fields]);

    if (!isAdmin && !isSuperUser) {
        return (
            <Card>
                <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
                    <ShieldAlert className="h-10 w-10 text-destructive" />
                    <CardTitle>Access Denied</CardTitle>
                    <p className="text-sm text-muted-foreground">Only Admins and Superusers can manage the Item Catalog.</p>
                </CardContent>
            </Card>
        );
    }

    const startCreate = () => {
        setNewCategoryMode(false);
        setEditingId("new");
        setForm(emptyForm());
        setKeyEditedManually({});
        setFormError(null);
    };

    const loadTemplateIntoForm = (template: ItemTemplateRecord, asClone: boolean) => {
        setNewCategoryMode(false);
        setEditingId(asClone ? "new" : template.id);
        const manualMap: Record<number, boolean> = {};
        template.fields.forEach((_, idx) => {
            manualMap[idx] = !asClone;
        });
        setKeyEditedManually(manualMap);
        setForm({
            itemGroup: template.itemGroup,
            category: template.category,
            itemName: asClone ? `${template.itemName} Copy` : template.itemName,
            codeTemplate: template.codeTemplate || "",
            defaultHsn: template.defaultHsn || "",
            defaultHsnByField: template.defaultHsnByField ?? null,
            defaultUnit: template.defaultUnit || "Nos.",
            unitOptions: template.unitOptions || template.defaultUnit || "Nos.",
            conversionPairs: template.conversionPairs ?? "NONE",
            conversionPairsByField: template.conversionPairsByField ?? null,
            pending: template.pending,
            hsnNotApplicable: template.hsnNotApplicable,
            sortOrder: template.sortOrder,
            isActive: template.isActive,
            conversionDrafts: parseConversionsToDrafts(template.conversionPairs, template.conversionPairsByField),
            fields: template.fields.map(f => {
                const fieldHsnEntries = Object.entries(template.defaultHsnByField?.[f.fieldKey] || {})
                    .map(([fieldValue, hsnCode]) => ({ fieldValue, hsnCode: hsnCode || "" }));
                return {
                    fieldKey: f.fieldKey,
                    label: f.label,
                    kind: f.kind,
                    isRequired: f.isRequired,
                    options: f.options || "",
                    optionDrafts: parseOptionsToDrafts(f.options),
                    minValue: f.minValue ?? null,
                    minExclusive: Boolean(f.minExclusive),
                    maxValue: f.maxValue ?? null,
                    isInteger: Boolean(f.isInteger),
                    suffix: f.suffix || "",
                    listColumn: f.listColumn ?? null,
                    visibilityRules: f.visibilityRules || "",
                    showCondition: Boolean(f.visibilityRules?.trim()) || fieldHsnEntries.length > 0,
                    showHsnOverrides: fieldHsnEntries.length > 0,
                    hsnOverrides: fieldHsnEntries,
                };
            }),
        });
        setFormError(null);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const updateField = (index: number, patch: Partial<FieldDraft>) => {
        setForm(current => ({
            ...current,
            fields: current.fields.map((f, i) => {
                if (i !== index) return f;
                const next = { ...f, ...patch };
                if (patch.label !== undefined && !keyEditedManually[index]) {
                    next.fieldKey = toCamelKey(patch.label);
                }
                return next;
            }),
        }));
    };

    const updateFieldOptionDrafts = (fieldIndex: number, drafts: OptionDraft[]) => {
        updateField(fieldIndex, { optionDrafts: drafts.length ? drafts : [{ value: "", codeToken: "" }] });
    };

    const appendTokenToCodeTemplate = (fieldKey: string) => {
        if (!fieldKey) return;
        const token = `{${fieldKey}}`;
        setForm(current => {
            const existing = (current.codeTemplate || "").trim();
            if (existing.includes(token)) return current;
            const next = existing ? `${existing.replace(/\/+$/, "")}/${token}` : token;
            return { ...current, codeTemplate: next };
        });
    };

    const saveTemplate = async () => {
        setFormError(null);
        if (!form.category.trim() || !form.itemName.trim()) {
            setFormError("Category and Item Name are required.");
            return;
        }
        for (const f of form.fields) {
            if (!f.label.trim() || !f.fieldKey.trim()) {
                setFormError("Every specification field needs a Label and Key.");
                return;
            }
            if (f.kind === "select" && !f.optionDrafts.some(o => o.value.trim())) {
                setFormError(`Dropdown field "${f.label}" needs at least one option.`);
                return;
            }
            const visRule = parseSimpleShowWhen(f.visibilityRules);
            if (visRule.mode === "simple" && (!visRule.field || !visRule.value)) {
                setFormError(`Field "${f.label}" has an incomplete "Show only when" condition. Choose a value or set it to Always show.`);
                return;
            }
        }
        if (codeTemplateValidation.unknownKeys.length) {
            setFormError(`Code Template references unknown field(s): ${codeTemplateValidation.unknownKeys.map(k => `{${k}}`).join(", ")}. Match them to your Specification Field keys.`);
            return;
        }
        const serializedConversions = serializeConversionDrafts(form.conversionDrafts);
        if (serializedConversions.error) {
            setFormError(serializedConversions.error);
            return;
        }
        const defaultHsnByField: Record<string, Record<string, string>> = {};
        if (!form.hsnNotApplicable) {
            for (const f of form.fields) {
                if (!f.showCondition || !f.showHsnOverrides || f.kind !== "select") continue;
                const key = f.fieldKey.trim();
                const activeOverrides = (f.hsnOverrides || []).filter(o => o.fieldValue.trim() || o.hsnCode.trim());
                if (!activeOverrides.length) continue;
                for (const override of activeOverrides) {
                    const val = override.fieldValue.trim();
                    const hsn = override.hsnCode.trim();
                    if (!val) {
                        setFormError(`Field "${f.label}" has a conditional HSN row without a selected option (FOR).`);
                        return;
                    }
                    if (!/^\d{4,8}$/.test(hsn)) {
                        setFormError(`Conditional HSN for "${f.label}: ${val}" must contain 4 to 8 digits.`);
                        return;
                    }
                    if (!defaultHsnByField[key]) defaultHsnByField[key] = {};
                    if (defaultHsnByField[key][val]) {
                        setFormError(`Duplicate conditional HSN override for "${f.label}: ${val}".`);
                        return;
                    }
                    defaultHsnByField[key][val] = hsn;
                }
            }
        }
        const payload: ItemTemplatePayload = {
            itemGroup: form.itemGroup,
            category: form.category.trim(),
            itemName: form.itemName.trim(),
            codeTemplate: form.codeTemplate?.trim() || null,
            defaultHsn: form.defaultHsn?.trim() || null,
            defaultHsnByField: Object.keys(defaultHsnByField).length ? defaultHsnByField : null,
            defaultUnit: form.defaultUnit?.trim() || null,
            unitOptions: (form.unitOptions?.trim() || form.defaultUnit?.trim() || null),
            conversionPairs: serializedConversions.conversionPairs,
            conversionPairsByField: serializedConversions.conversionPairsByField,
            pending: form.pending,
            hsnNotApplicable: form.hsnNotApplicable,
            sortOrder: form.sortOrder,
            isActive: form.isActive,
            fields: form.fields.map((f, idx) => ({
                fieldKey: f.fieldKey.trim(),
                label: f.label.trim(),
                kind: f.kind,
                isRequired: f.isRequired,
                options: f.kind === "select" ? serializeDraftsToOptions(f.optionDrafts) : null,
                suffix: f.suffix?.trim() || null,
                listColumn: f.listColumn ?? null,
                visibilityRules: f.visibilityRules?.trim() || null,
                minValue: f.minValue === "" || f.minValue === null || f.minValue === undefined ? null : Number(f.minValue),
                minExclusive: Boolean(f.minExclusive),
                maxValue: f.maxValue === "" || f.maxValue === null || f.maxValue === undefined ? null : Number(f.maxValue),
                isInteger: Boolean(f.isInteger),
                sortOrder: idx + 1,
            })),
        };
        try {
            if (editingId === "new") {
                await createTemplate.mutateAsync(payload);
            } else if (typeof editingId === "number") {
                await updateTemplate.mutateAsync({ id: editingId, data: payload });
            }
            setEditingId(null);
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to save template");
        }
    };

    const saving = createTemplate.isPending || updateTemplate.isPending;

    return (
        <div className="w-full space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p className="text-xs text-muted-foreground">Settings / Item Master / Catalog</p>
                    <h1 className="text-xl font-semibold">Item Catalog Templates</h1>
                    <p className="text-xs text-muted-foreground">Manage DC/AC categories, item code formats, default HSNs, units, and dynamic specifications.</p>
                </div>
                <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" className="h-9" onClick={() => navigate(paths.master.itemMaster)}>
                        <ArrowLeft className="mr-1.5 h-4 w-4" />Back to Item Master
                    </Button>
                    {canCreate("master.item-master") && (
                        <Button size="sm" className="h-9" onClick={startCreate}>
                            <Plus className="mr-1.5 h-4 w-4" />Add Template
                        </Button>
                    )}
                </div>
            </div>

            {editingId !== null && (
                <Card className="border-primary/40">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base">{editingId === "new" ? "New Catalog Template" : `Edit Template: ${form.itemName}`}</CardTitle>
                        <CardDescription>Tip: You can also click the Clone icon on any existing item below (like SPV) to copy its fields.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {formError && <Alert variant="destructive"><AlertDescription>{formError}</AlertDescription></Alert>}
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div className="space-y-1">
                                <Label className="text-xs">Category *</Label>
                                <select
                                    className={controlClass}
                                    value={newCategoryMode ? "__new__" : form.category}
                                    onChange={e => {
                                        if (e.target.value === "__new__") {
                                            setNewCategoryMode(true);
                                            setForm(f => ({ ...f, category: "" }));
                                        } else {
                                            setNewCategoryMode(false);
                                            setForm(f => ({ ...f, category: e.target.value }));
                                        }
                                    }}
                                >
                                    <option value="">Select category</option>
                                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                                    {!newCategoryMode && form.category && !categories.includes(form.category) && <option value={form.category}>{form.category}</option>}
                                    <option value="__new__">+ Add new category…</option>
                                </select>
                                {newCategoryMode && (
                                    <Input autoFocus className={`${controlClass} mt-1.5`} placeholder="New category name, e.g. Services" maxLength={80} value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} />
                                )}
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs">Item Name *</Label>
                                <Input className={controlClass} placeholder="e.g. SPV (Solar Photovoltaic Cable)" value={form.itemName} onChange={e => setForm(f => ({ ...f, itemName: e.target.value }))} />
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs">Default HSN (4–8 digits)</Label>
                                <Input className={controlClass} maxLength={8} placeholder="e.g. 85414301" value={form.defaultHsn || ""} onChange={e => setForm(f => ({ ...f, defaultHsn: e.target.value }))} />
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs">Default Unit (UOM)</Label>
                                <Input
                                    list="catalog-units"
                                    className={controlClass}
                                    placeholder="e.g. Nos."
                                    value={form.defaultUnit || ""}
                                    onChange={e => {
                                        const val = e.target.value;
                                        setForm(f => ({
                                            ...f,
                                            defaultUnit: val,
                                            unitOptions: f.unitOptions === f.defaultUnit || !f.unitOptions ? val : f.unitOptions,
                                        }));
                                    }}
                                />
                                <datalist id="catalog-units">
                                    {UNIT_OPTIONS.map(u => <option key={u} value={u} />)}
                                </datalist>
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs">Allowed Units (comma-separated)</Label>
                                <Input className={controlClass} placeholder="e.g. Nos." value={form.unitOptions || ""} onChange={e => setForm(f => ({ ...f, unitOptions: e.target.value }))} />
                            </div>
                            <div className="flex flex-wrap items-end gap-4 pb-2 text-xs sm:col-span-2">
                                <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.isActive} onChange={e => setForm(f => ({ ...f, isActive: e.target.checked }))} />Active</label>
                                <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.pending} onChange={e => setForm(f => ({ ...f, pending: e.target.checked }))} />Pending</label>
                                <label className="flex items-center gap-1.5"><input type="checkbox" checked={form.hsnNotApplicable} onChange={e => setForm(f => ({ ...f, hsnNotApplicable: e.target.checked }))} />No HSN</label>
                            </div>
                        </div>

                        <div className="space-y-2 border-t pt-3">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="text-sm font-semibold">1. Specification Fields ({form.fields.length})</h3>
                                    <p className="text-xs text-muted-foreground">Add the dropdowns or number inputs first, then click them below to build your Item Code.</p>
                                </div>
                                <Button type="button" variant="outline" size="sm" onClick={() => setForm(f => ({ ...f, fields: [...f.fields, emptyField()] }))}>
                                    <Plus className="mr-1 h-3.5 w-3.5" />Add Field
                                </Button>
                            </div>

                            {form.fields.map((field, index) => (
                                <div key={index} className="space-y-2 rounded-md border bg-muted/20 p-3">
                                    <div className="grid gap-2 sm:grid-cols-12">
                                        <div className="sm:col-span-3">
                                            <Label className="text-[11px] text-muted-foreground">Field Label *</Label>
                                            <Input className={controlClass} placeholder="e.g. Type, Manufacturing, Wattage (Wp)" value={field.label} onChange={e => updateField(index, { label: e.target.value })} />
                                        </div>
                                        <div className="sm:col-span-3">
                                            <Label className="text-[11px] text-muted-foreground">Field Key (auto)</Label>
                                            <Input
                                                className={`${controlClass} font-mono text-xs`}
                                                placeholder="e.g. type"
                                                value={field.fieldKey}
                                                onChange={e => {
                                                    setKeyEditedManually(m => ({ ...m, [index]: true }));
                                                    updateField(index, { fieldKey: e.target.value });
                                                }}
                                            />
                                        </div>
                                        <div className="sm:col-span-2">
                                            <Label className="text-[11px] text-muted-foreground">Input Type</Label>
                                            <select className={controlClass} value={field.kind} onChange={e => updateField(index, { kind: e.target.value as "select" | "number" | "text" })}>
                                                <option value="select">Dropdown (select)</option>
                                                <option value="number">Number</option>
                                                <option value="text">Text</option>
                                            </select>
                                        </div>
                                        <div className="flex items-end justify-between gap-2 pb-1 sm:col-span-4">
                                            <div className="flex flex-wrap items-center gap-3">
                                                <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                                                    <input type="checkbox" checked={field.isRequired} onChange={e => updateField(index, { isRequired: e.target.checked })} />Required
                                                </label>
                                                <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                                                    <input
                                                        type="checkbox"
                                                        checked={Boolean(field.showCondition || field.visibilityRules?.trim() || field.showHsnOverrides)}
                                                        onChange={e => {
                                                            if (e.target.checked) {
                                                                updateField(index, { showCondition: true });
                                                            } else {
                                                                updateField(index, {
                                                                    showCondition: false,
                                                                    visibilityRules: "",
                                                                    showHsnOverrides: false,
                                                                    hsnOverrides: [],
                                                                });
                                                            }
                                                        }}
                                                    />Conditional
                                                </label>
                                            </div>
                                            <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0 px-2 text-destructive" onClick={() => setForm(f => ({ ...f, fields: f.fields.filter((_, i) => i !== index) }))}>
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </Button>
                                        </div>
                                    </div>

                                    {field.kind === "select" ? (
                                        <div className="space-y-1.5 pl-1">
                                            <div className="flex items-center justify-between">
                                                <span className="text-[11px] font-medium text-muted-foreground">Dropdown Options (Option Name → Short Code in Item Code)</span>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-7 px-2.5 text-xs"
                                                    onClick={() => updateFieldOptionDrafts(index, [...field.optionDrafts, { value: "", codeToken: "" }])}
                                                >
                                                    <Plus className="mr-1 h-3 w-3" />Add Option
                                                </Button>
                                            </div>
                                            <div className="grid gap-2 sm:grid-cols-2">
                                                {field.optionDrafts.map((opt, optIdx) => (
                                                    <div key={optIdx} className="flex items-center gap-1.5">
                                                        <Input
                                                            className={`${controlClass} flex-1`}
                                                            placeholder="Option (e.g. DCR)"
                                                            value={opt.value}
                                                            onChange={e => {
                                                                const next = field.optionDrafts.map((d, j) => (j === optIdx ? { ...d, value: e.target.value } : d));
                                                                updateFieldOptionDrafts(index, next);
                                                            }}
                                                        />
                                                        <Input
                                                            className={`${controlClass} w-32 shrink-0 font-mono text-xs`}
                                                            placeholder="Code (e.g. D)"
                                                            value={opt.codeToken}
                                                            onChange={e => {
                                                                const next = field.optionDrafts.map((d, j) => (j === optIdx ? { ...d, codeToken: e.target.value } : d));
                                                                updateFieldOptionDrafts(index, next);
                                                            }}
                                                        />
                                                        {field.optionDrafts.length > 1 && (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-8 shrink-0 px-1.5 text-muted-foreground hover:text-destructive"
                                                                onClick={() => updateFieldOptionDrafts(index, field.optionDrafts.filter((_, j) => j !== optIdx))}
                                                            >
                                                                <X className="h-3.5 w-3.5" />
                                                            </Button>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="grid gap-2 sm:grid-cols-3">
                                            <Input type="number" className={controlClass} placeholder="Min value (optional)" value={field.minValue ?? ""} onChange={e => updateField(index, { minValue: e.target.value === "" ? null : e.target.value })} />
                                            <Input type="number" className={controlClass} placeholder="Max value (optional)" value={field.maxValue ?? ""} onChange={e => updateField(index, { maxValue: e.target.value === "" ? null : e.target.value })} />
                                            <Input className={controlClass} placeholder="Unit suffix (e.g. Wp, Ah, mm)" value={field.suffix || ""} onChange={e => updateField(index, { suffix: e.target.value })} />
                                        </div>
                                    )}

                                    {(() => {
                                        const isExpanded = Boolean(field.showCondition || field.visibilityRules?.trim() || field.showHsnOverrides);
                                        const vis = parseSimpleShowWhen(field.visibilityRules);
                                        const candidateFields = form.fields.filter((other, otherIdx) => otherIdx !== index && other.fieldKey.trim());
                                        const targetField = vis.mode === "simple"
                                            ? candidateFields.find(other => other.fieldKey.trim() === vis.field)
                                            : undefined;
                                        const targetOptions = targetField?.kind === "select"
                                            ? targetField.optionDrafts.map(o => o.value.trim()).filter(Boolean)
                                            : [];
                                        const hasMissingSavedOption = Boolean(vis.value && targetOptions.length && !targetOptions.includes(vis.value));
                                        const ownSelectOptions = field.kind === "select"
                                            ? field.optionDrafts.map(o => o.value.trim()).filter(Boolean)
                                            : [];
                                        const hsnOverrides = field.hsnOverrides || [];
                                        const hsnEnabled = Boolean(field.showHsnOverrides);

                                        return (
                                            <div
                                                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${isExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"}`}
                                            >
                                                <div className="space-y-2 overflow-hidden">
                                                    {vis.mode === "advanced" ? (
                                                        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                                                            <span className="shrink-0 text-[11px] font-medium text-muted-foreground">Visibility rule (advanced):</span>
                                                            <Input
                                                                className={`${compactControlClass} min-w-[220px] flex-1 font-mono`}
                                                                value={field.visibilityRules || ""}
                                                                onChange={e => updateField(index, { visibilityRules: e.target.value })}
                                                            />
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                                                                onClick={() => updateField(index, { showCondition: false, visibilityRules: "" })}
                                                            >
                                                                Always show
                                                            </Button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                                                            <span className="shrink-0 text-[11px] font-medium text-muted-foreground">Show only when:</span>
                                                            <select
                                                                className={`${compactControlClass} min-w-[11rem]`}
                                                                value={vis.mode === "simple" ? vis.field : ""}
                                                                onChange={e => {
                                                                    const nextKey = e.target.value;
                                                                    if (!nextKey) {
                                                                        updateField(index, { visibilityRules: "" });
                                                                        return;
                                                                    }
                                                                    const nextTarget = candidateFields.find(other => other.fieldKey.trim() === nextKey);
                                                                    const defaultVal = nextTarget?.kind === "select"
                                                                        ? nextTarget.optionDrafts.find(o => o.value.trim())?.value.trim() || ""
                                                                        : "";
                                                                    updateField(index, { showCondition: true, visibilityRules: `showWhen: ${nextKey}=${defaultVal}` });
                                                                }}
                                                            >
                                                                <option value="">Always show</option>
                                                                {vis.mode === "simple" && vis.field && !targetField && (
                                                                    <option value={vis.field}>{vis.field}</option>
                                                                )}
                                                                {candidateFields.map(other => (
                                                                    <option key={other.fieldKey} value={other.fieldKey.trim()}>
                                                                        {other.label.trim() || other.fieldKey.trim()} ({other.fieldKey.trim()})
                                                                    </option>
                                                                ))}
                                                            </select>
                                                            {vis.mode === "simple" && vis.field && (
                                                                <>
                                                                    <span className="text-xs text-muted-foreground">=</span>
                                                                    {targetOptions.length ? (
                                                                        <select
                                                                            className={`${compactControlClass} min-w-[10rem]`}
                                                                            value={vis.value}
                                                                            onChange={e => updateField(index, { showCondition: true, visibilityRules: `showWhen: ${vis.field}=${e.target.value}` })}
                                                                        >
                                                                            <option value="">Select value…</option>
                                                                            {hasMissingSavedOption && (
                                                                                <option value={vis.value}>{vis.value}</option>
                                                                            )}
                                                                            {targetOptions.map(optVal => (
                                                                                <option key={optVal} value={optVal}>{optVal}</option>
                                                                            ))}
                                                                        </select>
                                                                    ) : (
                                                                        <Input
                                                                            className={`${compactControlClass} w-44`}
                                                                            placeholder="Matching value"
                                                                            value={vis.value}
                                                                            onChange={e => updateField(index, { showCondition: true, visibilityRules: `showWhen: ${vis.field}=${e.target.value}` })}
                                                                        />
                                                                    )}
                                                                    <span className="font-mono text-[10px] text-muted-foreground">
                                                                        {field.visibilityRules}
                                                                    </span>
                                                                </>
                                                            )}
                                                        </div>
                                                    )}

                                                    {!form.hsnNotApplicable && field.kind === "select" && (
                                                        <div className="space-y-2 border-t pt-2">
                                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                                <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={hsnEnabled}
                                                                        onChange={e => {
                                                                            if (e.target.checked) {
                                                                                const firstVal = ownSelectOptions[0] || "";
                                                                                updateField(index, {
                                                                                    showCondition: true,
                                                                                    showHsnOverrides: true,
                                                                                    hsnOverrides: hsnOverrides.length
                                                                                        ? hsnOverrides
                                                                                        : [{ fieldValue: firstVal, hsnCode: "" }],
                                                                                });
                                                                            } else {
                                                                                updateField(index, {
                                                                                    showHsnOverrides: false,
                                                                                    hsnOverrides: [],
                                                                                });
                                                                            }
                                                                        }}
                                                                    />
                                                                    Different HSN
                                                                </label>
                                                                {hsnEnabled && (
                                                                    <Button
                                                                        type="button"
                                                                        variant="outline"
                                                                        size="sm"
                                                                        className="h-7 px-2 text-xs"
                                                                        onClick={() => {
                                                                            const used = new Set(hsnOverrides.map(r => r.fieldValue.trim()));
                                                                            const nextVal = ownSelectOptions.find(opt => !used.has(opt)) || "";
                                                                            updateField(index, {
                                                                                showCondition: true,
                                                                                showHsnOverrides: true,
                                                                                hsnOverrides: [...hsnOverrides, { fieldValue: nextVal, hsnCode: "" }],
                                                                            });
                                                                        }}
                                                                    >
                                                                        <Plus className="mr-1 h-3 w-3" />Add Conditional HSN
                                                                    </Button>
                                                                )}
                                                            </div>
                                                            {hsnEnabled && (
                                                                <div className="space-y-1.5 pl-1">
                                                                    {hsnOverrides.map((row, rowIdx) => {
                                                                        const hasMissing = Boolean(row.fieldValue && !ownSelectOptions.includes(row.fieldValue));
                                                                        return (
                                                                            <div key={rowIdx} className="flex flex-wrap items-center gap-2">
                                                                                <span className="text-[11px] font-medium text-muted-foreground">FOR</span>
                                                                                <select
                                                                                    className={`${compactControlClass} min-w-[11rem]`}
                                                                                    value={row.fieldValue}
                                                                                    onChange={e => {
                                                                                        const next = hsnOverrides.map((d, j) =>
                                                                                            j === rowIdx ? { ...d, fieldValue: e.target.value } : d,
                                                                                        );
                                                                                        updateField(index, { hsnOverrides: next });
                                                                                    }}
                                                                                >
                                                                                    <option value="">Select option…</option>
                                                                                    {hasMissing && (
                                                                                        <option value={row.fieldValue}>{row.fieldValue}</option>
                                                                                    )}
                                                                                    {ownSelectOptions.map(optVal => (
                                                                                        <option key={optVal} value={optVal}>{optVal}</option>
                                                                                    ))}
                                                                                </select>
                                                                                <span className="text-[11px] font-medium text-muted-foreground">HSN</span>
                                                                                <Input
                                                                                    className={`${compactControlClass} w-36 font-mono`}
                                                                                    inputMode="numeric"
                                                                                    maxLength={8}
                                                                                    placeholder="e.g. 74121000"
                                                                                    value={row.hsnCode}
                                                                                    onChange={e => {
                                                                                        const next = hsnOverrides.map((d, j) =>
                                                                                            j === rowIdx ? { ...d, hsnCode: e.target.value } : d,
                                                                                        );
                                                                                        updateField(index, { hsnOverrides: next });
                                                                                    }}
                                                                                />
                                                                                <Button
                                                                                    type="button"
                                                                                    variant="ghost"
                                                                                    size="sm"
                                                                                    className="h-8 px-1.5 text-destructive"
                                                                                    title="Remove HSN override"
                                                                                    onClick={() => {
                                                                                        const next = hsnOverrides.filter((_, j) => j !== rowIdx);
                                                                                        updateField(index, {
                                                                                            hsnOverrides: next,
                                                                                            showHsnOverrides: next.length > 0,
                                                                                        });
                                                                                    }}
                                                                                >
                                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                                </Button>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            ))}
                        </div>

                        <div className="space-y-2 border-t pt-3">
                            <h3 className="text-sm font-semibold">2. Item Code Format</h3>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <Label className="text-xs">Code Template (use <code>{"{fieldKey}"}</code> for dynamic parts)</Label>
                                    <Input
                                        className={`${controlClass} font-mono`}
                                        placeholder="e.g. SPV/{type}/{manufacturing}/{wattage}"
                                        value={form.codeTemplate || ""}
                                        onChange={e => setForm(f => ({ ...f, codeTemplate: e.target.value }))}
                                    />
                                    {form.fields.some(f => f.fieldKey) && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[11px] text-muted-foreground">Click to insert:</span>
                                            {form.fields.filter(f => f.fieldKey).map(f => (
                                                <Button
                                                    key={f.fieldKey}
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-6 px-2 font-mono text-[11px]"
                                                    onClick={() => appendTokenToCodeTemplate(f.fieldKey)}
                                                >
                                                    +{`{${f.fieldKey}}`}
                                                </Button>
                                            ))}
                                        </div>
                                    )}
                                    {codeTemplateValidation.unknownKeys.length > 0 && (
                                        <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                            Unknown placeholder(s): {codeTemplateValidation.unknownKeys.map(k => `{${k}}`).join(", ")} — update to match a field key above.
                                        </p>
                                    )}
                                    {codeTemplateValidation.caseMismatches.length > 0 && (
                                        <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                            Case mismatch: {codeTemplateValidation.caseMismatches.map(m => `{${m.templateKey}} → {${m.fieldKey}}`).join(", ")} (still resolved automatically, but matching exact casing is recommended).
                                        </p>
                                    )}
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs">
                                        {codeTemplateValidation.samples.length > 1
                                            ? `Example Item Codes (${codeTemplateValidation.samples.length})`
                                            : "Live Code Preview"}
                                    </Label>
                                    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border bg-muted/40 px-2.5 py-1.5">
                                        {codeTemplateValidation.samples.map((sample, i) => (
                                            <span
                                                key={`${sample}-${i}`}
                                                className="inline-flex items-center rounded border bg-background px-2 py-0.5 font-mono text-xs font-medium"
                                            >
                                                {sample}
                                            </span>
                                        ))}
                                    </div>
                                    {codeTemplateValidation.samples.some(s => s.length > 80) && (
                                        <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                            One or more examples exceed the 80-character item code limit.
                                        </p>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2 border-t pt-3">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="text-sm font-semibold">3. Conversion Rules ({form.conversionDrafts.length || "None"})</h3>
                                    <p className="text-xs text-muted-foreground">Leave empty for N/A (do not ask), or add Manual, Fixed Factor, or Formula rules (optionally scoped to a dropdown value like Type = Pipe).</p>
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setForm(f => ({
                                        ...f,
                                        conversionDrafts: [...f.conversionDrafts, emptyConversionDraft(f.defaultUnit || "")],
                                    }))}
                                >
                                    <Plus className="mr-1 h-3.5 w-3.5" />Add Conversion
                                </Button>
                            </div>

                            {form.conversionDrafts.map((rule, ruleIdx) => {
                                const selectFields = form.fields.filter(f => f.kind === "select" && f.fieldKey.trim());
                                const activeCondField = selectFields.find(f => f.fieldKey === rule.conditionField);
                                const unitList = [...new Set([
                                    ...(form.unitOptions || "").split(",").map(u => u.trim()).filter(Boolean),
                                    ...UNIT_OPTIONS,
                                ])];
                                const updateRule = (patch: Partial<ConversionDraft>) =>
                                    setForm(f => ({
                                        ...f,
                                        conversionDrafts: f.conversionDrafts.map((r, i) => (i === ruleIdx ? { ...r, ...patch } : r)),
                                    }));
                                return (
                                    <div key={ruleIdx} className="space-y-2 rounded-md border bg-muted/20 p-3">
                                        <div className="grid gap-2 sm:grid-cols-12">
                                            <div className="sm:col-span-3">
                                                <Label className="text-[11px] text-muted-foreground">From Unit *</Label>
                                                <select className={controlClass} value={rule.from} onChange={e => updateRule({ from: e.target.value })}>
                                                    <option value="">Select unit</option>
                                                    {unitList.map(u => <option key={u} value={u}>{u}</option>)}
                                                </select>
                                            </div>
                                            <div className="sm:col-span-3">
                                                <Label className="text-[11px] text-muted-foreground">To Unit *</Label>
                                                <select className={controlClass} value={rule.to} onChange={e => updateRule({ to: e.target.value })}>
                                                    <option value="">Select unit</option>
                                                    {unitList.map(u => <option key={u} value={u}>{u}</option>)}
                                                </select>
                                            </div>
                                            <div className="sm:col-span-3">
                                                <Label className="text-[11px] text-muted-foreground">Calculation Mode</Label>
                                                <select className={controlClass} value={rule.mode} onChange={e => updateRule({ mode: e.target.value as ConversionMode })}>
                                                    <option value="manual">Manual (user enters)</option>
                                                    <option value="fixed">Fixed Factor</option>
                                                    <option value="formula">Formula (from spec)</option>
                                                </select>
                                            </div>
                                            <div className="flex items-end justify-between gap-2 sm:col-span-3">
                                                {rule.mode === "fixed" ? (
                                                    <div className="flex-1">
                                                        <Label className="text-[11px] text-muted-foreground">1 {rule.from || "From"} = ? {rule.to || "To"}</Label>
                                                        <Input type="number" step="any" min="0" className={controlClass} placeholder="e.g. 3 or 1.8" value={rule.factor} onChange={e => updateRule({ factor: e.target.value })} />
                                                    </div>
                                                ) : (
                                                    <div className="flex-1 text-[11px] text-muted-foreground pb-2">
                                                        {rule.mode === "manual" ? "User enters factor on Add Item" : "Define formula below"}
                                                    </div>
                                                )}
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-9 w-9 shrink-0 p-0 text-destructive"
                                                    title="Remove conversion rule"
                                                    onClick={() => setForm(f => ({ ...f, conversionDrafts: f.conversionDrafts.filter((_, i) => i !== ruleIdx) }))}
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        </div>

                                        {rule.mode === "formula" && (
                                            <div className="space-y-1.5">
                                                <Label className="text-[11px] text-muted-foreground">Formula (e.g. <code>2.5 * (width / 1000)</code> or <code>length / 1000</code>)</Label>
                                                <Input
                                                    className={`${controlClass} font-mono text-xs`}
                                                    placeholder="e.g. 2.5 * (width / 1000)"
                                                    value={rule.formula}
                                                    onChange={e => updateRule({ formula: e.target.value })}
                                                />
                                                {form.fields.some(f => f.fieldKey) && (
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-[11px] text-muted-foreground">Insert spec field:</span>
                                                        {form.fields.filter(f => f.fieldKey).map(f => (
                                                            <Button
                                                                key={f.fieldKey}
                                                                type="button"
                                                                variant="outline"
                                                                size="sm"
                                                                className="h-6 px-2 font-mono text-[11px]"
                                                                onClick={() => updateRule({ formula: rule.formula ? `${rule.formula} ${f.fieldKey}` : f.fieldKey })}
                                                            >
                                                                +{f.fieldKey}
                                                            </Button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {selectFields.length > 0 && (
                                            <div className="grid gap-2 border-t pt-2 sm:grid-cols-2">
                                                <div>
                                                    <Label className="text-[11px] text-muted-foreground">Apply Condition (optional)</Label>
                                                    <select
                                                        className={controlClass}
                                                        value={rule.conditionField}
                                                        onChange={e => updateRule({ conditionField: e.target.value, conditionValue: "" })}
                                                    >
                                                        <option value="">Always (all variants)</option>
                                                        {selectFields.map(f => (
                                                            <option key={f.fieldKey} value={f.fieldKey}>Only when {f.label} = …</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                {activeCondField && (
                                                    <div>
                                                        <Label className="text-[11px] text-muted-foreground">When {activeCondField.label} equals</Label>
                                                        <select
                                                            className={controlClass}
                                                            value={rule.conditionValue}
                                                            onChange={e => updateRule({ conditionValue: e.target.value })}
                                                        >
                                                            <option value="">Select value</option>
                                                            {activeCondField.optionDrafts.filter(o => o.value.trim()).map(o => (
                                                                <option key={o.value} value={o.value.trim()}>{o.value.trim()}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        <div className="flex justify-end gap-2 border-t pt-3">
                            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setEditingId(null)}>Cancel</Button>
                            <Button type="button" size="sm" disabled={saving} onClick={() => void saveTemplate()}>
                                {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save Template
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            )}

            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Configured Templates ({filteredTemplates.length})</CardTitle>
                    <CardAction>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="relative">
                                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                <Input className="h-9 w-52 pl-8 text-sm" placeholder="Search templates..." value={search} onChange={e => setSearch(e.target.value)} />
                            </div>
                            <select className="h-9 rounded-md border border-input bg-background px-2.5 text-sm" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
                                <option value="">All Categories</option>
                                {categories.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </div>
                    </CardAction>
                </CardHeader>
                <CardContent>
                    {isLoading ? (
                        <Skeleton className="h-64 w-full" />
                    ) : error ? (
                        <Alert variant="destructive"><AlertDescription>Unable to load templates. <Button variant="outline" size="sm" onClick={() => void refetch()}>Retry</Button></AlertDescription></Alert>
                    ) : (
                        <div className="w-full overflow-x-auto">
                            <table className="w-full table-fixed text-left text-sm">
                                <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                                    <tr>
                                        <th className="w-[16%] px-2 py-2">Category</th>
                                        <th className="w-[18%] px-2 py-2">Item Name</th>
                                        <th className="w-[26%] px-2 py-2">Code Template</th>
                                        <th className="w-[9%] px-2 py-2">HSN</th>
                                        <th className="w-[8%] px-2 py-2">Unit</th>
                                        <th className="w-[6%] px-2 py-2 text-center">Fields</th>
                                        <th className="w-[8%] px-2 py-2">Status</th>
                                        <th className="w-[9%] px-2 py-2 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {filteredTemplates.map(t => (
                                        <tr key={t.id} className={t.isActive ? "" : "opacity-60"}>
                                            <td className="px-2 py-2 break-words">{t.category}</td>
                                            <td className="px-2 py-2 font-medium break-words">{t.itemName}</td>
                                            <td className="px-2 py-2 font-mono text-xs truncate" title={t.codeTemplate || "ITM sequence"}>{t.codeTemplate || "ITM sequence"}</td>
                                            <td className="px-2 py-2 text-xs whitespace-nowrap">{t.defaultHsn || "Dynamic"}</td>
                                            <td className="px-2 py-2 text-xs truncate" title={t.defaultUnit || t.unitOptions || "Any"}>{t.defaultUnit || t.unitOptions || "Any"}</td>
                                            <td className="px-2 py-2 text-center text-xs">{t.fields.length}</td>
                                            <td className="px-2 py-2 whitespace-nowrap">
                                                {t.pending ? <Badge variant="secondary">Pending</Badge> : t.isActive ? <Badge>Active</Badge> : <Badge variant="outline">Inactive</Badge>}
                                            </td>
                                            <td className="px-2 py-2 text-right whitespace-nowrap">
                                                <div className="inline-flex items-center gap-0.5">
                                                    {canCreate("master.item-master") && (
                                                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" title="Clone template" onClick={() => loadTemplateIntoForm(t, true)}>
                                                            <Copy className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                    {canUpdate("master.item-master") && (
                                                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" title="Edit template" onClick={() => loadTemplateIntoForm(t, false)}>
                                                            <Pencil className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                    {canDelete("master.item-master") && (
                                                        <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-destructive" title="Delete template" onClick={() => { if (window.confirm(`Delete template "${t.itemName}" permanently?`)) void deactivateTemplate.mutateAsync(t.id); }}>
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
