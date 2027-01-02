import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { approvedRelease, associatedPulls, buildCandidates, commitRange, nextReleaseId } from "./release-notes.mjs";

const a = "a".repeat(40);
const b = "b".repeat(40);
const c = "c".repeat(40);
const d = "d".repeat(40);
const pr = (overrides = {}) => ({
    number: 12, title: "feat(accounts): Export GST checklist (#12)", merged_at: "2027-01-01T12:00:00Z",
    base: { ref: "main" }, merge_commit_sha: b, labels: [], body: "", ...overrides,
});
const commits = [
    { sha: a, title: "feat: first part", files: ["web/src/modules/accounts/Gst.tsx"] },
    { sha: b, title: "feat: GST export (#12)", files: ["api/src/modules/accounts/gst.ts"] },
    { sha: c, title: "fix: PO invoice numbers", files: ["api/src/modules/operations/invoice.ts"] },
    { sha: d, title: "chore: refresh docs", files: ["README.md"] },
];

test("deduplicates merged PRs in the selected deployment range and retains direct commits", () => {
    const p = pr({ body: "## Release notes\nTitle: GST checklist exports\nDescription: Choose a reporting period.\nModule: Accounts\nCategory: improvement\n## Internal\nDo not copy this" });
    const result = buildCandidates(commits, new Map([[a, [p]], [b, [p]], [c, [pr({ number: 13, merged_at: null, merge_commit_sha: c })]], [d, [pr({ number: 14, base: { ref: "develop" }, merge_commit_sha: d })]]]), "main");
    assert.equal(result.length, 3);
    assert.deepEqual(result[0].change, { id: "pr-12", category: "improvement", module: "Accounts", title: "GST checklist exports", description: "Choose a reporting period." });
    assert.equal(result[0].source.number, 12);
    assert.equal(result[1].source.kind, "commit");
    assert.equal(result[1].change.category, "fix");
    assert.equal(result[1].change.module, "Operations");
    assert.equal(result[1].change.description, "");
    assert.equal(result[2].suggestion, "exclude");
    assert.ok(result.every(r => r.decision === "pending"));
    assert.ok(!JSON.stringify(result).includes("Do not copy this"));
});

test("ignores PRs whose merge is outside the target range and honors skip suggestions", () => {
    const outOfRange = pr({ merge_commit_sha: "e".repeat(40) });
    const skipped = pr({ labels: [{ name: "release-note:skip" }] });
    const result = buildCandidates(commits.slice(0, 2), new Map([[a, [outOfRange]], [b, [skipped]]]), "main");
    assert.equal(result[0].source.kind, "commit");
    assert.equal(result[1].suggestion, "exclude");
    assert.equal(result[1].decision, "pending");
});

test("fetches all pages and uses the token only in request headers", async () => {
    const seen = [];
    const result = await associatedPulls("krgyaan/TMS", a, "test-token", async (url, options) => {
        seen.push(url);
        assert.equal(options.headers.Authorization, "Bearer test-token");
        assert.equal(options.redirect, "error");
        return { ok: true, json: async () => seen.length === 1 ? Array.from({ length: 100 }, (_, i) => ({ number: i })) : [{ number: 100 }] };
    });
    assert.equal(result.length, 101);
    assert.equal(seen.length, 2);
    assert.ok(seen.every(url => url.startsWith("https://api.github.com/") && !url.includes("test-token")));
});

test("fails closed on GitHub error instead of silently omitting changes", async () => {
    await assert.rejects(associatedPulls("krgyaan/TMS", a, undefined, async () => ({ ok: false, status: 403 })), /HTTP 403/);
    await assert.rejects(associatedPulls("https://evil.invalid", a, undefined), /Invalid GitHub repository/);
});

const releases = [{ id: "2027.01.02.1", date: "2027-01-02", title: "Earlier release", changes: [] }];
const makeDraft = () => ({
    schemaVersion: 1, range: { from: a, to: b }, release: { id: "2027.01.02.2", date: "2027-01-02", title: "TMS updates" },
    candidates: [
        { source: { kind: "pr", number: 12 }, decision: "include", change: { id: "pr-12", category: "feature", module: "Accounts", title: "GST export", description: "Choose a date range." } },
        { source: { kind: "commit", sha: c }, decision: "exclude", change: { id: "commit-c", title: "Internal" } },
    ],
});

test("generates unique date-sequenced release IDs", () => {
    assert.equal(nextReleaseId("2027-01-02", releases), "2027.01.02.2");
    assert.equal(nextReleaseId("2027-01-03", releases), "2027.01.03.1");
    assert.throws(() => nextReleaseId("2027-02-30", releases), /Invalid release date/);
});

test("only copies reviewed employee-facing fields; preserves prior releases", () => {
    const result = approvedRelease(makeDraft(), releases);
    assert.equal(result.changes.length, 1);
    assert.deepEqual(Object.keys(result.changes[0]), ["id", "category", "module", "title", "description"]);
    assert.equal(result.changes[0].description, "Choose a date range.");
    assert.equal(releases.length, 1);
    assert.ok(!JSON.stringify(result).includes("Internal"));
});

test("requires all decisions, meaningful descriptions, valid categories, and unique release IDs", () => {
    let draft = makeDraft();
    draft.candidates[1].decision = "pending";
    assert.throws(() => approvedRelease(draft, releases), /explicit include or exclude/);
    draft = makeDraft();
    draft.candidates[0].change.description = "";
    assert.throws(() => approvedRelease(draft, releases), /Employee-facing description/);
    draft = makeDraft();
    draft.candidates[0].change.category = "chore";
    assert.throws(() => approvedRelease(draft, releases), /Invalid change category/);
    draft = makeDraft();
    draft.release.id = releases[0].id;
    assert.throws(() => approvedRelease(draft, releases), /already exists/);
    draft = makeDraft();
    draft.candidates[0].decision = "exclude";
    assert.throws(() => approvedRelease(draft, releases), /No included user-facing changes/);
});

test("walks exact first-parent history, including merge commit, but rejects side branch as deployment base", () => {
    const repo = mkdtempSync(join(tmpdir(), "tms-notes-test-"));
    const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    try {
        git("init", "-b", "main");
        git("config", "user.email", "test@example.invalid");
        git("config", "user.name", "Test");
        writeFileSync(join(repo, "base.txt"), "base");
        git("add", ".");
        git("commit", "-m", "base");
        const base = git("rev-parse", "HEAD");
        git("checkout", "-b", "feature");
        writeFileSync(join(repo, "feature.txt"), "feature");
        git("add", ".");
        git("commit", "-m", "feat: feature");
        const side = git("rev-parse", "HEAD");
        git("checkout", "main");
        writeFileSync(join(repo, "main.txt"), "main");
        git("add", ".");
        git("commit", "-m", "fix: main");
        const direct = git("rev-parse", "HEAD");
        git("merge", "--no-ff", "feature", "-m", "feat: merge feature (#1)");
        const target = git("rev-parse", "HEAD");
        const range = commitRange(repo, base, target);
        assert.deepEqual(range.commits.map(c => c.sha), [direct, target]);
        assert.deepEqual(range.commits[1].files, ["feature.txt"]);
        assert.throws(() => commitRange(repo, side, target), /not on the target's first-parent history/);
        assert.deepEqual(commitRange(repo, target, target).commits, []);
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});

test("apply command does not publish unreviewed drafts or overwrite history", () => {
    const repo = mkdtempSync(join(tmpdir(), "tms-notes-apply-"));
    const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    const data = join(repo, "web/src/modules/changelog/changelog.releases.json");
    const run = (...args) => execFileSync(process.execPath, [join(repo, "scripts/release-notes.mjs"), ...args], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    try {
        mkdirSync(join(repo, "scripts"), { recursive: true });
        mkdirSync(join(repo, "web/src/modules/changelog"), { recursive: true });
        copyFileSync(fileURLToPath(new URL("./release-notes.mjs", import.meta.url)), join(repo, "scripts/release-notes.mjs"));
        writeFileSync(data, JSON.stringify(releases));
        git("init", "-b", "main");
        git("config", "user.email", "test@example.invalid");
        git("config", "user.name", "Test");
        git("add", ".");
        git("commit", "-m", "base");
        const target = git("rev-parse", "HEAD");
        const draft = makeDraft();
        draft.range.to = target;
        writeFileSync(join(repo, "draft.json"), JSON.stringify(draft));
        assert.throws(() => run("apply", "--draft", "draft.json"), /requires --draft/);
        assert.equal(JSON.parse(readFileSync(data, "utf8")).length, 1);
        draft.range.to = b;
        writeFileSync(join(repo, "draft.json"), JSON.stringify(draft));
        assert.throws(() => run("apply", "--draft", "draft.json", "--approved"), /HEAD differs/);
        draft.range.to = target;
        writeFileSync(join(repo, "draft.json"), JSON.stringify(draft));
        run("apply", "--draft", "draft.json", "--approved");
        const published = JSON.parse(readFileSync(data, "utf8"));
        assert.equal(published[0].id, "2027.01.02.2");
        assert.deepEqual(published.slice(1), releases);
        assert.throws(() => run("apply", "--draft", "draft.json", "--approved"), /already exists/);
    } finally {
        rmSync(repo, { recursive: true, force: true });
    }
});
