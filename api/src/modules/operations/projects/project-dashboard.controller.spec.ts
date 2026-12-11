/// <reference types="jest" />
import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { ProjectDashboardController } from "./project-dashboard.controller";

const user: ValidatedUser = {
    id: 1,
    sub: 1,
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
        getProjectList: jest.fn().mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 100 } }),
        getOverview: jest.fn().mockResolvedValue({ project: { id: 1 } }),
        getWorkOrders: jest.fn().mockResolvedValue({ woBasicDetail: [] }),
        getImprests: jest.fn().mockResolvedValue({ imprests: [], imprestSum: 0 }),
    };

    const controller = new ProjectDashboardController(service as never);
    return { controller, service };
}

describe("ProjectDashboardController authenticated user propagation", () => {
    it("forwards the authenticated user to getWorkOrders", async () => {
        const { controller, service } = createController();

        await controller.getWorkOrders(1, user);

        expect(service.getWorkOrders).toHaveBeenCalledWith(1, user);
    });

    it("forwards the authenticated user to getImprests", async () => {
        const { controller, service } = createController();

        await controller.getImprests(1, user);

        expect(service.getImprests).toHaveBeenCalledWith(1, user);
    });

    it("forwards the overview team context", async () => {
        const { controller, service } = createController();

        await controller.getOverview(1, user, "5");

        expect(service.getOverview).toHaveBeenCalledWith(1, user, 5);
    });

    it("omits the overview team context when it is not supplied", async () => {
        const { controller, service } = createController();

        await controller.getOverview(1, user);

        expect(service.getOverview).toHaveBeenCalledWith(1, user, undefined);
    });

    it("passes optional list filters through unchanged", async () => {
        const { controller, service } = createController();

        await controller.getProjectList(user, "2", "10", "search", "Team A", "7");

        expect(service.getProjectList).toHaveBeenCalledWith({ page: 2, limit: 10, search: "search", teamName: "Team A", teamId: 7 }, user);
    });
});
