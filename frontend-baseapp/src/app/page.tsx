"use client";

import Link from "next/link";
import { ArrowRight, CalendarDays, Crown, Lock, MessageCircle, ShieldCheck, Sparkles, TrendingUp, Utensils, Wallet } from "lucide-react";
import Shell from "@/components/Shell";
import { MEAL_PRICE, PLUS_PRICE } from "@/lib/nutrition";
import { useSession } from "@/lib/session";
import { formatDate, useBilling } from "@/lib/useBilling";

const flow = ["Analyze Meal", "Understand", "Ask AI Coach", "Plan Next Meal", "Track Progress"];

const principles = [
    { icon: Wallet, title: "Payments on Base", text: "Pay per meal or for 30 days of Plus with USDC on Base. Every payment is one you approve in your wallet." },
    { icon: Lock, title: "Your data stays offchain", text: "Meal photos, history and coach conversations never go onchain. Delete them any time in Settings." },
    { icon: ShieldCheck, title: "Honest estimates", text: "Photo analysis is an estimate, not an exact calorie count or medical advice. You can correct what we detect." },
];

export default function Home() {
    const { token } = useSession();
    const { status, isPlus } = useBilling();

    const actions = [
        { href: "/meal", icon: Utensils, title: "Analyze Meal", badge: isPlus ? "Included with Plus" : `${MEAL_PRICE} USDC`, text: "Upload a meal photo for an estimated balance, what went well and one next improvement." },
        { href: "/coach", icon: MessageCircle, title: "Ask AI Coach", badge: "Plus", text: "Ask about a meal, a craving or your goals. Practical answers that respect your preferences and allergies." },
        { href: "/meal-plan", icon: CalendarDays, title: "My Meal Plan", badge: "Plus", text: "A realistic 7-day plan built from your recent meals, with a shopping list." },
        { href: "/progress", icon: TrendingUp, title: "Weekly Progress", badge: "Plus", text: "See your week: average balance, plant variety and the one focus for next week." },
    ];

    return (
        <Shell>
            <div className="space-y-12 pb-10">
                <section className="grid items-center gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16 lg:py-8">
                    <div className="space-y-6 animate-fade-in-up">
                        <div className="flex flex-wrap items-center gap-3">
                            <p className="text-xs font-black uppercase tracking-[0.25em] text-[#00E36E]">Replate 2.0</p>
                            <Link href="/plus" className="inline-flex items-center gap-1.5 rounded-full border border-[#00E36E]/25 bg-[#00E36E]/5 px-3 py-1 text-xs font-black text-[#00E36E]">
                                <Crown size={13} />
                                {!token ? "Free" : isPlus && status?.subscription ? `Plus active until ${formatDate(status.paidThrough ?? status.subscription.endsAt)}` : "Free"}
                            </Link>
                        </div>
                        <h1 className="max-w-3xl text-5xl font-black leading-[1.03] tracking-tight text-white sm:text-6xl">Your personal AI nutrition coach.</h1>
                        <p className="max-w-xl text-lg leading-8 text-[#8c9790]">Analyze a meal for {MEAL_PRICE} USDC, or unlock ongoing coaching, meal plans and weekly progress with Replate Plus. Payments on Base, personal wellness data offchain.</p>
                        <div className="flex flex-col gap-3 sm:flex-row">
                            <Link href="/meal" className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#00E36E] px-6 py-4 text-base font-black text-[#050806] shadow-[0_0_24px_rgba(0,227,110,0.25)] transition hover:bg-[#00FF66]"><Utensils size={20} />Analyze Meal · {isPlus ? "Included" : `${MEAL_PRICE} USDC`}<ArrowRight size={18} /></Link>
                            {!isPlus && <Link href="/plus" className="inline-flex items-center justify-center gap-2 rounded-2xl border border-[#00E36E]/25 bg-[#00E36E]/5 px-6 py-4 text-base font-black text-[#00E36E] transition hover:bg-[#00E36E]/10"><Crown size={20} />Replate Plus · {PLUS_PRICE} USDC / 30 days</Link>}
                        </div>
                    </div>
                    <div className="relative animate-fade-in-up-delay-1">
                        <div className="absolute inset-10 rounded-full bg-[#00E36E]/10 blur-[90px]" />
                        <div className="relative rounded-[2rem] border border-[#00E36E]/20 bg-[#0c1310]/90 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.45)]">
                            <p className="text-xs font-black uppercase tracking-[0.18em] text-[#8c9790]">Example result</p>
                            <div className="mt-4 flex items-end gap-3"><span className="text-6xl font-black text-[#00E36E]">78</span><span className="pb-2 text-xs font-black uppercase tracking-wider text-[#8c9790]">/ 100<br />Estimated meal balance</span></div>
                            <div className="mt-5 space-y-2 text-sm">
                                <p className="rounded-xl bg-white/[0.03] p-3 text-white/85"><span className="font-black text-[#00E36E]">+</span> Plenty of vegetables, clear protein source</p>
                                <p className="rounded-xl bg-white/[0.03] p-3 text-white/85"><span className="font-black text-amber-300">!</span> Little whole grain or starch visible</p>
                                <p className="rounded-xl border border-[#00E36E]/15 bg-[#00E36E]/5 p-3 text-white/85"><span className="font-black text-[#00E36E]">Next:</span> add a slice of whole-grain bread or some bulgur.</p>
                            </div>
                            <p className="mt-4 text-xs text-[#8c9790]">Sample only. Real results come from your own photo.</p>
                        </div>
                    </div>
                </section>

                <section className="grid gap-4 md:grid-cols-2">
                    {actions.map(({ href, icon: Icon, title, badge, text }) => (
                        <Link key={href} href={href} className="group rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6 transition hover:-translate-y-1 hover:border-[#00E36E]/35">
                            <div className="mb-5 flex items-center justify-between"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#00E36E]/10 text-[#00E36E]"><Icon size={24} /></div><span className="rounded-full border border-[#00E36E]/20 px-3 py-1 text-xs font-black text-[#00E36E]">{badge}</span></div>
                            <h2 className="text-2xl font-black text-white">{title}</h2>
                            <p className="mt-2 max-w-md leading-7 text-[#8c9790]">{text}</p>
                            <span className="mt-5 inline-flex items-center gap-2 text-sm font-black text-[#00E36E]">Open <ArrowRight size={16} className="transition group-hover:translate-x-1" /></span>
                        </Link>
                    ))}
                </section>

                <section className="rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/70 p-6 sm:p-8">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">How it works</p>
                    <div className="mt-5 grid gap-3 sm:grid-cols-5">
                        {flow.map((step, index) => <div key={step} className="rounded-2xl border border-white/5 bg-white/[0.02] p-4"><span className="text-xs font-black text-[#00E36E]">0{index + 1}</span><h3 className="mt-2 font-black text-white">{step}</h3></div>)}
                    </div>
                </section>

                <section className="grid gap-4 md:grid-cols-3">
                    {principles.map(({ icon: Icon, title, text }) => <div key={title} className="rounded-2xl border border-white/5 bg-[#0c1310]/70 p-5"><Icon className="text-[#00E36E]" size={20} /><h3 className="mt-4 font-black text-white">{title}</h3><p className="mt-1 text-sm leading-6 text-[#8c9790]">{text}</p></div>)}
                </section>
                <p className="flex items-center gap-2 text-xs text-[#8c9790]"><Sparkles size={14} className="text-[#00E36E]" />Replate offers general wellness and nutrition education. It does not diagnose or treat any condition.</p>
            </div>
        </Shell>
    );
}
