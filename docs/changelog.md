# TMS What's New

The authenticated `/changelog` page is available from the sparkle icon in the dashboard header, including the installed field app. Notes are part of the frontend bundle; they need no API, database or GitHub credentials.

## Publishing a release

1. Edit `web/src/modules/changelog/changelog.data.ts` on the release branch. Add a new release at the top of the list, with a unique ID (e.g. `2027.01.08.1`), ISO date, concise title, and one or more changes.
2. Use `feature`, `improvement`, or `fix` for the category. Use employee-facing descriptions and module names. Keep existing release IDs stable; use unique change IDs within a release.
3. Review the initial notes and date against the actual deployment scope. Do not publish features that are not going live. Do not include private information, internal endpoints, secrets, or sensitive screenshots. The notes are bundled static content, not a secure permission-filtered store.
4. Optional images may reference reviewed static assets in `web/public/` with meaningful alt text.
5. Run the frontend unit tests and build, then ship the notes with the normal release. The existing PWA reload prompt remains unchanged.

The latest release ID is saved per authenticated user in localStorage when the page opens; it is not synced across devices. If storage is unavailable, the read status lasts for the current app session. A new release ID brings back the header's New indicator.

When deploying, curate the notes from the actual set of changes shipped, rather than every merged PR. Full automatic release-note generation is a separate enhancement.
