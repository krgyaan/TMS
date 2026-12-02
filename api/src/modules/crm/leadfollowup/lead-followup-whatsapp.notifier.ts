import { Inject, Injectable, Logger } from "@nestjs/common";
import { ConfigService, type ConfigType } from "@nestjs/config";
import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { openwaConfig } from "@/config/openwa.config";
import { GROUPS } from "@/config/groups";
import { OpenwaService } from "@/openwa/openwa.service";
import { UrlShortenerService } from "@/modules/url-shortener/url-shortener.service";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@/db";
import { leads } from "@db/schemas/crm/leads.schema";
import { happyCalling } from "@db/schemas/crm/happy-calling.schema";
import { users } from "@db/schemas/auth/users.schema";
import { leadFollowups, type LeadFollowup } from "@db/schemas/crm/lead-followups.schema";
import { leadEnquiries, type LeadEnquiry } from "@db/schemas/crm/lead-enquiries.schema";
import { leadContacts } from "@db/schemas/crm/lead-contacts.schema";
import { getIstDayBounds } from "@/utils/ist-date";

export type FollowupNotificationSource = "lead" | "happy_calling" | "enquiry";
export type FollowupNotificationAction = "created" | "updated";

export interface NotifyFollowupSavedParams {
    followup: LeadFollowup;
    source: FollowupNotificationSource;
    /** leads.id for `lead`, happy_calling.id for `happy_calling`, lead_enquiries.id for `enquiry`. */
    sourceId: number;
    userId: number;
    action: FollowupNotificationAction;
}

export interface FollowupFieldsInput {
    source: FollowupNotificationSource;
    type: string;
    company?: string | null;
    contact?: string | null;
    details?: string | null;
    nextFollowupDate?: Date | string | null;
    actorName?: string | null;
}

export interface FollowupMessageInput extends FollowupFieldsInput {
    action: FollowupNotificationAction;
}

const TYPE_LABELS: Record<string, string> = {
    mail: "Mail",
    call: "Call",
    visit: "Visit",
    letter: "Letter",
    whatsapp: "WhatsApp",
};

const EMPTY = new Set(["", "null", "undefined", "n/a", "na", "-"]);

function clean(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== "string" && typeof value !== "number") return null;
    const text = String(value).trim();
    if (!text || EMPTY.has(text.toLowerCase())) return null;
    return text;
}

export function formatFollowupDate(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
    });
}

export interface DailyDigestRow extends FollowupFieldsInput {
    id: number;
}

const DIGEST_DIVIDER = "━━━━━━━━━━━━━━━━━━━━";
const DIGEST_MAX_ENTRIES = 50;

function buildFollowupFieldLines(input: FollowupFieldsInput): string[] {
    const lines: string[] = [];

    const type = TYPE_LABELS[input.type] ?? clean(input.type);
    if (type) lines.push(`Type: ${type}`);

    const companyLabel = input.source === "happy_calling" ? "Organization" : "Company";
    const company = clean(input.company);
    if (company) lines.push(`${companyLabel}: ${company}`);

    const contact = clean(input.contact);
    if (contact) lines.push(`Contact: ${contact}`);

    const details = clean(input.details);
    if (details) lines.push(`Details: ${details}`);

    const nextDate = formatFollowupDate(input.nextFollowupDate);
    if (nextDate) lines.push(`Next Follow-up: ${nextDate}`);

    const actor = clean(input.actorName);
    if (actor) lines.push(`By: ${actor}`);

    return lines;
}

/**
 * Builds the single end-of-day WhatsApp digest listing every follow-up touched
 * that day in the Happy Calling flow. Each entry uses the same fields as the
 * per-follow-up message.
 */
export function buildDailyDigestMessage(input: { date: Date | string; rows: DailyDigestRow[] }): string {
    if (!input.rows.length) return "";

    const dateLabel = formatFollowupDate(input.date);
    const entries: string[] = [];

    input.rows.slice(0, DIGEST_MAX_ENTRIES).forEach(row => {
        entries.push(buildFollowupFieldLines(row).join("\n"));
    });

    const remaining = input.rows.length - DIGEST_MAX_ENTRIES;
    if (remaining > 0) entries.push(`…and ${remaining} more follow-ups`);

    return [`*Happy Calling Follow-ups – ${dateLabel ?? ""}*`, "", entries.join(`\n${DIGEST_DIVIDER}\n`)].join("\n");
}

/**
 * Builds the WhatsApp summary posted to the VEHAPPY_CALLING group when a CRM
 * follow-up is created or updated from the Happy Calling page.
 *
 * Pure function — no Nest dependencies — so the formatting can be unit-tested
 * without mocking OpenWA or the database.
 */
export function buildFollowupWhatsappMessage(input: FollowupMessageInput): string {
    const title = input.action === "created" ? "CRM Follow-up Created" : "CRM Follow-up Updated";
    return [`*${title}*`, "", ...buildFollowupFieldLines(input)].join("\n");
}

const ENQUIRY_FOLLOWUP_HEADINGS: Record<string, string> = {
    "Budgetary Quotation": "Budgetary Quotation Follow-up Created",
    "RFQ Received": "RFQ Quotation Follow-up Created",
};

export interface EnquiryFollowupMessageInput {
    enquiryType?: string | null;
    enqName?: string | null;
    enquiryNumber?: string | null;
    /** Contact name only — no phone/email */
    contactName?: string | null;
    details?: string | null;
    nextFollowupDate?: Date | string | null;
    actorName?: string | null;
}

/**
 * Builds the WhatsApp summary posted to VEACDCBD when a quotation follow-up is
 * created against an enquiry. The heading depends on the enquiry type.
 *
 * Pure function — no Nest dependencies — so the formatting can be unit-tested
 * without mocking OpenWA or the database.
 */
export function buildEnquiryFollowupWhatsappMessage(input: EnquiryFollowupMessageInput): string {
    const title = ENQUIRY_FOLLOWUP_HEADINGS[clean(input.enquiryType) ?? ""] ?? "Quotation Follow-up Created";
    const lines: string[] = [];

    const enqName = clean(input.enqName);
    if (enqName) lines.push(`Enquiry Name: ${enqName}`);

    const enquiryNumber = clean(input.enquiryNumber);
    if (enquiryNumber) lines.push(`Enquiry No.: ${enquiryNumber}`);

    const contactName = clean(input.contactName);
    if (contactName) lines.push(`Contact: ${contactName}`);

    const details = clean(input.details);
    if (details) lines.push(`Details: ${details}`);

    const nextDate = formatFollowupDate(input.nextFollowupDate);
    if (nextDate) lines.push(`Next Follow-up: ${nextDate}`);

    const actor = clean(input.actorName);
    if (actor) lines.push(`By: ${actor}`);

    return [`*${title}*`, "", ...lines].join("\n");
}

export interface EnquiryMessageInput {
    organizationName?: string | null;
    enqName?: string | null;
    enquiryNumber?: string | null;
    approxValue?: number | string | null;
    viewUrl?: string | null;
}

export function formatIndianCurrency(value: number | string | null | undefined): string | null {
    if (value === null || value === undefined || value === "") return null;
    const amount = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(amount)) return null;
    return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/**
 * Builds the WhatsApp summary posted to VEACDCBD when an enquiry is created.
 *
 * Pure function — no Nest dependencies — so the formatting can be unit-tested
 * without mocking OpenWA or the database.
 */
export function buildEnquiryWhatsappMessage(input: EnquiryMessageInput): string {
    const organization = clean(input.organizationName) ?? "—";
    const lines: string[] = [`Congrats!! We got new Enquiry From ${organization}`];

    const enqName = clean(input.enqName);
    if (enqName) lines.push(`Enquiry Name : ${enqName}`);

    const enquiryNumber = clean(input.enquiryNumber);
    if (enquiryNumber) lines.push(`Enquiry No. : ${enquiryNumber}`);

    const approxValue = formatIndianCurrency(input.approxValue);
    if (approxValue) lines.push(`Value : ${approxValue}`);

    const viewUrl = clean(input.viewUrl);
    if (viewUrl) lines.push(`View Details: ${viewUrl}`);

    return lines.join("\n");
}

@Injectable()
export class LeadFollowupWhatsappNotifier {
    private readonly logger = new Logger(LeadFollowupWhatsappNotifier.name);

    constructor(
        private readonly openwa: OpenwaService,
        @Inject(openwaConfig.KEY) private readonly config: ConfigType<typeof openwaConfig>,
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly configService: ConfigService,
        private readonly urlShortener: UrlShortenerService
    ) {}

    /**
     * Posts a summary of the saved follow-up to GROUPS.VEHAPPY_CALLING.
     *
     * Never throws: a WhatsApp failure must not block or roll back the
     * follow-up save.
     */
    async notifyFollowupSaved(params: NotifyFollowupSavedParams): Promise<void> {
        const { followup, source, sourceId, userId, action } = params;

        // Quotation follow-ups are create-only and post to a different group.
        if (source === "enquiry") {
            if (action !== "created") return;
            await this.notifyEnquiryFollowupCreated(followup, sourceId, userId);
            return;
        }

        try {
            const display = await this.loadDisplay(source, sourceId);
            const actorName = await this.loadActorName(userId);

            const text = buildFollowupWhatsappMessage({
                action,
                source,
                type: followup.type,
                company: display?.company,
                contact: display?.contact,
                details: followup.body,
                nextFollowupDate: followup.nextFollowupDate,
                actorName,
            });

            if (this.config.OPENWA_DRY_RUN) {
                this.logger.log(`[DRY_RUN] Follow-up WhatsApp notification (followup ${followup.id}, ${source} ${sourceId}):\n${text}`);
                return;
            }

            await this.openwa.sendText(GROUPS.VEHAPPY_CALLING, text);
        } catch (error) {
            this.logger.error(
                `Failed to send follow-up WhatsApp notification (followup ${followup.id}, ${source} ${sourceId}): ${error instanceof Error ? error.message : String(error)}`
            );
        }
    }

    /**
     * Posts one digest message listing every Happy Calling follow-up created or
     * updated today (IST). Skips sending when there is nothing to report.
     *
     * Never throws.
     */
    async sendDailyDigest(now: Date = new Date()): Promise<void> {
        try {
            const { start, end } = getIstDayBounds(now);

            const rows = await this.db
                .select({
                    id: leadFollowups.id,
                    sourceType: leadFollowups.sourceType,
                    type: leadFollowups.type,
                    details: leadFollowups.body,
                    nextFollowupDate: leadFollowups.nextFollowupDate,
                    updatedAt: leadFollowups.updatedAt,
                    leadCompany: leads.companyName,
                    happyCompany: happyCalling.organization,
                    leadContact: leads.name,
                    happyContact: happyCalling.name,
                    actorName: users.name,
                })
                .from(leadFollowups)
                .leftJoin(leads, eq(leads.id, leadFollowups.leadId))
                .leftJoin(happyCalling, eq(happyCalling.id, leadFollowups.happyCallingId))
                .leftJoin(users, eq(users.id, leadFollowups.createdBy))
                .where(and(inArray(leadFollowups.sourceType, ["lead", "happy_calling"]), gte(leadFollowups.updatedAt, start), lt(leadFollowups.updatedAt, end)))
                .orderBy(asc(leadFollowups.updatedAt));

            if (!rows.length) {
                this.logger.log("No Happy Calling follow-ups updated today — skipping daily digest");
                return;
            }

            const text = buildDailyDigestMessage({
                date: now,
                rows: rows.map(row => ({
                    id: row.id,
                    source: row.sourceType as FollowupNotificationSource,
                    type: row.type,
                    company: row.leadCompany ?? row.happyCompany,
                    contact: row.leadContact ?? row.happyContact,
                    details: row.details,
                    nextFollowupDate: row.nextFollowupDate,
                    actorName: row.actorName,
                })),
            });

            if (this.config.OPENWA_DRY_RUN) {
                this.logger.log(`[DRY_RUN] Happy Calling daily digest:\n${text}`);
                return;
            }

            await this.openwa.sendText(GROUPS.VEHAPPY_CALLING, text);
        } catch (error) {
            this.logger.error(`Failed to send Happy Calling daily digest: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /**
     * Posts a quotation follow-up summary to GROUPS.VEACDCBD.
     *
     * Never throws: a WhatsApp failure must not block or roll back the
     * follow-up save.
     */
    private async notifyEnquiryFollowupCreated(followup: LeadFollowup, enquiryId: number, userId: number): Promise<void> {
        try {
            const display = await this.loadEnquiryDisplay(enquiryId);
            const actorName = await this.loadActorName(userId);

            const text = buildEnquiryFollowupWhatsappMessage({
                enquiryType: display?.enquiryType,
                enqName: display?.enqName,
                enquiryNumber: display?.enquiryNumber,
                contactName: display?.contactName,
                details: followup.body,
                nextFollowupDate: followup.nextFollowupDate,
                actorName,
            });

            if (this.config.OPENWA_DRY_RUN) {
                this.logger.log(`[DRY_RUN] Quotation follow-up WhatsApp notification (followup ${followup.id}, enquiry ${enquiryId}):\n${text}`);
                return;
            }

            await this.openwa.sendText(GROUPS.VEACDCBD, text);
        } catch (error) {
            this.logger.error(
                `Failed to send quotation follow-up WhatsApp notification (followup ${followup.id}, enquiry ${enquiryId}): ${error instanceof Error ? error.message : String(error)}`
            );
        }
    }

    /**
     * Posts a "New Enquiry Received" message to GROUPS.VEACDCBD.
     *
     * Never throws: a WhatsApp failure must not block or roll back the
     * enquiry creation.
     */
    async notifyEnquiryCreated(params: { enquiry: LeadEnquiry }): Promise<void> {
        const { enquiry } = params;

        try {
            const baseUrl = (this.configService.get<string>("app.publicAppUrl") || "http://localhost:5173").replace(/\/+$/, "");
            const fullUrl = `${baseUrl}/crm/enquiries/${enquiry.id}`;
            const viewUrl = await this.buildEnquiryShortUrl(fullUrl);

            const text = buildEnquiryWhatsappMessage({
                organizationName: enquiry.organizationName,
                enqName: enquiry.enqName,
                enquiryNumber: enquiry.enquiryNumber,
                approxValue: enquiry.approxValue,
                viewUrl,
            });

            if (this.config.OPENWA_DRY_RUN) {
                this.logger.log(`[DRY_RUN] Enquiry WhatsApp notification (enquiry ${enquiry.id}):\n${text}`);
                return;
            }

            await this.openwa.sendText(GROUPS.VEACDCBD, text);
        } catch (error) {
            this.logger.error(`Failed to send enquiry WhatsApp notification (enquiry ${enquiry.id}): ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    private async buildEnquiryShortUrl(fullUrl: string): Promise<string> {
        try {
            return await this.urlShortener.shorten(fullUrl, { purpose: "crm-enquiry-view" });
        } catch (error) {
            this.logger.warn(`Failed to shorten enquiry link — sending the full URL instead: ${error instanceof Error ? error.message : String(error)}`);
            return fullUrl;
        }
    }

    private async loadDisplay(
        source: FollowupNotificationSource,
        sourceId: number
    ): Promise<{
        company: string | null;
        contact: string | null;
    } | null> {
        if (source === "lead") {
            const [row] = await this.db
                .select({
                    company: leads.companyName,
                    contact: leads.name,
                })
                .from(leads)
                .where(eq(leads.id, sourceId))
                .limit(1);
            return row ?? null;
        }

        const [row] = await this.db
            .select({
                company: happyCalling.organization,
                contact: happyCalling.name,
            })
            .from(happyCalling)
            .where(eq(happyCalling.id, sourceId))
            .limit(1);
        return row ?? null;
    }

    private async loadEnquiryDisplay(enquiryId: number): Promise<{
        enqName: string | null;
        enquiryNumber: string | null;
        enquiryType: string | null;
        contactName: string | null;
    } | null> {
        const [enquiry] = await this.db
            .select({
                enqName: leadEnquiries.enqName,
                enquiryNumber: leadEnquiries.enquiryNumber,
                enquiryType: leadEnquiries.enquiryType,
            })
            .from(leadEnquiries)
            .where(eq(leadEnquiries.id, enquiryId))
            .limit(1);

        if (!enquiry) return null;

        const [contact] = await this.db
            .select({ name: leadContacts.name })
            .from(leadContacts)
            .where(eq(leadContacts.enquiryId, enquiryId))
            .orderBy(desc(leadContacts.isPrimary), asc(leadContacts.id))
            .limit(1);

        return { ...enquiry, contactName: contact?.name ?? null };
    }

    private async loadActorName(userId: number): Promise<string | null> {
        if (!userId) return null;

        const [row] = await this.db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);

        return row?.name ?? null;
    }
}
