/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";

import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ProjectAccessService } from "./project-access.service";
import { ProjectClosureService } from "./project-closure.service";

function makeUser(overrides: Partial<ValidatedUser> = {}): ValidatedUser {
    return {
        id: 11,
        sub: 11,
        name: "User",
        email: "user@example.com",
        role: "Team Leader",
        roleId: 3,
        teamId: 7,
        dataScope: "team" as ValidatedUser["dataScope"],
        canSwitchTeams: false,
        isActive: true,
        permissions: [],
        ...overrides,
    };
}

interface DbMockOptions {
    selects?: unknown[][];
    insertResult?: unknown;
    updateResult?: unknown;
}

function createDbMock(options: DbMockOptions = {}) {
    let selectIndex = 0;
    const rowsQueue = options.selects ?? [];

    const select = jest.fn(() => {
        const rows = rowsQueue[selectIndex++] ?? [];
        const chain: any = {
            from: jest.fn(() => chain),
            leftJoin: jest.fn(() => chain),
            where: jest.fn(() => chain),
            orderBy: jest.fn(() => Promise.resolve(rows)),
            limit: jest.fn(() => Promise.resolve(rows)),
            then: (resolve: (value: unknown[]) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(rows).then(resolve, reject),
        };
        return chain;
    });

    const updateReturning = jest.fn().mockResolvedValue(options.updateResult ?? []);
    const updateWhere = jest.fn(() => ({ returning: updateReturning }));
    const updateSet = jest.fn(() => ({ where: updateWhere }));
    const update = jest.fn(() => ({ set: updateSet }));

    const insertReturning = jest.fn().mockResolvedValue(options.insertResult ?? []);
    const insertValues = jest.fn(() => ({ returning: insertReturning }));
    const insert = jest.fn(() => ({ values: insertValues }));

    const deleteWhere = jest.fn().mockResolvedValue(undefined);
    const deleteFn = jest.fn(() => ({ where: deleteWhere }));

    return {
        db: { select, update, insert, delete: deleteFn } as any,
        select,
        update,
        insert,
        insertValues,
        updateSet,
        deleteFn,
        deleteWhere,
    };
}

function createService(db: any) {
    const fileUploadService = { delete: jest.fn().mockResolvedValue(undefined) };
    const service = new ProjectClosureService(db, fileUploadService as never, new ProjectAccessService(db));
    return { service, fileUploadService };
}

const projectRow = { id: 1, teamName: "Team A" };
const teamARow = { id: 7, name: "Team A" };
const teamAHasProjects = [{ id: 1 }];

const documentRow = {
    id: 5,
    projectId: 1,
    category: "Photos",
    documentName: "Site Photos",
    files: ["uploads/closure/a.pdf", "uploads/closure/b.pdf"],
    uploadedBy: 11,
    uploadedByName: "User",
    createdAt: new Date(),
    updatedAt: new Date(),
};

describe("ProjectClosureService.getDocuments authorization", () => {
    it("allows privileged roles without a team lookup", async () => {
        for (const roleId of [1, 2]) {
            const { db, select } = createDbMock({ selects: [[projectRow], [documentRow]] });
            const { service } = createService(db);

            await expect(service.getDocuments(1, makeUser({ roleId }))).resolves.toEqual([documentRow]);
            expect(select).toHaveBeenCalledTimes(2);
        }
    });

    it("allows a same-team user", async () => {
        const { db, select } = createDbMock({ selects: [[projectRow], [teamARow], teamAHasProjects, [documentRow]] });
        const { service } = createService(db);

        await expect(service.getDocuments(1, makeUser())).resolves.toEqual([documentRow]);
        expect(select).toHaveBeenCalledTimes(4);
    });

    it("no longer shares IT and BD project teams", async () => {
        for (const teamName of ["IT", "BD"]) {
            const { db } = createDbMock({ selects: [[{ ...projectRow, teamName }], [teamARow], teamAHasProjects] });
            const { service } = createService(db);

            await expect(service.getDocuments(1, makeUser())).rejects.toThrow(ForbiddenException);
        }
    });

    it("denies a cross-team user before reading document records", async () => {
        const { db, select } = createDbMock({ selects: [[{ ...projectRow, teamName: "Team B" }], [teamARow], teamAHasProjects] });
        const { service } = createService(db);

        await expect(service.getDocuments(1, makeUser())).rejects.toThrow(ForbiddenException);
        // Project lookup, team lookup and team-project check only; no document query ran.
        expect(select).toHaveBeenCalledTimes(3);
    });

    it("denies when the user's team cannot be resolved", async () => {
        const { db, select } = createDbMock({ selects: [[projectRow], []] });
        const { service } = createService(db);

        await expect(service.getDocuments(1, makeUser())).rejects.toThrow(ForbiddenException);
        expect(select).toHaveBeenCalledTimes(2);
    });

    it("returns 404 for a missing project without a document query", async () => {
        const { db, select } = createDbMock({ selects: [[]] });
        const { service } = createService(db);

        await expect(service.getDocuments(999, makeUser({ roleId: 1 }))).rejects.toThrow(NotFoundException);
        expect(select).toHaveBeenCalledTimes(1);
    });
});

describe("ProjectClosureService.addDocument authorization", () => {
    const dto = { documentName: "Site Photos", files: ["uploads/closure/a.pdf"] };

    it("rejects an unauthorized upload before any database write", async () => {
        const { db, insert, update } = createDbMock({ selects: [[{ ...projectRow, teamName: "Team B" }], [teamARow], teamAHasProjects] });
        const { service } = createService(db);

        await expect(service.addDocument(1, dto, makeUser())).rejects.toThrow(ForbiddenException);
        expect(insert).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });

    it("inserts a document for an authorized user and records the uploader", async () => {
        const { db, insert, insertValues } = createDbMock({
            selects: [[projectRow], []],
            insertResult: [documentRow],
        });
        const { service } = createService(db);

        await expect(service.addDocument(1, dto, makeUser({ roleId: 1 }))).resolves.toEqual(documentRow);
        expect(insert).toHaveBeenCalledTimes(1);
        expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({ projectId: 1, uploadedBy: 11, files: dto.files }));
    });

    it("merges files into an existing document for an authorized user", async () => {
        const { db, insert, update, updateSet } = createDbMock({
            selects: [[projectRow], [{ ...documentRow, files: ["uploads/closure/a.pdf"] }]],
            updateResult: [documentRow],
        });
        const { service } = createService(db);

        await expect(service.addDocument(1, dto, makeUser({ roleId: 1 }))).resolves.toEqual(documentRow);
        expect(update).toHaveBeenCalledTimes(1);
        expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ files: ["uploads/closure/a.pdf"] }));
        expect(insert).not.toHaveBeenCalled();
    });

    it("rejects an unknown document name without writing", async () => {
        const { db, insert, update } = createDbMock({ selects: [[projectRow]] });
        const { service } = createService(db);

        await expect(service.addDocument(1, { documentName: "Not A Document", files: ["x.pdf"] }, makeUser({ roleId: 1 }))).rejects.toThrow(BadRequestException);
        expect(insert).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });
});

describe("ProjectClosureService.deleteDocument authorization", () => {
    it("rejects an unauthorized deletion before any file or database deletion", async () => {
        const { db, deleteFn } = createDbMock({ selects: [[{ ...projectRow, teamName: "Team B" }], [teamARow], teamAHasProjects] });
        const { service, fileUploadService } = createService(db);

        await expect(service.deleteDocument(1, "Site Photos", makeUser())).rejects.toThrow(ForbiddenException);
        expect(fileUploadService.delete).not.toHaveBeenCalled();
        expect(deleteFn).not.toHaveBeenCalled();
    });

    it("rejects a document that does not belong to the authorized project", async () => {
        const { db, deleteFn } = createDbMock({ selects: [[projectRow], []] });
        const { service, fileUploadService } = createService(db);

        await expect(service.deleteDocument(1, "Site Photos", makeUser({ roleId: 1 }))).rejects.toThrow(NotFoundException);
        expect(fileUploadService.delete).not.toHaveBeenCalled();
        expect(deleteFn).not.toHaveBeenCalled();
    });

    it("deletes the stored files and the row for an authorized project", async () => {
        const { db, deleteFn } = createDbMock({ selects: [[projectRow], [documentRow]] });
        const { service, fileUploadService } = createService(db);

        await expect(service.deleteDocument(1, "Site Photos", makeUser({ roleId: 1 }))).resolves.toEqual({
            success: true,
            documentName: "Site Photos",
        });
        expect(fileUploadService.delete).toHaveBeenCalledTimes(2);
        expect(fileUploadService.delete).toHaveBeenNthCalledWith(1, "uploads/closure/a.pdf");
        expect(fileUploadService.delete).toHaveBeenNthCalledWith(2, "uploads/closure/b.pdf");
        expect(deleteFn).toHaveBeenCalledTimes(1);
    });
});
