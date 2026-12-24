/// <reference types="jest" />
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ProjectClosureController } from "./project-closure.controller";

const user: ValidatedUser = {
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
};

function createController() {
    const service = {
        getDocuments: jest.fn().mockResolvedValue([]),
        addDocument: jest.fn().mockResolvedValue({ id: 1 }),
        deleteDocument: jest.fn().mockResolvedValue({ success: true, documentName: "Site Photos" }),
    };

    const controller = new ProjectClosureController(service as never);
    return { controller, service };
}

describe("ProjectClosureController authenticated user propagation", () => {
    it("forwards the authenticated user to getDocuments", async () => {
        const { controller, service } = createController();

        await controller.getDocuments(1, user);

        expect(service.getDocuments).toHaveBeenCalledWith(1, user);
    });

    it("forwards the authenticated user to addDocument", async () => {
        const { controller, service } = createController();

        await controller.addDocument(1, { documentName: "Site Photos", files: ["a.pdf"] }, user);

        expect(service.addDocument).toHaveBeenCalledWith(1, { documentName: "Site Photos", files: ["a.pdf"] }, user);
    });

    it("forwards the authenticated user to deleteDocument", async () => {
        const { controller, service } = createController();

        await controller.deleteDocument(1, "Site Photos", user);

        expect(service.deleteDocument).toHaveBeenCalledWith(1, "Site Photos", user);
    });
});
