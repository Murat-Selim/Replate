"use client";

import type { ReactNode } from "react";
import { useConnect } from "wagmi";
import { KeyRound, Loader2, Wallet } from "lucide-react";
import { useSession } from "@/lib/session";

const card = "mx-auto max-w-xl rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-8 text-center";
const button = "mt-6 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#00E36E] px-5 py-3 font-black text-[#050806] transition hover:bg-[#00FF66] disabled:opacity-50";

/** Requires a connected wallet and a sign-in (free signature). */
export default function AccountGate({ children, feature }: { children: ReactNode; feature: string }) {
    const { address, token, signIn, signingIn, error } = useSession();
    const { connect, connectors } = useConnect();

    if (!address) {
        const connector = connectors.find((entry) => entry.id === "baseAccount") || connectors[0];
        return <div className={card}><Wallet size={34} className="mx-auto text-[#00E36E]" /><h2 className="mt-4 text-2xl font-black text-white">Connect your wallet</h2><p className="mt-2 leading-7 text-[#8c9790]">{feature} is tied to your Base wallet. Your meals and conversations stay private in Replate, never onchain.</p><button className={button} onClick={() => connector && connect({ connector })}><Wallet size={18} />Connect wallet</button></div>;
    }
    if (!token) {
        return <div className={card}><KeyRound size={34} className="mx-auto text-[#00E36E]" /><h2 className="mt-4 text-2xl font-black text-white">Sign in to continue</h2><p className="mt-2 leading-7 text-[#8c9790]">Sign a message to prove this wallet is yours. It is free, sends no transaction and moves no funds.</p><button className={button} disabled={signingIn} onClick={() => signIn().catch(() => undefined)}>{signingIn ? <Loader2 size={18} className="animate-spin" /> : <KeyRound size={18} />}Sign in with wallet</button>{error && <p role="alert" className="mt-4 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>}</div>;
    }
    return <>{children}</>;
}
