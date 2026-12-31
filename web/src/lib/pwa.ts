import { registerSW } from "virtual:pwa-register";

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

let updateAvailable = false;
let reloadWithReset = false;
let resetting = false;
let updateSW: ((reloadPage?: boolean) => Promise<void>) | undefined;
const updateListeners = new Set<() => void>();

function emitUpdate(): void {
    updateListeners.forEach((listener) => listener());
}

export function markUpdateAvailable(options?: { reset?: boolean }): void {
    if (options?.reset) reloadWithReset = true;
    if (updateAvailable) return;
    updateAvailable = true;
    emitUpdate();
}

export function isUpdateAvailable(): boolean {
    return updateAvailable;
}

export function subscribeToUpdate(listener: () => void): () => void {
    updateListeners.add(listener);
    return () => {
        updateListeners.delete(listener);
    };
}

export async function resetServiceWorkerAndReload(): Promise<void> {
    if (resetting) return;
    resetting = true;
    try {
        const registration = await navigator.serviceWorker?.getRegistration();
        await registration?.unregister();
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map((key) => caches.delete(key)));
    } catch {
        // Best effort — proceed to reload regardless.
    }
    window.location.reload();
}

export async function applyUpdate(): Promise<void> {
    if (reloadWithReset) {
        await resetServiceWorkerAndReload();
        return;
    }
    if (updateSW) {
        await updateSW(true);
        return;
    }
    window.location.reload();
}

/**
 * Registers the production service worker and checks for new deployments.
 * A new worker waits until `applyUpdate` is called, so open tabs show an
 * update banner instead of reloading automatically.
 */
export function setupPwaUpdate(): void {
    if (!("serviceWorker" in navigator)) return;

    updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
            markUpdateAvailable();
        },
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
