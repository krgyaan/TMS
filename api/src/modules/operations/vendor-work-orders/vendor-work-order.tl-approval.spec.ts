/// <reference types="jest" />
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { WoApprovalService } from "../purchase-orders/wo-approval.service";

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

describe("WoApprovalService.submitTlApproval", () => {
    const baseVwo = {
        id: 77,
        woNumber: "VE/SOLAR/2627/WO0077",
        sellerName: "XYZ Contractors",
        projectName: "Solar Plant",
        woRaisedBy: 88,
        team: 1,
        tlStatus: 0,
        tlComment: null,
        woApproved: null,
        woApprovalRemark: null,
    };

    const items = [{ totalAmount: "80000.00" }];
    const extraCharges = [{ totalAmount: "2500.00" }];

    function buildService(selectResponses: any[][], returningRow: any = {}) {
        const { db, updateCalls } = createMockDb(selectResponses, returningRow);
        const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
        const notifications = {
            notifyVwoTlDecision: jest.fn().mockResolvedValue(undefined),
            notifyVwoApproved: jest.fn().mockResolvedValue(undefined),
            notifyVwoRejected: jest.fn().mockResolvedValue(undefined),
            notifyNewPaymentRequest: jest.fn().mockResolvedValue(undefined),
        };
        const vendorDispatch = {
            sendCopy: jest.fn().mockResolvedValue({ status: "sent", emailSent: 0, whatsappSent: 0, failures: [] }),
        };
        const service = new WoApprovalService(
            db,
            logger as any,
            notifications as any,
            undefined,
            vendorDispatch as any
        );
        return { service, db, updateCalls, notifications, vendorDispatch, logger };
    }

    it("allows Super User (roleId = 1) to approve a VWO and triggers notifyVwoTlDecision", async () => {
        const updatedVwo = { ...baseVwo, tlStatus: 1, tlComment: "Verified scope" };
        const { service, updateCalls, notifications } = buildService(
            [[baseVwo], [{ primaryTeamId: 2, team: 2 }], items, extraCharges],
            updatedVwo
        );

        const result = await service.submitTlApproval(
            77,
            { tlStatus: 1, tlComment: "Verified scope" },
            makeUser({ id: 1, role: "Super User", roleId: 1, teamId: 9 })
        );

        expect(result).toEqual(updatedVwo);
        expect(updateCalls).toHaveLength(1);
        expect(updateCalls[0].payload).toMatchObject({
            tlStatus: 1,
            tlComment: "Verified scope",
        });
        expect(notifications.notifyVwoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                vendorWorkOrderId: 77,
                woNumber: "VE/SOLAR/2627/WO0077",
                grandTotal: "82500.00",
                tlStatus: 1,
                tlComment: "Verified scope",
                actedBy: 1,
                createdBy: 88,
                teamId: 2,
            })
        );
    });

    it("allows a same-team Admin (roleId = 2) to approve a VWO", async () => {
        const updatedVwo = { ...baseVwo, tlStatus: 1, tlComment: null };
        const { service, notifications } = buildService(
            [[baseVwo], [{ primaryTeamId: 4, team: 4 }], items, []],
            updatedVwo
        );

        const result = await service.submitTlApproval(
            77,
            { tlStatus: 1 },
            makeUser({ id: 2, role: "Admin", roleId: 2, teamId: 4 })
        );

        expect(result).toEqual(updatedVwo);
        expect(notifications.notifyVwoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                vendorWorkOrderId: 77,
                grandTotal: "80000.00",
                tlStatus: 1,
                actedBy: 2,
            })
        );
    });

    it("throws ForbiddenException for an Admin from a different team", async () => {
        const { service, notifications } = buildService([
            [baseVwo],
            [{ primaryTeamId: 4, team: 4 }],
        ]);

        await expect(
            service.submitTlApproval(
                77,
                { tlStatus: 1 },
                makeUser({ id: 2, role: "Admin", roleId: 2, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyVwoTlDecision).not.toHaveBeenCalled();
    });

    it("allows same-team Team Leader (roleId = 3) to approve a VWO", async () => {
        const updatedVwo = { ...baseVwo, tlStatus: 1, tlComment: "OK" };
        const { service, notifications } = buildService(
            [[baseVwo], [{ primaryTeamId: 3, team: 3 }], items, []],
            updatedVwo
        );

        const result = await service.submitTlApproval(
            77,
            { tlStatus: 1, tlComment: "OK" },
            makeUser({ id: 30, role: "Team Leader", roleId: 3, teamId: 3 })
        );

        expect(result).toEqual(updatedVwo);
        expect(notifications.notifyVwoTlDecision).toHaveBeenCalledTimes(1);
    });

    it("throws ForbiddenException for a Team Leader from a different team", async () => {
        const { service, notifications } = buildService([[baseVwo], [{ primaryTeamId: 2, team: 2 }]]);

        await expect(
            service.submitTlApproval(
                77,
                { tlStatus: 1 },
                makeUser({ id: 31, role: "Team Leader", roleId: 3, teamId: 5 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyVwoTlDecision).not.toHaveBeenCalled();
    });

    it("throws ForbiddenException for a regular employee (roleId > 3) even on the same team", async () => {
        const { service, notifications } = buildService([[baseVwo], [{ primaryTeamId: 1, team: 1 }]]);

        await expect(
            service.submitTlApproval(
                77,
                { tlStatus: 1 },
                makeUser({ id: 50, role: "Operation Executive", roleId: 5, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyVwoTlDecision).not.toHaveBeenCalled();
    });

    it("blocks self-approval for approve, reject and edit-request", async () => {
        const ownVwo = { ...baseVwo, woRaisedBy: 10 };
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
                [ownVwo],
                [{ primaryTeamId: 1, team: 1, roleId: 3 }],
            ]);

            await expect(
                service.submitTlApproval(
                    77,
                    payload as any,
                    makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
                )
            ).rejects.toThrow(
                "You cannot approve, reject, or request edits on an order you raised yourself."
            );

            expect(notifications.notifyVwoTlDecision).not.toHaveBeenCalled();
        }
    });

    it("does not let a peer Team Leader approve an order raised by another Team Leader", async () => {
        const { service, notifications } = buildService([
            [baseVwo],
            [{ primaryTeamId: 1, team: 1, roleId: 3 }],
        ]);

        await expect(
            service.submitTlApproval(
                77,
                { tlStatus: 1 },
                makeUser({ id: 30, role: "Team Leader", roleId: 3, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyVwoTlDecision).not.toHaveBeenCalled();
    });

    it("lets a same-team Admin approve an order raised by a Team Leader", async () => {
        const updatedVwo = { ...baseVwo, tlStatus: 1 };
        const { service, notifications } = buildService(
            [[baseVwo], [{ primaryTeamId: 1, team: 1, roleId: 3 }], items, []],
            updatedVwo
        );

        const result = await service.submitTlApproval(
            77,
            { tlStatus: 1 },
            makeUser({ id: 2, role: "Admin", roleId: 2, teamId: 1 })
        );

        expect(result).toEqual(updatedVwo);
        expect(notifications.notifyVwoTlDecision).toHaveBeenCalledTimes(1);
    });

    it("does not let a Team Leader approve an order raised by an Admin", async () => {
        const { service, notifications } = buildService([
            [baseVwo],
            [{ primaryTeamId: 1, team: 1, roleId: 2 }],
        ]);

        await expect(
            service.submitTlApproval(
                77,
                { tlStatus: 1 },
                makeUser({ id: 30, role: "Team Leader", roleId: 3, teamId: 1 })
            )
        ).rejects.toThrow(ForbiddenException);

        expect(notifications.notifyVwoTlDecision).not.toHaveBeenCalled();
    });

    it("resolves the actor role from the role name when the role id is missing", async () => {
        const updatedVwo = { ...baseVwo, tlStatus: 1 };
        const { service } = buildService(
            [[baseVwo], [{ primaryTeamId: 4, team: 4 }], items, []],
            updatedVwo
        );

        const result = await service.submitTlApproval(
            77,
            { tlStatus: 1 },
            makeUser({ id: 2, role: "Admin", roleId: null, teamId: 4 })
        );

        expect(result).toEqual(updatedVwo);
    });

    it("throws BadRequestException when rejecting without a tlComment", async () => {
        const { service, notifications } = buildService([]);

        await expect(
            service.submitTlApproval(
                77,
                { tlStatus: 2, tlComment: "   " },
                makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
            )
        ).rejects.toThrow(BadRequestException);

        expect(notifications.notifyVwoTlDecision).not.toHaveBeenCalled();
    });

    it("on valid rejection sets tlStatus = 2, woApproved = false, rejects pending PRs, and notifies", async () => {
        const rejectedVwo = {
            ...baseVwo,
            tlStatus: 2,
            tlComment: "Scope incomplete",
            woApproved: false,
            woApprovalRemark: "Scope incomplete",
        };
        const { service, updateCalls, notifications } = buildService(
            [[baseVwo], [{ primaryTeamId: 1, team: 1 }], items, []],
            rejectedVwo
        );

        const result = await service.submitTlApproval(
            77,
            { tlStatus: 2, tlComment: "Scope incomplete" },
            makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
        );

        expect(result).toEqual(rejectedVwo);
        expect(updateCalls).toHaveLength(2);
        expect(updateCalls[0].payload).toMatchObject({
            tlStatus: 2,
            tlComment: "Scope incomplete",
            woApproved: false,
            woApprovalRemark: "Scope incomplete",
        });
        expect(updateCalls[1].payload).toMatchObject({
            status: "rejected",
            rejectionReason: "Scope incomplete",
        });
        expect(notifications.notifyVwoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                vendorWorkOrderId: 77,
                tlStatus: 2,
                tlComment: "Scope incomplete",
                actedBy: 10,
            })
        );
    });

    it("throws BadRequestException if the VWO is already finally approved by Accounts", async () => {
        const { service } = buildService([[{ ...baseVwo, woApproved: true }]]);

        await expect(
            service.submitTlApproval(
                77,
                { tlStatus: 1 },
                makeUser({ id: 1, role: "Super User", roleId: 1 })
            )
        ).rejects.toThrow(BadRequestException);
    });

    it("throws NotFoundException when VWO does not exist", async () => {
        const { service } = buildService([[]]);

        await expect(
            service.submitTlApproval(
                999,
                { tlStatus: 1 },
                makeUser({ id: 1, role: "Super User", roleId: 1 })
            )
        ).rejects.toThrow(NotFoundException);
    });

    it("supports Edit Requested (tlStatus = 3) with Old vs New field values and notifies GROUPS.POVWO", async () => {
        const editVwo = {
            ...baseVwo,
            tlStatus: 3,
            tlComment: 'Unit Rates / Pricing: "₹80,000" → "₹75,000" (As per negotiated quote)',
        };
        const { service, updateCalls, notifications } = buildService(
            [[baseVwo], [{ primaryTeamId: 1, team: 1 }], items, []],
            editVwo
        );

        const result = await service.submitTlApproval(
            77,
            {
                tlStatus: 3,
                editFields: [
                    {
                        field: "pricing",
                        label: "Unit Rates / Pricing",
                        oldValue: "₹80,000",
                        newValue: "₹75,000",
                        remark: "As per negotiated quote",
                    },
                ],
            },
            makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 })
        );

        expect(result).toEqual(editVwo);
        expect(updateCalls).toHaveLength(1);
        expect(updateCalls[0].payload).toMatchObject({
            tlStatus: 3,
            tlComment: 'Unit Rates / Pricing: "₹80,000" → "₹75,000" (As per negotiated quote)',
            tlFeedback: expect.objectContaining({
                action: "edit",
                editFields: [
                    {
                        field: "pricing",
                        label: "Unit Rates / Pricing",
                        oldValue: "₹80,000",
                        newValue: "₹75,000",
                        remark: "As per negotiated quote",
                    },
                ],
            }),
        });
        expect(notifications.notifyVwoTlDecision).toHaveBeenCalledWith(
            expect.objectContaining({
                vendorWorkOrderId: 77,
                tlStatus: 3,
                editFields: [
                    expect.objectContaining({
                        field: "pricing",
                        oldValue: "₹80,000",
                        newValue: "₹75,000",
                    }),
                ],
            })
        );
    });

    it("blocks Stage 2 Accounts approval (setVwoApproval) when Stage 1 TL approval is not completed", async () => {
        const { service } = buildService([[{ ...baseVwo, tlStatus: 0 }]]);

        await expect(
            service.setVwoApproval(77, { approve: true, tdsPercentage: 1 }, { id: 62, role: "Team Leader" })
        ).rejects.toThrow("Stage 1 TL approval is required before Accounts can approve");
    });

    it("captures the TL's vendor recipients without sending anything", async () => {
        const updatedVwo = { ...baseVwo, tlStatus: 1 };
        const { service, updateCalls, vendorDispatch } = buildService(
            [[baseVwo], [{ primaryTeamId: 1, team: 1 }], items, extraCharges],
            updatedVwo
        );

        await service.submitTlApproval(
            77,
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
        const approvedByTl = { ...baseVwo, tlStatus: 1 };
        const { service, updateCalls } = buildService(
            [[approvedByTl], [{ primaryTeamId: 1, team: 1 }], items, extraCharges],
            approvedByTl
        );

        await service.submitTlApproval(77, { tlStatus: 1 }, makeUser({ id: 10, role: "Team Leader", roleId: 3, teamId: 1 }));

        expect(updateCalls[0].payload).not.toHaveProperty("vendorSendEmails");
        expect(updateCalls[0].payload).not.toHaveProperty("vendorSendNumbers");
    });

    it("dispatches the vendor copy when Accounts approves", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true, tdsPercentage: "1" };
        const { service, vendorDispatch } = buildService(
            [[{ ...baseVwo, tlStatus: 1 }], items, extraCharges, []],
            approvedVwo
        );

        await service.setVwoApproval(77, { approve: true, tdsPercentage: 1 }, { id: 62, role: "Team Leader" });

        expect(vendorDispatch.sendCopy).toHaveBeenCalledWith("vwo", 77, 62);
    });

    it("adds Accounts recipients without touching the Team Leader group", async () => {
        const vwoWithTl = {
            ...baseVwo,
            tlStatus: 1,
            vendorSendEmails: { tl: ["tl@x.com"], accounts: [] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: [] },
        };
        const approvedVwo = { ...vwoWithTl, woApproved: true };
        const { service, updateCalls } = buildService([[vwoWithTl], items, extraCharges, []], approvedVwo);

        await service.setVwoApproval(
            77,
            {
                approve: true,
                tdsPercentage: 1,
                vendorAdditions: {
                    emails: ["accounts@x.com", "TL@x.com"],
                    numbers: ["919000000001", "919000000002"],
                },
            },
            { id: 62, role: "Team Leader" }
        );

        expect(updateCalls[0].payload).toMatchObject({
            vendorSendEmails: { tl: ["tl@x.com"], accounts: ["accounts@x.com"] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: ["919000000002"] },
        });
    });

    it("allows Accounts rejection after approval and never sends to the vendor", async () => {
        const vwoWithTl = {
            ...baseVwo,
            tlStatus: 1,
            woApproved: true,
            vendorSendEmails: { tl: ["tl@x.com"], accounts: ["added@x.com"] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: ["919000000002"] },
        };
        const { service, updateCalls, vendorDispatch } = buildService(
            [[vwoWithTl], [], [], items],
            { ...vwoWithTl, woApproved: false }
        );

        await service.setVwoApproval(77, { approve: false, remark: "Rates too high" }, { id: 62, role: "Team Leader" });

        expect(vendorDispatch.sendCopy).not.toHaveBeenCalled();
        expect(updateCalls[0].payload).toMatchObject({
            woApproved: false,
            vendorSendEmails: { tl: ["tl@x.com"], accounts: [] },
            vendorSendNumbers: { tl: ["919000000001"], accounts: [] },
        });
        expect(updateCalls[0].payload).not.toHaveProperty("vendorCopySentAt");
    });

    it("blocks Accounts rejection once a payment is marked done", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true };
        const { service, updateCalls, vendorDispatch } = buildService([[approvedVwo], [{ id: 9 }]]);

        await expect(
            service.setVwoApproval(77, { approve: false, remark: "Too late" }, { id: 62, role: "Team Leader" })
        ).rejects.toThrow(/payment has been marked done/);
        expect(updateCalls).toHaveLength(0);
        expect(vendorDispatch.sendCopy).not.toHaveBeenCalled();
    });

    it("blocks Accounts rejection once an invoice is received", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true };
        const { service, updateCalls, vendorDispatch } = buildService([[approvedVwo], [], [{ id: 5 }]]);

        await expect(
            service.setVwoApproval(77, { approve: false, remark: "Too late" }, { id: 62, role: "Team Leader" })
        ).rejects.toThrow(/invoice has been received/);
        expect(updateCalls).toHaveLength(0);
        expect(vendorDispatch.sendCopy).not.toHaveBeenCalled();
    });

    it("lets an Admin override the block when a payment is already done", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true };
        const { service, updateCalls, logger } = buildService(
            [[approvedVwo], [{ id: 9 }], items],
            { ...approvedVwo, woApproved: false }
        );

        await service.setVwoApproval(
            77,
            { approve: false, remark: "Admin approved reversal", overrideReject: true },
            { id: 1, role: "Admin" }
        );

        expect(updateCalls.length).toBeGreaterThan(0);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/ADMIN OVERRIDE: VWO #77.*payment_done/));
    });

    it("lets an Admin override the block when an invoice is already received", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true };
        const { service, updateCalls, logger } = buildService(
            [[approvedVwo], [], [{ id: 5 }], items],
            { ...approvedVwo, woApproved: false }
        );

        await service.setVwoApproval(
            77,
            { approve: false, remark: "Admin approved reversal", overrideReject: true },
            { id: 1, role: "Admin" }
        );

        expect(updateCalls.length).toBeGreaterThan(0);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/ADMIN OVERRIDE: VWO #77.*invoice_received/));
    });

    it("does not let a Super User override the rejection block", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true };
        const { service, updateCalls } = buildService([[approvedVwo], [{ id: 9 }]]);

        await expect(
            service.setVwoApproval(
                77,
                { approve: false, remark: "Force it", overrideReject: true },
                { id: 1, role: "Super User" }
            )
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(updateCalls).toHaveLength(0);
    });

    it("does not let a non-Admin override the rejection block", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true };
        const { service, updateCalls } = buildService([[approvedVwo], [{ id: 9 }]]);

        await expect(
            service.setVwoApproval(
                77,
                { approve: false, remark: "Force it", overrideReject: true },
                { id: 62, role: "Team Leader" }
            )
        ).rejects.toBeInstanceOf(ForbiddenException);
        expect(updateCalls).toHaveLength(0);
    });

    it("requires a rejection reason when an Admin overrides the block", async () => {
        const approvedVwo = { ...baseVwo, tlStatus: 1, woApproved: true };
        const { service, updateCalls } = buildService([[approvedVwo], [{ id: 9 }]]);

        await expect(
            service.setVwoApproval(77, { approve: false, overrideReject: true }, { id: 1, role: "Admin" })
        ).rejects.toThrow(/rejection reason is required/i);
        expect(updateCalls).toHaveLength(0);
    });
});
