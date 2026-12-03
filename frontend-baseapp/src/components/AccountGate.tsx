"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useConnect } from "wagmi";
import { Crown, KeyRound, Loader2, Wallet } from "lucide-react";
import { useSession } from "@/lib/session";
import { useBilling } from "@/lib/useBilling";

const card = "mx-auto max-w-xl rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-8 text-center";
const button = "mt-6 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#00E36E] px-5 py-3 font-black text-[#050806] transition hover:bg-[#00FF66] disabled:opacity-50";

/** Requires a connected wallet and a sign-in (free signature), and optionally an active Replate Plus membership. */
export default function AccountGate({ children, requirePlus = false, feature }: { children: ReactNode; requirePlus?: boolean; feature: string }) {
    const { address, token, signIn, signingIn } = useSession();
    const { connect, connectors } = useConnect();
    const { status, isPlus, loading } = useBilling();

    if (!address) {
        const connector = connectors.find((entry) => entry.id === "baseAccount") || connectors[0];
        return <div className={card}><Wallet size={34} className="mx-auto text-[#00E36E]" /><h2 className="mt-4 text-2xl font-black text-white">Connect your wallet</h2><p className="mt-2 leading-7 text-[#8c9790]">{feature} is tied to your Base wallet. Your meals and conversations stay private in Replate, never onchain.</p><button className={button} onClick={() => connector && connect({ connector })}><Wallet size={18} />Connect wallet</button></div>;
    }
    if (!token) {
        return <div className={card}><KeyRound size={34} className="mx-auto text-[#00E36E]" /><h2 className="mt-4 text-2xl font-black text-white">Sign in to continue</h2><p className="mt-2 leading-7 text-[#8c9790]">Sign a message to prove this wallet is yours. It is free, sends no transaction and moves no funds.</p><button className={button} disabled={signingIn} onClick={() => signIn().catch(() => undefined)}>{signingIn ? <Loader2 size={18} className="animate-spin" /> : <KeyRound size={18} />}Sign in with wallet</button></div>;
    }
    if (requirePlus && !isPlus) {
        if (loading || !status) return <div className={card}><Loader2 className="mx-auto animate-spin text-[#00E36E]" /></div>;
        return <div className={card}><Crown size={34} className="mx-auto text-[#00E36E]" /><h2 className="mt-4 text-2xl font-black text-white">{feature} is part of Replate Plus</h2><p className="mt-2 leading-7 text-[#8c9790]">Plus includes meal analyses (fair use {status.quote.analysisLimit} per 30 days), the AI Coach, meal plans and weekly progress for {status.quote.price} USDC per 30 days. No automatic renewal.</p><Link href="/plus" className={button}><Crown size={18} />See Replate Plus</Link></div>;
    }
    return <>{children}</>;
}
