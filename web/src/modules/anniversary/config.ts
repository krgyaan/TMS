export type AnniversaryConfig = {
    /** Master switch for the whole celebration. */
    enabled: boolean;
    garland: boolean;
    confettiButton: boolean;
    tooltip: string;
    /** Message shown while the confetti is firing, one entry per line. */
    messageLines: readonly string[];
    timezone: string;
    /** ISO-8601 instant when the celebration starts. */
    start: string;
    /** ISO-8601 instant when the celebration ends (exclusive). */
    end: string;
};

/**
 * Company anniversary celebration configuration.
 *
 * The window is defined with an explicit +05:30 offset so it is accurate in
 * Asia/Kolkata (which has no DST) regardless of the viewer's local timezone.
 * The dates are intentionally temporary: set `enabled` to false to turn the
 * celebration off completely.
 */
export const ANNIVERSARY_CONFIG: AnniversaryConfig = {
    enabled: true,
    garland: true,
    confettiButton: true,
    tooltip: "Celebrate our Anniversary!",
    messageLines: ["Happy 15th Birthday,", "Volks Energie!"],
    timezone: "Asia/Kolkata",
    start: "2026-12-16T00:00:00+05:30",
    end: "2026-12-17T00:00:00+05:30",
};

export function isAnniversaryActive(
    now: number = Date.now(),
    config: AnniversaryConfig = ANNIVERSARY_CONFIG,
): boolean {
    if (!config.enabled) return false;
    const start = Date.parse(config.start);
    const end = Date.parse(config.end);
    return now >= start && now < end;
}

/**
 * Returns the next instant at which the active state can change (start or
 * end), or null when the celebration is disabled or already over.
 */
export function getNextAnniversaryBoundary(
    now: number = Date.now(),
    config: AnniversaryConfig = ANNIVERSARY_CONFIG,
): number | null {
    if (!config.enabled) return null;
    const start = Date.parse(config.start);
    const end = Date.parse(config.end);
    if (now < start) return start;
    if (now < end) return end;
    return null;
}
