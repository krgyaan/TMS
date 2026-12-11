import { createDb, createPool, type DbInstance } from "@db";
import type { Pool } from "pg";

/**
 * Test-only safety guard for Financial Overview integration suites.
 *
 * Fails closed: a database is only usable when the URL matches the disposable
 * naming/loopback/role convention AND the server itself confirms its identity
 * AND an explicitly provisioned marker matches the expected run identifier.
 *
 * This module must never import application database configuration and is not
 * imported by production code.
 */

export const FINANCIAL_TEST_ENVIRONMENT_NAME = "tms_financial_test";
export const FINANCIAL_TEST_ROLE = "tms_financial_test_runner";
export const FINANCIAL_TEST_MARKER_TABLE = "financial_test_environment";
export const FINANCIAL_TEST_URL_ENV = "PROCUREMENT_TEST_DATABASE_URL";
export const FINANCIAL_TEST_RUN_ID_ENV = "PROCUREMENT_TEST_RUN_ID";

const DATABASE_NAME_PATTERN = /^tms_financial_test_[a-z0-9_]{3,40}$/;
const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);

export class FinancialTestDatabaseSafetyError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "FinancialTestDatabaseSafetyError";
    }
}

export interface FinancialTestDatabaseConfig {
    url: string;
    runId: string;
    databaseName: string;
    role: string;
}

interface QueryResultLike {
    rows: Array<Record<string, unknown>>;
}

export interface FinancialTestQueryRunner {
    query(text: string, values?: unknown[]): Promise<QueryResultLike>;
}

export interface VerifiedFinancialTestDatabase {
    config: FinancialTestDatabaseConfig;
    pool: Pool;
    db: DbInstance;
    close(): Promise<void>;
}

export interface FinancialTestDatabaseDependencies {
    createPool: (url: string, max?: number, ssl?: boolean) => Pool;
    createDb: (pool: Pool) => DbInstance;
}

const DEFAULT_DEPENDENCIES: FinancialTestDatabaseDependencies = {
    createPool,
    createDb,
};

/**
 * Validates configuration without opening a connection. Returns null when no
 * test database is configured (integration suites then skip). Any other
 * unsafe value throws so a configured-but-dangerous environment cannot quietly
 * turn into a skipped run.
 */
export function validateFinancialTestDatabaseConfig(url: string | undefined, runId: string | undefined): FinancialTestDatabaseConfig | null {
    if (url === undefined || url.trim() === "") {
        return null;
    }

    if (runId === undefined || runId.trim() === "") {
        throw new FinancialTestDatabaseSafetyError(`${FINANCIAL_TEST_RUN_ID_ENV} is required when ${FINANCIAL_TEST_URL_ENV} is set.`);
    }

    if (!RUN_ID_PATTERN.test(runId)) {
        throw new FinancialTestDatabaseSafetyError(`${FINANCIAL_TEST_RUN_ID_ENV} must be 6-64 characters of letters, digits, underscore or hyphen.`);
    }

    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        throw new FinancialTestDatabaseSafetyError("The financial test database URL is not a valid URL.");
    }

    if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
        throw new FinancialTestDatabaseSafetyError("The financial test database URL must use postgres:// or postgresql://.");
    }

    if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
        throw new FinancialTestDatabaseSafetyError("The financial test database must use an approved loopback host.");
    }

    if (!parsed.port) {
        throw new FinancialTestDatabaseSafetyError("The financial test database URL must specify an explicit port.");
    }

    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new FinancialTestDatabaseSafetyError("The financial test database port is invalid.");
    }

    const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
    if (!DATABASE_NAME_PATTERN.test(databaseName)) {
        throw new FinancialTestDatabaseSafetyError("The financial test database name must match tms_financial_test_<run>.");
    }

    const role = decodeURIComponent(parsed.username);
    if (role !== FINANCIAL_TEST_ROLE) {
        throw new FinancialTestDatabaseSafetyError(`The financial test database must connect as ${FINANCIAL_TEST_ROLE}.`);
    }

    return { url, runId, databaseName, role };
}

function safeErrorDetail(error: unknown): string {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === "string" ? ` (${code})` : "";
}

/** Identity columns are textual; anything else is treated as a mismatch. */
function asText(value: unknown): string {
    return typeof value === "string" ? value : "";
}

/**
 * Read-only identity verification against the server actually connected to.
 * Never creates the marker, and never writes fixture data.
 */
export async function verifyFinancialTestDatabaseIdentity(runner: FinancialTestQueryRunner, config: FinancialTestDatabaseConfig): Promise<void> {
    let identity: QueryResultLike;
    try {
        identity = await runner.query(
            `SELECT current_database() AS database_name,
                    current_user AS role_name,
                    current_setting('server_version_num')::int AS server_version`
        );
    } catch (error) {
        throw new FinancialTestDatabaseSafetyError(`Could not read the connected database identity${safeErrorDetail(error)}.`);
    }

    const row = identity.rows[0];
    const connectedDatabase = asText(row?.database_name);
    const connectedRole = asText(row?.role_name);

    if (connectedDatabase !== config.databaseName) {
        throw new FinancialTestDatabaseSafetyError(`Connected database "${connectedDatabase}" does not match the expected disposable database.`);
    }

    if (connectedRole !== config.role) {
        throw new FinancialTestDatabaseSafetyError(`Connected role "${connectedRole}" does not match the expected test runner role.`);
    }

    let marker: QueryResultLike;
    try {
        marker = await runner.query(
            `SELECT environment_name, run_identifier
             FROM ${FINANCIAL_TEST_MARKER_TABLE}
             WHERE environment_name = $1
             LIMIT 1`,
            [FINANCIAL_TEST_ENVIRONMENT_NAME]
        );
    } catch (error) {
        throw new FinancialTestDatabaseSafetyError(`The disposable database marker is unavailable${safeErrorDetail(error)}.`);
    }

    const markerRow = marker.rows[0];
    if (!markerRow) {
        throw new FinancialTestDatabaseSafetyError("The disposable financial test database marker is missing.");
    }

    if (asText(markerRow.run_identifier) !== config.runId) {
        throw new FinancialTestDatabaseSafetyError("The disposable financial test database run identifier does not match.");
    }
}

/**
 * Opens the configured database, verifies it, and only then returns a handle
 * whose `db` may be used for fixtures. On any failure the pool is closed and a
 * sanitised error is thrown — no connection URL or password is included.
 */
export async function createVerifiedFinancialTestDatabase(
    env: NodeJS.ProcessEnv = process.env,
    dependencies: FinancialTestDatabaseDependencies = DEFAULT_DEPENDENCIES
): Promise<VerifiedFinancialTestDatabase | null> {
    const config = validateFinancialTestDatabaseConfig(env[FINANCIAL_TEST_URL_ENV], env[FINANCIAL_TEST_RUN_ID_ENV]);

    if (!config) return null;

    const pool = dependencies.createPool(config.url, 5, false);

    try {
        await verifyFinancialTestDatabaseIdentity(pool, config);
    } catch (error) {
        await pool.end().catch(() => undefined);

        if (error instanceof FinancialTestDatabaseSafetyError) {
            throw error;
        }

        throw new FinancialTestDatabaseSafetyError(`Financial test database verification failed${safeErrorDetail(error)}.`);
    }

    return {
        config,
        pool,
        db: dependencies.createDb(pool),
        close: () => pool.end(),
    };
}
