"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, PauseCircle } from "lucide-react";
import Shell from "@/components/Shell";
import { LEGACY_FEATURES } from "@/lib/navigation";

/** Receipt pages are paused in Replate 2.0; data and contracts stay intact. */
export default function LegacyGate({ children }: { children: ReactNode }) {
    if (LEGACY_FEATURES) return <>{children}</>;
    return (
        <Shell>
            <div className="mx-auto max-w-xl rounded-3xl border border-[#22D97A]/15 bg-[#131C20]/90 p-8 text-center animate-fade-in-up">
                <PauseCircle size={36} className="mx-auto text-[#22D97A]" />
                <h1 className="mt-4 text-2xl font-black text-white">This feature is paused</h1>
                <p className="mt-3 leading-7 text-[#A6B0B5]">Replate 2.0 focuses on meal analysis and AI nutrition coaching. Receipt features are paused; your earlier onchain records are unchanged.</p>
                <Link href="/meal" className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-[#22D97A] px-5 py-3 font-black text-[#0B1114] hover:bg-[#35F08C]">Analyze a meal <ArrowRight size={17} /></Link>
            </div>
        </Shell>
    );
}
