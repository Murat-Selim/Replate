import { getDatabasePool } from "../db.js";
import { MealPaymentError } from "./meal-payment.js";
import { MEAL_GROUPS, scoreMeal, type MealAnalysisResult, type MealGroup } from "./meal-analysis.js";

export const MEAL_MODEL_VERSION = "meal-v2";

const GROUP_LABELS: Record<MealGroup, string> = {
  vegetables: "vegetables", fruit: "fruit", protein: "protein", grains: "whole grains or starch", healthy_fats: "healthy fats", processed: "processed food",
};

export interface MealHighlights { positives: string[]; watchouts: string[]; uncertainties: string[] }

/** Deterministic notes for the result screen. They describe the estimate, never a diagnosis. */
export function mealHighlights(result: MealAnalysisResult): MealHighlights {
  const share = (group: MealGroup) => result.plate?.find((entry) => entry.group === group)?.share ?? 0;
  const positives: string[] = [];
  const watchouts: string[] = [];
  const uncertainties: string[] = [];
  const produce = share("vegetables") + share("fruit");
  if (produce >= 40) positives.push("Plenty of vegetables or fruit on the plate");
  if (share("protein") >= 15) positives.push("Includes a clear protein source");
  if (share("grains") >= 15) positives.push("Includes grains or starch for steady energy");
  if (share("healthy_fats") > 0) positives.push("Has a source of healthy fats");
  if ((result.diversity?.plantCount ?? 0) >= 5) positives.push(`Good plant variety (${result.diversity.plantCount} different plants)`);
  for (const group of result.missingGroups ?? []) watchouts.push(`Little or no ${GROUP_LABELS[group]} visible`);
  if (share("processed") >= 30) watchouts.push("A large part of the plate looks processed");
  if (result.confidence < 0.8) uncertainties.push("Some foods were hard to see; check the detected list and correct it if needed");
  uncertainties.push("Portion sizes, oils, sauces and drinks cannot be measured from a photo");
  return { positives: positives.slice(0, 4), watchouts: watchouts.slice(0, 4), uncertainties };
}

export interface MealRecord {
  id: string;
  createdAt: string;
  access: "single";
  status: string;
  note: string;
  saved: boolean;
  corrected: boolean;
  result: MealAnalysisResult | null;
  highlights: MealHighlights | null;
}

export const toRecord = (row: Record<string, any>): MealRecord => ({
  id: String(row.id),
  createdAt: new Date(row.created_at).toISOString(),
  access: row.access,
  status: row.status,
  note: row.user_note ?? "",
  saved: Boolean(row.saved_to_journey),
  corrected: Boolean(row.corrected),
  result: row.result ?? null,
  highlights: row.result ? mealHighlights(row.result) : null,
});

const cleanNote = (note: unknown) => typeof note === "string" ? note.replace(/\s+/g, " ").trim().slice(0, 200) : "";

/** Links a completed pay-per-meal result to the payer's private history (idempotent per payment). */
export async function recordSingleAnalysis(input: { wallet: string; paymentIdentifier: string; imageHash: string; note: string; result: MealAnalysisResult }): Promise<string> {
  const pool = getDatabasePool();
  await pool.query(
    `INSERT INTO meal_analyses (user_wallet, image_hash, access, payment_identifier, status, attempts, user_note, result, model_version, completed_at)
     VALUES ($1, $2, 'single', $3, 'completed', 1, $4, $5, $6, NOW())
     ON CONFLICT (payment_identifier) DO NOTHING`,
    [input.wallet, input.imageHash, input.paymentIdentifier, cleanNote(input.note), input.result, MEAL_MODEL_VERSION],
  );
  const { rows } = await pool.query("SELECT id FROM meal_analyses WHERE payment_identifier = $1", [input.paymentIdentifier]);
  return String(rows[0].id);
}

export async function listMeals(wallet: string, options: { savedOnly?: boolean; limit?: number } = {}): Promise<MealRecord[]> {
  const { rows } = await getDatabasePool().query(
    `SELECT * FROM meal_analyses WHERE user_wallet = $1 AND status = 'completed' AND ($2::boolean IS FALSE OR saved_to_journey)
     ORDER BY created_at DESC LIMIT $3`,
    [wallet, Boolean(options.savedOnly), Math.min(Math.max(options.limit ?? 30, 1), 100)],
  );
  return rows.map(toRecord);
}

export async function getMeal(wallet: string, id: string): Promise<MealRecord | null> {
  if (!/^\d{1,18}$/.test(id)) return null;
  const { rows } = await getDatabasePool().query("SELECT * FROM meal_analyses WHERE id = $1 AND user_wallet = $2", [id, wallet]);
  return rows[0] ? toRecord(rows[0]) : null;
}

/**
 * User correction: remove foods that were misdetected or add ones the photo missed, then re-score.
 * The balance numbers are always recomputed by the deterministic rules, never by the model.
 */
export function correctMealResult(result: MealAnalysisResult, correction: { remove?: unknown; add?: unknown }): MealAnalysisResult {
  const remove = new Set((Array.isArray(correction.remove) ? correction.remove : []).filter((name): name is string => typeof name === "string").map((name) => name.toLowerCase()));
  const added = (Array.isArray(correction.add) ? correction.add : []).slice(0, 5).flatMap((item: Record<string, unknown>) => {
    const name = typeof item?.name === "string" ? item.name.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40) : "";
    const group = item?.group as MealGroup;
    return name && MEAL_GROUPS.includes(group) ? [{ name, group, share: 15 }] : [];
  });
  const kept = result.items.filter((item) => !remove.has(item.name.toLowerCase()))
    .map((item) => ({ name: item.name, group: item.group, share: item.share ?? 100 / Math.max(result.items.length, 1) }));
  const items = [...kept, ...added];
  if (!items.length) throw new MealPaymentError("Keep at least one food in the meal", 400, "EMPTY_MEAL");
  const plantGroups: MealGroup[] = ["vegetables", "fruit", "grains", "healthy_fats"];
  const plants = [...new Set([
    ...(result.diversity?.plants ?? []).filter((plant) => !remove.has(plant.toLowerCase())),
    ...added.filter((item) => plantGroups.includes(item.group)).map((item) => item.name),
  ])];
  const visibility = result.confidence >= 0.9 ? "clear" : result.confidence >= 0.7 ? "partial" : "unclear";
  return scoreMeal({ items, plants, colors: result.diversity?.colors ?? [], visibility, additions: {} });
}

export async function updateMeal(wallet: string, id: string, body: { saved?: unknown; note?: unknown; remove?: unknown; add?: unknown }): Promise<MealRecord | null> {
  const meal = await getMeal(wallet, id);
  if (!meal || meal.status !== "completed" || !meal.result) return null;
  const correcting = (Array.isArray(body.remove) && body.remove.length > 0) || (Array.isArray(body.add) && body.add.length > 0);
  const result = correcting ? correctMealResult(meal.result, body) : meal.result;
  const { rows } = await getDatabasePool().query(
    `UPDATE meal_analyses SET result = $3, corrected = corrected OR $4,
       saved_to_journey = COALESCE($5, saved_to_journey), user_note = COALESCE($6, user_note)
     WHERE id = $1 AND user_wallet = $2 RETURNING *`,
    [id, wallet, result, correcting, typeof body.saved === "boolean" ? body.saved : null, typeof body.note === "string" ? cleanNote(body.note) : null],
  );
  return rows[0] ? toRecord(rows[0]) : null;
}

/** Removes the meal content, including the copy kept with the payment; the payment itself stays as a financial record. */
export async function deleteMeal(wallet: string, id: string): Promise<boolean> {
  if (!/^\d{1,18}$/.test(id)) return false;
  const pool = getDatabasePool();
  const { rows } = await pool.query(
    `UPDATE meal_analyses SET result = NULL, user_note = '', saved_to_journey = FALSE, status = 'deleted', claim = NULL
     WHERE id = $1 AND user_wallet = $2 RETURNING payment_identifier`, [id, wallet],
  );
  if (!rows[0]) return false;
  if (rows[0].payment_identifier) {
    await pool.query(`UPDATE x402_payments SET source_snapshot = '{"state":"deleted"}'::jsonb WHERE payment_identifier = $1`, [rows[0].payment_identifier]);
  }
  return true;
}
