"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BookmarkCheck, Bookmark, Crown, Leaf, Loader2, MessageCircle, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import Shell from "@/components/Shell";
import AccountGate from "@/components/AccountGate";
import { MEAL_GROUP_META } from "@/components/MealPlateBreakdown";
import type { MealGroup } from "@/lib/intelligence";
import { deleteMeal, listMeals, updateMeal, weeklyProgress, type MealRecord, type WeeklyProgress } from "@/lib/nutrition";
import { useSession } from "@/lib/session";
import { formatDate, useBilling } from "@/lib/useBilling";

function Weekly() {
    const { authFetch } = useSession();
    const { isPlus, loading: billingLoading } = useBilling();
    const [progress, setProgress] = useState<WeeklyProgress | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!isPlus) return;
        weeklyProgress(authFetch).then(setProgress).catch((err) => setError(err instanceof Error ? err.message : "Weekly progress is unavailable."));
    }, [authFetch, isPlus]);

    if (billingLoading) return null;
    if (!isPlus) return <div className="rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6"><p className="flex items-center gap-2 font-black text-white"><Crown size={18} className="text-[#00E36E]" />Weekly progress is part of Replate Plus</p><p className="mt-2 text-sm text-[#8c9790]">See your average balance, plant variety and one focus for next week. <Link href="/plus" className="font-bold text-[#00E36E] underline">See Plus</Link></p></div>;
    if (error) return <p className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>;
    if (!progress) return <Loader2 className="mx-auto animate-spin text-[#00E36E]" />;
    const change = progress.balanceChange;
    return (
        <div className="space-y-4 rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6">
            <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">Last 7 days</p>
            <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-white/[0.03] p-4"><p className="text-xs font-bold text-[#8c9790]">Saved meals</p><p className="mt-1 text-3xl font-black text-white">{progress.current.meals}</p></div>
                <div className="rounded-2xl bg-white/[0.03] p-4"><p className="text-xs font-bold text-[#8c9790]">Avg. estimated balance</p><p className="mt-1 flex items-center gap-2 text-3xl font-black text-white">{progress.current.meals ? progress.current.averageBalance : "–"}{change !== null && change !== 0 && <span className={`flex items-center text-sm ${change > 0 ? "text-[#00E36E]" : "text-amber-300"}`}>{change > 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}{change > 0 ? "+" : ""}{change}</span>}</p></div>
                <div className="rounded-2xl bg-white/[0.03] p-4"><p className="text-xs font-bold text-[#8c9790]">Different plants</p><p className="mt-1 flex items-center gap-2 text-3xl font-black text-white"><Leaf size={20} className="text-[#00E36E]" />{progress.current.plantVariety}</p></div>
            </div>
            {progress.current.meals > 0 && <div className="flex flex-wrap gap-2 text-xs">{Object.entries(progress.current.groupCoverage).map(([group, count]) => <span key={group} className="rounded-full border border-white/10 px-3 py-1 text-white/80">{MEAL_GROUP_META[group as MealGroup]?.label ?? group}: {count}/{progress.current.meals} meals</span>)}</div>}
            <div className="rounded-2xl border border-[#00E36E]/15 bg-[#00E36E]/5 p-4"><p className="text-xs font-black uppercase tracking-wider text-[#00E36E]">Focus for next week</p><p className="mt-1 text-sm text-white/85">{progress.focus}</p></div>
            <p className="text-xs text-[#8c9790]">Based on meals you saved to your journey. All values are photo estimates.</p>
        </div>
    );
}

function Journey() {
    const { authFetch } = useSession();
    const [meals, setMeals] = useState<MealRecord[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(() => listMeals(authFetch).then(setMeals).catch((err) => setError(err instanceof Error ? err.message : "History is unavailable.")), [authFetch]);
    useEffect(() => { void load(); }, [load]);

    const toggleSaved = async (meal: MealRecord) => {
        const updated = await updateMeal(authFetch, meal.id, { saved: !meal.saved }).catch(() => null);
        if (updated) setMeals((current) => current?.map((entry) => (entry.id === updated.id ? updated : entry)) ?? null);
    };
    const remove = async (meal: MealRecord) => {
        if (!window.confirm("Delete this meal analysis? This cannot be undone.")) return;
        await deleteMeal(authFetch, meal.id).catch(() => undefined);
        setMeals((current) => current?.filter((entry) => entry.id !== meal.id) ?? null);
    };

    if (error) return <p className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>;
    if (!meals) return <Loader2 className="mx-auto animate-spin text-[#00E36E]" />;
    if (!meals.length) return <div className="rounded-3xl border border-white/5 bg-[#0c1310]/70 p-8 text-center text-[#8c9790]">No analyzed meals yet. <Link href="/meal" className="font-bold text-[#00E36E] underline">Analyze your first meal</Link></div>;
    return (
        <ul className="space-y-3">
            {meals.map((meal) => meal.result && (
                <li key={meal.id} className="flex flex-col gap-3 rounded-2xl border border-white/5 bg-[#0c1310]/90 p-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-4 sm:flex-1">
                        <span className="w-14 text-3xl font-black text-[#00E36E]">{meal.result.balanceScore}</span>
                        <div className="min-w-0">
                            <p className="truncate font-bold text-white">{meal.result.items?.slice(0, 4).map((item) => item.name).join(", ") || meal.result.insight}</p>
                            <p className="text-xs text-[#8c9790]">{formatDate(meal.createdAt)} · {meal.access === "plus" ? "Plus" : "Pay-per-meal"}{meal.corrected ? " · corrected" : ""}</p>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button onClick={() => toggleSaved(meal)} className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold ${meal.saved ? "border-[#00E36E]/30 text-[#00E36E]" : "border-white/10 text-[#8c9790]"}`}>{meal.saved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}{meal.saved ? "In journey" : "Save"}</button>
                        <Link href={`/coach?meal=${meal.id}`} className="inline-flex items-center gap-1 rounded-xl border border-white/10 px-3 py-2 text-xs font-bold text-[#8c9790] hover:text-white"><MessageCircle size={14} />Ask</Link>
                        <button onClick={() => remove(meal)} aria-label="Delete meal" className="rounded-xl border border-white/10 px-3 py-2 text-[#8c9790] hover:text-red-300"><Trash2 size={14} /></button>
                    </div>
                </li>
            ))}
        </ul>
    );
}

export default function ProgressPage() {
    return (
        <Shell>
            <div className="mx-auto max-w-4xl space-y-6 animate-fade-in-up">
                <div className="space-y-2">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">Track Progress</p>
                    <h1 className="text-3xl font-black text-white sm:text-4xl">Your week and your journey.</h1>
                </div>
                <AccountGate feature="Your meal journey">
                    <div className="space-y-8">
                        <Weekly />
                        <section className="space-y-3"><h2 className="text-xl font-black text-white">My Journey</h2><p className="text-sm text-[#8c9790]">Every meal you analyzed. Saved meals count toward weekly progress and coach context.</p><Journey /></section>
                    </div>
                </AccountGate>
            </div>
        </Shell>
    );
}
