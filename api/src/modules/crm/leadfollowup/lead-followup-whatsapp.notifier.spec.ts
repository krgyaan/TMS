import { Test, TestingModule } from "@nestjs/testing";
import { GROUPS } from "@/config/groups";
import { openwaConfig } from "@/config/openwa.config";
import { DRIZZLE } from "@db/database.module";
import { OpenwaService } from "@/openwa/openwa.service";
import type { LeadFollowup } from "@db/schemas/crm/lead-followups.schema";
import { buildFollowupWhatsappMessage, LeadFollowupWhatsappNotifier, type NotifyFollowupSavedParams } from "./lead-followup-whatsapp.notifier";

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
