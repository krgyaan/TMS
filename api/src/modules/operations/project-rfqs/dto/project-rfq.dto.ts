import { z } from "zod";
import { RfqDocumentSchema, RfqItemSchema } from "@/modules/tendering/rfqs/dto/rfq.dto";
import { bigintField, dateField, optionalString, optionalTextField } from "@/utils/zod-schema-generator";

/**
 * Create an Operations (project-scoped) RFQ.
 *
 * Mirrors the tendering `CreateRfqSchema` but anchors the RFQ to a project.
 * Kept separate from the tendering DTO so the existing contract is untouched.
 */
export const CreateProjectRfqSchema = z.object({
    projectId: bigintField().positive("Project ID must be positive"),
    dueDate: dateField,
    docList: optionalString,
    requestedOrganization: optionalTextField(255),
    requestedVendor: optionalTextField(255),
    items: z.array(RfqItemSchema).min(1, "At least one item is required"),
    documents: z.array(RfqDocumentSchema).optional(),
});

export type CreateProjectRfqDto = z.infer<typeof CreateProjectRfqSchema>;

export const UpdateProjectRfqSchema = z.object({
    dueDate: dateField,
    docList: optionalString,
    requestedOrganization: optionalTextField(255),
    requestedVendor: optionalTextField(255),
    items: z.array(RfqItemSchema).optional(),
    documents: z.array(RfqDocumentSchema).optional(),
});

export type UpdateProjectRfqDto = z.infer<typeof UpdateProjectRfqSchema>;
