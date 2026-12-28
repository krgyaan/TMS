import { registerSW } from "virtual:pwa-register";

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Registers the production service worker and keeps already-open tabs up to
 * date. With `registerType: "autoUpdate"` the generated client reloads the
 * page once when a new worker activates; this adds periodic and
 * focus/visibility update checks so long-lived tabs notice new deployments.
 */
export function setupPwaAutoUpdate(): void {
    if (!("serviceWorker" in navigator)) return;

    registerSW({
        immediate: true,
        onRegisteredSW(_swUrl, registration) {
            if (!registration) return;

            const checkForUpdate = () => {
                if (document.visibilityState === "hidden") return;
                void registration.update().catch(() => {
                    // Best-effort: network hiccups will retry on the next check.
                });
            };

            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "visible") checkForUpdate();
            });
            window.addEventListener("focus", checkForUpdate);
            window.setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL_MS);
        },
        onRegisterError(error) {
            console.error("Service worker registration failed:", error);
        },
    });
}
