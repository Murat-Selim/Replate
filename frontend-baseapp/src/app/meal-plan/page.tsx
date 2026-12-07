"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Loader2, RefreshCw, ShoppingBasket } from "lucide-react";
import Shell from "@/components/Shell";
import AccountGate from "@/components/AccountGate";
import { generateMealPlan, latestMealPlan, type MealPlan } from "@/lib/nutrition";
import { useSession } from "@/lib/session";
import { formatDate, useUsage } from "@/lib/useUsage";

function Planner() {
    const { authFetch } = useSession();
    const { status, refresh } = useUsage();
    const [plan, setPlan] = useState<MealPlan | null>(null);
    const [focus, setFocus] = useState("");
    const [loading, setLoading] = useState(true);
    const [generating, setGenerating] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        latestMealPlan(authFetch).then((latest) => { if (active) setPlan(latest); }).catch(() => undefined).finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [authFetch]);

    const generate = async () => {
        setGenerating(true);
        setError(null);
        try { setPlan(await generateMealPlan(authFetch, focus)); void refresh(); }
        catch (err) { setError(err instanceof Error ? err.message : "The plan could not be generated."); }
        finally { setGenerating(false); }
    };

    const left = status ? Math.max(status.mealPlans.limit - status.mealPlans.used, 0) : null;

    return (
        <div className="space-y-6">
            <div className="rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6">
                <label htmlFor="plan-focus" className="text-xs font-black uppercase tracking-wider text-[#8c9790]">Anything to focus on? (optional)</label>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <input id="plan-focus" value={focus} maxLength={120} onChange={(event) => setFocus(event.target.value)} placeholder="e.g. quick lunches for work, budget-friendly" className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-[#8c9790]/60" />
                    <button onClick={generate} disabled={generating || left === 0} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#00E36E] px-5 py-3 font-black text-[#050806] disabled:opacity-40">{generating ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}{plan ? "Make a new plan" : "Create my plan"}</button>
                </div>
                <p className="mt-2 text-xs text-[#8c9790]">Uses your profile and saved meals. {left !== null ? `${left} plan${left === 1 ? "" : "s"} left in the last ${status?.mealPlans.periodDays ?? 30} days.` : ""} <Link href="/settings" className="underline">Edit preferences & allergies</Link></p>
                {error && <p role="alert" className="mt-3 rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>}
            </div>

            {loading ? <Loader2 className="mx-auto animate-spin text-[#00E36E]" /> : plan ? (
                <div className="space-y-6">
                    <div><p className="text-xs font-black uppercase tracking-wider text-[#00E36E]">This week&apos;s focus</p><p className="mt-1 text-lg font-black text-white">{plan.plan.focus}</p><p className="text-xs text-[#8c9790]">Created {formatDate(plan.createdAt)}</p></div>
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {plan.plan.days.map((day) => (
                            <div key={day.day} className="rounded-2xl border border-white/5 bg-[#0c1310]/90 p-4">
                                <p className="font-black text-[#00E36E]">{day.day}</p>
                                <dl className="mt-2 space-y-1.5 text-sm">{(["breakfast", "lunch", "dinner", "snack"] as const).filter((meal) => day[meal]).map((meal) => <div key={meal}><dt className="text-[10px] font-black uppercase tracking-wider text-[#8c9790]">{meal}</dt><dd className="text-white/85">{day[meal]}</dd></div>)}</dl>
                            </div>
                        ))}
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                        {plan.plan.shoppingList.length > 0 && <div className="rounded-2xl border border-white/5 bg-[#0c1310]/90 p-5"><p className="flex items-center gap-2 font-black text-white"><ShoppingBasket size={17} className="text-[#00E36E]" />Shopping list</p><ul className="mt-3 columns-2 gap-4 text-sm text-white/80">{plan.plan.shoppingList.map((item) => <li key={item}>• {item}</li>)}</ul></div>}
                        {plan.plan.tips.length > 0 && <div className="rounded-2xl border border-white/5 bg-[#0c1310]/90 p-5"><p className="font-black text-white">Tips</p><ul className="mt-3 space-y-2 text-sm text-white/80">{plan.plan.tips.map((tip) => <li key={tip}>• {tip}</li>)}</ul></div>}
                    </div>
                    <p className="text-xs text-[#8c9790]">{plan.disclaimer} Check ingredients against your allergies.</p>
                </div>
            ) : <div className="rounded-3xl border border-white/5 bg-[#0c1310]/70 p-8 text-center"><CalendarDays size={32} className="mx-auto text-[#00E36E]" /><p className="mt-3 text-[#8c9790]">No plan yet. Create your first 7-day plan above.</p></div>}
        </div>
    );
}

export default function MealPlanPage() {
    return (
        <Shell>
            <div className="mx-auto max-w-5xl space-y-6 animate-fade-in-up">
                <div className="space-y-2">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">Smart Meal Planning</p>
                    <h1 className="text-3xl font-black text-white sm:text-4xl">Plan your next 7 days.</h1>
                    <p className="text-[#8c9790]">Simple, realistic meals that fill the gaps in your recent plates.</p>
                </div>
                <AccountGate feature="Meal planning"><Planner /></AccountGate>
            </div>
        </Shell>
    );
}
