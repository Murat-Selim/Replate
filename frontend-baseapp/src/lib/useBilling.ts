"use client";

import { useCallback, useEffect, useState } from "react";
import { getBillingStatus, type BillingStatus } from "@/lib/nutrition";
import { useSession } from "@/lib/session";

/** Membership state of the signed-in wallet. Free when signed out. */
export function useBilling() {
    const { token, authFetch } = useSession();
    const [status, setStatus] = useState<BillingStatus | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        if (!token) { setStatus(null); return; }
        setLoading(true);
        try { setStatus(await getBillingStatus(authFetch)); setError(null); }
        catch (err) { setError(err instanceof Error ? err.message : "Membership status is unavailable."); }
        finally { setLoading(false); }
    }, [token, authFetch]);

    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { void refresh(); }, [refresh]);

    return { status, isPlus: status?.plan === "plus", loading, error, refresh };
}

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
