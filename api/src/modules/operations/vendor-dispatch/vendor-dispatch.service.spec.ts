/// <reference types="jest" />
import { BadRequestException } from "@nestjs/common";

import { VendorDispatchService } from "./vendor-dispatch.service";

// Keep the Gmail client (and its ESM-only `uuid` dependency) out of this unit test.
jest.mock("@/modules/notifications/notifications.dispatcher.service", () => ({
    NotificationsDispatcher: class NotificationsDispatcher {},
}));
jest.mock("@/modules/notifications/helpers/whatsapp-jid.resolver", () => ({
    WhatsappJidResolver: class WhatsappJidResolver {},
}));
jest.mock("@/openwa/openwa.service", () => ({
    OpenwaService: class OpenwaService {},
}));

/** Minimal chainable Drizzle stand-in: each `select()` consumes the next row set. */
function createMockDb(selectQueue: any[][]) {
    let selectIdx = 0;
    const updateCalls: any[] = [];

    const build = (rows: any[]): any => {
        const chain: any = {
            from: () => chain,
            where: () => chain,
            orderBy: () => chain,
            limit: () => chain,
            then: (resolve: (value: any[]) => any, reject?: (reason: any) => any) =>
                Promise.resolve(rows).then(resolve, reject),
        };
        return chain;
    };

    const db: any = {
        select: jest.fn(() => build(selectQueue[selectIdx++] ?? [])),
        update: jest.fn(() => ({
            set: jest.fn((payload: any) => {
                updateCalls.push(payload);
                return { where: jest.fn(() => Promise.resolve([])) };
            }),
        })),
    };

    return { db, updateCalls };
}

const basePo = {
    id: 42,
    poNumber: "PO/42",
    poDate: "2026-12-01",
    projectName: "Solar Plant",
    sellerName: "Vendor Co",
    vendorContactPersonName: "Vendor Contact",
    contactPersonName: "OE Person",
    contactPersonPhone: "9000000000",
    contactPersonEmail: "oe@volksenergie.in",
    shipToName: "Site",
    shippingAddress: "Site address",
    poRaisedBy: 99,
    team: 1,
    poApproved: true,
    vendorSendEmails: ["v@x.com"],
    vendorSendNumbers: [],
    vendorCopySentAt: null,
    generatedPdfVersions: { "v-2026-12-01_10-00-00": { path: "operations/po/PO42.pdf", hash: "hash" } },
};

const paymentRow = {
    id: 7,
    requestNo: "PR/7",
    status: "payment_done",
    purchaseOrderId: 42,
    vendorWorkOrderId: null,
    amount: "1000.00",
    actualTdsDeducted: "100.00",
    utrNumber: "UTR123",
    updatedAt: new Date("2026-12-05T10:00:00Z"),
};

function build(selectQueue: any[][], poOverrides: Record<string, unknown> = {}) {
    const po = { ...basePo, ...poOverrides };
    const { db, updateCalls } = createMockDb([
        [po], // loadDocument: PO
        [], // products
        [], // charges
        ...selectQueue,
    ]);
    const notifications = { send: jest.fn().mockResolvedValue({ success: true, emailLogId: 1 }) };
    const openwa = { sendDocument: jest.fn().mockResolvedValue({ messageId: "wa-1" }), sendText: jest.fn() };
    const jidResolver = {
        fromPhone: jest.fn((phone: string) => `${phone}@c.us`),
        toJid: jest.fn().mockResolvedValue("919000000000@c.us"),
    };
    const service = new VendorDispatchService(db, notifications as any, openwa as any, jidResolver as any);
    return { service, notifications, openwa, updateCalls, db };
}

describe("VendorDispatchService.sendCopy", () => {
    it("refuses to send before Accounts approval", async () => {
        const { service, notifications } = build([], { poApproved: false });

        await expect(service.sendCopy("po", 42, 10)).rejects.toBeInstanceOf(BadRequestException);
        expect(notifications.send).not.toHaveBeenCalled();
    });

    it("sends nothing when the TL saved no recipients", async () => {
        const { service, notifications } = build([], { vendorSendEmails: [], vendorSendNumbers: [] });

        await expect(service.sendCopy("po", 42, 10)).resolves.toEqual({
            status: "nothing_to_send",
            emailSent: 0,
            whatsappSent: 0,
            failures: [],
        });
        expect(notifications.send).not.toHaveBeenCalled();
    });

    it("mails the vendor copy from the creator without TDS, then stamps the send time", async () => {
        const { service, notifications, updateCalls } = build([
            [], // already-sent emails
            [], // already-sent numbers
            [{ team: 1, primaryTeamId: 3 }], // buildCc: creator team
        ]);

        const result = await service.sendCopy("po", 42, 10);

        expect(result).toEqual({ status: "sent", emailSent: 1, whatsappSent: 0, failures: [] });
        expect(notifications.send).toHaveBeenCalledTimes(1);
        const request = notifications.send.mock.calls[0][0];
        expect(request).toMatchObject({
            channel: "email",
            domain: "purchase_order",
            eventType: "po.copy_sent",
            fromUserId: 99,
            to: [{ type: "emails", emails: ["v@x.com"] }],
            template: "vendor-document-copy",
            attachments: { files: ["operations/po/PO42.pdf"] },
        });
        expect(request.data).not.toHaveProperty("tdsDeducted");
        expect(request.data).not.toHaveProperty("amountAfterTds");
        expect(request.data).not.toHaveProperty("remark");
        expect(request.cc).toEqual(
            expect.arrayContaining([
                { type: "emails", emails: ["accounts@volksenergie.in"] },
                { type: "role", role: "Admin", teamId: 1 },
                { type: "role", role: "Team Leader", teamId: 1 },
                { type: "role", role: "Admin", teamId: 3 },
                { type: "role", role: "Team Leader", teamId: 3 },
            ]),
        );
        expect(updateCalls).toEqual(
            expect.arrayContaining([expect.objectContaining({ vendorCopySentAt: expect.any(Date) })]),
        );
    });

    it("does not send again to recipients that already received the copy", async () => {
        const { service, notifications } = build([
            [{ toEmails: ["v@x.com"] }], // already-sent emails
            [], // already-sent numbers
        ]);

        await expect(service.sendCopy("po", 42, 10)).resolves.toMatchObject({ status: "already_sent" });
        expect(notifications.send).not.toHaveBeenCalled();
    });

    it("reports a missing PDF instead of aborting the whole send", async () => {
        const { service, notifications } = build(
            [
                [], // already-sent emails
                [], // already-sent numbers
                [{ team: 1, primaryTeamId: 1 }], // buildCc
            ],
            { vendorSendEmails: [], vendorSendNumbers: ["919876543210"] },
        );

        const result = await service.sendCopy("po", 42, 10);

        expect(result.status).toBe("sent");
        expect(result.whatsappSent).toBe(0);
        expect(result.failures.join(" ")).toContain("could not read");
        expect(notifications.send).not.toHaveBeenCalled();
    });
});

describe("VendorDispatchService.getStatus", () => {
    const load = (overrides: Record<string, unknown> = {}) => build([[], []], overrides);

    it("reports no_pdf when recipients are saved but no PDF exists", async () => {
        const { service } = load({ poApproved: true, generatedPdfVersions: {} });

        await expect(service.getStatus("po", 42)).resolves.toMatchObject({ pendingReason: "no_pdf" });
    });

    it("reports not_sent when a PDF exists but the copy has not gone out", async () => {
        const { service } = load({ poApproved: true });

        await expect(service.getStatus("po", 42)).resolves.toMatchObject({ pendingReason: "not_sent" });
    });

    it("clears the reason once the copy is sent", async () => {
        const { service } = load({ poApproved: true, vendorCopySentAt: new Date("2026-12-03T10:00:00Z") });

        await expect(service.getStatus("po", 42)).resolves.toMatchObject({ pendingReason: null });
    });

    it("clears the reason before Accounts approval", async () => {
        const { service } = load({ poApproved: false });

        await expect(service.getStatus("po", 42)).resolves.toMatchObject({ pendingReason: null });
    });

    it("clears the reason when no recipients were saved", async () => {
        const { service } = load({ poApproved: true, vendorSendEmails: [], vendorSendNumbers: [] });

        await expect(service.getStatus("po", 42)).resolves.toMatchObject({ pendingReason: null });
    });

    it("reports why Accounts rejection is blocked", async () => {
        const paid = build([[], [], [{ id: 1 }], []], { poApproved: true });
        await expect(paid.service.getStatus("po", 42)).resolves.toMatchObject({ rejectBlockedReason: "payment_done" });

        const invoiced = build([[], [], [], [{ id: 2 }]], { poApproved: true });
        await expect(invoiced.service.getStatus("po", 42)).resolves.toMatchObject({ rejectBlockedReason: "invoice_received" });

        const clear = load({ poApproved: true });
        await expect(clear.service.getStatus("po", 42)).resolves.toMatchObject({ rejectBlockedReason: null });
    });
});

describe("VendorDispatchService.sendPaymentDetails", () => {
    it("refuses payment details before the copy has been sent", async () => {
        const { service } = build([], { vendorCopySentAt: null });

        await expect(
            service.sendPaymentDetails("po", 42, { paymentRequestId: 7, emails: ["v@x.com"], numbers: [] }, 10),
        ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("only allows saved vendor addresses", async () => {
        const { service, notifications } = build([[paymentRow]], {
            vendorCopySentAt: new Date("2026-12-02T10:00:00Z"),
        });

        await expect(
            service.sendPaymentDetails("po", 42, { paymentRequestId: 7, emails: ["stranger@x.com"], numbers: [] }, 10),
        ).rejects.toThrow(/not in the vendor's saved email list/);
        expect(notifications.send).not.toHaveBeenCalled();
    });

    it("mails text-only payment details that include the TDS line", async () => {
        const { service, notifications } = build(
            [
                [paymentRow], // loadPaymentRequest
                [{ team: 1, primaryTeamId: 1 }], // buildCc
            ],
            { vendorCopySentAt: new Date("2026-12-02T10:00:00Z") },
        );

        const result = await service.sendPaymentDetails(
            "po",
            42,
            { paymentRequestId: 7, emails: ["V@X.com"], numbers: [] },
            10,
        );

        expect(result).toEqual({ status: "sent", emailSent: 1, whatsappSent: 0, failures: [] });
        const request = notifications.send.mock.calls[0][0];
        expect(request).toMatchObject({
            eventType: "po.payment_sent",
            template: "vendor-payment-details",
            to: [{ type: "emails", emails: ["v@x.com"] }],
        });
        expect(request.attachments).toBeUndefined();
        expect(request.data.tdsDeducted).toBe("100.00");
        expect(request.data.netPaid).toBe("900.00");
    });
});
