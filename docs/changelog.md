# TMS What's New

The authenticated `/changelog` page is available from the sparkle icon in the dashboard header, including the installed field app. Published notes live in `web/src/modules/changelog/changelog.releases.json` and are bundled with the frontend. No backend, database, runtime GitHub credentials, or external AI service is required.

## Generate notes for a release

Use the **actual last successfully deployed SHA**, not yesterday's date or the last merged PR. Record it when a deployment succeeds. On a clone with the relevant Git history, generate a draft for the exact intended release commit:

```bash
node scripts/release-notes.mjs generate --from <LAST_DEPLOYED_SHA> --to <TARGET_SHA> --date YYYY-MM-DD
```

Use Node.js 22 or newer. For larger ranges or private repositories, set a read-only `GH_TOKEN` (or `GITHUB_TOKEN`) using your normal secure credential workflow. Do not commit tokens. Fetch more history if the previous deployed SHA is missing.

Alternatively, from **GitHub → Actions → Draft TMS release notes → Run workflow**, enter the last deployed SHA, intended target (defaults to the workflow's commit), and planned release date. The workflow generates a downloadable `release-notes-draft` artifact with the same JSON. It never pushes, merges, or deploys. The first run is available after this workflow is merged into the default branch.

The script walks the target's first-parent commit range, checks GitHub for associated merged PRs targeting main, deduplicates PRs, and includes direct commits for review instead of silently dropping them. It fails if the previous deployment is not on the target history or a GitHub lookup fails. Features and fixes are categorized from PR labels and conventional commit titles; modules are suggested from changed paths and titles. Technical changes are suggested for exclusion, but all candidates require review.

### Optional PR author convention

Include a user-facing section in a PR body to supply a better draft:

```markdown
## Release notes
Title: Export GST checklists by date
Description: Choose the reporting period before downloading the checklist.
Module: Accounts
Category: improvement
```

Categories are `feature`, `improvement`, or `fix`. Only these explicit fields are read from the PR body. PRs without them get a suggested title/module/category but need a reviewed description. A `release-note:skip` label suggests exclusion for internal changes.

## Review and apply

1. Open the generated JSON draft. Confirm the release date, ID, title, exact scope, and each candidate. Rewrite suggested titles/descriptions for employees, combine duplicate changes if appropriate, and change every `decision` from `pending` to `include` or `exclude`. Ensure descriptions are non-empty. Do not include private information, internal endpoints, vulnerabilities, secrets, or sensitive screenshots. Notes are bundled static content, not a secure role-filtered store.
2. On a release-note branch based on the intended target SHA (no intervening product commits), run:

   ```bash
   node scripts/release-notes.mjs apply --draft release-notes.draft.json --approved
   ```

   The script verifies HEAD matches the reviewed target, requires explicit decisions, rejects duplicate release IDs, and prepends only approved employee-facing fields. It does not copy PR bodies, source metadata, or pending/excluded entries.
3. Review the JSON diff and run unit tests and the frontend build. Open the regular review PR for the release notes. Do not merge/deploy against a changed release scope: if main advances with additional product changes, regenerate the release notes for the actual target. Confirm the planned date matches go-live before deploying. Existing notes remain untouched.
4. Ship the approved notes with the matching normal frontend release. If a deployment fails, do not advance the last successfully deployed SHA.

Optional images can be added manually to approved JSON entries using reviewed assets in `web/public/` and meaningful alt text. Keep previously published IDs stable.

The latest release ID is saved per authenticated user in localStorage when the page opens; it is not synced across devices. Storage failure falls back to the app session. A new release ID brings back the header's New badge. The existing PWA reload prompt is unchanged.

This automates draft generation, not the deployment itself. TMS's manual VPS workflow does not currently expose an authoritative automatic deployment event. Do not publish on every main push: merged code may not be live yet.
