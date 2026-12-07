"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useConnection, useWalletClient } from "wagmi";
import { createSiweMessage } from "viem/siwe";
import { getApiUrl } from "@/lib/api";
import { appChain } from "@/lib/network";

/**
 * Wallet sign-in for private Replate data (meal history, coach, meal plans). Signing costs nothing and moves no funds.
 * The session token is kept per wallet in localStorage and sent as a Bearer token.
 */
type SessionState = {
    address: string | null;
    token: string | null;
    signingIn: boolean;
    /** Why the last sign-in failed or the session ended; shown next to the sign-in button. */
    error: string | null;
    signIn: () => Promise<string>;
    signOut: () => void;
    authFetch: (path: string, init?: RequestInit) => Promise<Response>;
};

const SessionContext = createContext<SessionState | null>(null);
const storageKey = (address: string) => `replate:session:${address.toLowerCase()}`;

function readStored(address: string): string | null {
    try {
        const raw = window.localStorage.getItem(storageKey(address));
        if (!raw) return null;
        const { token, expiresAt } = JSON.parse(raw) as { token?: string; expiresAt?: string };
        return token && expiresAt && Date.parse(expiresAt) > Date.now() + 60000 ? token : null;
    } catch { return null; }
}

export function SessionProvider({ children }: { children: ReactNode }) {
    const { address } = useConnection();
    const { data: walletClient } = useWalletClient({ chainId: appChain.id });
    const [token, setToken] = useState<string | null>(null);
    const [signingIn, setSigningIn] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // One sign-in at a time: parallel requests wait for the same signature instead of opening new prompts.
    const pending = useRef<Promise<string> | null>(null);

    useEffect(() => {
        // Restores the saved session whenever the connected wallet changes.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setToken(address ? readStored(address) : null);
    }, [address]);

    const signIn = useCallback(async () => {
        if (!walletClient?.account || !address) throw new Error("Connect a Base wallet first.");
        const existing = readStored(address);
        if (existing) { setToken(existing); return existing; }
        if (pending.current) return pending.current;
        const account = walletClient.account;
        const run = (async () => {
            setSigningIn(true);
            setError(null);
            try {
                const nonceResponse = await fetch(getApiUrl("/api/auth/nonce"), { signal: AbortSignal.timeout(15000) });
                const nonceBody = await nonceResponse.json().catch(() => ({}));
                if (!nonceResponse.ok || !nonceBody.nonce) throw new Error(nonceBody.error || "Sign-in is unavailable right now.");
                const message = createSiweMessage({
                    address: account.address, chainId: appChain.id, domain: window.location.host, nonce: nonceBody.nonce,
                    uri: window.location.origin, version: "1", statement: "Sign in to Replate to access your private meal history and AI coach. This does not send a transaction or cost anything.",
                });
                const signature = await walletClient.signMessage({ account, message });
                const response = await fetch(getApiUrl("/api/auth/verify"), {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, signature }), signal: AbortSignal.timeout(30000),
                });
                const body = await response.json().catch(() => ({}));
                if (!response.ok || !body.token) throw new Error(body.error || "Sign-in failed.");
                try { window.localStorage.setItem(storageKey(address), JSON.stringify({ token: body.token, expiresAt: body.expiresAt })); } catch { /* Keep it in memory. */ }
                setToken(body.token);
                return body.token as string;
            } catch (err) {
                const text = err instanceof Error ? err.message : "Sign-in failed.";
                setError(/reject|denied|cancel/i.test(text) ? "Signature request was cancelled." : text);
                throw err;
            } finally {
                setSigningIn(false);
                pending.current = null;
            }
        })();
        pending.current = run;
        return run;
    }, [address, walletClient]);

    const signOut = useCallback(() => {
        if (address) try { window.localStorage.removeItem(storageKey(address)); } catch { /* Storage may be disabled. */ }
        setToken(null);
    }, [address]);

    const authFetch = useCallback(async (path: string, init: RequestInit = {}) => {
        const current = token ?? await signIn();
        const response = await fetch(getApiUrl(path), {
            ...init,
            headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers, Authorization: `Bearer ${current}` },
        });
        if (response.status === 401) {
            signOut();
            setError("Your sign-in expired or was not accepted. Please sign in again.");
        }
        return response;
    }, [token, signIn, signOut]);

    const value = useMemo(() => ({ address: address ?? null, token, signingIn, error, signIn, signOut, authFetch }), [address, token, signingIn, error, signIn, signOut, authFetch]);
    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
    const context = useContext(SessionContext);
    if (!context) throw new Error("useSession must be used inside SessionProvider");
    return context;
}

/** Reads a JSON API answer and turns failures into readable errors (keeps errorCode for UI decisions). */
export class ApiError extends Error {
    constructor(message: string, public readonly status: number, public readonly code?: string) { super(message); }
}
export async function readJson<T>(response: Response): Promise<T> {
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.success === false) throw new ApiError(body.error || "Request failed.", response.status, body.errorCode);
    return body as T;
}
