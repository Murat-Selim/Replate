"use client";

import { useCallback, useEffect, useState } from "react";
import { getUsage, type UsageStatus } from "@/lib/nutrition";
import { useSession } from "@/lib/session";

/** Coach and meal plan usage of the signed-in wallet. Null when signed out. */
export function useUsage() {
    const { token, authFetch } = useSession();
    const [status, setStatus] = useState<UsageStatus | null>(null);
    const [loading, setLoading] = useState(false);

    const refresh = useCallback(async () => {
        if (!token) { setStatus(null); return; }
        setLoading(true);
        try { setStatus(await getUsage(authFetch)); }
        catch { /* Usage is informational; the API still enforces the limits. */ }
        finally { setLoading(false); }
    }, [token, authFetch]);

    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { void refresh(); }, [refresh]);

    return { status, loading, refresh };
}

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
