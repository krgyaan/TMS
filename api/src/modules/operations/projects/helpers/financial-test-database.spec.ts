import {
    createVerifiedFinancialTestDatabase,
    FinancialTestDatabaseSafetyError,
    FINANCIAL_TEST_ROLE,
    validateFinancialTestDatabaseConfig,
    verifyFinancialTestDatabaseIdentity,
    type FinancialTestDatabaseConfig,
    type FinancialTestQueryRunner,
} from "./financial-test-database";

const VALID_URL = `postgresql://${FINANCIAL_TEST_ROLE}:secret@127.0.0.1:55499/tms_financial_test_f31a`;
const VALID_RUN_ID = "f31-run-001";

function validConfig(): FinancialTestDatabaseConfig {
    return {
        url: VALID_URL,
        runId: VALID_RUN_ID,
        databaseName: "tms_financial_test_f31a",
        role: FINANCIAL_TEST_ROLE,
    };
}

const DESTRUCTIVE = /^\s*(INSERT|DELETE|UPDATE|TRUNCATE|DROP|ALTER|CREATE)\b/i;

type MockResult = { rows: Array<Record<string, unknown>> };
type MockResponse = () => Promise<MockResult>;

function mockRunner(responses: MockResponse[]) {
    const calls: string[] = [];
    const query = jest.fn((text: string) => {
        calls.push(text);
        const next = responses.shift();
        if (!next) return Promise.reject(new Error("unexpected query"));
        return next();
    });

    return {
        runner: { query } as unknown as FinancialTestQueryRunner,
        query,
        calls,
    };
}

function identityRows(database = "tms_financial_test_f31a", role = FINANCIAL_TEST_ROLE) {
    return {
        rows: [{ database_name: database, role_name: role, server_version: 160000 }],
    };
}

function markerRows(runIdentifier = VALID_RUN_ID) {
    return {
        rows: [{ environment_name: "tms_financial_test", run_identifier: runIdentifier }],
    };
}

describe("validateFinancialTestDatabaseConfig", () => {
    it("returns null when no test database is configured", () => {
        expect(validateFinancialTestDatabaseConfig(undefined, undefined)).toBeNull();
        expect(validateFinancialTestDatabaseConfig("", VALID_RUN_ID)).toBeNull();
    });

    it("accepts the approved disposable convention", () => {
        expect(validateFinancialTestDatabaseConfig(VALID_URL, VALID_RUN_ID)).toEqual(validConfig());
    });

    it.each([
        ["malformed URL", "not a url", VALID_RUN_ID],
        ["unsupported protocol", `mysql://${FINANCIAL_TEST_ROLE}@127.0.0.1:55499/tms_financial_test_f31a`, VALID_RUN_ID],
        ["remote host", `postgresql://${FINANCIAL_TEST_ROLE}:secret@db.example.com:5432/tms_financial_test_f31a`, VALID_RUN_ID],
        ["application database name", `postgresql://${FINANCIAL_TEST_ROLE}:secret@127.0.0.1:5432/tms_app`, VALID_RUN_ID],
        ["missing run identifier", VALID_URL, undefined],
        ["malformed run identifier", VALID_URL, "x"],
        ["wrong role", `postgresql://postgres:secret@127.0.0.1:55499/tms_financial_test_f31a`, VALID_RUN_ID],
        ["missing explicit port", `postgresql://${FINANCIAL_TEST_ROLE}:secret@127.0.0.1/tms_financial_test_f31a`, VALID_RUN_ID],
    ])("rejects %s", (_label, url, runId) => {
        expect(() => validateFinancialTestDatabaseConfig(url, runId)).toThrow(FinancialTestDatabaseSafetyError);
    });

    it("does not expose the password in the rejection message", () => {
        try {
            validateFinancialTestDatabaseConfig(`postgresql://postgres:super-secret-password@127.0.0.1:55499/tms_financial_test_f31a`, VALID_RUN_ID);
        } catch (error) {
            expect(String((error as Error).message)).not.toContain("super-secret-password");
            return;
        }
        throw new Error("expected rejection");
    });
});

describe("verifyFinancialTestDatabaseIdentity", () => {
    it("accepts matching database, role and marker", async () => {
        const { runner, calls } = mockRunner([() => Promise.resolve(identityRows()), () => Promise.resolve(markerRows())]);

        await expect(verifyFinancialTestDatabaseIdentity(runner, validConfig())).resolves.toBeUndefined();
        expect(calls.every(text => !DESTRUCTIVE.test(text))).toBe(true);
    });

    it("rejects an unexpected connected database", async () => {
        const { runner } = mockRunner([() => Promise.resolve(identityRows("tms_production"))]);

        await expect(verifyFinancialTestDatabaseIdentity(runner, validConfig())).rejects.toThrow(/does not match the expected disposable database/);
    });

    it("rejects an unexpected role", async () => {
        const { runner } = mockRunner([() => Promise.resolve(identityRows(undefined, "postgres"))]);

        await expect(verifyFinancialTestDatabaseIdentity(runner, validConfig())).rejects.toThrow(/does not match the expected test runner role/);
    });

    it("rejects a missing marker", async () => {
        const { runner } = mockRunner([() => Promise.resolve(identityRows()), () => Promise.resolve({ rows: [] })]);

        await expect(verifyFinancialTestDatabaseIdentity(runner, validConfig())).rejects.toThrow(/marker is missing/);
    });

    it("rejects a marker with a different run identifier", async () => {
        const { runner } = mockRunner([() => Promise.resolve(identityRows()), () => Promise.resolve(markerRows("another-run"))]);

        await expect(verifyFinancialTestDatabaseIdentity(runner, validConfig())).rejects.toThrow(/run identifier does not match/);
    });

    it("rejects when the identity query fails", async () => {
        const { runner } = mockRunner([() => Promise.reject(Object.assign(new Error("connection reset"), { code: "ECONNRESET" }))]);

        await expect(verifyFinancialTestDatabaseIdentity(runner, validConfig())).rejects.toThrow(/Could not read the connected database identity \(ECONNRESET\)/);
    });
});

describe("createVerifiedFinancialTestDatabase", () => {
    function dependencies(responses: MockResponse[]) {
        const { query, calls } = mockRunner(responses);
        const end = jest.fn().mockResolvedValue(undefined);
        const pool = { query, end } as never;
        const createPool = jest.fn(() => pool);
        const createDb = jest.fn(() => ({}) as never);

        return { dependencies: { createPool, createDb }, end, query, calls, createPool };
    }

    it("returns null without connecting when unconfigured", async () => {
        const { dependencies: deps, createPool } = dependencies([]);

        await expect(createVerifiedFinancialTestDatabase({}, deps)).resolves.toBeNull();
        expect(createPool).not.toHaveBeenCalled();
    });

    it("rejects an unsafe configuration before connecting", async () => {
        const { dependencies: deps, createPool } = dependencies([]);

        await expect(
            createVerifiedFinancialTestDatabase(
                {
                    PROCUREMENT_TEST_DATABASE_URL: "postgresql://postgres:pw@127.0.0.1:5432/tms_app",
                    PROCUREMENT_TEST_RUN_ID: VALID_RUN_ID,
                },
                deps
            )
        ).rejects.toThrow(FinancialTestDatabaseSafetyError);
        expect(createPool).not.toHaveBeenCalled();
    });

    it("closes the pool and performs no destructive SQL when verification fails", async () => {
        const { dependencies: deps, end, calls } = dependencies([() => Promise.resolve(identityRows()), () => Promise.resolve({ rows: [] })]);

        await expect(
            createVerifiedFinancialTestDatabase(
                {
                    PROCUREMENT_TEST_DATABASE_URL: VALID_URL,
                    PROCUREMENT_TEST_RUN_ID: VALID_RUN_ID,
                },
                deps
            )
        ).rejects.toThrow(/marker is missing/);

        expect(end).toHaveBeenCalledTimes(1);
        expect(calls.some(text => DESTRUCTIVE.test(text))).toBe(false);
    });

    it("returns a verified handle only after all checks pass", async () => {
        const { dependencies: deps, end, calls } = dependencies([() => Promise.resolve(identityRows()), () => Promise.resolve(markerRows())]);

        const result = await createVerifiedFinancialTestDatabase(
            {
                PROCUREMENT_TEST_DATABASE_URL: VALID_URL,
                PROCUREMENT_TEST_RUN_ID: VALID_RUN_ID,
            },
            deps
        );

        expect(result?.config.databaseName).toBe("tms_financial_test_f31a");
        expect(result?.db).toBeDefined();
        expect(end).not.toHaveBeenCalled();
        expect(calls.some(text => DESTRUCTIVE.test(text))).toBe(false);
    });
});
