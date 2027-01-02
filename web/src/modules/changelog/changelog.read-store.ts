type ReadStorage = Pick<Storage, "getItem" | "setItem">;

export function releaseReadKey(userId: number): string {
    return `tms:changelog:last-seen:${userId}`;
}

// Storage is per account, with a session-only fallback if localStorage is blocked.
export function createReleaseReadStore(getStorage: () => ReadStorage) {
    const fallback = new Map<number, string>();

    return {
        read(userId: number): string | null {
            const sessionValue = fallback.get(userId);
            if (sessionValue !== undefined) return sessionValue;
            try {
                return getStorage().getItem(releaseReadKey(userId));
            } catch {
                return null;
            }
        },
        markSeen(userId: number, releaseId: string): void {
            try {
                getStorage().setItem(releaseReadKey(userId), releaseId);
                fallback.delete(userId);
            } catch {
                fallback.set(userId, releaseId);
            }
        },
    };
}
