#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = "web/src/modules/changelog/changelog.releases.json";
const CATEGORIES = new Set(["feature", "improvement", "fix"]);
const SHA = /^[0-9a-f]{40}$/;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;
const RELEASE_ID = /^\d{4}\.\d{2}\.\d{2}\.\d+$/;
const labelName = label => (typeof label === "string" ? label : label?.name ?? "").toLowerCase();

function git(root, ...args) {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }).trim();
}

function sha(root, ref) {
    return git(root, "rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`);
}

// Use the actual deployment lineage, not PR creation/merge timestamps.
export function commitRange(root, fromRef, toRef) {
    if (!fromRef || !toRef) throw new Error("Both deployed and target commit refs are required.");
    const from = sha(root, fromRef);
    const to = sha(root, toRef);
    if (from === to) return { from, to, commits: [] };
    if (!git(root, "rev-list", "--first-parent", to).split("\n").includes(from)) {
        throw new Error("The previous deployment is not on the target's first-parent history. Fetch full history and reconcile the deployment refs.");
    }
    const shas = git(root, "rev-list", "--first-parent", "--reverse", `${from}..${to}`).split("\n").filter(Boolean);
    const commits = shas.map(commit => ({
        sha: commit,
        title: git(root, "show", "-s", "--format=%s", commit),
        files: git(root, "diff", "--name-only", `${commit}^1`, commit).split("\n").filter(Boolean),
    }));
    return { from, to, commits };
}

export async function associatedPulls(repository, commit, token, fetcher = fetch) {
    if (!REPOSITORY.test(repository) || !SHA.test(commit)) throw new Error("Invalid GitHub repository or commit SHA.");
    const results = [];
    // An explicit page number keeps the request confined to the GitHub API.
    for (let page = 1; page <= 100; page++) {
        const url = `https://api.github.com/repos/${repository}/commits/${commit}/pulls?per_page=100&page=${page}`;
        const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "TMS-release-notes" };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetcher(url, { headers, redirect: "error", signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw new Error(`GitHub PR lookup failed for ${commit.slice(0, 12)} (HTTP ${response.status}). Check token access or rate limits; no draft was written.`);
        const batch = await response.json();
        if (!Array.isArray(batch)) throw new Error("Unexpected GitHub PR response.");
        results.push(...batch);
        if (batch.length < 100) return results;
    }
    throw new Error("PR association pagination limit reached; review the range manually.");
}

function cleanedTitle(title) {
    const cleaned = String(title ?? "")
        .replace(/\s*\(#\d+\)\s*$/, "")
        .replace(/^(?:feat|fix|perf|refactor|chore|docs|test|build|ci|style)(?:\([^)]*\))?!?:\s*/i, "")
        .replace(/\s+/g, " ").trim();
    return cleaned ? cleaned[0].toUpperCase() + cleaned.slice(1) : "";
}

function category(title, labels) {
    const names = labels.map(labelName);
    if (names.some(name => ["bug", "fix", "bugfix", "bug fix"].includes(name)) || /^fix(?:\(|!|:)/i.test(title)) return "fix";
    if (names.some(name => ["feature", "new feature"].includes(name)) || /^feat(?:\(|!|:)/i.test(title)) return "feature";
    return "improvement";
}

function moduleName(files, title) {
    const joined = files.join("\n") + "\n" + title.toLowerCase();
    const patterns = [
        ["Warehouse", /(?:ho-warehouse|inventory|item-entry|packaging.list|warehouse)/i],
        ["Accounts", /(?:\/accounts\/|gst.checklist|tds.return|imprest|payment.instrument)/i],
        ["Tendering", /(?:\/tendering\/|tender extraction|pdf extraction)/i],
        ["HRMS", /(?:\/hrms\/|employee.onboarding)/i],
        ["CRM", /(?:\/crm\/|happy.calling)/i],
        ["Administration", /(?:\/master\/|permission|\/auth\/)/i],
        ["Operations", /(?:\/operations\/|invoice|purchase.order|work.order|e.way.bill)/i],
        ["Services", /(?:\/services\/service|amc|service.visit)/i],
    ];
    return patterns.find(([, pattern]) => pattern.test(joined))?.[0] ?? "General";
}

// Only use an explicitly authored employee-facing note from a PR body.
// Other PR prose, checklists, internal references and screenshots are never copied.
function authoredNote(body) {
    const lines = String(body ?? "").split(/\r?\n/);
    const start = lines.findIndex(line => /^##\s+Release notes\s*$/i.test(line));
    if (start === -1) return null;
    const end = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
    const section = lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
    const fields = Object.fromEntries(section.split(/\r?\n/).map(line => line.match(/^\s*(?:-\s*)?(Title|Description|Module|Category):\s*(.+)$/i)).filter(Boolean).map(([, name, value]) => [name.toLowerCase(), value.trim()]));
    return fields;
}

function isInternal(title) {
    return /^(?:chore|ci|build|docs|test|style|refactor)(?:\(|!|:)/i.test(title) || /^merge (?:branch|remote-tracking branch)/i.test(title);
}

function candidate({ source, title, files, labels = [], body }) {
    const note = authoredNote(body);
    const skip = labels.map(labelName).includes("release-note:skip");
    const technical = isInternal(title);
    const id = source.kind === "pr" ? `pr-${source.number}` : `commit-${source.sha.slice(0, 12)}`;
    return {
        source,
        decision: "pending",
        suggestion: skip || technical ? "exclude" : "include",
        reason: skip ? "PR explicitly labeled release-note:skip" : technical ? "Likely internal change; confirm whether employees need to know" : note?.description ? "Review authored release note" : "Review and write an employee-facing description",
        change: {
            id,
            category: CATEGORIES.has(note?.category?.toLowerCase()) ? note.category.toLowerCase() : category(title, labels),
            module: note?.module || moduleName(files, title),
            title: note?.title || cleanedTitle(title),
            description: note?.description || "",
        },
    };
}

export function buildCandidates(commits, associations, targetBranch) {
    const inRange = new Set(commits.map(commit => commit.sha));
    const emitted = new Set();
    const candidates = [];
    for (const commit of commits) {
        // GitHub can return open PRs or PRs merged on other branches. Only merge
        // commits actually in this range and targeting the release branch qualify.
        const merged = (associations.get(commit.sha) ?? []).filter(pr =>
            pr.merged_at && pr.base?.ref === targetBranch && inRange.has(pr.merge_commit_sha)
        );
        if (!merged.length) {
            candidates.push(candidate({ source: { kind: "commit", sha: commit.sha }, title: commit.title, files: commit.files }));
            continue;
        }
        for (const pr of merged) {
            if (emitted.has(pr.number)) continue;
            emitted.add(pr.number);
            const files = commits.filter(c => (associations.get(c.sha) ?? []).some(p => p.number === pr.number)).flatMap(c => c.files);
            candidates.push(candidate({
                source: { kind: "pr", number: pr.number, sha: pr.merge_commit_sha },
                title: pr.title, files, labels: pr.labels ?? [], body: pr.body,
            }));
        }
    }
    return candidates;
}

function validateDate(date) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Release date must be YYYY-MM-DD.");
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new Error("Invalid release date.");
}

export function nextReleaseId(date, releases) {
    validateDate(date);
    const prefix = date.replaceAll("-", ".");
    const suffix = releases.map(r => r.id).filter(id => id.startsWith(prefix + ".")).map(id => Number(id.slice(prefix.length + 1))).filter(Number.isSafeInteger);
    return `${prefix}.${Math.max(0, ...suffix) + 1}`;
}

function text(value, label, max = 500) {
    if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`${label} is required (max ${max} characters).`);
    return value.trim();
}

export function approvedRelease(draft, releases) {
    if (draft.schemaVersion !== 1 || !draft.release || !Array.isArray(draft.candidates)) throw new Error("Invalid release-note draft.");
    const { id, date, title } = draft.release;
    validateDate(date);
    if (!RELEASE_ID.test(id) || !id.startsWith(date.replaceAll("-", ".") + ".")) throw new Error("Release ID must match the release date (YYYY.MM.DD.N).");
    if (releases.some(r => r.id === id)) throw new Error(`Release ${id} already exists. Generate a new draft instead of changing historical notes.`);
    if (releases[0]?.date > date) throw new Error("Release date is earlier than the latest published entry.");
    const changes = [];
    const ids = new Set();
    for (const entry of draft.candidates) {
        if (entry.decision === "exclude") continue;
        if (entry.decision !== "include") throw new Error("Every candidate needs an explicit include or exclude decision.");
        const item = entry.change ?? {};
        const changeId = text(item.id, "Change ID", 100);
        if (ids.has(changeId)) throw new Error(`Duplicate change ID: ${changeId}`);
        ids.add(changeId);
        if (!CATEGORIES.has(item.category)) throw new Error("Invalid change category.");
        changes.push({
            id: changeId,
            category: item.category,
            module: text(item.module, "Module", 60),
            title: text(item.title, "Title", 160),
            description: text(item.description, "Employee-facing description", 1000),
        });
    }
    if (!changes.length) throw new Error("No included user-facing changes. Do not create an empty release.");
    return { id, date, title: text(title, "Release title", 160), changes };
}

function readReleases(root) {
    const releases = JSON.parse(readFileSync(resolve(root, DATA), "utf8"));
    if (!Array.isArray(releases)) throw new Error("Invalid changelog data.");
    return releases;
}

async function main() {
    const [command, ...args] = process.argv.slice(2);
    if (command === "generate") {
        const { values } = parseArgs({ args, options: {
            from: { type: "string" }, to: { type: "string", default: "HEAD" },
            date: { type: "string" }, output: { type: "string", default: "release-notes.draft.json" },
            repository: { type: "string", default: process.env.GITHUB_REPOSITORY ?? "krgyaan/TMS" },
            "target-branch": { type: "string", default: "main" },
        } });
        validateDate(values.date);
        const range = commitRange(ROOT, values.from, values.to);
        if (!range.commits.length) throw new Error("No changes between these deployment refs.");
        const associations = new Map();
        for (const commit of range.commits) {
            associations.set(commit.sha, await associatedPulls(values.repository, commit.sha, process.env.GH_TOKEN || process.env.GITHUB_TOKEN));
        }
        const date = values.date;
        const releases = readReleases(ROOT);
        const draft = {
            schemaVersion: 1,
            range: { from: range.from, to: range.to, targetBranch: values["target-branch"] },
            release: { id: nextReleaseId(date, releases), date, title: "TMS updates" },
            candidates: buildCandidates(range.commits, associations, values["target-branch"]),
        };
        // Exclusive write avoids replacing an already-reviewed draft.
        writeFileSync(resolve(values.output), JSON.stringify(draft, null, 4) + "\n", { flag: "wx" });
        console.log(`Generated ${draft.candidates.length} review candidates in ${values.output}. No changelog data changed.`);
    } else if (command === "apply") {
        const { values } = parseArgs({ args, options: { draft: { type: "string" }, approved: { type: "boolean" } } });
        if (!values.draft || !values.approved) throw new Error("Apply requires --draft <reviewed JSON> --approved.");
        const draft = JSON.parse(readFileSync(resolve(values.draft), "utf8"));
        if (!SHA.test(draft.range?.from ?? "") || !SHA.test(draft.range?.to ?? "")) throw new Error("Invalid deployment range in draft.");
        if (sha(ROOT, "HEAD") !== draft.range.to) throw new Error("HEAD differs from the reviewed target. Regenerate against the intended deployment commit.");
        const releases = readReleases(ROOT);
        const release = approvedRelease(draft, releases);
        const path = resolve(ROOT, DATA);
        const temporary = path + ".tmp";
        writeFileSync(temporary, JSON.stringify([release, ...releases], null, 4) + "\n", { flag: "wx" });
        renameSync(temporary, path);
        console.log(`Prepared release ${release.id}. Review the git diff and commit with the intended deployment. Nothing pushed or deployed.`);
    } else {
        throw new Error("Usage: release-notes.mjs generate --from <deployed-sha> --to <target-sha> --date YYYY-MM-DD | apply --draft <file> --approved");
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
