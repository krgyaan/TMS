import { ANNIVERSARY_CONFIG } from "./config";
import { AnniversaryConfettiButton } from "./AnniversaryConfettiButton";
import { AnniversaryGarland } from "./AnniversaryGarland";
import { useAnniversaryActive } from "./useAnniversaryActive";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

/**
 * Single mount point for the temporary anniversary decoration. Renders
 * nothing when the master flag is off or outside the configured IST window.
 */
export function AnniversaryCelebration() {
    const active = useAnniversaryActive();
    const prefersReducedMotion = usePrefersReducedMotion();

    if (!ANNIVERSARY_CONFIG.enabled || !active) return null;

    return (
        <>
            {ANNIVERSARY_CONFIG.garland && (
                <div className="pointer-events-none sticky top-16 z-40 h-0 w-full">
                    <AnniversaryGarland />
                </div>
            )}
            {ANNIVERSARY_CONFIG.confettiButton && !prefersReducedMotion && (
                <AnniversaryConfettiButton />
            )}
        </>
    );
}
