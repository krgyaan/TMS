# Release and deployment guide

## Branch protection setup (repository administrator)

Bootstrap develop and merge this governance PR into develop after independent review and verification of the initial required checks. Then promote develop to main. Do not require a check until it has actually run and passed. Reconcile existing work branches and open PRs with develop.

In Settings > Rules > Rulesets (or classic branch protection), create separate active branch rules for `develop` and `main`:

- Require pull requests; require one independent approval, dismiss stale approvals, require conversation resolution.
- Block force pushes and deletion.
- Do not grant ordinary contributors bypass access.
- Require the initial checks listed below once they have run successfully. Select GitHub Actions as the expected check source when available.
- Require the PR branch to be up to date before merge where compatible with the release flow. Keep develop synchronized with main after promotion using a reviewed same-repository main-to-develop merge-commit PR where needed; never force-push.
- Use code-owner reviews for governance changes after configuring a backup reviewer; a PR author cannot approve their own PR.
- Avoid requiring linear history on main: develop-to-main promotions use merge commits.
- Restrict production merges to authorized maintainers where the repository settings/plan supports it. A separate restrict-updates ruleset with PR-only maintainer bypass, if available, can be combined with a standard PR/CI ruleset without bypass. Review configuration before enabling.

### Required checks: staged rollout

| Check name | Initial ruleset |
| --- | --- |
| Branch policy | Required |
| API type check | Required |
| API build | Required once verified |
| Web type check | Required |
| Web build | Required once verified |
| Web unit tests | Required |
| API unit tests | Visible, not required during baseline cleanup |
| Web lint | Visible, not required during baseline cleanup |

The original CI run reported 48 failing API tests and 1,621 web lint errors plus 99 warnings. Treat these as baseline findings, not acceptable new regressions. Fix tests and lint in separate reviewed branches. Require both checks after their baselines are clean. Each check runs in a separate job; failures remain failures and do not cancel other matrix jobs.

GitHub does not provide a standard rule that stops someone from *opening* a PR against main. The Branch policy check rejects disallowed source branches and, once required, blocks their merge. The check only accepts develop from this exact repository, not a fork named develop. Branch policies are not tamper-proof without review of workflow changes. Keep workflow changes code-owned and reviewed. Never run untrusted PR builds on a production runner or expose deployment secrets.

Make develop the default branch after bootstrap if it suits the team; this makes ordinary PRs target develop by default. On this public personal-account repository, review available access-control features and consider migration to a private company-owned repository, with appropriate plan, if code is intended to stay internal.

## Current deployment transition

Short term, retain Nginx, PM2, PostgreSQL and Redis. Keep production deployment manually authorized. Do not deploy by pulling an arbitrary branch into the live directory and building in place.

1. Build and test each app on GitHub-hosted Actions runners (using separate pnpm lockfiles). Align Node/pnpm versions with production; CI currently proposes Node 22 and pnpm 10. Verify dependency compatibility and update production deliberately before activating the release pipeline.
2. Deploy develop to a separate staging environment, using its own database, Redis namespace/instance, secrets, uploads and safe external integration configuration. Disable real notifications/payments/Tally writes.
3. After staging acceptance, merge a reviewed develop-to-main PR and build immutable artifacts from that exact main commit. Tag the approved commit and record release SHA, artifact checksum and migration plan.
4. Trigger production deployment manually through a restricted workflow or admin-operated release script. Do not add production SSH secrets to PR workflows. Use a dedicated non-root deploy account with least-privilege access and verified SSH host key.
5. Transfer tested artifacts into a new release directory; keep env and uploads outside release directories. Never include production data or credentials in artifacts.
6. Verify backup and recovery plan; apply approved backward-compatible database migrations once, before switching application versions where appropriate. Coordinate workers and queued jobs; drain or pause incompatible jobs safely.
7. Switch the current symlink atomically, reload API and worker processes with the correct new release path/CWD and refresh Nginx-served frontend files. Validate API health, login, core flows, queue, logs and frontend asset loading.
8. On application failure, switch back to the previous compatible release and reload the processes. Database migrations may not be reversible by switching code; use the reviewed recovery plan. Keep several prior releases.

Suggested VPS layout (adapt to existing PM2 and Nginx settings):

```text
/var/www/tms/
  releases/<git-sha>/
    api/
    web/
  current -> releases/<git-sha>/
  shared/
    api.env
    uploads/
```

For API artifacts, package the complete dist (including templates/assets), lockfile and any runtime assets. Install production dependencies in the NEW release directory if using a compatible build/runtime environment; never overwrite the live release. Keep Chrome/Puppeteer and native libraries compatible with the VPS. Serve web/dist through Nginx. Preserve old hashed assets briefly if required by clients/service workers. Keep migrations reviewed and release-specific. Exact PM2 names, working directories, health URL, environment settings and database backup method must be verified on the VPS before automation.

Longer term: optionally build versioned API/worker and web container images in CI and deploy by immutable image digest. Avoid introducing Kubernetes or a self-hosted production runner just for this workflow.

## Release validation

- Approved main commit and artifact checksum recorded.
- Stage-tested, production-compatible build and environment.
- Backup verified and migration/recovery plan approved.
- API, web, worker, PostgreSQL/Redis readiness and critical flows checked.
- Grafana/Sentry/PM2 monitored after release.
- Previous working release retained and independently recoverable.
- Release success/failure and operator recorded.

This guide is a proposal, not an active production deployment workflow. Enable deployment only after verifying the current VPS configuration.
