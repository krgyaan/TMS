# Financial integration test database (disposable)

The five PostgreSQL financial suites under
`api/src/modules/operations/projects/helpers/` only run when a test database is
configured **and** passes the shared fail-closed guard in
`financial-test-database.ts`.

## Naming conventions

| Item | Required value |
|---|---|
| Database | `tms_financial_test_<run>` (`[a-z0-9_]{3,40}`) |
| Role | `tms_financial_test_runner` |
| Host | loopback only (`127.0.0.1`, `::1`, `localhost`) |
| Port | explicit port (for example `55438`) |
| Marker table | `financial_test_environment` |
| Marker row | `('tms_financial_test', '<run>')` |

Any other database name, non-loopback host, missing port, or different role is
rejected before the suites can read or write fixtures.

## Environment variables

```bash
export PROCUREMENT_TEST_DATABASE_URL="postgresql://tms_financial_test_runner:<pw>@127.0.0.1:55438/tms_financial_test_f31a"
export PROCUREMENT_TEST_RUN_ID="f31a-2026-01"   # 6-64 of [A-Za-z0-9_-], must match the marker
```

`PROCUREMENT_TEST_KEEP_FIXTURES=1` is optional and only skips cleanup (used to
capture EXPLAIN plans); it still requires a verified database.

When `PROCUREMENT_TEST_DATABASE_URL` is unset, the integration suites skip and
ordinary unit tests run with no connection attempt. When it is set but invalid,
the suites **fail** — they never silently skip.

## Provisioning (example, disposable container only)

```bash
# 1. Container (admin role creates schema; runner is the test login)
docker run -d --name tms-financial-test-f31a \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=admin_pw \
  -e POSTGRES_DB=tms_financial_test_f31a \
  -p 127.0.0.1:55438:5432 postgres:16-alpine

# 2. Test runner role
psql "postgresql://postgres:admin_pw@127.0.0.1:55438/tms_financial_test_f31a" \
  -c "CREATE ROLE tms_financial_test_runner LOGIN PASSWORD 'runner_pw';
      GRANT ALL PRIVILEGES ON DATABASE tms_financial_test_f31a TO tms_financial_test_runner;"

# 3. Marker (provisioner-owned; the runner gets SELECT only)
psql "..." -c "CREATE TABLE financial_test_environment (
  environment_name text PRIMARY KEY,
  run_identifier text NOT NULL
);
INSERT INTO financial_test_environment VALUES ('tms_financial_test', 'f31a-2026-01');"

# 4. Generate + apply the test-only schema (see F2 known defects: migration
#    replay, ten missing sequences, schema glob gaps). Do NOT fix those here.
#    Apply as the admin role, then grant DML to the runner:

psql "..." -c "
  GRANT USAGE ON SCHEMA public TO tms_financial_test_runner;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO tms_financial_test_runner;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO tms_financial_test_runner;
  REVOKE ALL ON financial_test_environment FROM tms_financial_test_runner;
  GRANT SELECT ON financial_test_environment TO tms_financial_test_runner;"

# 5. Run
cd api
PROCUREMENT_TEST_DATABASE_URL="postgresql://tms_financial_test_runner:runner_pw@127.0.0.1:55438/tms_financial_test_f31a" \
PROCUREMENT_TEST_RUN_ID="f31a-2026-01" \
pnpm exec jest --runInBand src/modules/operations/projects/helpers

# 6. Destroy
docker rm -f tms-financial-test-f31a
```

## Guard behaviour

1. Configuration is validated locally (protocol, loopback host, explicit port,
   database naming, role, run identifier).
2. A connection is opened only after configuration passes.
3. `SELECT current_database(), current_user` must match the expected values.
4. The marker table must contain `tms_financial_test` with the expected run id.
5. Only then is the Drizzle handle returned to the suite. `cleanup()`/`seed()`
   run after that point; `afterAll` cleans up only when a verified handle
   exists, so a failed verification never triggers fixture DELETEs.
6. On any failure the pool is closed and a sanitised error is thrown (no URL or
   password in the message).

## Limitations

- The marker proves intent and run identity, not isolation from a hostile actor
  who can edit the marker table.
- The runner needs DML on application tables, so marker immutability depends on
  the grants above; a superuser runner can bypass it.
- The guard cannot detect a disposable database that was previously used for
  something else; use a fresh container per verification run.
- The fixtures still use fixed id ranges; suites use disjoint ranges, but do not
  run two copies of the same suite against one database concurrently.
