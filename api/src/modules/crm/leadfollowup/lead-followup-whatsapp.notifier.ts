import { Inject, Injectable, Logger } from "@nestjs/common";
import type { ConfigType } from "@nestjs/config";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { openwaConfig } from "@/config/openwa.config";
import { GROUPS } from "@/config/groups";
import { OpenwaService } from "@/openwa/openwa.service";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@/db";
import { leads } from "@db/schemas/crm/leads.schema";
import { happyCalling } from "@db/schemas/crm/happy-calling.schema";
import { users } from "@db/schemas/auth/users.schema";
import { leadFollowups, type LeadFollowup } from "@db/schemas/crm/lead-followups.schema";
import { getIstDayBounds } from "@/utils/ist-date";

export type FollowupNotificationSource = "lead" | "happy_calling";
export type FollowupNotificationAction = "created" | "updated";

export interface NotifyFollowupSavedParams {
    followup: LeadFollowup;
    source: FollowupNotificationSource;
    /** leads.id for `lead`, happy_calling.id for `happy_calling`. */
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

@Injectable()
export class LeadFollowupWhatsappNotifier {
    private readonly logger = new Logger(LeadFollowupWhatsappNotifier.name);

    constructor(
        private readonly openwa: OpenwaService,
        @Inject(openwaConfig.KEY) private readonly config: ConfigType<typeof openwaConfig>,
        @Inject(DRIZZLE) private readonly db: DbInstance
    ) {}

    /**
     * Posts a summary of the saved follow-up to GROUPS.VEHAPPY_CALLING.
     *
     * Never throws: a WhatsApp failure must not block or roll back the
     * follow-up save.
     */
    async notifyFollowupSaved(params: NotifyFollowupSavedParams): Promise<void> {
        const { followup, source, sourceId, userId, action } = params;

        // Only the Happy Calling flow (lead rows + happy calling rows) is in scope.
        if (source !== "lead" && source !== "happy_calling") return;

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

    private async loadActorName(userId: number): Promise<string | null> {
        if (!userId) return null;

        const [row] = await this.db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);

        return row?.name ?? null;
    }
}
