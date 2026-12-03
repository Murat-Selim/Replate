"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useConnection, useWalletClient } from "wagmi";
import { AlertTriangle, ArrowRight, BookmarkCheck, CheckCircle2, ImagePlus, Loader2, MessageCircle, Pencil, Plus, Sparkles, ThumbsUp, X } from "lucide-react";
import Shell from "@/components/Shell";
import MealPlateBreakdown, { MEAL_GROUP_META } from "@/components/MealPlateBreakdown";
import { appChain } from "@/lib/network";
import type { MealAnalysis, MealGroup } from "@/lib/intelligence";
import { requestMealAnalysis, requestPlusMealAnalysis } from "@/lib/meal-payment";
import { MEAL_PRICE, updateMeal, type MealHighlights } from "@/lib/nutrition";
import { useSession } from "@/lib/session";
import { useBilling } from "@/lib/useBilling";
import { compressImage } from "@/lib/image";
import { track } from "@vercel/analytics";

const GROUPS = Object.keys(MEAL_GROUP_META) as MealGroup[];

export default function MealPage() {
    const { connector } = useConnection();
    const { data: walletClient } = useWalletClient({ chainId: appChain.id });
    const { token, authFetch } = useSession();
    const { status, isPlus, refresh } = useBilling();
    const [paymentTxHash, setPaymentTxHash] = useState<string | null>(null);
    const [image, setImage] = useState<string | null>(null);
    const [note, setNote] = useState("");
    const [confirming, setConfirming] = useState(false);
    const [result, setResult] = useState<MealAnalysis | null>(null);
    const [highlights, setHighlights] = useState<MealHighlights | null>(null);
    const [mealId, setMealId] = useState<string | null>(null);
    const [saved, setSaved] = useState(false);
    const [editing, setEditing] = useState(false);
    const [removed, setRemoved] = useState<string[]>([]);
    const [added, setAdded] = useState<Array<{ name: string; group: MealGroup }>>([]);
    const [newFood, setNewFood] = useState("");
    const [newGroup, setNewGroup] = useState<MealGroup>("vegetables");
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const reset = () => { setResult(null); setHighlights(null); setMealId(null); setSaved(false); setEditing(false); setRemoved([]); setAdded([]); setPaymentTxHash(null); setConfirming(false); };

    const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setError(null);
        reset();
        try {
            setImage(await compressImage(file, 1280, 1280, 0.82, 700000));
        } catch (error) {
            setImage(null);
            setError(error instanceof Error ? error.message : "Meal photo could not be prepared. Choose a JPEG, PNG or WebP photo.");
        }
    };

    const analyze = async () => {
        if (!image) return setError("Add a meal photo first.");
        const plus = Boolean(token && isPlus);
        if (!plus && !walletClient) return setError("Connect a Base wallet to pay for meal analysis.");
        track("meal_analysis_started", { access: plus ? "plus" : "single" });
        setConfirming(false);
        setLoading(true);
        setError(null);
        try {
            const response = plus
                ? await requestPlusMealAnalysis(authFetch, image, note)
                : await requestMealAnalysis(walletClient!, image.split(",")[1] || image, { smartWallet: connector?.id === "baseAccount", onPayment: setPaymentTxHash, note });
            setResult(response.data);
            setHighlights(response.highlights);
            setMealId(response.mealId);
            track("meal_analysis_completed", { balance_score: Number(response.data.balanceScore), access: response.access });
            if (plus) void refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Meal analysis failed.");
        } finally {
            setLoading(false);
        }
    };

    const applyMealUpdate = async (body: Parameters<typeof updateMeal>[2]) => {
        if (!mealId) return;
        setBusy(true);
        setError(null);
        try {
            const meal = await updateMeal(authFetch, mealId, body);
            if (meal.result) setResult(meal.result);
            setHighlights(meal.highlights);
            setSaved(meal.saved);
            setEditing(false); setRemoved([]); setAdded([]);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Could not update this meal.");
        } finally { setBusy(false); }
    };

    const shareResult = () => {
        if (!result) return;
        track("meal_result_shared", { channel: "x" });
        const plate = (result.plate ?? []).slice(0, 3).map(({ group, share }) => `${MEAL_GROUP_META[group].label} ${share}%`).join(" · ");
        const shareText = `🍽️ My estimated meal balance: ${result.balanceScore}/100.\n\n${plate ? `🥗 Plate: ${plate}\n\n` : ""}💡 Next time: ${result.recommendation}\n\nAI nutrition coaching by @replateapp on @base.`;
        window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(window.location.origin)}`, "_blank", "noopener,noreferrer");
    };

    const plusActive = Boolean(token && isPlus);
    const allowance = status?.subscription ? `${status.subscription.analysisLimit - status.subscription.analysesUsed} of ${status.subscription.analysisLimit} Plus analyses left` : null;

    return (
        <Shell>
            <div className="mx-auto max-w-5xl space-y-8 animate-fade-in-up">
                <div className="space-y-2">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">Analyze Meal</p>
                    <h1 className="text-3xl font-black text-white sm:text-4xl">Understand this meal, improve the next one.</h1>
                    <p className="max-w-2xl text-[#8c9790]">Add a meal photo for an estimated balance, what went well, what to watch and one next improvement. Visual guidance only: not an exact calorie count or medical advice.</p>
                </div>

                <section className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
                    <div className="rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6 sm:p-8">
                        <label htmlFor="meal-photo" className="relative flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed border-[#00E36E]/25 bg-[#00E36E]/5 transition hover:border-[#00E36E]/50">
                            {image ? <Image src={image} alt="Meal preview" fill unoptimized className="object-cover" /> : <><ImagePlus size={42} className="text-[#00E36E]" /><span className="mt-4 font-black text-white">Take or choose a meal photo</span><span className="mt-1 text-sm text-[#8c9790]">JPEG, PNG or WebP</span></>}
                        </label>
                        <input id="meal-photo" type="file" accept="image/*" capture="environment" onChange={handleFile} disabled={loading} className="sr-only" />
                        <label className="mt-4 block text-xs font-black uppercase tracking-wider text-[#8c9790]" htmlFor="meal-note">Meal details (optional)</label>
                        <input id="meal-note" value={note} maxLength={200} disabled={loading || Boolean(result)} onChange={(event) => setNote(event.target.value)} placeholder="e.g. lentil soup with yogurt, homemade" className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-[#8c9790]/60 focus:border-[#00E36E]/50 focus:outline-none" />

                        {confirming && !plusActive ? (
                            <div className="mt-5 rounded-2xl border border-[#00E36E]/25 bg-[#00E36E]/5 p-4">
                                <p className="font-black text-white">Analyze this meal — {MEAL_PRICE} USDC on Base</p>
                                <p className="mt-1 text-sm leading-6 text-[#8c9790]">Your wallet will ask you to approve one {MEAL_PRICE} USDC transfer. Network fees may apply. If the analysis fails, retrying the same photo does not charge again.</p>
                                <div className="mt-4 flex gap-2">
                                    <button onClick={analyze} className="flex-1 rounded-xl bg-[#00E36E] px-4 py-3 font-black text-[#050806] hover:bg-[#00FF66]">Approve in wallet</button>
                                    <button onClick={() => setConfirming(false)} className="rounded-xl border border-white/10 px-4 py-3 font-bold text-[#8c9790] hover:text-white">Cancel</button>
                                </div>
                            </div>
                        ) : (
                            <button onClick={() => (plusActive || paymentTxHash ? analyze() : setConfirming(true))} disabled={!image || loading || Boolean(result)} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#00E36E] px-5 py-4 font-black text-[#050806] transition hover:bg-[#00FF66] disabled:cursor-not-allowed disabled:opacity-40">
                                {loading ? <Loader2 size={19} className="animate-spin" /> : <Sparkles size={19} />}
                                {loading ? "Analyzing..." : result ? "Analysis complete" : paymentTxHash ? "Retry analysis · payment saved" : plusActive ? "Analyze Meal · Included with Plus" : `Analyze Meal · ${MEAL_PRICE} USDC`}
                            </button>
                        )}
                        <p className="mt-3 text-center text-xs text-[#8c9790]">{plusActive ? allowance ?? "Included with your Plus membership." : <>Or <Link href="/plus" className="font-bold text-[#00E36E] underline">get Replate Plus</Link> to analyze without paying per meal.</>}</p>
                        {paymentTxHash && <a href={`https://basescan.org/tx/${paymentTxHash}`} target="_blank" rel="noopener noreferrer" className="mt-2 block text-center text-xs text-[#00E36E] underline">View payment transaction</a>}
                        {error && <p role="alert" className="mt-4 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>}
                    </div>

                    <div className="rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6 sm:p-8">
                        {result ? (
                            <div className="space-y-6">
                                <div className="flex items-end gap-3"><span className="text-7xl font-black text-[#00E36E]">{result.balanceScore}</span><span className="pb-2 text-sm font-black uppercase tracking-wider text-[#8c9790]">/ 100<br />Estimated meal balance</span></div>
                                <div className="flex items-center gap-2 text-sm font-bold text-[#00E36E]"><CheckCircle2 size={17} />{result.insight}</div>
                                {result.plate?.length ? <MealPlateBreakdown result={result} /> : null}

                                {highlights && (
                                    <div className="grid gap-3 sm:grid-cols-2">
                                        {highlights.positives.length > 0 && <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-4"><p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[#00E36E]"><ThumbsUp size={14} />What went well</p><ul className="mt-2 space-y-1 text-sm text-white/85">{highlights.positives.map((text) => <li key={text}>{text}</li>)}</ul></div>}
                                        {highlights.watchouts.length > 0 && <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-4"><p className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-300"><AlertTriangle size={14} />Worth watching</p><ul className="mt-2 space-y-1 text-sm text-white/85">{highlights.watchouts.map((text) => <li key={text}>{text}</li>)}</ul></div>}
                                    </div>
                                )}

                                <div className="rounded-2xl border border-[#00E36E]/15 bg-[#00E36E]/5 p-4"><p className="text-xs font-black uppercase tracking-wider text-[#00E36E]">One next improvement</p><p className="mt-2 text-sm leading-6 text-white/85">{result.recommendation}</p></div>

                                {editing && result.items && (
                                    <div className="space-y-3 rounded-2xl border border-white/10 p-4">
                                        <p className="text-sm font-black text-white">Correct the detected foods</p>
                                        <div className="flex flex-wrap gap-2">{result.items.map(({ name }) => { const off = removed.includes(name); return <button key={name} onClick={() => setRemoved(off ? removed.filter((entry) => entry !== name) : [...removed, name])} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-bold ${off ? "border-red-400/30 text-red-300 line-through" : "border-[#00E36E]/20 text-white/85"}`}>{name}<X size={13} /></button>; })}{added.map(({ name, group }) => <span key={name} className="rounded-full border border-[#00E36E]/40 px-3 py-1.5 text-sm font-bold text-[#00E36E]">+ {name} ({MEAL_GROUP_META[group].label})</span>)}</div>
                                        <div className="flex gap-2"><input value={newFood} maxLength={40} onChange={(event) => setNewFood(event.target.value)} placeholder="Add a food we missed" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white" /><select value={newGroup} onChange={(event) => setNewGroup(event.target.value as MealGroup)} className="rounded-xl border border-white/10 bg-black/30 px-2 text-sm text-white">{GROUPS.map((group) => <option key={group} value={group}>{MEAL_GROUP_META[group].label}</option>)}</select><button disabled={!newFood.trim() || added.length >= 5} onClick={() => { setAdded([...added, { name: newFood.trim(), group: newGroup }]); setNewFood(""); }} className="rounded-xl border border-[#00E36E]/25 px-3 text-[#00E36E] disabled:opacity-40"><Plus size={16} /></button></div>
                                        <div className="flex gap-2"><button disabled={busy || (!removed.length && !added.length)} onClick={() => applyMealUpdate({ remove: removed, add: added })} className="rounded-xl bg-[#00E36E] px-4 py-2 text-sm font-black text-[#050806] disabled:opacity-40">{busy ? "Updating..." : "Update estimate"}</button><button onClick={() => { setEditing(false); setRemoved([]); setAdded([]); }} className="rounded-xl px-4 py-2 text-sm font-bold text-[#8c9790]">Cancel</button></div>
                                    </div>
                                )}

                                {highlights?.uncertainties.length ? <ul className="space-y-1 text-xs text-[#8c9790]">{highlights.uncertainties.map((text) => <li key={text}>• {text}</li>)}</ul> : null}

                                <div className="flex flex-wrap gap-2">
                                    {mealId && <Link href={`/coach?meal=${mealId}`} className="inline-flex items-center gap-2 rounded-2xl bg-[#00E36E] px-4 py-3 text-sm font-black text-[#050806] hover:bg-[#00FF66]"><MessageCircle size={16} />Ask AI Coach about this meal</Link>}
                                    {mealId && <button disabled={busy || saved} onClick={() => applyMealUpdate({ saved: true })} className="inline-flex items-center gap-2 rounded-2xl border border-[#00E36E]/25 px-4 py-3 text-sm font-black text-[#00E36E] hover:bg-[#00E36E]/10 disabled:opacity-60"><BookmarkCheck size={16} />{saved ? "Saved to My Journey" : "Save to My Journey"}</button>}
                                    {mealId && !editing && <button onClick={() => setEditing(true)} className="inline-flex items-center gap-2 rounded-2xl border border-white/10 px-4 py-3 text-sm font-bold text-[#8c9790] hover:text-white"><Pencil size={15} />Correct foods</button>}
                                    <button onClick={shareResult} className="inline-flex items-center rounded-2xl border border-white/10 px-4 py-3 text-sm font-bold text-[#8c9790] hover:text-white">Share on X</button>
                                </div>
                                {mealId && !token && <p className="text-xs text-[#8c9790]">Saving, correcting or asking the coach asks you to sign in with your wallet (free, no transaction).</p>}
                                <button onClick={() => { reset(); setImage(null); setNote(""); }} className="text-sm font-bold text-[#8c9790] underline hover:text-white">Analyze another meal</button>
                            </div>
                        ) : (
                            <div className="flex h-full min-h-72 flex-col justify-center"><Sparkles size={32} className="text-[#00E36E]" /><h2 className="mt-5 text-2xl font-black text-white">What you get</h2><ul className="mt-3 space-y-2 leading-7 text-[#8c9790]"><li>• Estimated foods and plate balance</li><li>• What went well and what to watch</li><li>• One practical next improvement</li><li>• Correct the detection, save to your journey, ask the coach</li></ul></div>
                        )}
                    </div>
                </section>

                <div className="flex flex-wrap gap-4 text-sm font-bold text-[#8c9790]"><Link href="/progress" className="inline-flex items-center gap-2 hover:text-white">My journey & weekly progress <ArrowRight size={15} /></Link><Link href="/settings" className="inline-flex items-center gap-2 hover:text-white">Privacy & data <ArrowRight size={15} /></Link></div>
            </div>
        </Shell>
    );
}
