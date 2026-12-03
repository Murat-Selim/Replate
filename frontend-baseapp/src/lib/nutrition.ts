import { concat, encodeFunctionData, erc20Abi, isAddress, type Hex, type WalletClient } from "viem";
import { base } from "viem/chains";
import { getApiUrl } from "@/lib/api";
import { DATA_SUFFIX } from "@/lib/config";
import type { MealAnalysis } from "@/lib/intelligence";
import { readJson } from "@/lib/session";

export const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const PLUS_AMOUNT = "4990000";
export const PLUS_PRICE = "4.99";
export const MEAL_PRICE = "0.01";

export type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface MealHighlights { positives: string[]; watchouts: string[]; uncertainties: string[] }
export interface MealRecord {
    id: string;
    createdAt: string;
    access: "single" | "plus";
    status: string;
    note: string;
    saved: boolean;
    corrected: boolean;
    result: MealAnalysis | null;
    highlights: MealHighlights | null;
}
export interface Subscription { id: string; startsAt: string; endsAt: string; analysisLimit: number; analysesUsed: number; mealPlanLimit: number; mealPlansUsed: number }
export interface PlusQuote { chainId: number; asset: string; payTo: string; amount: string; price: string; periodDays: number; analysisLimit: number; mealPlanLimit: number; coachDailyLimit: number }
export interface BillingStatus { plan: "free" | "plus"; subscription: Subscription | null; paidThrough: string | null; coach: { usedToday: number; dailyLimit: number }; quote: PlusQuote }
export interface NutritionProfile { goal: string; dietaryPreferences: string[]; allergies: string[]; notes: string; storeCoachHistory: boolean; exists?: boolean }
export interface CoachMessage { id?: string; role: "user" | "assistant"; content: string; mealId?: string | null }
export interface MealPlan { id: string; createdAt: string; disclaimer: string; plan: { focus: string; days: Array<{ day: string; breakfast: string; lunch: string; dinner: string; snack: string }>; shoppingList: string[]; tips: string[] } }
export interface WeeklyProgress {
    period: { from: string; to: string };
    current: { meals: number; averageBalance: number; mostMissing: string | null; plantVariety: number; groupCoverage: Record<string, number> };
    previous: { meals: number; averageBalance: number };
    balanceChange: number | null;
    focus: string;
}

export const GOAL_LABELS: Record<string, string> = {
    balanced: "Eat more balanced meals", more_energy: "Steadier energy", weight_management: "Manage my weight",
    muscle_gain: "Support muscle gain", more_plants: "Eat more plants", less_processed: "Eat less processed food",
};
export const PREFERENCE_LABELS: Record<string, string> = {
    vegetarian: "Vegetarian", vegan: "Vegan", pescatarian: "Pescatarian", halal: "Halal", kosher: "Kosher",
    gluten_free: "Gluten-free", lactose_free: "Lactose-free", low_sugar: "Low sugar",
};

export const getBillingStatus = async (authFetch: AuthFetch) => readJson<BillingStatus & { success: true }>(await authFetch("/api/billing/status"));
export const listMeals = async (authFetch: AuthFetch, saved = false) => (await readJson<{ meals: MealRecord[] }>(await authFetch(`/api/meals?limit=50${saved ? "&saved=true" : ""}`))).meals;
export const updateMeal = async (authFetch: AuthFetch, id: string, body: { saved?: boolean; note?: string; remove?: string[]; add?: Array<{ name: string; group: string }> }) =>
    (await readJson<{ meal: MealRecord }>(await authFetch(`/api/meals/${id}`, { method: "PATCH", body: JSON.stringify(body) }))).meal;
export const deleteMeal = async (authFetch: AuthFetch, id: string) => readJson(await authFetch(`/api/meals/${id}`, { method: "DELETE" }));
export const getProfile = async (authFetch: AuthFetch) => readJson<{ profile: NutritionProfile; options: { goals: string[]; dietaryPreferences: string[] } }>(await authFetch("/api/profile"));
export const saveProfile = async (authFetch: AuthFetch, profile: NutritionProfile) => (await readJson<{ profile: NutritionProfile }>(await authFetch("/api/profile", { method: "PUT", body: JSON.stringify(profile) }))).profile;
export const deleteAllData = async (authFetch: AuthFetch) => readJson(await authFetch("/api/profile/data", { method: "DELETE" }));
export const getCoachHistory = async (authFetch: AuthFetch) => (await readJson<{ messages: CoachMessage[] }>(await authFetch("/api/coach/messages"))).messages;
export const clearCoachHistory = async (authFetch: AuthFetch) => readJson(await authFetch("/api/coach/messages", { method: "DELETE" }));
export const askCoach = async (authFetch: AuthFetch, message: string, mealId?: string | null, history: CoachMessage[] = []) =>
    readJson<{ reply: string; stored: boolean; disclaimer: string }>(await authFetch("/api/coach/message", { method: "POST", body: JSON.stringify({ message, mealId, history }) }));
export const generateMealPlan = async (authFetch: AuthFetch, focus: string) => (await readJson<{ mealPlan: MealPlan }>(await authFetch("/api/meal-plans/generate", { method: "POST", body: JSON.stringify({ focus }) }))).mealPlan;
export const latestMealPlan = async (authFetch: AuthFetch) => (await readJson<{ mealPlan: MealPlan | null }>(await authFetch("/api/meal-plans/latest"))).mealPlan;
export const weeklyProgress = async (authFetch: AuthFetch) => (await readJson<{ progress: WeeklyProgress }>(await authFetch("/api/progress/weekly"))).progress;

export async function getQuotes() {
    const response = await fetch(getApiUrl("/api/billing/quote"), { signal: AbortSignal.timeout(15000) });
    return readJson<{ plus: PlusQuote; single: { price: string } }>(response);
}

/**
 * Buys 30 days of Replate Plus with one explicit 4.99 USDC transfer on Base. Nothing renews automatically.
 * The transaction hash is kept until the server activates the membership, so a retry never pays twice.
 */
export async function buyPlus(walletClient: WalletClient, authFetch: AuthFetch, options: { smartWallet?: boolean; onPayment?: (hash: Hex) => void } = {}): Promise<Subscription> {
    const account = walletClient.account;
    if (!account) throw new Error("Connect a Base wallet first.");
    const key = `replate:plus-payment:8453:${account.address.toLowerCase()}`;
    let txHash: Hex | undefined;
    try { const saved = window.localStorage.getItem(key); if (/^0x[a-fA-F0-9]{64}$/.test(saved || "")) txHash = saved as Hex; } catch { /* Storage disabled. */ }
    if (!txHash) {
        const { plus } = await getQuotes();
        if (plus.chainId !== 8453 || plus.asset.toLowerCase() !== USDC.toLowerCase() || plus.amount !== PLUS_AMOUNT || !isAddress(plus.payTo)) {
            throw new Error("Unexpected payment details. No transaction was sent.");
        }
        if (plus.payTo.toLowerCase() === account.address.toLowerCase()) throw new Error("Use a wallet different from the payment recipient.");
        if (await walletClient.getChainId() !== 8453) await walletClient.switchChain({ id: 8453 });
        const args = [plus.payTo as Hex, BigInt(PLUS_AMOUNT)] as const;
        if (options.smartWallet) {
            const calls = await walletClient.sendCallsSync({ account, chain: base, calls: [{ to: USDC, data: concat([encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args }), DATA_SUFFIX]) }] });
            txHash = calls.receipts?.[0]?.transactionHash;
            if (!txHash) throw new Error("The wallet did not return a transaction hash. Check your wallet history before paying again.");
        } else {
            txHash = await walletClient.writeContract({ account, chain: base, address: USDC, abi: erc20Abi, functionName: "transfer", args, dataSuffix: DATA_SUFFIX });
        }
        try { window.localStorage.setItem(key, txHash); } catch { /* Keep going; the server call below is idempotent. */ }
    }
    options.onPayment?.(txHash);
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
        const response = await authFetch("/api/billing/subscription", { method: "POST", body: JSON.stringify({ txHash }) });
        const body = await response.json().catch(() => ({}));
        if (response.status === 409 && body.errorCode === "PAYMENT_PENDING") { await new Promise((resolve) => setTimeout(resolve, 3000)); continue; }
        if (response.ok && body.subscription) {
            try { window.localStorage.removeItem(key); } catch { /* ignore */ }
            return body.subscription as Subscription;
        }
        if (["PAYMENT_REVERTED", "INVALID_PAYMENT", "PAYMENT_ALREADY_USED"].includes(body.errorCode)) {
            try { window.localStorage.removeItem(key); } catch { /* ignore */ }
        }
        throw new Error(body.error || "Membership could not be activated. Retry; your payment is saved.");
    }
    throw new Error("Your payment is saved. Retry in a moment to activate Plus without paying again.");
}
