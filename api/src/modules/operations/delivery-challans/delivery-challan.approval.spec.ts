import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { DeliveryChallanService } from "./delivery-challan.service";

function selectChain(rows: any[]) {
    const chain: any = {
        from: jest.fn(() => chain),
        where: jest.fn(() => chain),
        limit: jest.fn(() => Promise.resolve(rows)),
        for: jest.fn(() => Promise.resolve(rows)),
        then: (resolve: (value: any[]) => any, reject?: (reason: any) => any) => Promise.resolve(rows).then(resolve, reject),
    };
    return chain;
}

function buildService(selectResponses: any[][], updatedRow: any) {
    let selectIndex = 0;
    const updates: any[] = [];

    const db: any = {
        select: jest.fn(() => selectChain(selectResponses[selectIndex++] ?? (updatedRow ? [updatedRow] : []))),
        update: jest.fn((table: any) => ({
            set: jest.fn((payload: any) => {
                updates.push({ table, payload });
                return {
                    where: jest.fn(() => ({
                        returning: jest.fn(() => Promise.resolve([{ ...updatedRow, ...payload }])),
                    })),
                };
            }),
        })),
        transaction: jest.fn(async (callback: (tx: any) => Promise<any>) => callback(db)),
    };

    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const service = new DeliveryChallanService(db, logger as any, {} as any);
    return { service, updates };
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

const baseInvoice = {
    id: 50,
    invoiceNumber: "VE/T/26-27/0001",
    raisedBy: 88,
    team: 1,
    status: "tl_pending",
    tlStatus: 0,
    tlComment: null,
    tlFeedback: null,
    accountsApprovalRemark: null,
    approvedBy: null,
    approvedAt: null,
    actionLogs: [],
};

describe("DeliveryChallanService.submitTlApproval", () => {
    it("denies self-approval by a non-admin", async () => {
        const { service } = buildService([[baseInvoice], [{ primaryTeamId: 1, team: 1, roleId: 4 }]], baseInvoice);

        await expect(service.submitTlApproval(50, { tlStatus: 1 }, makeUser({ id: 88 }))).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("approves and moves the invoice to accounts_pending", async () => {
        const { service, updates } = buildService([[baseInvoice], [{ primaryTeamId: 1, team: 1, roleId: 4 }]], baseInvoice);

        await service.submitTlApproval(50, { tlStatus: 1, tlComment: "Verified" }, makeUser());

        expect(updates[0].payload).toMatchObject({ tlStatus: 1, status: "accounts_pending", tlComment: "Verified" });
    });

    it("moves to rejected on reject", async () => {
        const { service, updates } = buildService([[baseInvoice], [{ primaryTeamId: 1, team: 1, roleId: 4 }]], baseInvoice);

        await service.submitTlApproval(50, { tlStatus: 2, tlComment: "Wrong rate" }, makeUser());

        expect(updates[0].payload).toMatchObject({ tlStatus: 2, status: "rejected" });
    });

    it("requires a remark when rejecting", async () => {
        const { service } = buildService([[baseInvoice], [{ primaryTeamId: 1, team: 1, roleId: 4 }]], baseInvoice);

        await expect(service.submitTlApproval(50, { tlStatus: 2 }, makeUser())).rejects.toBeInstanceOf(BadRequestException);
    });

    it("moves to changes_requested on edit request", async () => {
        const { service, updates } = buildService([[baseInvoice], [{ primaryTeamId: 1, team: 1, roleId: 4 }]], baseInvoice);

        await service.submitTlApproval(50, { tlStatus: 3, tlComment: "Fix billing address" }, makeUser());

        expect(updates[0].payload).toMatchObject({ tlStatus: 3, status: "changes_requested" });
    });
});

describe("DeliveryChallanService.setAccountsApproval", () => {
    it("blocks Accounts approval until TL approves", async () => {
        const { service } = buildService([[baseInvoice]], baseInvoice);

        await expect(service.setAccountsApproval(50, { approve: true }, makeUser({ role: "Admin", roleId: 2 }))).rejects.toBeInstanceOf(BadRequestException);
    });

    it("approves an accounts_pending invoice and moves it to draft", async () => {
        const tlApproved = { ...baseInvoice, status: "accounts_pending", tlStatus: 1 };
        const { service, updates } = buildService([[tlApproved], []], tlApproved);

        await service.setAccountsApproval(50, { approve: true, remark: "Approved" }, makeUser({ role: "Admin", roleId: 2 }));

        expect(updates[0].payload).toMatchObject({ status: "draft", approvedBy: 10, accountsApprovalRemark: "Approved" });
    });

    it("requires a remark when Accounts rejects", async () => {
        const tlApproved = { ...baseInvoice, status: "accounts_pending", tlStatus: 1 };
        const { service } = buildService([[tlApproved]], tlApproved);

        await expect(service.setAccountsApproval(50, { approve: false }, makeUser({ role: "Admin", roleId: 2 }))).rejects.toBeInstanceOf(BadRequestException);
    });

    it("marks the invoice rejected on Accounts rejection", async () => {
        const tlApproved = { ...baseInvoice, status: "accounts_pending", tlStatus: 1 };
        const { service, updates } = buildService([[tlApproved]], tlApproved);

        await service.setAccountsApproval(50, { approve: false, remark: "Wrong GST" }, makeUser({ role: "Admin", roleId: 2 }));

        expect(updates[0].payload).toMatchObject({ status: "rejected", accountsApprovalRemark: "Wrong GST" });
    });
});

describe("DeliveryChallanService edit-request resubmission", () => {
    it("sends a changes_requested invoice back to tl_pending on any save", async () => {
        const changesRequested = {
            ...baseInvoice,
            status: "changes_requested",
            tlStatus: 3,
            tlComment: "Fix billing address",
            tlFeedback: { action: "edit", generalRemark: "Fix billing address" },
            accountsApprovalRemark: null,
            actionLogs: [],
        };
        const { service, updates } = buildService([[changesRequested]], changesRequested);

        await service.update(50, { billingPin: "560001" }, 10);

        expect(updates[0].payload).toMatchObject({
            status: "tl_pending",
            tlStatus: 0,
            tlComment: null,
            tlFeedback: null,
            accountsApprovalRemark: null,
        });
        expect(updates[0].payload.actionLogs).toEqual(expect.arrayContaining([expect.objectContaining({ action: "status_changed_to_tl_pending" })]));
    });

    it("returns a changes_requested invoice to tl_pending when billing details are corrected", async () => {
        const changesRequested = {
            ...baseInvoice,
            status: "changes_requested",
            tlStatus: 3,
            tlComment: "Fix GST",
            tlFeedback: { action: "edit", generalRemark: "Fix GST" },
            actionLogs: [],
        };
        const { service, updates } = buildService([[changesRequested], []], changesRequested);
        (service as any).generateSiPdf = jest.fn().mockResolvedValue({ generated: true, version: "v1" });

        await service.updateBillingDetails(50, { billingCustomerName: "Buyer", billingAddress: "Addr", billingGst: "29ABCDE1234F1Z5", billingPin: "" }, 10);

        expect(updates[0].payload).toMatchObject({
            status: "tl_pending",
            tlStatus: 0,
            tlComment: null,
            tlFeedback: null,
            accountsApprovalRemark: null,
        });
    });
});
