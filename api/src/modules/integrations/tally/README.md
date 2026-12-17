# TallyPrime integration

Shared foundation for pushing TMS data into TallyPrime over its XML-over-HTTP
gateway, and for reading masters back. Other modules should depend on this
module instead of building their own Tally calls.

Phase 0 contains connection/company checks and idempotent master operations.
Phase 1 adds the sync schema, money/date helpers, imprest mappings and a
read-only voucher snapshot source. Phase 2 adds synchronous journal-voucher
posting (idempotent, with lookup/unknown-outcome reconciliation). Phase 3 adds
the ledger preflight checkpoint, the BullMQ posting queue/worker, and the
reconcile/ledger-sync scheduler.

## Configuration

All values come from the environment. `TALLY_ENABLED=false` keeps the module
inert and no other `TALLY_*` value is required. When enabled, startup fails
fast and names any missing variable.

| Variable | Default | Notes |
|---|---|---|
| `TALLY_ENABLED` | `false` | Master switch. |
| `TALLY_BASE_URL` | - | Required when enabled. HTTPS only, no credentials/query/fragment. |
| `TALLY_AUTH_TOKEN` | - | Required when enabled. Bearer token for the reverse proxy. Never logged. |
| `TALLY_COMPANY` | - | Required when enabled. Exact company name as loaded in TallyPrime. |
| `TALLY_CA_CERT_PATH` | - | Optional. Absolute path to a PEM private CA that signs the Tally proxy certificate. Validated at startup. |
| `TALLY_CONNECT_TIMEOUT_MS` | `5000` | TCP/TLS connect timeout. |
| `TALLY_HTTP_TIMEOUT_MS` | `30000` | Read timeout. |
| `TALLY_RATE_LIMIT_RPS` | `2` | Shared token-bucket rate. |
| `TALLY_MAX_CONCURRENCY` | `1` | TallyPrime is largely serial; keep at 1. |
| `TALLY_MAX_RETRIES` | `3` | Reserved for read retries in later phases. |
| `TALLY_RETRY_BASE_DELAY_MS` | `500` | Reserved for exponential backoff in later phases. |
| `TALLY_VOUCHER_OPTIONAL` | `true` | Create imprest journals as optional vouchers (not posted to books until regularized in Tally). |
| `TALLY_VOUCHER_QUEUE_ENABLED` | `false` | Enqueue voucher posting through BullMQ (`tally-voucher-queue`); requires the worker process. |

Placeholders live in `api/.env.example`. `api/.env` stays git-ignored.

## Module layout

```
src/modules/integrations/tally/
  tally.module.ts                 HTTP controller + re-exports the service context
  tally-service.module.ts         service-only context for workers/schedulers (no controllers)
  client/tally.client.ts          health, ping, company list/check, import/export
  masters/tally-masters.service.ts exists/get/list/ensure for group, ledger, cost centre
  masters/name.util.ts            single place for name normalisation/comparison
  transport/tally-http.transport.ts  POST-only HTTPS transport, no redirects, size cap
  ../shared/rate-limiter.ts       token bucket + concurrency gate (shared by Tally and Sandbox)
  xml/xml-builder.ts              escaping, envelopes, YYYYMMDD dates
  xml/master-xml.builder.ts       GROUP/LEDGER/COSTCENTRE create fragments
  xml/response-parser.ts          hardened parser + normalised results
  errors/tally.errors.ts          typed errors callers can branch on
  money/paise.ts                  integer-paise parsing, summing, formatting
  dates/ist-date.ts               IST calendar-day formatting
  mappings/imprest-tally.config.ts category->ledger, blocked categories, fallback employee ledgers
  ledgers/tally-ledgers.service.ts       sync/list all Tally ledgers (GUID-aware)
  ledgers/tally-user-ledgers.service.ts  the three employee ledger links on `users`
  ledgers/ledger-sync.plan.ts            pure insert/update/deactivate plan
  ledgers/ledger-name.ts                 employee ledger name parser + role suffix
  ledgers/tally-ledgers.controller.ts    admin API under /api/v1/tally
  sources/imprest-voucher.source.ts      read-only accounts-signed voucher source
  sources/voucher-snapshot.builder.ts    posting lines, problems, sha256 fingerprint
  xml/voucher-xml.builder.ts             journal import XML, lookup request, entity escaping
  preflight/preflight.plan.ts            pure ledger checkpoint (existence + active)
  preflight/tally-voucher-preflight.service.ts  DB-backed preflight for one voucher
  posting/tally-sync-ledger.store.ts     idempotency row + tally_status updates
  posting/tally-voucher-posting.service.ts  post + unknown-outcome flow
  posting/tally-voucher-queue.service.ts BullMQ producer (preflight + dedupe)
  posting/tally-voucher.worker.ts        BullMQ worker: post/reconcile/sync-ledgers
  posting/tally-sync.scheduler.ts        cron that enqueues reconcile + ledger sync
  posting/tally-voucher-reconciler.ts    resolves unknown_outcome by lookup
```

## Phase 1 configuration

### Ledger master and employee links

`tally_ledgers` stores every ledger synced from TallyPrime (name, parent,
GUID, active flag). It is populated by reads only:

```bash
cd api
pnpm tally:sync-ledgers                 # manual
curl -X POST /api/v1/tally/ledgers/sync # authed, permission integrations:update
```

Sync matches by GUID first and falls back to the normalised name, so a rename
keeps the same row. Ledgers absent from the export are marked inactive, never
deleted.

Each user row carries three ledger FKs: `imprest_ledger_id`,
`salary_ledger_id`, `salary_payable_ledger_id` (`ON DELETE SET NULL`). Ledgers
can be shared between users.

Link them from a CSV keyed by TMS user id:

```bash
# scripts/csv/ is git-ignored
pnpm tally:link-employee-ledgers --file=scripts/csv/tally-employee-ledgers.csv
pnpm tally:link-employee-ledgers --file=scripts/csv/tally-employee-ledgers.csv --apply
```

CSV columns: `user_id, ledger_name [, role]`. The role is derived from the
`Imprest` / `Salary A/c` / `Salary Payable A/c` suffix. Ambiguous rows are
rejected; nothing is written unless every row validates.

Admin API: `GET /tally/ledgers`, `POST /tally/ledgers/sync`,
`GET|PUT|DELETE /tally/user-ledgers/:userId` (permission `integrations`).

### Imprest category links

`imprest_categories` carries `tally_ledger_id` (→ `tally_ledgers.id`) and
`tally_blocked`. Map each category through the existing master API:

```bash
curl -X PATCH /api/v1/imprest-categories/12 \
  -H 'content-type: application/json' \
  -d '{"tallyLedgerId": 231, "tallyBlocked": false}'
```

A blocked category is never posted, even if a ledger is mapped. Mapping edits
validate that the ledger exists, belongs to `TALLY_COMPANY` and is active.
`GET /api/v1/imprest-categories` returns the joined ledger name/parent/active
for the UI.

```bash
cd api
pnpm tally:check-categories   # read-only; exits non-zero on unmapped/inactive categories
```

`mappings/imprest-tally.config.ts` holds fallbacks:

- `categoryLedgers`: imprest category id -> ledger/group, used only when the
  category row has no `tally_ledger_id`.
- `blockedCategoryIds`: Transfer (22) and Insurance (8), in addition to the
  per-row `tally_blocked` flag.
- `employeeLedgers` / `employeePayableGroup`: fallbacks used only when a user
  has no linked imprest ledger or the linked ledger has no parent.

Cost centres are not mapped: the TMS project code is used verbatim as the
Tally cost-centre name. A missing project code blocks the line.

`ImprestVoucherSource.listSnapshots` only reads: it lists accounts-signed
vouchers with posting lines, problem codes and a fingerprint. It never calls
Tally. A voucher is postable only when `problems` is empty.

## Public API

```ts
import { TallyClient, TallyMastersService } from "@/modules/integrations/tally";

const health = await tallyClient.health();
// { enabled, reachable, companyOpen, companyMatches, latencyMs, companies, error? }

await tallyClient.assertCompanyLoaded();
// throws TallyCompanyNotOpen | TallyCompanyMismatch

const exists = await tallyMasters.exists("ledger", "Site Expenses");
const ledger = await tallyMasters.get("ledger", "site expenses"); // case-insensitive
const groups = await tallyMasters.list("group");

await tallyMasters.ensure("group", { name: "Employee Payables", parent: "Current Liabilities" });
await tallyMasters.ensure("ledger", { name: "Site Expenses", parent: "Indirect Expenses" });
await tallyMasters.ensure("costCentre", { name: "HO/2526/VEPL/OE", parent: "Primary" });
```

`ensure` is the create path. It is idempotent: it checks existence first,
treats "already exists" from Tally as success, verifies the parent matches,
and reads the master back after writing. It never resends blindly.

## Operator check

```bash
cd api
pnpm tally:check
```

Prints reachability, whether the configured company is loaded, and master
counts. It performs reads only. Exits non-zero on any failure.

### Voucher preview

```bash
cd api
pnpm tally:preview --from=2026-04-01 --to=2026-06-30
```

Prints every accounts-signed imprest voucher in the IST date range with its
posting lines, totals and blocking problem codes. It reads the database only
and never calls TallyPrime. Exits non-zero when any voucher is not postable;
`UNMAPPED_CATEGORY` means the category is missing from `categoryLedgers`.

### Ledger preflight checkpoint

```bash
cd api
pnpm tally:preflight --from=2026-04-01 --to=2026-06-30
pnpm tally:preflight --voucher=1404
```

Read-only checkpoint the API runs before posting. It keeps the snapshot problems
and adds:

| Code | Meaning |
|---|---|
| `MISSING_TALLY_LEDGER` | A final Dr./Cr. ledger is absent from `tally_ledgers`. |
| `INACTIVE_TALLY_LEDGER` | The ledger exists but is marked inactive by the last sync. |

Cost centres are intentionally not checked against a stored master: a missing
Tally cost centre is still reported by the import as a `LINEERROR`. Run
`pnpm tally:sync-ledgers` after creating/fixing a ledger in TallyPrime.

The preview page shows the ledger check result and disables Confirm until it
passes. `POST /imprest/voucher/:id/post-tally` rejects a failing voucher with
the problem codes.

### Voucher posting (Phase 2)

```bash
cd api
pnpm tally:post --from=2026-04-01 --to=2026-06-30 --dry-run --xml
pnpm tally:post --from=2026-04-01 --to=2026-06-30 --yes
pnpm tally:post --voucher=1470 --yes
pnpm tally:reconcile --dry-run
pnpm tally:reconcile
```

`tally:post` is synchronous and idempotent. It refuses unpostable snapshots
without calling Tally, records a `tally_sync_ledger` row with the snapshot
fingerprint, skips unchanged posted vouchers, and blocks a posted voucher whose
source data changed. Ambiguous network failures are looked up in Tally before
being recorded as `unknown_outcome`; `tally:reconcile` resolves those rows and
refreshes `posted_optional` vouchers (flipping them to `posted` once they are
regularized in Tally, and updating auto voucher numbers/GUIDs).
A voucher is marked `posted` only after Tally confirms it, which also locks
ledger mapping (`tally_sync_ledger.status = 'posted'`).

By default posters create **optional** vouchers (`TALLY_VOUCHER_OPTIONAL=true`).
They appear in the Tally Day Book but do not affect the books until regularized
there; TMS records them as `posted_optional` and also locks the ledger mapping.
Set `TALLY_VOUCHER_OPTIONAL=false` for final/regular vouchers.

The accounts UI uses the same flow: after accounts approval it opens
`GET /imprest/voucher/:id/journal-preview` (one Dr. entry per imprest line, the
exact journal the XML builder will send) and the reviewer confirms with
`POST /imprest/voucher/:id/post-tally` (permission `accounts.imprests`).

### Queue and scheduler (Phase 3)

Set `TALLY_VOUCHER_QUEUE_ENABLED=true` to enqueue `post-tally` instead of
posting synchronously. The API runs preflight, claims the `tally_sync_ledger`
row as `queued`, and adds a BullMQ job to `tally-voucher-queue`; the worker
process (`pnpm start:worker`) re-runs preflight, marks `processing`, calls the
same posting service, and writes the terminal `posted` / `posted_optional` /
`failed` / `unknown_outcome` state. The preview page polls while the voucher is
`queued`/`processing`.

- Worker concurrency is 1 because TallyPrime is serial.
- A retried attempt is never resent blindly: if the previous attempt left the row
  `processing`, the worker records `unknown_outcome` and the reconciler looks the
  voucher up before any resend. Tally business outcomes are not retried blindly.
- The scheduler runs whenever Tally is enabled (it requires the worker
  process): reconcile every 10 minutes (`unknown_outcome` and
  `posted_optional`) and ledger sync daily at 02:00. Postgres advisory locks
  and stable per-slot job ids make both safe with multiple API replicas.
- `tally_sync_jobs` remains unused; BullMQ is the queue of record.

## Safety properties

- Every request goes through one shared limiter (`TALLY_RATE_LIMIT_RPS`,
  `TALLY_MAX_CONCURRENCY`).
- HTTPS only, redirects rejected, connect/read timeouts enforced, responses
  capped at 5 MiB.
- gzip/deflate/brotli responses are decoded with the same 5 MiB cap.
- Certificate-trust failures raise `TallyTlsError` (shown as "secure connection
  could not be verified"), never "unreachable". Set `TALLY_CA_CERT_PATH` to the
  private CA; certificate verification is never disabled.
- HTML bodies, non-`ENVELOPE`/`RESPONSE` roots, truncated XML and
  `DOCTYPE`/`ENTITY` declarations are rejected before parsing.
- HTTP 200 is not treated as success: `HEADER/STATUS`, `ERRORS` and
  `LINEERROR` are inspected.
- 401/403 raise `TallyAuthError` with a "check token" message; 429 and 503 are
  retryable.
- Logs contain request id, operation, duration, HTTP status and outcome only.
  Tokens and payloads are never logged.
- Endpoint and company come only from the environment. No request input can
  change them.

## Errors

`TallyError` subclasses expose `code` and `retryable`:

`TallyDisabledError`, `TallyUnreachable`, `TallyTimeout`, `TallyAuthError`,
`TallyRateLimited`, `TallyProtocolError`, `TallyCompanyNotOpen`,
`TallyCompanyMismatch`, `TallyLineError`, `TallyUnknownOutcome`,
`TallyMasterConflict`, `TallyValidationError`, `TallyTlsError`.

## Tests

```bash
cd api
pnpm exec jest --runInBand tally
```

No test calls a real Tally server. The transport tests use a local
`127.0.0.1` HTTP server; everything else injects a fake requester at the HTTP
layer.

## Follow-along plan

### Phase 0 - foundation (done)

- [x] Env schema, fail-fast validation, `.env.example`
- [x] Hardened XML transport, shared rate limiter
- [x] Escaping and envelope builders, hardened response parser
- [x] Connection check, company list, loaded-company check
- [x] Group/ledger/cost-centre `exists`, `get`, `list`, `ensure`
- [x] Typed errors and operator CLI (`pnpm tally:check`)
- [x] Unit tests, type-check, scoped lint

### Phase 1 - data model and mappings (delivered; finance config pending)

- [x] `tally_sync_jobs` and `tally_sync_ledger` Drizzle schemas + migration
- [x] Category -> ledger mapping and project code -> cost centre (single source)
- [x] Expense-report source adapter (`employee_imprest_vouchers` + lines)
- [x] Decimal-safe money handling (integer paise)
- [x] Read-only voucher preview CLI (`pnpm tally:preview`)
- [x] All-ledger `tally_ledgers` master with GUID-aware sync
- [x] Three employee ledger links on `users` + admin API
- [x] Ledger sync and user-link CLIs
- [x] Category-to-ledger mapping on `imprest_categories` + block flag + check CLI
- [ ] Map categories via the API on the target environment
- [ ] Run ledger sync and link users on the target environment
- [ ] Apply `0189`, `0190` and `0191` migrations

Migrations from 0094 onward are authored as SQL plus a `_journal.json` entry:
`drizzle/meta` snapshots stop at 0093, and `pnpm drizzle:generate` prompts for
enum conflicts so it cannot run non-interactively.

### Phase 2 - vouchers (posting delivered)

- [x] Journal voucher builder with balance validation and narration
- [x] Voucher lookup by number/date/type (duplicate + unknown-outcome checks)
- [x] Outcome-unknown flow: query before any resend
- [x] Synchronous idempotent posting CLI backed by `tally_sync_ledger`
- [x] Unknown-outcome reconciler CLI
- [x] Post one Dr. entry per imprest line (no same-ledger merging; per-cost-centre allocations kept)
- [x] Create optional vouchers by default (`TALLY_VOUCHER_OPTIONAL=true`)
- [x] Confirm journal XML shape against the real TallyPrime (ve/26/v571 created with EXCEPTIONS=0)

### Later - Tally reporting

- [ ] Trial Balance and ledger/group/cost-centre balance exports (deferred)

### Phase 3 - preflight, queue and scheduler (delivered)

- [x] Ledger preflight service + API/UI checkpoint + `pnpm tally:preflight`
- [x] BullMQ `tally-voucher-queue` producer behind `TALLY_VOUCHER_QUEUE_ENABLED`
- [x] Worker: `post-voucher`, `reconcile-vouchers`, `sync-ledgers` (concurrency 1)
- [x] `queued` / `processing` sync statuses; double-click dedupe via conditional upsert
- [x] Scheduler: reconcile every 10 minutes, ledger sync daily 02:00
- [x] Advisory locks + stable job ids for multi-replica safety
- [x] Queue monitoring and `worker:tally` heartbeat
- [ ] Add the queue to deployment health checks/alerts
- [ ] Bulk-post the cleaned backlog (current backlog is not queue-ready)

### Open items to confirm against the real TallyPrime

- [ ] Whether "List of Companies" includes configured-but-not-open companies
      (the company-scoped probe is the authoritative check).
- [ ] Cost centre import tag/cost category (`COSTCENTRE` + `Primary` assumed).
- [ ] Master name case sensitivity (we compare case-insensitively, send
      canonical spelling).
- [ ] Response encoding and date format in static variables.
