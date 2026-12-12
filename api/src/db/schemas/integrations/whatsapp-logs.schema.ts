import { pgTable, bigserial, bigint, varchar, text, boolean, integer, timestamp, jsonb, index } from "drizzle-orm/pg-core";

export const whatsappLogs = pgTable(
    "whatsapp_logs",
    {
        id: bigserial("id", { mode: "number" }).primaryKey(),
        chatId: varchar("chat_id", { length: 100 }).notNull(),
        isGroup: boolean("is_group").notNull().default(false),
        recipientPhone: varchar("recipient_phone", { length: 22 }),
        messageType: varchar("message_type", { length: 20 }).notNull(),
        body: text("body").notNull().default(""),
        attachmentName: varchar("attachment_name", { length: 255 }),
        eventType: varchar("event_type", { length: 100 }),
        referenceType: varchar("reference_type", { length: 50 }),
        referenceId: bigint("reference_id", { mode: "number" }),
        sentBy: bigint("sent_by", { mode: "number" }),
        status: varchar("status", { length: 20 }).notNull(),
        providerMessageId: varchar("provider_message_id", { length: 100 }),
        attempts: integer("attempts").notNull().default(0),
        error: text("error"),
        metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        sentAt: timestamp("sent_at", { withTimezone: true }),
    },
    table => [
        index("idx_wa_logs_reference").on(table.referenceType, table.referenceId),
        index("idx_wa_logs_chat_created").on(table.chatId, table.createdAt),
        index("idx_wa_logs_status").on(table.status),
    ]
);

export type WhatsappLog = typeof whatsappLogs.$inferSelect;
export type NewWhatsappLog = typeof whatsappLogs.$inferInsert;
