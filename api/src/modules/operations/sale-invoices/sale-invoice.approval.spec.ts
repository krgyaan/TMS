import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { SaleInvoiceService } from "./sale-invoice.service";

function selectChain(rows: any[]) {
    const chain: any = {
        from: jest.fn(() => chain),
        where: jest.fn(() => chain),
        limit: jest.fn(() => Promise.resolve(rows)),
        then: (resolve: (value: any[]) => any, reject?: (reason: any) => any) => Promise.resolve(rows).then(resolve, reject),
    };
    return chain;
}

function buildService(selectResponses: any[][], updatedRow: any) {
    let selectIndex = 0;
    const updates: any[] = [];

    const db: any = {
        select: jest.fn(() => selectChain(selectResponses[selectIndex++] ?? [])),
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
    };

    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const service = new SaleInvoiceService(db, logger as any, {} as any);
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
    invoiceNumber: "VE/T/2627/001",
    raisedBy: 88,
    team: 1,
    status: "draft",
    tlStatus: 0,
    tlComment: null,
    tlFeedback: null,
    accountsApprovalRemark: null,
    approvedBy: null,
    approvedAt: null,
    actionLogs: [],
};

describe("SaleInvoiceService.submitTlApproval", () => {
    it("denies self-approval by a non-admin", async () => {
        const { service } = buildService([[baseInvoice], [{ primaryTeamId: 1, team: 1, roleId: 4 }]], baseInvoice);

        await expect(service.submitTlApproval(50, { tlStatus: 1 }, makeUser({ id: 88 }))).rejects.toBeInstanceOf(ForbiddenException);
    });

    it("approves and keeps the invoice in draft pending Accounts", async () => {
        const { service, updates } = buildService([[baseInvoice], [{ primaryTeamId: 1, team: 1, roleId: 4 }]], baseInvoice);

        await service.submitTlApproval(50, { tlStatus: 1, tlComment: "Verified" }, makeUser());

        expect(updates[0].payload).toMatchObject({ tlStatus: 1, status: "draft", tlComment: "Verified" });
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

describe("SaleInvoiceService.setAccountsApproval", () => {
    it("blocks Accounts approval until TL approves", async () => {
        const { service } = buildService([[baseInvoice]], baseInvoice);

        await expect(service.setAccountsApproval(50, { approve: true }, makeUser({ role: "Admin", roleId: 2 }))).rejects.toBeInstanceOf(
            BadRequestException
        );
    });

    it("approves a TL-approved draft and marks it invoiced", async () => {
        const tlApproved = { ...baseInvoice, tlStatus: 1 };
        const { service, updates } = buildService([[tlApproved], []], tlApproved);

        await service.setAccountsApproval(50, { approve: true, remark: "Approved" }, makeUser({ role: "Admin", roleId: 2 }));

        expect(updates[0].payload).toMatchObject({ status: "invoiced", approvedBy: 10, accountsApprovalRemark: "Approved" });
    });

    it("requires a remark when Accounts rejects", async () => {
        const tlApproved = { ...baseInvoice, tlStatus: 1 };
        const { service } = buildService([[tlApproved]], tlApproved);

        await expect(
            service.setAccountsApproval(50, { approve: false }, makeUser({ role: "Admin", roleId: 2 }))
        ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("marks the invoice rejected on Accounts rejection", async () => {
        const tlApproved = { ...baseInvoice, tlStatus: 1 };
        const { service, updates } = buildService([[tlApproved]], tlApproved);

        await service.setAccountsApproval(50, { approve: false, remark: "Wrong GST" }, makeUser({ role: "Admin", roleId: 2 }));

        expect(updates[0].payload).toMatchObject({ status: "rejected", accountsApprovalRemark: "Wrong GST" });
    });
});
