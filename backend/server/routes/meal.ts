import { Router, Request, Response } from "express";
import { OCRError } from "../services/ocr.js";
import { analyzeMealPhoto } from "../services/meal-analysis.js";
import { getDatabasePool } from "../db.js";
import { MealPaymentError, mealImageHash, mealPaymentInfo, runPaidMealAnalysis } from "../services/meal-payment.js";
import { mealHighlights, recordSingleAnalysis, runPlusMealAnalysis } from "../services/meal-records.js";
import { SessionError, sessionWallet } from "../services/session.js";

const router = Router();

router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });

router.get("/payment", async (_req, res) => {
  try {
    const payment = mealPaymentInfo();
    if (!process.env.OCR_API_KEY?.trim()) throw new Error("Meal analysis is not configured");
    await getDatabasePool().query("SELECT source_snapshot FROM x402_payments LIMIT 0");
    return res.json({ success: true, payment });
  } catch { return res.status(503).json({ success: false, error: "Meal analysis payments are unavailable" }); }
});

/**
 * One meal analysis. Access is either a verified 0.01 USDC Base transfer bound to the photo (txHash + payerAddress),
 * or an active Replate Plus membership of the signed-in wallet (no txHash). Retries never charge twice.
 */
export async function handleMealAnalysis(req: Request, res: Response) {
  const imageBase64 = req.body?.imageBase64;
  const note = typeof req.body?.note === "string" ? req.body.note : "";
  if (!imageBase64) return res.status(400).json({ success: false, error: "Meal image is required" });

  try {
    if (!req.body?.txHash) {
      const wallet = sessionWallet(req);
      if (!wallet) throw new MealPaymentError("Pay 0.01 USDC for this meal, or sign in with an active Replate Plus membership", 402, "PAYMENT_REQUIRED");
      const record = await runPlusMealAnalysis(wallet, { imageBase64, note }, (context) => analyzeMealPhoto(imageBase64, context));
      if (!record) return res.status(202).json({ success: true, pending: true, retryAfterMs: 3000 });
      return res.json({ success: true, data: record.result, mealId: record.id, highlights: record.highlights, access: "plus" });
    }

    const txHash = String(req.body.txHash);
    const payerAddress = String(req.body?.payerAddress || "");
    const data = await runPaidMealAnalysis({ imageBase64, txHash, payerAddress }, () => analyzeMealPhoto(imageBase64, note));
    if (!data) return res.status(202).json({ success: true, pending: true, retryAfterMs: 3000 });
    let mealId: string | null = null;
    try {
      mealId = await recordSingleAnalysis({
        wallet: payerAddress.toLowerCase(), paymentIdentifier: `base-transfer:${txHash.toLowerCase()}`,
        imageHash: mealImageHash(imageBase64), note, result: data,
      });
    } catch (error) {
      // The paid result is already kept with the payment; history linking can be retried by repeating the request.
      console.error("Meal history link failed", error instanceof Error ? error.message : error);
    }
    return res.json({ success: true, data, mealId, highlights: mealHighlights(data), access: "single" });
  } catch (error) {
    if (error instanceof MealPaymentError || error instanceof SessionError) return res.status(error.status).json({ success: false, error: error.message, errorCode: error.code });
    if (error instanceof OCRError && error.code === "OCR_INVALID_INPUT") return res.status(422).json({ success: false, error: error.message });
    console.error("Meal analysis failed", error instanceof Error ? error.message : error);
    return res.status(502).json({ success: false, error: "Meal analysis is temporarily unavailable. Retry with the same photo; you will not be charged again." });
  }
}

router.post("/", handleMealAnalysis);

export default router;
