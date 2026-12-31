import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { applyUpdate, isUpdateAvailable, subscribeToUpdate } from "@/lib/pwa";
import { Button } from "@/components/ui/button";

export function UpdateBanner() {
    const [updateAvailable, setUpdateAvailable] = useState(isUpdateAvailable);
    const [reloading, setReloading] = useState(false);

    useEffect(() => {
        setUpdateAvailable(isUpdateAvailable());
        return subscribeToUpdate(() => setUpdateAvailable(isUpdateAvailable()));
    }, []);

    if (!updateAvailable) return null;

    const handleReload = async () => {
        if (reloading) return;
        setReloading(true);
        try {
            await applyUpdate();
        } catch {
            window.location.reload();
        }
    };

    return (
        <div
            role="status"
            className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 border-b border-primary/20 bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-md"
        >
            <span>Reload to update</span>
            <Button
                size="sm"
                variant="secondary"
                className="h-7 px-3"
                onClick={handleReload}
                disabled={reloading}
            >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Reload
            </Button>
        </div>
    );
}
