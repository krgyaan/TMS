/// <reference types="jest" />
import {
    evaluateStage1Approval,
    normalizeStage1Role,
    type Stage1Actor,
} from "./stage1-approval.policy";

function actor(overrides: Partial<Stage1Actor> = {}): Stage1Actor {
    return {
        id: 10,
        roleId: 3,
        roleName: "Team Leader",
        teamId: 1,
        ...overrides,
    };
}

const orderRaisedByRegular = {
    raisedById: 99,
    raiserRoleId: 5,
    creatorTeamId: 1,
};

describe("normalizeStage1Role", () => {
    it("maps role ids 1/2/3", () => {
        expect(normalizeStage1Role(1)).toBe("super");
        expect(normalizeStage1Role(2)).toBe("admin");
        expect(normalizeStage1Role(3)).toBe("team-leader");
    });

    it("maps role names when the id is missing", () => {
        expect(normalizeStage1Role(null, "Super User")).toBe("super");
        expect(normalizeStage1Role(null, " admin ")).toBe("admin");
        expect(normalizeStage1Role(null, "Team Leader")).toBe("team-leader");
        expect(normalizeStage1Role(null, "teamleader")).toBe("team-leader");
        expect(normalizeStage1Role(null, "team_leader")).toBe("team-leader");
    });

    it("distinguishes other roles from unknown", () => {
        expect(normalizeStage1Role(5)).toBe("other");
        expect(normalizeStage1Role(null, "Operation Executive")).toBe("other");
        expect(normalizeStage1Role(null, null)).toBe("unknown");
    });
});

describe("evaluateStage1Approval", () => {
    it("rejects an unauthenticated actor", () => {
        expect(evaluateStage1Approval(null, orderRaisedByRegular).allowed).toBe(false);
        expect(
            evaluateStage1Approval(actor({ id: null }), orderRaisedByRegular)
        ).toMatchObject({ allowed: false, reason: "unauthenticated" });
    });

    it("blocks self-approval for every role except Admin", () => {
        const ownOrder = { ...orderRaisedByRegular, raisedById: 10 };
        expect(evaluateStage1Approval(actor(), ownOrder)).toMatchObject({
            allowed: false,
            reason: "self",
        });
        expect(
            evaluateStage1Approval(
                actor({ roleId: 1, roleName: "Super User" }),
                ownOrder
            )
        ).toMatchObject({ allowed: false, reason: "self" });
        // Admin is the Team Leader of every team and may approve their own order.
        expect(
            evaluateStage1Approval(
                actor({ roleId: 2, roleName: "Admin" }),
                ownOrder
            ).allowed
        ).toBe(true);
    });

    it("lets a Super User approve any other order, even across teams", () => {
        expect(
            evaluateStage1Approval(
                actor({ id: 1, roleId: 1, roleName: "Super User", teamId: 9 }),
                orderRaisedByRegular
            ).allowed
        ).toBe(true);
    });

    it("lets an Admin approve any team's order, since Admin is TL of every team", () => {
        expect(
            evaluateStage1Approval(
                actor({ id: 2, roleId: 2, roleName: "Admin", teamId: 1 }),
                orderRaisedByRegular
            ).allowed
        ).toBe(true);

        expect(
            evaluateStage1Approval(
                actor({ id: 2, roleId: 2, roleName: "Admin", teamId: 4 }),
                orderRaisedByRegular
            ).allowed
        ).toBe(true);
    });

    it("lets a same-team Team Leader approve an order raised by a regular employee", () => {
        expect(evaluateStage1Approval(actor(), orderRaisedByRegular).allowed).toBe(
            true
        );
    });

    it("treats an unknown raiser role as a regular employee (legacy default)", () => {
        expect(
            evaluateStage1Approval(actor(), {
                raisedById: 99,
                creatorTeamId: 1,
            }).allowed
        ).toBe(true);
    });

    it("treats an order with a missing raiser as a regular employee", () => {
        expect(
            evaluateStage1Approval(actor(), { raisedById: null, creatorTeamId: 1 })
                .allowed
        ).toBe(true);
    });

    it("blocks a Team Leader from a different team", () => {
        expect(
            evaluateStage1Approval(actor({ teamId: 5 }), orderRaisedByRegular)
        ).toMatchObject({ allowed: false, reason: "team" });
    });

    it("blocks a Team Leader when the raiser is a Team Leader", () => {
        expect(
            evaluateStage1Approval(actor({ id: 30 }), {
                raisedById: 99,
                raiserRoleId: 3,
                creatorTeamId: 1,
            })
        ).toMatchObject({ allowed: false, reason: "raiser-role" });
    });

    it("blocks a Team Leader when the raiser is an Admin", () => {
        expect(
            evaluateStage1Approval(actor({ id: 30 }), {
                raisedById: 99,
                raiserRoleId: 2,
                creatorTeamId: 1,
            })
        ).toMatchObject({ allowed: false, reason: "raiser-role" });
    });

    it("blocks a Team Leader when the raiser is a Super User", () => {
        expect(
            evaluateStage1Approval(actor({ id: 30 }), {
                raisedById: 99,
                raiserRoleId: 1,
                creatorTeamId: 1,
            })
        ).toMatchObject({ allowed: false, reason: "raiser-role" });
    });

    it("escalates Team Leader-raised orders to an Admin, including another team's Admin", () => {
        const tlRaisedOrder = {
            raisedById: 99,
            raiserRoleId: 3,
            creatorTeamId: 1,
        };
        expect(
            evaluateStage1Approval(
                actor({ id: 2, roleId: 2, roleName: "Admin", teamId: 1 }),
                tlRaisedOrder
            ).allowed
        ).toBe(true);
        expect(
            evaluateStage1Approval(
                actor({ id: 3, roleId: 2, roleName: "Admin", teamId: 4 }),
                tlRaisedOrder
            ).allowed
        ).toBe(true);
    });

    it("blocks roles other than Super User / Admin / Team Leader", () => {
        expect(
            evaluateStage1Approval(
                actor({ id: 50, roleId: 5, roleName: "Operation Executive" }),
                orderRaisedByRegular
            )
        ).toMatchObject({ allowed: false, reason: "role" });
    });

    it("fails closed for a Team Leader when the creator team cannot be resolved, but still allows Admin/Super User", () => {
        const unknownTeamOrder = { ...orderRaisedByRegular, creatorTeamId: null };
        expect(
            evaluateStage1Approval(
                actor({ id: 2, roleId: 2, roleName: "Admin", teamId: 1 }),
                unknownTeamOrder
            ).allowed
        ).toBe(true);
        expect(
            evaluateStage1Approval(actor({ teamId: 1 }), unknownTeamOrder)
        ).toMatchObject({ allowed: false, reason: "team" });
        expect(
            evaluateStage1Approval(
                actor({ id: 1, roleId: 1, roleName: "Super User", teamId: null }),
                unknownTeamOrder
            ).allowed
        ).toBe(true);
    });

    it("uses the role name when the actor's role id is missing", () => {
        expect(
            evaluateStage1Approval(
                actor({ id: 2, roleId: null, roleName: "Admin", teamId: 1 }),
                orderRaisedByRegular
            ).allowed
        ).toBe(true);
        expect(
            evaluateStage1Approval(
                actor({ id: 30, roleId: null, roleName: "Team Leader", teamId: 1 }),
                orderRaisedByRegular
            ).allowed
        ).toBe(true);
        expect(
            evaluateStage1Approval(
                actor({ id: 40, roleId: null, roleName: null, teamId: 1 }),
                orderRaisedByRegular
            )
        ).toMatchObject({ allowed: false, reason: "role" });
    });
});
