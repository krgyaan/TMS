import { useCallback, useSyncExternalStore } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { LATEST_RELEASE } from "./changelog.data";
import { createReleaseReadStore, releaseReadKey } from "./changelog.read-store";

const store = createReleaseReadStore(() => window.localStorage);
const READ_EVENT = "tms:changelog:read";
const getServerSnapshot = () => null;

export function useChangelogUnread() {
    const { user } = useAuth();
    const userId = user?.id;

    const subscribe = useCallback((listener: () => void) => {
        const onStorage = (event: StorageEvent) => {
            if (userId != null && (event.key === null || event.key === releaseReadKey(userId))) listener();
        };
        window.addEventListener("storage", onStorage);
        window.addEventListener(READ_EVENT, listener);
        return () => {
            window.removeEventListener("storage", onStorage);
            window.removeEventListener(READ_EVENT, listener);
        };
    }, [userId]);

    const getSnapshot = useCallback(() => userId == null ? null : store.read(userId), [userId]);
    const lastSeen = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

    const markLatestSeen = useCallback(() => {
        if (userId == null || !LATEST_RELEASE || store.read(userId) === LATEST_RELEASE.id) return;
        store.markSeen(userId, LATEST_RELEASE.id);
        window.dispatchEvent(new Event(READ_EVENT));
    }, [userId]);

    return {
        hasUnread: userId != null && !!LATEST_RELEASE && lastSeen !== LATEST_RELEASE.id,
        markLatestSeen,
    };
}
