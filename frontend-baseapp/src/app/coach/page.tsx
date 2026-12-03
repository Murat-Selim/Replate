"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2, MessageCircle, Send, Trash2, Utensils } from "lucide-react";
import Shell from "@/components/Shell";
import AccountGate from "@/components/AccountGate";
import { askCoach, clearCoachHistory, getCoachHistory, getProfile, type CoachMessage } from "@/lib/nutrition";
import { useSession } from "@/lib/session";
import { useBilling } from "@/lib/useBilling";

const STARTERS = ["How can I make my lunches more balanced?", "What is a quick high-protein breakfast?", "I snack a lot in the evening. Any ideas?", "How do I eat more vegetables without much cooking?"];

function Coach() {
    const params = useSearchParams();
    const mealId = params.get("meal");
    const { authFetch } = useSession();
    const { status, refresh } = useBilling();
    const [messages, setMessages] = useState<CoachMessage[]>([]);
    const [stored, setStored] = useState(false);
    const [input, setInput] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const end = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const { profile } = await getProfile(authFetch);
                if (!active) return;
                setStored(profile.storeCoachHistory);
                if (profile.storeCoachHistory) setMessages(await getCoachHistory(authFetch));
            } catch { /* The coach still works without history. */ }
        })();
        return () => { active = false; };
    }, [authFetch]);

    useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages]);

    const send = async (text: string) => {
        const message = text.trim();
        if (!message || sending) return;
        setSending(true);
        setError(null);
        const history = messages.slice(-8);
        setMessages([...messages, { role: "user", content: message }]);
        setInput("");
        try {
            const answer = await askCoach(authFetch, message, mealId, history);
            setMessages((current) => [...current, { role: "assistant", content: answer.reply }]);
            void refresh();
        } catch (err) {
            setMessages((current) => current.slice(0, -1));
            setInput(message);
            setError(err instanceof Error ? err.message : "The coach could not answer right now.");
        } finally { setSending(false); }
    };

    const clear = async () => {
        await clearCoachHistory(authFetch).catch(() => undefined);
        setMessages([]);
    };

    return (
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {mealId && <div className="flex items-center gap-2 rounded-2xl border border-[#00E36E]/20 bg-[#00E36E]/5 px-4 py-3 text-sm font-bold text-white/85"><Utensils size={16} className="text-[#00E36E]" />Asking about your analyzed meal. <Link href="/coach" className="ml-auto text-xs text-[#8c9790] underline">Ask in general</Link></div>}
            <div className="min-h-[22rem] space-y-3 rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-4 sm:p-6">
                {messages.length === 0 && (
                    <div className="space-y-4 py-6 text-center">
                        <MessageCircle size={34} className="mx-auto text-[#00E36E]" />
                        <p className="text-[#8c9790]">{mealId ? "What would you like to know about this meal?" : "Ask anything about everyday eating."}</p>
                        <div className="flex flex-wrap justify-center gap-2">{(mealId ? ["How could this meal be more balanced?", "Is this a good post-workout meal?", "What would make a good dinner after this?"] : STARTERS).map((starter) => <button key={starter} onClick={() => send(starter)} className="rounded-full border border-[#00E36E]/20 px-3 py-1.5 text-sm font-bold text-white/80 hover:bg-[#00E36E]/10">{starter}</button>)}</div>
                    </div>
                )}
                {messages.map((message, index) => (
                    <div key={message.id ?? index} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                        <p className={`max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-3 text-sm leading-6 ${message.role === "user" ? "bg-[#00E36E] font-semibold text-[#050806]" : "border border-white/5 bg-white/[0.03] text-white/90"}`}>{message.content}</p>
                    </div>
                ))}
                {sending && <Loader2 className="animate-spin text-[#00E36E]" size={20} />}
                <div ref={end} />
            </div>
            {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>}
            <form onSubmit={(event) => { event.preventDefault(); void send(input); }} className="flex gap-2">
                <input value={input} maxLength={800} onChange={(event) => setInput(event.target.value)} placeholder="Ask your nutrition coach..." className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-white placeholder:text-[#8c9790]/60 focus:border-[#00E36E]/50 focus:outline-none" />
                <button disabled={sending || !input.trim()} className="rounded-2xl bg-[#00E36E] px-5 font-black text-[#050806] disabled:opacity-40" aria-label="Send"><Send size={18} /></button>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8c9790]">
                <span>{status ? `${status.coach.usedToday}/${status.coach.dailyLimit} messages today · ` : ""}{stored ? "Conversation saved privately." : "Conversation is not saved."} <Link href="/settings" className="underline">Change</Link></span>
                {stored && messages.length > 0 && <button onClick={clear} className="inline-flex items-center gap-1 hover:text-white"><Trash2 size={13} />Clear history</button>}
            </div>
            <p className="text-xs text-[#8c9790]">General wellness and nutrition education, not medical advice. For a medical condition, pregnancy or medication, talk to a doctor or registered dietitian.</p>
        </div>
    );
}

export default function CoachPage() {
    return (
        <Shell>
            <div className="mx-auto max-w-3xl space-y-6 animate-fade-in-up">
                <div className="space-y-2">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">AI Coach</p>
                    <h1 className="text-3xl font-black text-white sm:text-4xl">Ask your nutrition coach.</h1>
                    <p className="text-[#8c9790]">Answers use your goals, preferences, allergies and saved meals. Set them in <Link href="/settings" className="font-bold text-[#00E36E] underline">Settings</Link>.</p>
                </div>
                <AccountGate requirePlus feature="The AI Coach">
                    <Suspense fallback={<Loader2 className="mx-auto animate-spin text-[#00E36E]" />}><Coach /></Suspense>
                </AccountGate>
            </div>
        </Shell>
    );
}
