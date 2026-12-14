/// <reference types="jest" />
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { PoApprovalService } from "./po-approval.service";

// Stubbed to keep the Gmail client (and its ESM-only `uuid` dependency) out of this unit test.
jest.mock("@/modules/operations/vendor-dispatch/vendor-dispatch.service", () => ({
    VendorDispatchService: class VendorDispatchService {},
}));

function createMockSelectChain(rows: any[]) {
    const chain: any = {
        from: jest.fn(() => chain),
        where: jest.fn(() => chain),
        for: jest.fn(() => chain),
        limit: jest.fn(() => Promise.resolve(rows)),
        then: (resolve: (value: any[]) => any, reject?: (reason: any) => any) =>
            Promise.resolve(rows).then(resolve, reject),
    };
    return chain;
}

function createMockDb(selectResponses: any[][], returningRow: any = {}) {
    let selectIdx = 0;
    const updateCalls: Array<{ table: any; payload: any }> = [];

    const db: any = {
        select: jest.fn(() => {
            const rows = selectResponses[selectIdx++] ?? [];
            return createMockSelectChain(rows);
        }),
        update: jest.fn((table: any) => ({
            set: jest.fn((payload: any) => {
                updateCalls.push({ table, payload });
                return {
                    where: jest.fn(() => {
                        const result = [returningRow];
                        const whereResult: any = {
                            returning: jest.fn(() => Promise.resolve(result)),
                            then: (resolve: (value: any) => any, reject?: (reason: any) => any) =>
                                Promise.resolve(result).then(resolve, reject),
                        };
                        return whereResult;
                    }),
                };
            }),
        })),
        transaction: jest.fn(async (cb: (tx: any) => Promise<unknown>) => cb(db)),
    };

    return { db, updateCalls };
}

function makeUser(overrides: Partial<ValidatedUser> = {}): ValidatedUser {
    return {
        id: 10,
        name: "Test User",
        email: "test@example.com",
        role: "Team Leader",
        roleId: 3,
        teamId: 1,
        dataScope: "team",
        permissions: [],
        ...overrides,
    } as ValidatedUser;
}

describe("PoApprovalService.submitTlApproval", () => {
    const basePo = {
        id: 42,
        poNumber: "VE/SOLAR/2627/PO0042",
        sellerName: "ABC Enterprises",
        projectName: "Solar Plant",
        poRaisedBy: 99,
        team: 1,
        tlStatus: 0,
        tlComment: null,
        poApproved: null,
        poApprovalRemark: null,
    };

    const products = [{ qty: "1", rate: "100000.00", gstRate: "0", totalAmount: "100000.00", taxableAmount: "100000.00", gstAmount: "0.00" }];
    const extraCharges = [{ totalAmount: "5000.00" }];

    function buildService(selectResponses: any[][], returningRow: any = {}) {
        const { db, updateCalls } = createMockDb(selectResponses, returningRow);
        const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
        const notifications = {
            notifyPoTlDecision: jest.fn().mockResolvedValue(undefined),
            notifyPoApproved: jest.fn().mockResolvedValue(undefined),
            notifyPoRejected: jest.fn().mockResolvedValue(undefined),
            notifyNewPaymentRequest: jest.fn().mockResolvedValue(undefined),
        };
        const vendorDispatch = {
            sendCopy: jest.fn().mockResolvedValue({ status: "sent", emailSent: 0, whatsappSent: 0, failures: [] }),
        };
        const service = new PoApprovalService(
            db,
            logger as any,
            notifications as any,
            undefined,
            vendorDispatch as any
        );
        return { service, db, updateCalls, notifications, vendorDispatch, logger };
    }

    it("allows Super User (roleId = 1) to approve a PO and triggers notifyPoTlDecision", async () => {
        const updatedPo = { ...basePo, tlStatus: 1, tlComment: "Looks good" };
        const { service, updateCalls, notifications } = buildService(
            [[basePo], [{ primaryTeamId: 2, team: 2 }], products, extraCharges],
            updatedPo
        );

        const result = await service.submitTlApproval(
            42,
            { tlStatus: 1, tlComment: "Looks good" },
            makeUser({ id: 1, role: "Super User", roleId: 1, teamId: 9 })
        );

        expect(result).toEqual(updatedPo);
        expect(updateCalls).toHaveLength(1);
        expect(updateCalls[0].payload).toMatchObject({
            tlStatus: 1,
            tlComment: "Looks good",
        });
        expect(notifications.notifyPoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                purchaseOrderId: 42,
                poNumber: "VE/SOLAR/2627/PO0042",
                grandTotal: "105000.00",
                tlStatus: 1,
                tlComment: "Looks good",
                actedBy: 1,
                createdBy: 99,
                teamId: 2,
            })
        );
    });

    it("allows a same-team Admin (roleId = 2) to approve a PO", async () => {
        const updatedPo = { ...basePo, tlStatus: 1, tlComment: null };
        const { service, notifications } = buildService(
            [[basePo], [{ primaryTeamId: 4, team: 4 }], products, []],
            updatedPo
        );

        const result = await service.submitTlApproval(
            42,
            { tlStatus: 1 },
            makeUser({ id: 2, role: "Admin", roleId: 2, teamId: 4 })
        );

        expect(result).toEqual(updatedPo);
        expect(notifications.notifyPoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                purchaseOrderId: 42,
                grandTotal: "100000.00",
                tlStatus: 1,
                actedBy: 2,
            })
        );
    });

    it("throws ForbiddenException for an Admin from a different team", async () => {
        const { service, notifications } = buildService([
            [basePo],
            [{ primaryTeamId: 4, team: 4 }],
        ]);

        await expect(
            service.submitTlApproval(
                42,
                { tlStatus: 1 },
                makeUser({ id: 2, role: "Admin", roleId: 2, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyPoTlDecision).not.toHaveBeenCalled();
    });

    it("allows same-team Team Leader (roleId = 3) to approve a PO", async () => {
        const updatedPo = { ...basePo, tlStatus: 1, tlComment: "Approved by TL" };
        const { service, notifications } = buildService(
            [[basePo], [{ primaryTeamId: 3, team: 3 }], products, []],
            updatedPo
        );

        const result = await service.submitTlApproval(
            42,
            { tlStatus: 1, tlComment: "Approved by TL" },
            makeUser({ id: 30, role: "Team Leader", roleId: 3, teamId: 3 })
        );

        expect(result).toEqual(updatedPo);
        expect(notifications.notifyPoTlDecision).toHaveBeenCalledTimes(1);
    });

    it("throws ForbiddenException for a Team Leader from a different team", async () => {
        const { service, notifications } = buildService([[basePo], [{ primaryTeamId: 2, team: 2 }]]);

        await expect(
            service.submitTlApproval(
                42,
                { tlStatus: 1 },
                makeUser({ id: 31, role: "Team Leader", roleId: 3, teamId: 5 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyPoTlDecision).not.toHaveBeenCalled();
    });

    it("throws ForbiddenException for a regular employee (roleId > 3) even on the same team", async () => {
        const { service, notifications } = buildService([[basePo], [{ primaryTeamId: 1, team: 1 }]]);

        await expect(
            service.submitTlApproval(
                42,
                { tlStatus: 1 },
                makeUser({ id: 50, role: "Operation Executive", roleId: 5, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyPoTlDecision).not.toHaveBeenCalled();
    });

    it("blocks self-approval for approve, reject and edit-request", async () => {
        const ownPo = { ...basePo, poRaisedBy: 10 };
        const payloads: Array<Record<string, unknown>> = [
            { tlStatus: 1 },
            { tlStatus: 2, tlComment: "Rejected by the raiser" },
            {
                tlStatus: 3,
                editFields: [
                    { field: "pricing", label: "Pricing", oldValue: "1", newValue: "2" },
                ],
            },
        ];

        for (const payload of payloads) {
            const { service, notifications } = buildService([
                [ownPo],
                [{ primaryTeamId: 1, team: 1, roleId: 3 }],
            ]);

            await expect(
                service.submitTlApproval(
                    42,
                    payload as any,
                    makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
                )
            ).rejects.toThrow(
                "You cannot approve, reject, or request edits on an order you raised yourself."
            );

            expect(notifications.notifyPoTlDecision).not.toHaveBeenCalled();
        }
    });

    it("does not let a peer Team Leader approve an order raised by another Team Leader", async () => {
        const { service, notifications } = buildService([
            [basePo],
            [{ primaryTeamId: 1, team: 1, roleId: 3 }],
        ]);

        await expect(
            service.submitTlApproval(
                42,
                { tlStatus: 1 },
                makeUser({ id: 30, role: "Team Leader", roleId: 3, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyPoTlDecision).not.toHaveBeenCalled();
    });

    it("lets a same-team Admin approve an order raised by a Team Leader", async () => {
        const updatedPo = { ...basePo, tlStatus: 1 };
        const { service, notifications } = buildService(
            [[basePo], [{ primaryTeamId: 1, team: 1, roleId: 3 }], products, []],
            updatedPo
        );

        const result = await service.submitTlApproval(
            42,
            { tlStatus: 1 },
            makeUser({ id: 2, role: "Admin", roleId: 2, teamId: 1 })
        );

        expect(result).toEqual(updatedPo);
        expect(notifications.notifyPoTlDecision).toHaveBeenCalledTimes(1);
    });

    it("does not let a Team Leader approve an order raised by an Admin", async () => {
        const { service, notifications } = buildService([
            [basePo],
            [{ primaryTeamId: 1, team: 1, roleId: 2 }],
        ]);

        await expect(
            service.submitTlApproval(
                42,
                { tlStatus: 1 },
                makeUser({ id: 30, role: "Team Leader", roleId: 3, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyPoTlDecision).not.toHaveBeenCalled();
    });


    it("on valid rejection sets tlStatus = 2, poApproved = false, rejects pending PRs, and notifies", async () => {
        const rejectedPo = {
            ...basePo,
            tlStatus: 2,
            tlComment: "Rate mismatch",
            poApproved: false,
            poApprovalRemark: "Rate mismatch",
        };
        const { service, updateCalls, notifications } = buildService(
            [[basePo], [{ primaryTeamId: 1, team: 1 }], products, []],
            rejectedPo
        );

        const result = await service.submitTlApproval(
            42,
            { tlStatus: 2, tlComment: "Rate mismatch" },
            makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
        );

        expect(result).toEqual(rejectedPo);
        expect(updateCalls).toHaveLength(2);
        expect(updateCalls[0].payload).toMatchObject({
            tlStatus: 2,
            tlComment: "Rate mismatch",
            poApproved: false,
            poApprovalRemark: "Rate mismatch",
        });
        expect(updateCalls[1].payload).toMatchObject({
            status: "rejected",
            rejectionReason: "Rate mismatch",
        });
        expect(notifications.notifyPoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                purchaseOrderId: 42,
                tlStatus: 2,
                tlComment: "Rate mismatch",
                actedBy: 10,
            })
        );
    });

    it("throws BadRequestException if the PO is already finally approved by Accounts", async () => {
        const { service } = buildService([[{ ...basePo, poApproved: true }]]);

        await expect(
            service.submitTlApproval(
                42,
                { tlStatus: 1 },
                makeUser({ id: 1, role: "Super User", roleId: 1 })
            )
        ).rejects.toThrow(BadRequestException);
    });

    it("throws NotFoundException when PO does not exist", async () => {
        const { service } = buildService([[]]);

        await expect(
            service.submitTlApproval(
                999,
                { tlStatus: 1 },
                makeUser({ id: 1, role: "Super User", roleId: 1 })
            )
        ).rejects.toThrow(NotFoundException);
    });

    it("persists structured multi-field rejection feedback (tlFeedback) and formatted tlComment", async () => {
        const rejectedPo = {
            ...basePo,
            tlStatus: 2,
            tlComment: "Unit Rates / Pricing: 10% above quotation | GST / Taxes: Use 18% GST",
            poApproved: false,
        };
        const { service, updateCalls, notifications } = buildService(
            [[basePo], [{ primaryTeamId: 1, team: 1 }], products, []],
            rejectedPo
        );

        await service.submitTlApproval(
            42,
            {
                tlStatus: 2,
                rejectionFields: [
                    { field: "pricing", label: "Unit Rates / Pricing", remark: "10% above quotation" },
                    { field: "gst_taxes", label: "GST / Taxes", remark: "Use 18% GST" },
                ],
            },
            makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
        );

        expect(updateCalls[0].payload).toMatchObject({
            tlStatus: 2,
            tlComment: "Unit Rates / Pricing: 10% above quotation | GST / Taxes: Use 18% GST",
            poApproved: false,
            tlFeedback: expect.objectContaining({
                action: "reject",
                rejectionFields: [
                    { field: "pricing", label: "Unit Rates / Pricing", remark: "10% above quotation" },
                    { field: "gst_taxes", label: "GST / Taxes", remark: "Use 18% GST" },
                ],
            }),
        });
        expect(notifications.notifyPoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                tlStatus: 2,
                rejectionFields: [
                    { field: "pricing", label: "Unit Rates / Pricing", remark: "10% above quotation" },
                    { field: "gst_taxes", label: "GST / Taxes", remark: "Use 18% GST" },
                ],
            })
        );
    });

    it("supports Edit Requested (tlStatus = 3) with Old vs New field values and notifies GROUPS.POVWO", async () => {
        const editPo = {
            ...basePo,
            tlStatus: 3,
            tlComment: 'Delivery / Ship-To Address: "Warehouse A" → "Site Gate 3" (Confirmed with PM)',
        };
        const { service, updateCalls, notifications } = buildService(
            [[basePo], [{ primaryTeamId: 1, team: 1 }], products, []],
            editPo
        );

        const result = await service.submitTlApproval(
            42,
            {
                tlStatus: 3,
                editFields: [
                    {
                        field: "shippingAddress",
                        label: "Delivery / Ship-To Address",
                        oldValue: "Warehouse A",
                        newValue: "Site Gate 3",
                        remark: "Confirmed with PM",
                    },
                ],
            },
            makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
        );

        expect(result).toEqual(editPo);
        expect(updateCalls).toHaveLength(1);
        expect(updateCalls[0].payload).toMatchObject({
            tlStatus: 3,
            tlComment: 'Delivery / Ship-To Address: "Warehouse A" → "Site Gate 3" (Confirmed with PM)',
            tlFeedback: expect.objectContaining({
                action: "edit",
                editFields: [
                    {
                        field: "shippingAddress",
                        label: "Delivery / Ship-To Address",
                        oldValue: "Warehouse A",
                        newValue: "Site Gate 3",
                        remark: "Confirmed with PM",
                    },
                ],
            }),
        });
        expect(notifications.notifyPoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                purchaseOrderId: 42,
                tlStatus: 3,
                editFields: [
                    expect.objectContaining({
                        field: "shippingAddress",
                        oldValue: "Warehouse A",
                        newValue: "Site Gate 3",
                    }),
                ],
            })
        );
    });

    it("blocks Stage 2 Accounts approval (setTdsPercentage) when Stage 1 TL approval is not completed", async () => {
        const { service } = buildService([[{ ...basePo, tlStatus: 0 }]]);

        await expect(
            service.setTdsPercentage(42, { approve: true, tdsPercentage: 2 }, { id: 33, role: "Team Leader" })
        ).rejects.toThrow("Stage 1 TL approval is required before Accounts can approve");
    });

    it("captures the TL's vendor recipients without sending anything", async () => {
        const updatedPo = { ...basePo, tlStatus: 1 };
        const { service, updateCalls, vendorDispatch } = buildService(
            [[basePo], [{ primaryTeamId: 1, team: 1 }], products, extraCharges],
            updatedPo
        );

        await service.submitTlApproval(
            42,
            {
                tlStatus: 1,
                vendorSend: { sendCopy: true, emails: ["V@X.com"], numbers: ["9876543210"] },
            },
            makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
        );

        expect(updateCalls[0].payload).toMatchObject({
            vendorSendEmails: { tl: ["v@x.com"], accounts: [] },
            vendorSendNumbers: { tl: ["919876543210"], accounts: [] },
        });
        expect(vendorDispatch.sendCopy).not.toHaveBeenCalled();
    });

    it("keeps the saved recipients when a re-approval omits vendorSend", async () => {
        const approvedByTl = { ...basePo, tlStatus: 1 };
        const { service, updateCalls } = buildService(
            [[approvedByTl], [{ primaryTeamId: 1, team: 1 }], products, extraCharges],
            approvedByTl
        );

        await service.submitTlApproval(42, { tlStatus: 1 }, makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 }));

        expect(updateCalls[0].payload).not.toHaveProperty("vendorSendEmails");
        expect(updateCalls[0].payload).not.toHaveProperty("vendorSendNumbers");
    });

    it("dispatches the vendor copy when Accounts approves", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true, tdsPercentage: "2" };
        const { service, vendorDispatch } = buildService(
            [[{ ...basePo, tlStatus: 1 }], products, extraCharges, [], []],
            approvedPo
        );

        await service.setTdsPercentage(42, { approve: true, tdsPercentage: 2 }, { id: 33, role: "Team Leader" });

        expect(vendorDispatch.sendCopy).toHaveBeenCalledWith("po", 42, 33);
    });

    it("adds Accounts recipients without touching the Team Leader group", async () => {
        const poWithTl = {
            ...basePo,
            tlStatus: 1,
            vendorSendEmails: { tl: ["tl@x.com"], accounts: [] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: [] },
        };
        const approvedPo = { ...poWithTl, poApproved: true };
        const { service, updateCalls } = buildService([[poWithTl], products, extraCharges, [], []], approvedPo);

        await service.setTdsPercentage(
            42,
            {
                approve: true,
                tdsPercentage: 2,
                vendorAdditions: {
                    emails: ["accounts@x.com", "TL@x.com"],
                    numbers: ["919000000001", "919000000002"],
                },
            },
            { id: 33, role: "Team Leader" }
        );

        expect(updateCalls[0].payload).toMatchObject({
            vendorSendEmails: { tl: ["tl@x.com"], accounts: ["accounts@x.com"] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: ["919000000002"] },
        });
    });

    it("allows Accounts rejection after approval and never sends to the vendor", async () => {
        const poWithTl = {
            ...basePo,
            tlStatus: 1,
            poApproved: true,
            vendorSendEmails: { tl: ["tl@x.com"], accounts: ["added@x.com"] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: ["919000000002"] },
        };
        const { service, updateCalls, vendorDispatch } = buildService(
            [[poWithTl], [], [], products],
            { ...poWithTl, poApproved: false }
        );

        await service.setTdsPercentage(42, { approve: false, remark: "Rates too high" }, { id: 33, role: "Team Leader" });

        expect(vendorDispatch.sendCopy).not.toHaveBeenCalled();
        expect(updateCalls[0].payload).toMatchObject({
            poApproved: false,
            vendorSendEmails: { tl: ["tl@x.com"], accounts: [] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: [] },
        });
        expect(updateCalls[0].payload).not.toHaveProperty("vendorCopySentAt");
    });

    it("blocks Accounts rejection once a payment is marked done", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true };
        const { service, updateCalls, vendorDispatch } = buildService([[approvedPo], [{ id: 9 }]]);

        await expect(
            service.setTdsPercentage(42, { approve: false, remark: "Too late" }, { id: 33, role: "Team Leader" })
        ).rejects.toThrow(/payment has been marked done/);
        expect(updateCalls).toHaveLength(0);
        expect(vendorDispatch.sendCopy).not.toHaveBeenCalled();
    });

    it("blocks Accounts rejection once an invoice is received", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true };
        const { service, updateCalls, vendorDispatch } = buildService([[approvedPo], [], [{ id: 5 }]]);

        await expect(
            service.setTdsPercentage(42, { approve: false, remark: "Too late" }, { id: 33, role: "Team Leader" })
        ).rejects.toThrow(/invoice has been received/);
        expect(updateCalls).toHaveLength(0);
        expect(vendorDispatch.sendCopy).not.toHaveBeenCalled();
    });

    it("lets an Admin override the block when a payment is already done", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true };
        const { service, updateCalls, logger } = buildService(
            [[approvedPo], [{ id: 9 }], products],
            { ...approvedPo, poApproved: false }
        );

        await service.setTdsPercentage(
            42,
            { approve: false, remark: "Admin approved reversal", overrideReject: true },
            { id: 1, role: "Admin" }
        );

        expect(updateCalls.length).toBeGreaterThan(0);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/ADMIN OVERRIDE: PO #42.*payment_done/));
    });

    it("lets an Admin override the block when an invoice is already received", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true };
        const { service, updateCalls, logger } = buildService(
            [[approvedPo], [], [{ id: 5 }], products],
            { ...approvedPo, poApproved: false }
        );

        await service.setTdsPercentage(
            42,
            { approve: false, remark: "Admin approved reversal", overrideReject: true },
            { id: 1, role: "Admin" }
        );

        expect(updateCalls.length).toBeGreaterThan(0);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/ADMIN OVERRIDE: PO #42.*invoice_received/));
    });

    it("does not let a Super User override the rejection block", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true };
        const { service, updateCalls } = buildService([[approvedPo], [{ id: 9 }]]);

        await expect(
            service.setTdsPercentage(
                42,
                { approve: false, remark: "Force it", overrideReject: true },
                { id: 1, role: "Super User" }
            )
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(updateCalls).toHaveLength(0);
    });

    it("does not let a non-Admin override the rejection block", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true };
        const { service, updateCalls } = buildService([[approvedPo], [{ id: 9 }]]);

        await expect(
            service.setTdsPercentage(
                42,
                { approve: false, remark: "Force it", overrideReject: true },
                { id: 33, role: "Team Leader" }
            )
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(updateCalls).toHaveLength(0);
    });

    it("requires a rejection reason when an Admin overrides the block", async () => {
        const approvedPo = { ...basePo, tlStatus: 1, poApproved: true };
        const { service, updateCalls } = buildService([[approvedPo], [{ id: 9 }]]);

        await expect(
            service.setTdsPercentage(42, { approve: false, overrideReject: true }, { id: 1, role: "Admin" })
        ).rejects.toThrow(/rejection reason is required/i);
        expect(updateCalls).toHaveLength(0);
    });
});
