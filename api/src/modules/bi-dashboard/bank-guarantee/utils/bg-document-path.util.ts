import { existsSync } from 'fs';
import * as path from 'path';
import { FILE_CONFIGS, LEGACY_CONTEXT_ALIASES, getFileConfig, type FileContext } from '@/modules/file-upload/config';

const UPLOADS_ROOT = () => path.join(process.cwd(), 'uploads');

const STORAGE_DIRS = Array.from(
    new Set(
        Object.values(FILE_CONFIGS)
            .map(config => config.storageDir)
            .filter((dir): dir is string => Boolean(dir)),
    ),
);

const isKnownContext = (value: string): value is FileContext =>
    Object.prototype.hasOwnProperty.call(FILE_CONFIGS, value);

/**
 * Parse a stored document value into individual path strings.
 *
 * Handles arrays, JSON-encoded strings (including double-encoded values),
 * comma-separated strings, single paths and `[object File]` markers.
 */
export function parseBgDocumentPaths(value: unknown): string[] {
    if (value === null || value === undefined) {
        return [];
    }

    if (Array.isArray(value)) {
        return value.flatMap((item) => parseBgDocumentPaths(item));
    }

    if (typeof value !== 'string') {
        return [];
    }

    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.includes('[object File]')) {
        return [];
    }

    if (trimmed.startsWith('[') || trimmed.startsWith('"')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (typeof parsed === 'string') {
                return parseBgDocumentPaths(parsed);
            }
            if (Array.isArray(parsed)) {
                return parseBgDocumentPaths(parsed);
            }
        } catch {
            // Not JSON - fall through and treat it as a raw path/string.
        }
    }

    if (trimmed.includes(',')) {
        return trimmed
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
    }

    return [trimmed];
}

/**
 * Normalize any stored document reference to the canonical relative path used
 * by the file serving endpoint (`<context>/<fileName>` or nested
 * `bi-dashboard/...` paths).
 *
 * Accepts legacy entries such as `/uploads/...`, full `/files/serve/...` URLs,
 * module storage-dir prefixes (`shared/pqr-po/...`, `operations/wo-draft/...`),
 * legacy context aliases (`draftWo`) and backslash-separated paths.
 */
export function normalizeBgDocumentPath(raw: string): string | null {
    if (typeof raw !== 'string') {
        return null;
    }

    let value = raw.trim();
    if (value.length === 0 || value.includes('[object File]')) {
        return null;
    }

    value = value.replace(/\\/g, '/');

    const lower = value.toLowerCase();
    const serveMarker = 'files/serve/';
    const serveIndex = lower.indexOf(serveMarker);

    if (serveIndex >= 0) {
        value = value.slice(serveIndex + serveMarker.length);
    } else if (lower.startsWith('uploads/')) {
        value = value.slice('uploads/'.length);
    } else if (lower.includes('/uploads/')) {
        value = value.slice(lower.indexOf('/uploads/') + '/uploads/'.length);
    } else if (/^https?:\/\//i.test(value)) {
        try {
            value = decodeURIComponent(new URL(value).pathname).replace(/^\/+/, '');
        } catch {
            return null;
        }
    }

    value = value.split(/[?#]/)[0];
    value = value.replace(/\/+/g, '/').replace(/^\/+/, '');

    while (value.startsWith('uploads/')) {
        value = value.slice('uploads/'.length);
    }

    let segments = value.split('/').filter(Boolean);
    if (segments.length === 0 || segments.includes('..')) {
        return null;
    }

    const alias = LEGACY_CONTEXT_ALIASES[segments[0]];
    if (alias) {
        segments[0] = alias;
    }

    // `shared/pqr-po/file.pdf` -> `pqr-po/file.pdf`
    // `operations/wo-draft/file.pdf` -> `wo-draft/file.pdf`
    if (
        segments.length >= 3
        && STORAGE_DIRS.includes(segments[0])
        && isKnownContext(segments[1])
    ) {
        segments = segments.slice(1);
    }

    return segments.join('/');
}

/**
 * Resolve a stored document path to an existing file under `uploads/`.
 * Returns the canonical serve path and absolute path, or null when the file
 * does not exist.
 */
export function resolveBgDocumentOnDisk(raw: string): { servePath: string; absolutePath: string } | null {
    const normalized = normalizeBgDocumentPath(raw);
    if (!normalized) {
        return null;
    }

    const uploadsRoot = UPLOADS_ROOT();
    const rootResolved = path.resolve(uploadsRoot);
    const candidates: string[] = [];
    const seen = new Set<string>();
    const pushCandidate = (candidate: string) => {
        const resolved = path.resolve(candidate);
        if (resolved === rootResolved || !resolved.startsWith(rootResolved + path.sep)) {
            return;
        }
        if (!seen.has(resolved)) {
            seen.add(resolved);
            candidates.push(resolved);
        }
    };

    if (normalized.startsWith('bi-dashboard/') || normalized.startsWith('tendering/')) {
        pushCandidate(path.join(uploadsRoot, normalized));
    }

    const context = normalized.split('/')[0];
    if (isKnownContext(context)) {
        const config = getFileConfig(context);
        const dirs = Array.from(new Set([
            config.storageDir,
            config.moduleStorageDir,
            ...STORAGE_DIRS,
        ].filter((dir): dir is string => Boolean(dir))));

        for (const dir of dirs) {
            pushCandidate(path.join(uploadsRoot, dir, normalized));
        }
    }

    pushCandidate(path.join(uploadsRoot, normalized));

    for (const candidate of candidates) {
        if (existsSync(candidate)) {
            return { servePath: normalized, absolutePath: candidate };
        }
    }

    return null;
}
