import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useForm, type Resolver } from "react-hook-form";
import { useSearchParams, useNavigate } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState, useEffect, useMemo } from "react";
import { leadFollowupsService } from "@/services/api/leadfollowups.service";
import { toast } from "sonner";
import { showErrorToast } from "@/utils/errorToast";
import { useLead } from "./useLeads";
import { useHappyCalling } from "./useHappyCalling";
import { useLeadEnquiry } from "./useLeadEnquiry";
import { useInfoSheet } from "./useInfoSheets";
import { paths } from "@/app/routes/paths";
import type {
    CreateFollowupRequest,
    ContactPerson,
    VisitFollowupRequest,
    CallFollowupRequest,
    MailFollowupRequest,
    WhatsappFollowupRequest,
    LetterFollowupRequest,
    FollowupSource,
} from "@/modules/crm/leadfollowup/helpers/leadfollowup.types";

// ─── Query Keys ───────────────────────────────────────────────────────────────

export const leadFollowupsKey = {
    all: ["lead-followups"] as const,
    bySource: (sourceType: string, sourceId: number) => [...leadFollowupsKey.all, sourceType, sourceId] as const,
    detail: (sourceType: string, sourceId: number, id: number) => [...leadFollowupsKey.bySource(sourceType, sourceId), id] as const,
};

// ─── Source Helpers ───────────────────────────────────────────────────────────

export const sourceViewPath = (source: FollowupSource): string =>
    source.sourceType === "lead"
        ? paths.crm.leadView(source.sourceId)
        : source.sourceType === "enquiry"
          ? paths.crm.enquiryView(source.sourceId)
          : paths.crm.happyCallingView(source.sourceId);

export const sourceFollowupPath = (source: FollowupSource): string =>
    source.sourceType === "lead"
        ? paths.crm.leadFollowup(source.sourceId)
        : source.sourceType === "enquiry"
          ? paths.crm.enquiryQuotationFollowup(source.sourceId)
          : paths.crm.happyCallingFollowup(source.sourceId);

export interface SourceRecordLike {
    leadContacts?: ContactPerson[] | null;
    name?: string | null;
    designation?: string | null;
    phone?: string | null;
    email?: string | null;
}

export const seedContactsFromSource = (record: SourceRecordLike | undefined): ContactPerson[] => {
    if (!record) return [];
    const leadContacts = "leadContacts" in record ? record.leadContacts : null;
    if (Array.isArray(leadContacts) && leadContacts.length > 0) {
        return leadContacts.map((c: ContactPerson) => ({
            name: c.name || "",
            designation: c.designation || "",
            phone: c.phone || "",
            email: c.email || "",
        }));
    }
    if (record.name || record.designation || record.phone || record.email) {
        return [
            {
                name: record.name || "",
                designation: record.designation || "",
                phone: record.phone || "",
                email: record.email || "",
            },
        ];
    }
    return [];
};

export const useSourceRecord = (source: FollowupSource): SourceRecordLike | undefined => {
    const { data: lead } = useLead(source.sourceType === "lead" ? source.sourceId : null);
    const { data: happyCalling } = useHappyCalling(source.sourceType === "happy_calling" ? source.sourceId : null);
    const { data: enquiry } = useLeadEnquiry(source.sourceType === "enquiry" ? source.sourceId : null);
    const { data: infoSheet } = useInfoSheet(source.sourceType === "enquiry" ? (enquiry?.tenderId ?? null) : null);

    const enquiryRecord = useMemo(() => {
        if (source.sourceType !== "enquiry" || !enquiry) return undefined;
        const enquiryContacts: ContactPerson[] = (enquiry.contacts ?? []).map(c => ({
            name: c.name || "",
            designation: c.designation || "",
            phone: c.phone || "",
            email: c.email || "",
        }));
        const tenderClients: ContactPerson[] = (infoSheet?.clients ?? [])
            .filter(c => c.clientName)
            .map(c => ({
                name: c.clientName || "",
                designation: c.clientDesignation || "",
                phone: c.clientMobile || "",
                email: c.clientEmail || "",
            }));
        return { leadContacts: [...enquiryContacts, ...tenderClients] };
    }, [source.sourceType, enquiry, infoSheet]);

    if (source.sourceType === "lead") {
        return lead as unknown as SourceRecordLike | undefined;
    }
    if (source.sourceType === "happy_calling") {
        return happyCalling as unknown as SourceRecordLike | undefined;
    }
    return enquiryRecord;
};

// ─── Utility Functions ────────────────────────────────────────────────────────

export const isToday = (dateString: string): boolean => {
    const date = new Date(dateString);
    const today = new Date();
    return date.getDate() === today.getDate() && date.getMonth() === today.getMonth() && date.getFullYear() === today.getFullYear();
};

export const canEditFollowup = (createdAt: string): boolean => {
    return isToday(createdAt);
};

export const formatDateForInput = (dateString: string | null | undefined): string => {
    if (!dateString) return "";
    try {
        const date = new Date(dateString);
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    } catch {
        return "";
    }
};

// ─── Schemas ──────────────────────────────────────────────────────────────────

export const VisitSchema = z.object({
    body: z.string().min(1, { message: "Points discussed is required" }),
    veResponsibility: z.string().optional().nullable(),
    nextFollowupDate: z.string().optional().nullable(),
});

export const CallSchema = z.object({
    body: z.string().min(1, { message: "Points discussed is required" }),
    veResponsibility: z.string().optional().nullable(),
    nextFollowupDate: z.string().optional().nullable(),
});

export const MailSchema = z.object({
    body: z.string().min(1, { message: "Mail body is required" }),
    subject: z.string().min(1, { message: "Subject is required" }),
    frequency: z.enum(["daily", "weekly", "monthly", "custom"]),
    nextFollowupDate: z.string().optional().nullable(),
});

export const WhatsappSchema = z.object({
    body: z.string().min(1, { message: "Please enter what you sent" }),
    nextFollowupDate: z.string().optional().nullable(),
});

export const LetterSchema = z
    .object({
        isCourierRequested: z.enum(["yes", "no"]),
        courierId: z.coerce.number().int().positive().optional(),
        toOrg: z.string().optional(),
        toName: z.string().optional(),
        toAddr: z.string().optional(),
        toPin: z.string().optional(),
        toMobile: z.string().optional(),
        empFrom: z.string().optional(),
        delDate: z.string().optional(),
        urgency: z.string().optional(),
        nextFollowupDate: z.string().optional().nullable(),
    })
    .superRefine((data, ctx) => {
        if (data.isCourierRequested === "yes") {
            if (!data.courierId) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: "Please select a courier",
                    path: ["courierId"],
                });
            }
            return;
        }

        if (!data.toOrg) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Organization name is required", path: ["toOrg"] });
        }
        if (!data.toName) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Recipient name is required", path: ["toName"] });
        }
        if (!data.toAddr) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Address is required", path: ["toAddr"] });
        }
        if (!data.toPin) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Pin code is required", path: ["toPin"] });
        }
        if (!data.toMobile) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Mobile number is required", path: ["toMobile"] });
        }
        if (!data.empFrom) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Please select an employee", path: ["empFrom"] });
        }
        if (!data.delDate) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Expected delivery date is required", path: ["delDate"] });
        }
        if (!data.urgency) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Please select urgency", path: ["urgency"] });
        }
    });

export type VisitFormValues = z.infer<typeof VisitSchema>;
export type CallFormValues = z.infer<typeof CallSchema>;
export type MailFormValues = z.infer<typeof MailSchema>;
export type WhatsappFormValues = z.infer<typeof WhatsappSchema>;
export type LetterFormValues = z.infer<typeof LetterSchema>;

// ─── Basic CRUD Hooks ─────────────────────────────────────────────────────────

export const useLeadFollowups = (source: FollowupSource) => {
    return useQuery({
        queryKey: leadFollowupsKey.bySource(source.sourceType, source.sourceId),
        queryFn: () => leadFollowupsService.getAll(source),
        enabled: !!source.sourceId,
    });
};

export const useFollowup = (source: FollowupSource, followupId: number) => {
    return useQuery({
        queryKey: leadFollowupsKey.detail(source.sourceType, source.sourceId, followupId),
        queryFn: () => leadFollowupsService.getById(source, followupId),
        enabled: !!source.sourceId && !!followupId,
    });
};

const invalidateSource = (queryClient: QueryClient, source: FollowupSource) => {
    queryClient.invalidateQueries({ queryKey: leadFollowupsKey.bySource(source.sourceType, source.sourceId) });
    if (source.sourceType === "lead") {
        queryClient.invalidateQueries({ queryKey: ["leads", "detail", source.sourceId] });
    } else {
        queryClient.invalidateQueries({ queryKey: ["happy-calling", "detail", source.sourceId] });
    }
};

export const useCreateFollowup = (source: FollowupSource) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (data: CreateFollowupRequest) => leadFollowupsService.create(source, data),
        onSuccess: () => {
            invalidateSource(queryClient, source);
            toast.success("Follow-up saved successfully");
        },
        onError: showErrorToast,
    });
};

export const useUpdateFollowup = (source: FollowupSource) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ followupId, data }: { followupId: number; data: CreateFollowupRequest }) => leadFollowupsService.update(source, followupId, data),
        onSuccess: () => {
            invalidateSource(queryClient, source);
            toast.success("Follow-up updated successfully");
        },
        onError: showErrorToast,
    });
};

export const useDeleteFollowup = (source: FollowupSource) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (followupId: number) => leadFollowupsService.remove(source, followupId),
        onSuccess: () => {
            invalidateSource(queryClient, source);
            toast.success("Follow-up deleted successfully");
        },
        onError: showErrorToast,
    });
};

export const useStopFollowup = (source: FollowupSource) => {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (followupId: number) => leadFollowupsService.stop(source, followupId),
        onSuccess: () => {
            invalidateSource(queryClient, source);
            toast.success("Follow-up stopped successfully");
        },
        onError: showErrorToast,
    });
};

// ─── Visit Form Hook ──────────────────────────────────────────────────────────
// ── UNCHANGED ────────────────────────────────────────────────────────────────

export const useVisitForm = (source: FollowupSource) => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    const followupIdParam = searchParams.get("followupId");
    const followupId = followupIdParam ? Number(followupIdParam) : null;

    const createFollowup = useCreateFollowup(source);
    const updateFollowup = useUpdateFollowup(source);
    const { data: allFollowups = [] } = useLeadFollowups(source);

    const existingFollowup = followupId ? (allFollowups.find(f => f.id === followupId && f.type === "visit") ?? null) : null;
    const isEditMode = !!existingFollowup;

    const form = useForm<VisitFormValues>({
        resolver: zodResolver(VisitSchema),
        defaultValues: {
            body: "",
            veResponsibility: "",
            nextFollowupDate: "",
        },
    });

    useEffect(() => {
        if (isEditMode && existingFollowup) {
            form.reset({
                body: existingFollowup.body || "",
                veResponsibility: existingFollowup.veResponsibility || "",
                nextFollowupDate: formatDateForInput(existingFollowup.nextFollowupDate),
            });
        }
    }, [existingFollowup, isEditMode, form]);

    const handleSubmit = async (values: VisitFormValues) => {
        const payload: VisitFollowupRequest = {
            type: "visit",
            body: values.body,
            veResponsibility: values.veResponsibility || null,
            nextFollowupDate: values.nextFollowupDate || null,
        };

        try {
            if (isEditMode && followupId) {
                await updateFollowup.mutateAsync({
                    followupId,
                    data: payload,
                });
                navigate(sourceViewPath(source));
            } else {
                await createFollowup.mutateAsync(payload);
                form.reset();
            }
        } catch {
            // handled by hook
        }
    };

    const handleCancelEdit = () => {
        navigate(sourceViewPath(source));
    };

    return {
        form,
        isEditMode,
        saving: createFollowup.isPending || updateFollowup.isPending,
        handleSubmit,
        handleCancelEdit,
    };
};

// ─── Call Form Hook ───────────────────────────────────────────────────────────
// ── UNCHANGED ────────────────────────────────────────────────────────────────

export const useCallForm = (source: FollowupSource) => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    const followupIdParam = searchParams.get("followupId");
    const followupId = followupIdParam ? Number(followupIdParam) : null;

    const createFollowup = useCreateFollowup(source);
    const updateFollowup = useUpdateFollowup(source);
    const { data: allFollowups = [] } = useLeadFollowups(source);

    const existingFollowup = followupId ? (allFollowups.find(f => f.id === followupId && f.type === "call") ?? null) : null;
    const isEditMode = !!existingFollowup;

    const form = useForm<CallFormValues>({
        resolver: zodResolver(CallSchema),
        defaultValues: {
            body: "",
            veResponsibility: "",
            nextFollowupDate: "",
        },
    });

    useEffect(() => {
        if (isEditMode && existingFollowup) {
            form.reset({
                body: existingFollowup.body || "",
                veResponsibility: existingFollowup.veResponsibility || "",
                nextFollowupDate: formatDateForInput(existingFollowup.nextFollowupDate),
            });
        }
    }, [existingFollowup, isEditMode, form]);

    const handleSubmit = async (values: CallFormValues) => {
        const payload: CallFollowupRequest = {
            type: "call",
            body: values.body,
            veResponsibility: values.veResponsibility || null,
            nextFollowupDate: values.nextFollowupDate || null,
        };

        try {
            if (isEditMode && followupId) {
                await updateFollowup.mutateAsync({
                    followupId,
                    data: payload,
                });
                navigate(sourceViewPath(source));
            } else {
                await createFollowup.mutateAsync(payload);
                form.reset();
            }
        } catch {
            // handled by hook
        }
    };

    const handleCancelEdit = () => {
        navigate(sourceViewPath(source));
    };

    return {
        form,
        isEditMode,
        saving: createFollowup.isPending || updateFollowup.isPending,
        handleSubmit,
        handleCancelEdit,
    };
};

export const useMailForm = (source: FollowupSource) => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    const followupIdParam = searchParams.get("followupId");
    const followupId = followupIdParam ? Number(followupIdParam) : null;

    const createFollowup = useCreateFollowup(source);
    const updateFollowup = useUpdateFollowup(source);
    const { data: allFollowups = [] } = useLeadFollowups(source);

    const existingFollowup = followupId ? (allFollowups.find(f => f.id === followupId && f.type === "mail") ?? null) : null;
    const isEditMode = !!existingFollowup;

    const [attachmentPaths, setAttachmentPaths] = useState<string[]>([]);

    const form = useForm<MailFormValues>({
        resolver: zodResolver(MailSchema),
        defaultValues: {
            body: "",
            subject: "",
            frequency: "daily",
            nextFollowupDate: "",
        },
    });

    useEffect(() => {
        if (isEditMode && existingFollowup) {
            form.reset({
                body: existingFollowup.body || "",
                subject: existingFollowup.subject || "",
                frequency: existingFollowup.frequency || "daily",
                nextFollowupDate: formatDateForInput(existingFollowup.nextFollowupDate),
            });
            setAttachmentPaths(existingFollowup.attachments || []);
        }
    }, [existingFollowup, isEditMode, form]);

    const handleSubmit = async (values: MailFormValues) => {
        const payload: MailFollowupRequest = {
            type: "mail",
            body: values.body,
            subject: values.subject,
            frequency: values.frequency,
            attachments: attachmentPaths,
            nextFollowupDate: values.nextFollowupDate || null,
        };

        try {
            if (isEditMode && followupId) {
                await updateFollowup.mutateAsync({
                    followupId,
                    data: payload,
                });
                navigate(sourceViewPath(source));
            } else {
                await createFollowup.mutateAsync(payload);
                form.reset();
                setAttachmentPaths([]);
            }
        } catch {
            // handled by hook
        }
    };

    const handleCancelEdit = () => {
        navigate(sourceViewPath(source));
    };

    return {
        form,
        attachmentPaths,
        setAttachmentPaths,
        isEditMode,
        saving: createFollowup.isPending || updateFollowup.isPending,
        handleSubmit,
        handleCancelEdit,
    };
};

export const useWhatsappForm = (source: FollowupSource) => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    const followupIdParam = searchParams.get("followupId");
    const followupId = followupIdParam ? Number(followupIdParam) : null;

    const createFollowup = useCreateFollowup(source);
    const updateFollowup = useUpdateFollowup(source);
    const { data: allFollowups = [] } = useLeadFollowups(source);

    const existingFollowup = followupId ? (allFollowups.find(f => f.id === followupId && f.type === "whatsapp") ?? null) : null;
    const isEditMode = !!existingFollowup;

    const [attachmentPaths, setAttachmentPaths] = useState<string[]>([]);

    const form = useForm<WhatsappFormValues>({
        resolver: zodResolver(WhatsappSchema),
        defaultValues: {
            body: "",
            nextFollowupDate: "",
        },
    });

    useEffect(() => {
        if (isEditMode && existingFollowup) {
            form.reset({
                body: existingFollowup.body || "",
                nextFollowupDate: formatDateForInput(existingFollowup.nextFollowupDate),
            });
            setAttachmentPaths(existingFollowup.attachments || []);
        }
    }, [existingFollowup, isEditMode, form]);

    const handleSubmit = async (values: WhatsappFormValues) => {
        const payload: WhatsappFollowupRequest = {
            type: "whatsapp",
            body: values.body,
            attachments: attachmentPaths,
            nextFollowupDate: values.nextFollowupDate || null,
        };

        try {
            if (isEditMode && followupId) {
                await updateFollowup.mutateAsync({
                    followupId,
                    data: payload,
                });
                navigate(sourceViewPath(source));
            } else {
                await createFollowup.mutateAsync(payload);
                form.reset();
                setAttachmentPaths([]);
            }
        } catch {
            // handled by hook
        }
    };

    const handleCancelEdit = () => {
        navigate(sourceViewPath(source));
    };

    return {
        form,
        attachmentPaths,
        setAttachmentPaths,
        isEditMode,
        saving: createFollowup.isPending || updateFollowup.isPending,
        handleSubmit,
        handleCancelEdit,
    };
};

// ─── Letter Form Hook ─────────────────────────────────────────────────────────
// ── CHANGED: useEffect block updated to read from existingFollowup.courier ───

export const useLetterForm = (source: FollowupSource) => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();

    const followupIdParam = searchParams.get("followupId");
    const followupId = followupIdParam ? Number(followupIdParam) : null;

    const createFollowup = useCreateFollowup(source);
    const updateFollowup = useUpdateFollowup(source);
    const queryClient = useQueryClient();
    const { data: allFollowups = [] } = useLeadFollowups(source);

    const existingFollowup = followupId ? (allFollowups.find(f => f.id === followupId && f.type === "letter") ?? null) : null;
    const isEditMode = !!existingFollowup;

    const [attachmentPaths, setAttachmentPaths] = useState<string[]>([]);

    const form = useForm<LetterFormValues>({
        resolver: zodResolver(LetterSchema) as Resolver<LetterFormValues>,
        defaultValues: {
            isCourierRequested: "no",
            courierId: undefined,
            toOrg: "",
            toName: "",
            toAddr: "",
            toPin: "",
            toMobile: "",
            empFrom: "",
            delDate: "",
            urgency: "",
            nextFollowupDate: "",
        },
    });

    // ── CHANGED ───────────────────────────────────────────────────────
    useEffect(() => {
        if (isEditMode && existingFollowup) {
            // The API now returns a nested `courier` object for letter type.
            // All letter-specific fields live inside it.
            const courierData = existingFollowup.courier;

            form.reset({
                isCourierRequested: existingFollowup.courierId ? "yes" : "no",
                courierId: existingFollowup.courierId ?? undefined,
                // These fields come directly from the courier record
                toOrg: courierData?.toOrg || "",
                toName: courierData?.toName || "",
                toAddr: courierData?.toAddr || "",
                toPin: courierData?.toPin || "",
                toMobile: courierData?.toMobile || "",
                // empFrom and urgency are integers in the DB but the
                // form schema expects strings (for <select> elements)
                empFrom: courierData?.empFrom ? String(courierData.empFrom) : "",
                urgency: courierData?.urgency ? String(courierData.urgency) : "",
                // delDate is a timestamp from the DB, format it for
                // <input type="date"> which needs "YYYY-MM-DD"
                delDate: formatDateForInput(courierData?.delDate),
                // nextFollowupDate lives on the main followup record, not courier
                nextFollowupDate: formatDateForInput(existingFollowup.nextFollowupDate),
            });

            // Attachments are stored as `courierDocs` in the couriers table.
            // Your create/update service maps `attachments` → `courierDocs`.
            setAttachmentPaths(courierData?.courierDocs || []);
        }
    }, [existingFollowup, isEditMode, form]);
    // ── END CHANGED ───────────────────────────────────────────────────

    const handleSubmit = async (values: LetterFormValues) => {
        const payload: LetterFollowupRequest =
            values.isCourierRequested === "yes"
                ? {
                      type: "letter",
                      courierId: values.courierId,
                      nextFollowupDate: values.nextFollowupDate || null,
                  }
                : {
                      type: "letter",
                      toOrg: values.toOrg ?? "",
                      toName: values.toName ?? "",
                      toAddr: values.toAddr ?? "",
                      toPin: values.toPin ?? "",
                      toMobile: values.toMobile ?? "",
                      // Convert strings back to numbers for the API/DTO
                      empFrom: Number(values.empFrom),
                      delDate: values.delDate ?? "",
                      urgency: Number(values.urgency),
                      attachments: attachmentPaths,
                      nextFollowupDate: values.nextFollowupDate || null,
                  };

        try {
            if (isEditMode && followupId) {
                await updateFollowup.mutateAsync({
                    followupId,
                    data: payload,
                });
                if (values.isCourierRequested === "no") {
                    queryClient.invalidateQueries({ queryKey: ["couriers"] });
                }
                navigate(sourceViewPath(source));
            } else {
                await createFollowup.mutateAsync(payload);
                if (values.isCourierRequested === "no") {
                    queryClient.invalidateQueries({ queryKey: ["couriers"] });
                }
                form.reset();
                setAttachmentPaths([]);
            }
        } catch {
            // handled by hook
        }
    };

    const handleCancelEdit = () => {
        navigate(sourceViewPath(source));
    };

    return {
        form,
        attachmentPaths,
        setAttachmentPaths,
        isEditMode,
        saving: createFollowup.isPending || updateFollowup.isPending,
        handleSubmit,
        handleCancelEdit,
    };
};
