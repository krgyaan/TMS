import { z } from "zod";

export const WoBasicDetailFormSchema = z
    .object({
        tenderId: z.number().nullable().optional(),
        orderType: z.enum(["single", "repeat", "multiple"]).default("single").optional(),
        orderNature: z.enum(["supply", "service", "sitc"]).optional(),
        poReceivedStatus: z.enum(["received", "not_received", "not_applicable"]).optional(),
        sapPoUpload: z.array(z.string()).default([]),

        teamId: z.coerce.number().int().positive({ message: "Team is required" }).nullable().optional(),
        organizationId: z.coerce.number().nullable().optional(),
        itemId: z.coerce.number().nullable().optional(),
        locationId: z.coerce.number().nullable().optional(),

        woNumber: z.string().min(1, "WO Number is Required"),
        woDate: z.coerce
            .date()
            .nullable()
            .refine(d => d !== null, { message: "WO Date is Required." }),

        woValuePreGst: z.coerce.number().nonnegative().min(1, "WO Value (pre GST) is Required."),
        woValueGstAmt: z.coerce.number().nonnegative().min(1, "WO Value (GST) is Required."),

        budgetPreGst: z.coerce.number().nonnegative().optional(),
        receiptPreGst: z.coerce.number().nonnegative().optional(),
        grossMargin: z.coerce.number().nonnegative().optional(),
        finalPrice: z.coerce.number().nonnegative().optional(),

        budgetSupply: z.coerce.number().nonnegative().optional(),
        budgetService: z.coerce.number().nonnegative().optional(),
        budgetFreight: z.coerce.number().nonnegative().optional(),
        budgetAdmin: z.coerce.number().nonnegative().optional(),
        budgetBuybackSale: z.coerce.number().nonnegative().optional(),
        budgetGemCharges: z.coerce.number().nonnegative().optional(),

        requestGemCharges: z.string().default("false"),
        gemChargesRequired: z.boolean().default(false),
        gemChargesAmount: z.preprocess(value => (value === "" || value === null ? undefined : value), z.coerce.number().nonnegative().optional()),
        gemChargesPortalLink: z.string().default(""),
        gemChargesInvoice: z.array(z.string()).default([]),

        projectCode: z.string().optional(),
        projectName: z.string().optional(),

        woDraft: z.array(z.string()).min(1, "Upload at least one file here."),
        teChecklistConfirmed: z.boolean().default(false),
        tmsDocuments: z.record(z.string(), z.boolean().optional()).default({}),
    })
    .superRefine((data, ctx) => {
        if (data.gemChargesRequired && (data.gemChargesAmount === undefined || data.gemChargesAmount === null)) {
            ctx.addIssue({
                code: "custom",
                path: ["gemChargesAmount"],
                message: "GeM charges are required for GeM tenders. Enter 0 if not applicable.",
            });
        }

        if (!data.orderNature) {
            ctx.addIssue({ code: "custom", path: ["orderNature"], message: "Order Nature is required." });
        }
        if (!data.poReceivedStatus) {
            ctx.addIssue({ code: "custom", path: ["poReceivedStatus"], message: "PO Received is required." });
        }
        if (data.poReceivedStatus === "received" && data.sapPoUpload.length === 0) {
            ctx.addIssue({ code: "custom", path: ["sapPoUpload"], message: "Upload at least one SAP PO file." });
        }

        // GEM Charges conditional validation
        if (data.requestGemCharges === "true") {
            if (data.gemChargesAmount === undefined || data.gemChargesAmount === null || data.gemChargesAmount <= 0) {
                ctx.addIssue({
                    code: "custom",
                    path: ["gemChargesAmount"],
                    message: "GEM Charges Amount is required.",
                });
            }

            if (!data.gemChargesPortalLink?.trim()) {
                ctx.addIssue({
                    code: "custom",
                    path: ["gemChargesPortalLink"],
                    message: "GEM Charges Portal Link is required.",
                });
            }
        }
    });

export const AssignOeFormSchema = z.object({
    woBasicDetailId: z.number().int().positive(),
    oeFirst: z
        .union([z.number().int().positive(), z.string().transform(val => (val ? parseInt(val, 10) : null))])
        .nullable()
        .optional(),
    oeFirstAssignedAt: z.coerce.date().nullable().optional(),
    oeFirstAssignedBy: z.number().int().positive().nullable().optional(),
    oeSiteVisit: z
        .union([z.number().int().positive(), z.string().transform(val => (val ? parseInt(val, 10) : null))])
        .nullable()
        .optional(),
    oeSiteVisitAssignedAt: z.coerce.date().nullable().optional(),
    oeSiteVisitAssignedBy: z.number().int().positive().nullable().optional(),
    oeDocsPrep: z
        .union([z.number().int().positive(), z.string().transform(val => (val ? parseInt(val, 10) : null))])
        .nullable()
        .optional(),
    oeDocsPrepAssignedAt: z.coerce.date().nullable().optional(),
    oeDocsPrepAssignedBy: z.number().int().positive().nullable().optional(),
});
