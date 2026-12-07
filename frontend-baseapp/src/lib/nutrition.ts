import type { MealAnalysis } from "@/lib/intelligence";
import { readJson } from "@/lib/session";

export const MEAL_PRICE = "0.01";

export type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export interface MealHighlights { positives: string[]; watchouts: string[]; uncertainties: string[] }
export interface MealRecord {
    id: string;
    createdAt: string;
    access: "single";
    status: string;
    note: string;
    saved: boolean;
    corrected: boolean;
    result: MealAnalysis | null;
    highlights: MealHighlights | null;
}
export interface UsageStatus { coach: { usedToday: number; dailyLimit: number }; mealPlans: { used: number; limit: number; periodDays: number } }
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

export const getUsage = async (authFetch: AuthFetch) => readJson<UsageStatus & { success: true }>(await authFetch("/api/usage"));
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
