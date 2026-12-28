# Contributing to TMS

TMS is the internal operations platform for Volks Energie. Contributions must keep production stable and protect company and customer data.

## Branching and access

| Branch | Purpose |
| --- | --- |
| `main` | Production-ready releases only. No direct pushes. |
| `develop` | Integration and staging. No direct pushes. |
| `feat/<topic>` | New features |
| `fix/<topic>` | Bug fixes, including urgent production fixes |
| `refactor/<topic>` | Internal improvements without a behavior change |
| `docs/<topic>` | Documentation |
| `chore/<topic>` | Maintenance, tooling and dependencies |
| `test/<topic>` | Tests |

Create work branches from the latest `develop`. Do not open feature/fix PRs against `main`. Only the same-repository `develop` branch may be promoted to `main`, by an authorized maintainer after staging validation. Do not force-push, delete or rewrite shared branches. Never commit directly to `main` or `develop`. Maintainers may also open a reviewed `main` → `develop` synchronization PR after a release. This is the only exception to the work-branch naming policy for PRs into develop.

## Local workflow

Prerequisites: Node.js and pnpm matching the agreed project versions, PostgreSQL, Redis, and any Python dependencies for the relevant service. Ask a maintainer for sanitized local configuration; do not use production credentials or data.

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feat/payment-reminders

pnpm --dir api install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
cp api/.env.example api/.env
# Configure a dedicated local database and Redis before running migrations.
pnpm --dir api drizzle:migrate
pnpm --dir api start:dev
# In another terminal:
pnpm --dir web dev
# If needed, run the development worker separately:
pnpm --dir api start:worker:dev
```

If develop is not local yet, use `git fetch origin && git switch --track origin/develop`. Never run local seeds/migrations against production. Be aware that API lint uses --fix; review any formatting changes.

## Commits and pushes

Use concise Conventional Commit messages:

- `feat(tendering): add payment deadline reminder`
- `fix(accounts): cap TDS deduction across payment requests`
- `refactor(integration): isolate Tally client`
- `docs: update deployment guide`

Stage intended files only. Review `git diff --staged` before committing. Keep each PR focused; commit related lockfile changes when dependencies change.

```bash
git add <changed-files>
git diff --staged
git commit -m "feat(tendering): add payment reminders"
git push -u origin feat/payment-reminders
```

Before review, fetch and merge the latest develop into your feature branch when needed, resolve conflicts locally and rerun checks.

## Validation before a pull request

Run checks for the affected apps (and both apps if shared API contracts change):

```bash
pnpm --dir api type-check
pnpm --dir api test --runInBand
pnpm --dir api build
pnpm --dir web type-check
pnpm --dir web test:unit
pnpm --dir web lint
pnpm --dir web build
```

### CI rollout

CI reports each check separately. The initial required checks, once verified and enabled in repository settings, are **Branch policy**, **API type check**, **API build**, **Web type check**, **Web build**, and **Web unit tests**.

**API unit tests** and **Web lint** remain visible, non-required checks during the baseline cleanup. They still run and report real failures; no failure is converted into a success. Contributors must not introduce new test or lint regressions and must document any known baseline failures relevant to their PR. Fix unrelated baseline issues in separate, reviewed work branches. Maintainers should make these checks required after the baseline is clean and CI is stable.

For SQL/Drizzle changes, include generated migration SQL and metadata, test on a dedicated database, document migration order, any backfill, locks, compatibility and recovery. Do not modify a migration already applied in a shared environment.

For finance, tender, inventory and external integrations, test permissions, validation, retries, duplicate requests and failure paths. Use sandbox credentials or mocks; never trigger real payments, WhatsApp messages, emails or Tally entries from tests.

## Pull requests and review

1. Open a PR from your work branch to `develop`. Use the PR template and link the issue/task when available.
2. Explain the change, test evidence, database/config changes and rollback considerations; add screenshots for UI changes.
3. Request review from an appropriate teammate. Authors must not approve their own PRs. Address comments and resolve review threads.
4. Required checks must pass and at least one independent reviewer must approve before merge. Use squash merge for work branches. Delete merged work branches.
5. Maintainers validate `develop` in staging, then open a release PR from `develop` to `main`. Use a merge commit for promotion to preserve branch ancestry, not squash/rebase. A separate reviewer must approve release PRs. If main advances, synchronize the branches using a reviewed `main` → `develop` PR with a merge commit, not a squash or direct push.
6. If production needs an emergency fix while develop contains unreleased changes, coordinate with the release maintainer. Do not bypass protection or deploy unreviewed code. A separately reviewed emergency-release policy would need to be agreed before permitting another source branch.

## Security and data

This repository is currently public. Never commit or attach secrets, API tokens, private keys, credentials, production .env files, customer/vendor/employee data, invoices, tender documents, screenshots with identifiable data, database dumps or logs containing sensitive values. Do not post sensitive vulnerabilities publicly; contact the maintainer privately. Rotate any exposed credential immediately.

Changes to authentication, authorization, finance logic, deployment, CI and migrations require careful manual review. Verify agent-generated changes and tests yourself; contributors remain responsible for their code.

## Deployment

Only approved releases from `main` may be deployed to production. See [Release and deployment guide](docs/release-and-deployment.md). Do not edit production code manually or build unreviewed work branches on the VPS.
