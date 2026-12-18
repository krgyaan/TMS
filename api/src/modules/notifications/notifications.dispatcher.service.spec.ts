jest.mock("@/modules/email/gmail.client", () => ({ GmailClient: class GmailClient {} }));

import { NotificationsDispatcher } from "./notifications.dispatcher.service";
import type { NotificationRequest } from "./dto/notification.dto";

const makeDb = (rows: Array<{ id: number }>) => ({
    select: jest.fn(() => ({
        from: () => ({
            where: () => ({
                orderBy: () => Promise.resolve(rows),
            }),
        }),
    })),
});

const baseRequest = (overrides: Partial<NotificationRequest> = {}): NotificationRequest => ({
    channel: "email",
    domain: "purchase_order",
    referenceId: 42,
    eventType: "po.copy_sent",
    fromUserId: 10,
    fallbackTeamId: 3,
    to: [{ type: "emails", emails: ["vendor@example.com"] }],
    subject: "Vendor copy",
    template: "vendor-document-copy",
    data: {},
    ...overrides,
});

describe("NotificationsDispatcher vendor sender fallback", () => {
    const previousFallback = process.env.FALLBACK_MAIL_USER_ID;

    afterEach(() => {
        if (previousFallback === undefined) {
            delete process.env.FALLBACK_MAIL_USER_ID;
        } else {
            process.env.FALLBACK_MAIL_USER_ID = previousFallback;
        }
    });

    const build = (hasOAuth: (id: number) => boolean, teamLeaderRows: Array<{ id: number }> = []) => {
        const gmail = { hasValidOAuth: jest.fn((id: number) => Promise.resolve(hasOAuth(id))) };
        const db = makeDb(teamLeaderRows);
        const config = { get: jest.fn((key: string) => (key === "NODE_ENV" ? "test" : undefined)) };
        const emailChannel = { send: jest.fn().mockResolvedValue({ success: true, emailLogId: 1 }) };
        const dispatcher = new NotificationsDispatcher(
            db as never,
            config as never,
            gmail as never,
            { resolve: jest.fn().mockResolvedValue({ label: "PO" }) } as never,
            emailChannel as never,
            {} as never,
        );
        return { dispatcher, gmail, emailChannel, db };
    };

    it("uses the requester when they have valid Gmail OAuth", async () => {
        const { dispatcher, gmail, emailChannel, db } = build(() => true);

        await dispatcher.send(baseRequest());

        expect(gmail.hasValidOAuth).toHaveBeenCalledWith(10);
        expect(emailChannel.send.mock.calls[0][0]).toMatchObject({ fromUserId: 10 });
        expect(emailChannel.send.mock.calls[0][0].data).not.toHaveProperty("_senderFallback");
        expect(db.select).not.toHaveBeenCalled();
    });

    it("falls back to a Team Leader of the requester's team when the requester lacks OAuth", async () => {
        const { dispatcher, gmail, emailChannel } = build(id => id === 21, [{ id: 20 }, { id: 21 }]);

        await dispatcher.send(baseRequest());

        expect(gmail.hasValidOAuth.mock.calls.map(([id]) => id)).toEqual([10, 20, 21]);
        expect(emailChannel.send.mock.calls[0][0]).toMatchObject({
            fromUserId: 21,
            data: {
                _senderFallback: {
                    originalFromUserId: 10,
                    fallbackToUserId: 21,
                    fallbackKind: "team_leader",
                },
            },
        });
    });

    it("falls back to FALLBACK_MAIL_USER_ID when no team leader has valid OAuth", async () => {
        process.env.FALLBACK_MAIL_USER_ID = "13";
        const { dispatcher, emailChannel } = build(() => false, [{ id: 20 }]);

        await dispatcher.send(baseRequest());

        expect(emailChannel.send.mock.calls[0][0]).toMatchObject({
            fromUserId: 13,
            data: {
                _senderFallback: {
                    originalFromUserId: 10,
                    fallbackToUserId: 13,
                    fallbackKind: "global_fallback",
                },
            },
        });
    });

    it("does not look up a team leader when no fallback team is supplied", async () => {
        process.env.FALLBACK_MAIL_USER_ID = "13";
        const { dispatcher, emailChannel, db } = build(() => false, [{ id: 20 }]);

        await dispatcher.send(baseRequest({ fallbackTeamId: undefined }));

        expect(db.select).not.toHaveBeenCalled();
        expect(emailChannel.send.mock.calls[0][0]).toMatchObject({
            fromUserId: 13,
            data: {
                _senderFallback: {
                    originalFromUserId: 10,
                    fallbackToUserId: 13,
                    fallbackKind: "global_fallback",
                },
            },
        });
    });
});
