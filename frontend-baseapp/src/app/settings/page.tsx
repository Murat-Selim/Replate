"use client";

import { useEffect, useState } from "react";
import { Loader2, LogOut, Save, Trash2 } from "lucide-react";
import Shell from "@/components/Shell";
import AccountGate from "@/components/AccountGate";
import { deleteAllData, getProfile, GOAL_LABELS, PREFERENCE_LABELS, saveProfile, type NutritionProfile } from "@/lib/nutrition";
import { useSession } from "@/lib/session";

function ProfileForm() {
    const { authFetch, signOut } = useSession();
    const [profile, setProfile] = useState<NutritionProfile | null>(null);
    const [options, setOptions] = useState<{ goals: string[]; dietaryPreferences: string[] }>({ goals: [], dietaryPreferences: [] });
    const [allergyText, setAllergyText] = useState("");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        getProfile(authFetch).then(({ profile: loaded, options: loadedOptions }) => {
            setProfile(loaded);
            setOptions(loadedOptions);
            setAllergyText(loaded.allergies.join(", "));
        }).catch((err) => setError(err instanceof Error ? err.message : "Settings are unavailable."));
    }, [authFetch]);

    if (error && !profile) return <p className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>;
    if (!profile) return <Loader2 className="mx-auto animate-spin text-[#00E36E]" />;

    const save = async () => {
        setSaving(true); setMessage(null); setError(null);
        try {
            const next = await saveProfile(authFetch, { ...profile, allergies: allergyText.split(",").map((entry) => entry.trim()).filter(Boolean) });
            setProfile(next);
            setAllergyText(next.allergies.join(", "));
            setMessage("Saved.");
        } catch (err) { setError(err instanceof Error ? err.message : "Could not save."); }
        finally { setSaving(false); }
    };

    const wipe = async () => {
        if (!window.confirm("Delete all your meal analyses, coach conversations, meal plans and preferences? This cannot be undone. Payment records are kept as financial records.")) return;
        try { await deleteAllData(authFetch); setMessage("All your nutrition data was deleted."); setProfile({ goal: "balanced", dietaryPreferences: [], allergies: [], notes: "", storeCoachHistory: false }); setAllergyText(""); }
        catch (err) { setError(err instanceof Error ? err.message : "Could not delete data."); }
    };

    const togglePreference = (value: string) => setProfile({ ...profile, dietaryPreferences: profile.dietaryPreferences.includes(value) ? profile.dietaryPreferences.filter((entry) => entry !== value) : [...profile.dietaryPreferences, value] });

    return (
        <div className="space-y-6">
            <section className="space-y-5 rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6">
                <h2 className="text-xl font-black text-white">Goals & preferences</h2>
                <div><p className="text-xs font-black uppercase tracking-wider text-[#8c9790]">Main goal</p><div className="mt-2 flex flex-wrap gap-2">{options.goals.map((goal) => <button key={goal} onClick={() => setProfile({ ...profile, goal })} className={`rounded-full border px-3 py-1.5 text-sm font-bold ${profile.goal === goal ? "border-[#00E36E] bg-[#00E36E] text-[#050806]" : "border-white/10 text-white/80"}`}>{GOAL_LABELS[goal] ?? goal}</button>)}</div></div>
                <div><p className="text-xs font-black uppercase tracking-wider text-[#8c9790]">Dietary preferences</p><div className="mt-2 flex flex-wrap gap-2">{options.dietaryPreferences.map((value) => <button key={value} onClick={() => togglePreference(value)} className={`rounded-full border px-3 py-1.5 text-sm font-bold ${profile.dietaryPreferences.includes(value) ? "border-[#00E36E] bg-[#00E36E]/15 text-[#00E36E]" : "border-white/10 text-white/80"}`}>{PREFERENCE_LABELS[value] ?? value}</button>)}</div></div>
                <div><label htmlFor="allergies" className="text-xs font-black uppercase tracking-wider text-[#8c9790]">Allergies or foods to avoid (comma separated)</label><input id="allergies" value={allergyText} onChange={(event) => setAllergyText(event.target.value)} placeholder="e.g. peanuts, shellfish" className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white" /><p className="mt-1 text-xs text-[#8c9790]">The coach and meal plans avoid these, but always check ingredients yourself.</p></div>
                <div><label htmlFor="notes" className="text-xs font-black uppercase tracking-wider text-[#8c9790]">Anything else the coach should know (optional)</label><textarea id="notes" value={profile.notes} maxLength={300} onChange={(event) => setProfile({ ...profile, notes: event.target.value })} placeholder="e.g. I cook for two, I train 3x a week" className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-white" rows={3} /><p className="mt-1 text-xs text-[#8c9790]">Avoid sharing diagnoses or other sensitive health details.</p></div>
            </section>

            <section className="space-y-3 rounded-3xl border border-[#00E36E]/15 bg-[#0c1310]/90 p-6">
                <h2 className="text-xl font-black text-white">Privacy</h2>
                <label className="flex items-start gap-3 text-sm text-white/85"><input type="checkbox" checked={profile.storeCoachHistory} onChange={(event) => setProfile({ ...profile, storeCoachHistory: event.target.checked })} className="mt-1 size-4 accent-[#00E36E]" /><span>Save my AI Coach conversations so the coach remembers them. Turning this off deletes saved conversations.</span></label>
                <ul className="space-y-1 text-xs text-[#8c9790]">
                    <li>• Meal photos are sent for analysis only and are not stored; we keep a fingerprint (hash) of the photo and the analysis result.</li>
                    <li>• Meals, conversations and plans are stored privately in Replate&apos;s database, never onchain.</li>
                    <li>• Base only records your USDC payments.</li>
                </ul>
            </section>

            <div className="flex flex-wrap gap-3">
                <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-2xl bg-[#00E36E] px-5 py-3 font-black text-[#050806] disabled:opacity-50">{saving ? <Loader2 size={17} className="animate-spin" /> : <Save size={17} />}Save settings</button>
                <button onClick={signOut} className="inline-flex items-center gap-2 rounded-2xl border border-white/10 px-5 py-3 font-bold text-[#8c9790] hover:text-white"><LogOut size={17} />Sign out</button>
                <button onClick={wipe} className="inline-flex items-center gap-2 rounded-2xl border border-red-400/30 px-5 py-3 font-bold text-red-300 hover:bg-red-500/10"><Trash2 size={17} />Delete all my data</button>
            </div>
            {message && <p className="text-sm font-bold text-[#00E36E]">{message}</p>}
            {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200">{error}</p>}
        </div>
    );
}

export default function SettingsPage() {
    return (
        <Shell>
            <div className="mx-auto max-w-3xl space-y-6 animate-fade-in-up">
                <div className="space-y-2">
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-[#00E36E]">Settings</p>
                    <h1 className="text-3xl font-black text-white sm:text-4xl">Your preferences & data.</h1>
                </div>
                <AccountGate feature="Your settings"><ProfileForm /></AccountGate>
            </div>
        </Shell>
    );
}
