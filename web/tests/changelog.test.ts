import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANGELOG_RELEASES, LATEST_RELEASE } from "../src/modules/changelog/changelog.data.ts";
import { createReleaseReadStore, releaseReadKey } from "../src/modules/changelog/changelog.read-store.ts";
import { filterReleases, formatReleaseDate, getModules } from "../src/modules/changelog/changelog.utils.ts";
import type { ChangelogFilters, ChangelogRelease } from "../src/modules/changelog/changelog.types.ts";

const filters: ChangelogFilters = { query: "", category: "all", module: "all" };
const releases: ChangelogRelease[] = [
    {
        id: "2026.12.31.2", title: "Year end update", date: "2026-12-31",
        changes: [
            { id: "a", category: "feature", module: "Accounts", title: "GST exports", description: "Choose a date range." },
            { id: "b", category: "fix", module: "Operations", title: "Invoice upload", description: "Allow a repeated number." },
        ],
    },
    {
        id: "2026.12.30.1", title: "Earlier update", date: "2026-12-30",
        changes: [{ id: "c", category: "improvement", module: "Accounts", title: "Statement", description: "Faster downloads." }],
    },
];

test("release data is newest-first with unique release and change IDs", () => {
    assert.ok(LATEST_RELEASE);
    assert.equal(LATEST_RELEASE, CHANGELOG_RELEASES[0]);
    assert.equal(new Set(CHANGELOG_RELEASES.map(r => r.id)).size, CHANGELOG_RELEASES.length);
    assert.deepEqual(CHANGELOG_RELEASES.map(r => r.date), CHANGELOG_RELEASES.map(r => r.date).sort().reverse());
    for (const release of CHANGELOG_RELEASES) {
        assert.match(release.date, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(release.changes.length > 0);
        assert.equal(new Set(release.changes.map(change => change.id)).size, release.changes.length);
    }
});

test("empty filters retain all releases and their order", () => {
    assert.deepEqual(filterReleases(releases, filters), releases);
});

test("search ignores case and whitespace and includes descriptions", () => {
    assert.equal(filterReleases(releases, { ...filters, query: "  REPEATED " })[0].changes[0].id, "b");
});

test("search matches release ID, title or date", () => {
    for (const query of ["2026.12.31.2", "YEAR END", "2026-12-31"]) {
        assert.deepEqual(filterReleases(releases, { ...filters, query }), [releases[0]]);
    }
});

test("module and category filters combine with search without changing source data", () => {
    const result = filterReleases(releases, { query: "update", module: "Accounts", category: "feature" });
    assert.equal(result.length, 1);
    assert.deepEqual(result[0].changes.map(c => c.id), ["a"]);
    assert.equal(releases[0].changes.length, 2);
});

test("empty results and available modules are handled", () => {
    assert.deepEqual(filterReleases(releases, { ...filters, query: "not present" }), []);
    assert.deepEqual(filterReleases([], filters), []);
    assert.deepEqual(getModules(releases), ["Accounts", "Operations"]);
    assert.equal(formatReleaseDate("2026-12-31"), "31 December 2026");
});

function storageFixture() {
    const values = new Map<string, string>();
    return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}

test("read state persists per user and an unseen release remains new", () => {
    const storage = storageFixture();
    const first = createReleaseReadStore(() => storage);
    assert.equal(first.read(1), null);
    first.markSeen(1, "2026.12.30.1");
    const nextSession = createReleaseReadStore(() => storage);
    assert.equal(nextSession.read(1), "2026.12.30.1");
    assert.notEqual(nextSession.read(1), "2026.12.31.2");
    assert.equal(nextSession.read(2), null);
    nextSession.markSeen(2, "2026.12.31.2");
    assert.equal(first.read(2), "2026.12.31.2");
    assert.notEqual(releaseReadKey(1), releaseReadKey(2));
});

test("storage denial falls back to in-memory read state without crashing", () => {
    const store = createReleaseReadStore(() => { throw new Error("blocked"); });
    assert.equal(store.read(1), null);
    store.markSeen(1, "r1");
    assert.equal(store.read(1), "r1");
    assert.equal(store.read(2), null);
});

test("fallback takes precedence when reads work but storage writes fail", () => {
    const store = createReleaseReadStore(() => ({ getItem: () => "r1", setItem: () => { throw new Error("quota"); } }));
    store.markSeen(1, "r2");
    assert.equal(store.read(1), "r2");
});
