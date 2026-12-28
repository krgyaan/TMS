import { useEffect, useState } from "react";

import {
    getNextAnniversaryBoundary,
    isAnniversaryActive,
} from "./config";

// Browsers clamp setTimeout delays above the signed 32-bit integer limit.
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Tracks whether the anniversary celebration should currently be visible.
 * Schedules a timeout for the next start/end boundary and rechecks when the
 * tab becomes visible or focused, so already-open tabs switch off at midnight.
 */
export function useAnniversaryActive(): boolean {
    const [active, setActive] = useState(() => isAnniversaryActive());

    useEffect(() => {
        let timeoutId: number | undefined;

        const schedule = () => {
            window.clearTimeout(timeoutId);
            timeoutId = undefined;

            const now = Date.now();
            const boundary = getNextAnniversaryBoundary(now);
            if (boundary === null) return;

            const delay = Math.min(Math.max(0, boundary - now), MAX_TIMEOUT_MS);
            timeoutId = window.setTimeout(() => {
                setActive(isAnniversaryActive());
                schedule();
            }, delay);
        };

        const sync = () => {
            setActive(isAnniversaryActive());
            schedule();
        };

        schedule();
        document.addEventListener("visibilitychange", sync);
        window.addEventListener("focus", sync);

        return () => {
            window.clearTimeout(timeoutId);
            document.removeEventListener("visibilitychange", sync);
            window.removeEventListener("focus", sync);
        };
    }, []);

    return active;
}
