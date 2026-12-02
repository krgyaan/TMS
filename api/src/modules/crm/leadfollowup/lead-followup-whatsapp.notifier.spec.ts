import { Test, TestingModule } from "@nestjs/testing";
import { GROUPS } from "@/config/groups";
import { openwaConfig } from "@/config/openwa.config";
import { DRIZZLE } from "@db/database.module";
import { OpenwaService } from "@/openwa/openwa.service";
import type { LeadFollowup } from "@db/schemas/crm/lead-followups.schema";
import {
    buildDailyDigestMessage,
    buildFollowupWhatsappMessage,
    LeadFollowupWhatsappNotifier,
    type DailyDigestRow,
    type NotifyFollowupSavedParams,
} from "./lead-followup-whatsapp.notifier";

function selectChain(result: unknown[]) {
    const limit = jest.fn().mockResolvedValue(result);
    const where = jest.fn().mockReturnValue({ limit });
    const from = jest.fn().mockReturnValue({ where });
    return { from };
}

function makeFollowup(overrides: Partial<LeadFollowup> = {}): LeadFollowup {
    return {
        id: 10,
        leadId: 1,
        happyCallingId: null,
        enquiryId: null,
        sourceType: "lead",
        type: "call",
        body: "Discussed pricing",
        veResponsibility: null,
        attachments: [],
        nextFollowupDate: new Date("2026-12-05T10:00:00+05:30"),
        frequency: null,
        subject: null,
        courierId: null,
        status: "active",
        stopReason: null,
        stoppedAt: null,
        createdBy: 7,
        createdAt: new Date("2026-11-01T10:00:00+05:30"),
        updatedAt: new Date("2026-11-01T10:00:00+05:30"),
        ...overrides,
    };
}

describe("buildFollowupWhatsappMessage", () => {
    const base = {
        action: "created" as const,
        source: "lead" as const,
        type: "call",
        company: "Acme Pvt Ltd",
        contact: "John Doe",
        details: "Discussed pricing",
        nextFollowupDate: new Date("2026-12-05T10:00:00+05:30"),
        actorName: "Jane Smith",
    };

    it("formats a lead follow-up with all fields", () => {
        const text = buildFollowupWhatsappMessage(base);

        expect(text).toContain("*CRM Follow-up Created*");
        expect(text).toContain("Type: Call");
        expect(text).toContain("Company: Acme Pvt Ltd");
        expect(text).toContain("Contact: John Doe");
        expect(text).toContain("Details: Discussed pricing");
        expect(text).toContain("Next Follow-up: 05 Dec 2026");
        expect(text).toContain("By: Jane Smith");
        expect(text).not.toContain("Designation:");
        expect(text).not.toContain("Phone:");
        expect(text).not.toContain("Email:");
        expect(text).not.toContain("Subject:");
        expect(text).not.toContain("Enquiry No");
        expect(text).not.toContain("Source:");
    });

    it("uses Organization for happy calling rows and marks updates", () => {
        const text = buildFollowupWhatsappMessage({
            ...base,
            action: "updated",
            source: "happy_calling",
        });

        expect(text).toContain("*CRM Follow-up Updated*");
        expect(text).toContain("Organization: Acme Pvt Ltd");
        expect(text).not.toContain("Company:");
    });

    it("omits empty fields instead of printing placeholders", () => {
        const text = buildFollowupWhatsappMessage({
            action: "created",
            source: "happy_calling",
            type: "letter",
            company: null,
            contact: "  ",
            details: null,
            nextFollowupDate: null,
            actorName: null,
        });

        expect(text).toBe("*CRM Follow-up Created*\n\nType: Letter");
        expect(text).not.toContain("undefined");
        expect(text).not.toContain("null");
    });

    it("renders WhatsApp as a readable type label", () => {
        const text = buildFollowupWhatsappMessage({ ...base, type: "whatsapp" });
        expect(text).toContain("Type: WhatsApp");
    });
});

describe("LeadFollowupWhatsappNotifier.notifyFollowupSaved", () => {
    let service: LeadFollowupWhatsappNotifier;
    let sendText: jest.Mock;
    let select: jest.Mock;
    let dryRun: boolean;

    const leadDisplay = {
        company: "Acme Pvt Ltd",
        contact: "John Doe",
    };

    const baseParams: NotifyFollowupSavedParams = {
        followup: makeFollowup(),
        source: "lead",
        sourceId: 1,
        userId: 7,
        action: "created",
    };

    beforeEach(async () => {
        sendText = jest.fn().mockResolvedValue({ messageId: "m1" });
        select = jest.fn();
        dryRun = false;

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                LeadFollowupWhatsappNotifier,
                { provide: OpenwaService, useValue: { sendText } },
                { provide: DRIZZLE, useValue: { select } },
                {
                    provide: openwaConfig.KEY,
                    useFactory: () => ({
                        get OPENWA_DRY_RUN() {
                            return dryRun;
                        },
                    }),
                },
            ],
        }).compile();

        service = module.get(LeadFollowupWhatsappNotifier);
    });

    it("sends the formatted summary to the VEHAPPY_CALLING group", async () => {
        select.mockReturnValueOnce(selectChain([leadDisplay])).mockReturnValueOnce(selectChain([{ name: "Jane Smith" }]));

        await service.notifyFollowupSaved(baseParams);

        expect(sendText).toHaveBeenCalledTimes(1);
        const [group, text] = sendText.mock.calls[0] as [string, string];
        expect(group).toBe(GROUPS.VEHAPPY_CALLING);
        expect(text).toContain("*CRM Follow-up Created*");
        expect(text).toContain("Company: Acme Pvt Ltd");
        expect(text).toContain("Details: Discussed pricing");
        expect(text).toContain("By: Jane Smith");
    });

    it("maps happy calling rows to the Organization field", async () => {
        select.mockReturnValueOnce(selectChain([{ company: "Globex", contact: "Mary" }])).mockReturnValueOnce(selectChain([{ name: "Rahul" }]));

        await service.notifyFollowupSaved({
            ...baseParams,
            followup: makeFollowup({ sourceType: "happy_calling", happyCallingId: 3, leadId: null }),
            source: "happy_calling",
            sourceId: 3,
            action: "updated",
        });

        const [, text] = sendText.mock.calls[0] as [string, string];
        expect(text).toContain("*CRM Follow-up Updated*");
        expect(text).toContain("Organization: Globex");
        expect(text).not.toContain("Company:");
    });

    it("sends without a By line when the acting user is missing", async () => {
        select.mockReturnValueOnce(selectChain([leadDisplay])).mockReturnValueOnce(selectChain([]));

        await service.notifyFollowupSaved(baseParams);

        const [, text] = sendText.mock.calls[0] as [string, string];
        expect(text).not.toContain("By:");
    });

    it("does not send when OPENWA_DRY_RUN is enabled", async () => {
        dryRun = true;
        select.mockReturnValueOnce(selectChain([leadDisplay])).mockReturnValueOnce(selectChain([{ name: "Jane Smith" }]));

        await service.notifyFollowupSaved(baseParams);

        expect(sendText).not.toHaveBeenCalled();
    });

    it("swallows send errors", async () => {
        select.mockReturnValueOnce(selectChain([leadDisplay])).mockReturnValueOnce(selectChain([{ name: "Jane Smith" }]));
        sendText.mockRejectedValue(new Error("boom"));

        await expect(service.notifyFollowupSaved(baseParams)).resolves.toBeUndefined();
    });
});

function digestChain(result: unknown[]) {
    const orderBy = jest.fn().mockResolvedValue(result);
    const where = jest.fn().mockReturnValue({ orderBy });
    const leftJoinUsers = jest.fn().mockReturnValue({ where });
    const leftJoinHappy = jest.fn().mockReturnValue({ leftJoin: leftJoinUsers });
    const leftJoinLeads = jest.fn().mockReturnValue({ leftJoin: leftJoinHappy });
    const from = jest.fn().mockReturnValue({ leftJoin: leftJoinLeads });
    return { from };
}

describe("buildDailyDigestMessage", () => {
    const date = new Date("2026-12-01T20:00:00+05:30");

    const rows: DailyDigestRow[] = [
        {
            id: 1,
            source: "lead",
            type: "call",
            company: "Acme Pvt Ltd",
            contact: "John Doe",
            details: "Discussed\npricing",
            nextFollowupDate: new Date("2026-12-05T10:00:00+05:30"),
            actorName: "Jane Smith",
        },
        {
            id: 2,
            source: "happy_calling",
            type: "mail",
            company: "Globex",
            contact: "Mary",
            details: "Sent revised quotation",
            actorName: "Rahul",
        },
    ];

    it("uses the single follow-up field format for every entry", () => {
        const text = buildDailyDigestMessage({ date, rows });

        expect(text).toContain("*Happy Calling Follow-ups – 01 Dec 2026*");
        expect(text).not.toContain("Total:");
        expect(text).not.toContain("(Lead)");
        expect(text).not.toContain("(Happy Calling)");
        expect(text).not.toContain("Updated:");
        expect(text).not.toMatch(/^\d+\./m);
        expect(text).toContain("Type: Call\nCompany: Acme Pvt Ltd\nContact: John Doe");
        expect(text).toContain("Details: Discussed\npricing");
        expect(text).toContain("Next Follow-up: 05 Dec 2026");
        expect(text).toContain("By: Jane Smith");
        expect(text).toContain("Type: Mail\nOrganization: Globex\nContact: Mary");
        expect(text).toContain("Details: Sent revised quotation");
        expect(text).toContain("By: Rahul");
    });

    it("places one divider between entries and none at the edges", () => {
        const text = buildDailyDigestMessage({ date, rows });
        const dividers = text.split("\n").filter(line => line === "━━━━━━━━━━━━━━━━━━━━");

        expect(dividers).toHaveLength(1);
        expect(text.startsWith("━━")).toBe(false);
        expect(text.endsWith("━━━━━━━━━━━━━━━━━━━━")).toBe(false);
    });

    it("omits empty fields", () => {
        const text = buildDailyDigestMessage({
            date,
            rows: [{ id: 3, source: "happy_calling", type: "visit" }],
        });

        expect(text).toContain("Type: Visit");
        expect(text).not.toContain("Organization:");
        expect(text).not.toContain("Contact:");
        expect(text).not.toContain("Details:");
        expect(text).not.toContain("Next Follow-up:");
        expect(text).not.toContain("By:");
    });

    it("caps the list and reports the remainder", () => {
        const many = Array.from({ length: 52 }, (_, i) => ({
            id: i + 1,
            source: "lead" as const,
            type: "call",
            company: `Company ${i + 1}`,
        }));

        const text = buildDailyDigestMessage({ date, rows: many });

        expect(text).toContain("Company: Company 50");
        expect(text).not.toContain("Company: Company 51");
        expect(text).toContain("…and 2 more follow-ups");
    });

    it("returns an empty string when there are no rows", () => {
        expect(buildDailyDigestMessage({ date, rows: [] })).toBe("");
    });
});

describe("LeadFollowupWhatsappNotifier.sendDailyDigest", () => {
    let service: LeadFollowupWhatsappNotifier;
    let sendText: jest.Mock;
    let select: jest.Mock;
    let dryRun: boolean;
    const now = new Date("2026-12-01T20:00:00+05:30");

    const digestDbRow = {
        id: 1,
        sourceType: "lead",
        type: "call",
        details: "Discussed pricing",
        nextFollowupDate: new Date("2026-12-05T10:00:00+05:30"),
        updatedAt: new Date("2026-12-01T16:15:00+05:30"),
        leadCompany: "Acme Pvt Ltd",
        happyCompany: null,
        leadContact: "John Doe",
        happyContact: null,
        actorName: "Jane Smith",
    };

    beforeEach(async () => {
        sendText = jest.fn().mockResolvedValue({ messageId: "m1" });
        select = jest.fn();
        dryRun = false;

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                LeadFollowupWhatsappNotifier,
                { provide: OpenwaService, useValue: { sendText } },
                { provide: DRIZZLE, useValue: { select } },
                {
                    provide: openwaConfig.KEY,
                    useFactory: () => ({
                        get OPENWA_DRY_RUN() {
                            return dryRun;
                        },
                    }),
                },
            ],
        }).compile();

        service = module.get(LeadFollowupWhatsappNotifier);
    });

    it("sends one digest to the VEHAPPY_CALLING group", async () => {
        select.mockReturnValueOnce(digestChain([digestDbRow]));

        await service.sendDailyDigest(now);

        expect(sendText).toHaveBeenCalledTimes(1);
        const [group, text] = sendText.mock.calls[0] as [string, string];
        expect(group).toBe(GROUPS.VEHAPPY_CALLING);
        expect(text).toContain("*Happy Calling Follow-ups – 01 Dec 2026*");
        expect(text).toContain("Type: Call\nCompany: Acme Pvt Ltd\nContact: John Doe");
        expect(text).not.toContain("Total:");
    });

    it("does not send when there are no follow-ups today", async () => {
        select.mockReturnValueOnce(digestChain([]));

        await service.sendDailyDigest(now);

        expect(sendText).not.toHaveBeenCalled();
    });

    it("does not send when OPENWA_DRY_RUN is enabled", async () => {
        dryRun = true;
        select.mockReturnValueOnce(digestChain([digestDbRow]));

        await service.sendDailyDigest(now);

        expect(sendText).not.toHaveBeenCalled();
    });

    it("swallows send errors", async () => {
        select.mockReturnValueOnce(digestChain([digestDbRow]));
        sendText.mockRejectedValue(new Error("boom"));

        await expect(service.sendDailyDigest(now)).resolves.toBeUndefined();
    });
});
