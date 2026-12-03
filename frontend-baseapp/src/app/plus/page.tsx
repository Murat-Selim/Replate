"use client";

import { useState } from "react";
import { useConnection, useWalletClient } from "wagmi";
import { Check, Crown, Loader2 } from "lucide-react";
import Shell from "@/components/Shell";
import AccountGate from "@/components/AccountGate";
import { appChain } from "@/lib/network";
import { buyPlus, MEAL_PRICE, PLUS_PRICE } from "@/lib/nutrition";
import { useSession } from "@/lib/session";
import { formatDate, useBilling } from "@/lib/useBilling";
import { track } from "@vercel/analytics";

function Membership() {
    const { connector } = useConnection();
    const { data: walletClient } = useWalletClient({ chainId: appChain.id });
    const { authFetch } = useSession();
    const { status, isPlus, refresh } = useBilling();
    const [confirming, setConfirming] = useState(false);
    const [paying, setPaying] = useState(false);
    const [txHash, setTxHash] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState(false);

    const pay = async () => {
        if (!walletClient) return setError("Connect a Base wallet first.");
        setConfirming(false);
        setPaying(true);
        setError(null);
        track("plus_checkout_started");
        try {
            await buyPlus(walletClient, authFetch, { smartWallet: connector?.id === "baseAccount", onPayment: setTxHash });
            setDone(true);
            track("plus_activated");
            await refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Membership could not be activated.");
        } finally { setPaying(false); }
    };

    if (!status) return <Loader2 className="mx-auto animate-spin text-[#00E36E]" />;
    const quote = status.quote;
    const sub = status.subscription;

    return (
        <div className="space-y-6">
            {isPlus && sub && (
                <div className="rounded-3xl border border-[#00E36E]/30 bg-[#00E36E]/5 p-6">
                    <p className="flex items-center gap-2 font-black text-[#00E36E]"><Crown size={18} />Plus active until {formatDate(status.paidThrough ?? sub.endsAt)}</p>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3 text-sm">
                        <div><p className="text-[#8c9790]">Meal analyses</p><p className="font-black text-white">{sub.analysesUsed} / {sub.analysisLimit} used</p></div>
                        <div><p className="text-[#8c9790]">Meal plans</p><p className="font-black text-white">{sub.mealPlansUsed} / {sub.mealPlanLimit} used</p></div>
                        <div><p className="text-[#8c9790]">Coach today</p><p className="font-black text-white">{status.coach.usedToday} / {status.coach.dailyLimit} messages</p></div>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-[#00E36E]" style={{ width: `${Math.min(100, (sub.analysesUsed / sub.analysisLimit) * 100)}%` }} /></div>
                    <p className="mt-3 text-xs text-[#8c9790]">Current period {formatDate(sub.startsAt)} – {formatDate(sub.endsAt)}. Plus does not renew automatically.</p>
                </div>
            )}

            <div className="rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6 sm:p-8">
                <p className="text-4xl font-black text-white">{quote.price} USDC <span className="text-base font-bold text-[#8c9790]">/ {quote.periodDays} days</span></p>
                <ul className="mt-5 space-y-2 text-white/85">
                    {[`Meal analyses included (fair use: ${quote.analysisLimit} per ${quote.periodDays} days)`, `AI Coach (up to ${quote.coachDailyLimit} messages a day)`, `Smart 7-day meal plans (${quote.mealPlanLimit} per period)`, "Weekly progress review", "No extra charge per analysis while active"].map((item) => <li key={item} className="flex gap-2"><Check size={18} className="shrink-0 text-[#00E36E]" />{item}</li>)}
                </ul>
                <p className="mt-4 text-sm text-[#8c9790]">One USDC transfer on Base that you approve in your wallet. No automatic renewal: when the period ends, Plus simply stops. Buying again while active adds {quote.periodDays} days after your current period. When the fair-use limit is reached you will see a message; nothing is charged silently.</p>

                {done ? <p className="mt-6 rounded-2xl border border-[#00E36E]/30 bg-[#00E36E]/10 p-4 font-black text-[#00E36E]">Replate Plus is active. Enjoy!</p> : confirming ? (
                    <div className="mt-6 rounded-2xl border border-[#00E36E]/25 bg-[#00E36E]/5 p-4">
                        <p className="font-black text-white">Pay {quote.price} USDC on Base for {quote.periodDays} days of Plus?</p>
                        <p className="mt-1 text-sm text-[#8c9790]">Your wallet will ask you to approve the transfer. Network fees may apply. Payments are not automatically refunded.</p>
                        <div className="mt-4 flex gap-2"><button onClick={pay} className="flex-1 rounded-xl bg-[#00E36E] px-4 py-3 font-black text-[#050806]">Approve in wallet</button><button onClick={() => setConfirming(false)} className="rounded-xl border border-white/10 px-4 py-3 font-bold text-[#8c9790]">Cancel</button></div>
                    </div>
                ) : (
                    <button onClick={() => (txHash ? pay() : setConfirming(true))} disabled={paying} className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#00E36E] px-5 py-4 font-black text-[#050806] hover:bg-[#00FF66] disabled:opacity-50">
                        {paying ? <Loader2 size={19} className="animate-spin" /> : <Crown size={19} />}
                        {paying ? "Activating..." : txHash ? "Retry activation · payment saved" : isPlus ? `Add ${quote.periodDays} days · ${quote.price} USDC` : `Get Plus · ${quote.price} USDC`}
                    </button>
                )}
                {txHash && <a href={`https://basescan.org/tx/${txHash}`} target="_blank" rel="noopener noreferrer" className="mt-2 block text-center text-xs text-[#00E36E] underline">View payment transaction</a>}
                {error && <p role="alert" className="mt-4 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>}
            </div>
            <p className="text-sm text-[#8c9790]">Not ready? You can analyze a single meal for {MEAL_PRICE} USDC without a membership.</p>
        </div>
    );
}

export default function PlusPage() {
    return (
        <Shell>
            <div className="mx-auto max-w-3xl space-y-6 animate-fade-in-up">
                <div className="space-y-2">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">Replate Plus</p>
                    <h1 className="text-3xl font-black text-white sm:text-4xl">Ongoing AI nutrition coaching.</h1>
                    <p className="text-[#8c9790]">Proposed launch price {PLUS_PRICE} USDC for 30 days. Payments on Base, your data offchain.</p>
                </div>
                <AccountGate feature="Replate Plus"><Membership /></AccountGate>
            </div>
        </Shell>
    );
}
