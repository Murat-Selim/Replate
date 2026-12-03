"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, PauseCircle } from "lucide-react";
import Shell from "@/components/Shell";
import { LEGACY_FEATURES } from "@/lib/navigation";

/** Receipt, quest, leaderboard and XP pages are paused in Replate 2.0; data and contracts stay intact. */
export default function LegacyGate({ children }: { children: ReactNode }) {
    if (LEGACY_FEATURES) return <>{children}</>;
    return (
        <Shell>
            <div className="mx-auto max-w-xl rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-8 text-center animate-fade-in-up">
                <PauseCircle size={36} className="mx-auto text-[#00E36E]" />
                <h1 className="mt-4 text-2xl font-black text-white">This feature is paused</h1>
                <p className="mt-3 leading-7 text-[#8c9790]">Replate 2.0 focuses on meal analysis and AI nutrition coaching. Receipts, quests and leaderboards are paused; your earlier onchain records are unchanged.</p>
                <Link href="/meal" className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-[#00E36E] px-5 py-3 font-black text-[#050806] hover:bg-[#00FF66]">Analyze a meal <ArrowRight size={17} /></Link>
            </div>
        </Shell>
    );
}
