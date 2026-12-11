import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

import { useAuth } from "@/contexts/AuthContext";
import {
    buildWorkspaceSearchParams,
    getDefaultSection,
    isSectionAvailableForTab,
    needsWorkspaceNormalization,
    readStoredWorkspaceNavigation,
    resolveWorkspaceNavigation,
    writeStoredWorkspaceNavigation,
    type WorkspaceSection,
    type WorkspaceTab,
} from "./workspaceNavigation";

/**
 * URL-driven Project Workspace navigation.
 *
 * Explicit URL values win. When no `tab` is supplied, the user-scoped stored
 * preference is restored. The URL is normalized with `replace` so it always
 * describes the resolved state, while user selections use `push`.
 */
export function useProjectWorkspaceNavigation() {
    const [searchParams, setSearchParams] = useSearchParams();
    const { user, hasPermission, isLoading: isAuthLoading } = useAuth();

    const canReadRfq = hasPermission("ops.rfqs", "read");
    const userId = user?.id ?? null;

    const stored = useMemo(
        () => readStoredWorkspaceNavigation(userId),
        [userId],
    );

    const explicitTab = searchParams.get("tab");
    const explicitSection = searchParams.get("section");

    const resolution = useMemo(
        () =>
            resolveWorkspaceNavigation({
                explicitTab,
                explicitSection,
                stored,
                canReadRfq,
            }),
        [explicitTab, explicitSection, stored, canReadRfq],
    );

    // Persist only navigation, never business or financial data. Wait until
    // auth has settled so a temporarily empty permission list cannot overwrite
    // a stored RFQ preference with the fallback section.
    useEffect(() => {
        if (isAuthLoading) return;
        writeStoredWorkspaceNavigation(userId, {
            tab: resolution.tab,
            section: resolution.section ?? undefined,
        });
    }, [isAuthLoading, userId, resolution.tab, resolution.section]);

    // Automatic corrections never add history entries.
    useEffect(() => {
        if (isAuthLoading) return;
        if (!needsWorkspaceNormalization(searchParams, resolution)) return;

        const next = buildWorkspaceSearchParams(
            searchParams,
            resolution.tab,
            resolution.section,
        );
        setSearchParams(next, { replace: true });
    }, [isAuthLoading, searchParams, resolution, setSearchParams]);

    const selectTab = useCallback(
        (nextTab: WorkspaceTab) => {
            const nextSection =
                nextTab === resolution.tab
                    ? resolution.section
                    : getDefaultSection(nextTab);

            const next = buildWorkspaceSearchParams(
                searchParams,
                nextTab,
                nextSection,
            );
            if (next.toString() === searchParams.toString()) return;

            setSearchParams(next, { replace: false });
        },
        [resolution.tab, resolution.section, searchParams, setSearchParams],
    );

    const selectSection = useCallback(
        (nextSection: WorkspaceSection) => {
            if (!isSectionAvailableForTab(resolution.tab, nextSection, canReadRfq)) {
                return;
            }

            const next = buildWorkspaceSearchParams(
                searchParams,
                resolution.tab,
                nextSection,
            );
            if (next.toString() === searchParams.toString()) return;

            setSearchParams(next, { replace: false });
        },
        [resolution.tab, canReadRfq, searchParams, setSearchParams],
    );

    return {
        tab: resolution.tab,
        section: resolution.section,
        canReadRfq,
        selectTab,
        selectSection,
    };
}
