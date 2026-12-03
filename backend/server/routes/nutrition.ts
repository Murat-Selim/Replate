import { Router, type NextFunction, type Request, type Response } from "express";
import { activatePlus, billingStatus, plusQuote } from "../services/billing.js";
import { MealPaymentError, mealPaymentInfo } from "../services/meal-payment.js";
import { deleteMeal, getMeal, listMeals, updateMeal } from "../services/meal-records.js";
import {
  askCoach, clearCoachHistory, coachHistory, deleteNutritionData, DIETARY_PREFERENCES, generateMealPlan, getProfile, GOALS,
  latestMealPlan, saveProfile, weeklyProgress,
} from "../services/nutrition-coach.js";
import { NutritionLlmError } from "../services/nutrition-llm.js";
import { requireSession, SessionError } from "../services/session.js";
import { handleMealAnalysis } from "./meal.js";

/** Replate 2.0 API: billing, private meal history, AI coach, meal plans and weekly progress. Mounted at /api. */
const router = Router();
// Mounted at /api: scope the no-store header to this router's own paths so other /api routes keep their caching.
const OWN_PATHS = ["/billing", "/meals", "/profile", "/coach", "/meal-plans", "/progress"];
router.use(OWN_PATHS, (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (handler: Handler) => (req: Request, res: Response, next: NextFunction) => handler(req, res).catch(next);
const wallet = (res: Response) => res.locals.wallet as string;

router.get("/billing/quote", (_req, res) => {
  try { return res.json({ success: true, single: mealPaymentInfo(), plus: plusQuote() }); } catch {
    return res.status(503).json({ success: false, error: "Payments are unavailable" });
  }
});
router.get("/billing/status", requireSession, wrap(async (_req, res) => res.json({ success: true, ...(await billingStatus(wallet(res))) })));
router.post("/billing/subscription", requireSession, wrap(async (req, res) => {
  const subscription = await activatePlus(wallet(res), String(req.body?.txHash || ""));
  return res.json({ success: true, subscription });
}));

router.post("/meals/analyze", handleMealAnalysis);
router.get("/meals", requireSession, wrap(async (req, res) => res.json({
  success: true, meals: await listMeals(wallet(res), { savedOnly: req.query.saved === "true", limit: Number(req.query.limit) || 30 }),
})));
router.get("/meals/:id", requireSession, wrap(async (req, res) => {
  const meal = await getMeal(wallet(res), String(req.params.id));
  return meal ? res.json({ success: true, meal }) : res.status(404).json({ success: false, error: "Meal not found" });
}));
router.patch("/meals/:id", requireSession, wrap(async (req, res) => {
  const meal = await updateMeal(wallet(res), String(req.params.id), req.body ?? {});
  return meal ? res.json({ success: true, meal }) : res.status(404).json({ success: false, error: "Meal not found" });
}));
router.delete("/meals/:id", requireSession, wrap(async (req, res) => {
  const deleted = await deleteMeal(wallet(res), String(req.params.id));
  return deleted ? res.json({ success: true }) : res.status(404).json({ success: false, error: "Meal not found" });
}));

router.get("/profile", requireSession, wrap(async (_req, res) => res.json({
  success: true, profile: await getProfile(wallet(res)), options: { goals: GOALS, dietaryPreferences: DIETARY_PREFERENCES },
})));
router.put("/profile", requireSession, wrap(async (req, res) => res.json({ success: true, profile: await saveProfile(wallet(res), req.body ?? {}) })));
router.delete("/profile/data", requireSession, wrap(async (_req, res) => { await deleteNutritionData(wallet(res)); return res.json({ success: true }); }));

router.get("/coach/messages", requireSession, wrap(async (_req, res) => res.json({ success: true, messages: await coachHistory(wallet(res)) })));
router.delete("/coach/messages", requireSession, wrap(async (_req, res) => { await clearCoachHistory(wallet(res)); return res.json({ success: true }); }));
router.post("/coach/message", requireSession, wrap(async (req, res) => res.json({ success: true, ...(await askCoach(wallet(res), req.body ?? {})) })));

router.post("/meal-plans/generate", requireSession, wrap(async (req, res) => res.json({ success: true, mealPlan: await generateMealPlan(wallet(res), req.body ?? {}) })));
router.get("/meal-plans/latest", requireSession, wrap(async (_req, res) => res.json({ success: true, mealPlan: await latestMealPlan(wallet(res)) })));

router.get("/progress/weekly", requireSession, wrap(async (_req, res) => res.json({ success: true, progress: await weeklyProgress(wallet(res)) })));

router.use(OWN_PATHS, (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof MealPaymentError || error instanceof SessionError) {
    return res.status(error.status).json({ success: false, error: error.message, errorCode: error.code });
  }
  if (error instanceof NutritionLlmError) {
    return res.status(error.code === "LLM_UNAVAILABLE" ? 503 : 502).json({ success: false, error: "The AI coach is temporarily unavailable. Nothing was used from your allowance.", errorCode: error.code });
  }
  console.error("Nutrition API failed", error instanceof Error ? error.message : error);
  return res.status(500).json({ success: false, error: "Something went wrong. Please try again." });
});

export default router;
