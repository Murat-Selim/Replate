import { Request, Response, Router } from "express";
import { getDatabasePool } from "../db.js";
import { buildMarketStatistics } from "../services/market-statistics.js";
import { x402Configured } from "../services/x402.js";

const router = Router();
router.get("/market", async (req: Request, res: Response) => {
  res.set("Cache-Control", "private, no-store");
  if (!x402Configured) return res.status(503).json({ success: false, error: "Market statistics payments are unavailable" });
  if (Object.keys(req.query).length) return res.status(400).json({ success: false, error: "Market statistics accepts no query parameters" });
  try {
    const data = await buildMarketStatistics(getDatabasePool());
    if (!data) return res.status(409).json({ success: false, error: "Not enough anonymous observations", errorCode: "INSUFFICIENT_MARKET_DATA" });
    return res.json({ success: true, data });
  } catch (error) {
    console.error("Market statistics failed", error instanceof Error ? error.message : error);
    return res.status(503).json({ success: false, error: "Market statistics are temporarily unavailable" });
  }
});

const soon = (_req: Request, res: Response) => res.status(501).json({
  success: false,
  status: "soon",
  message: "Signals are coming soon / Yakında.",
  errorCode: "SIGNALS_NOT_LIVE",
});

router.get("/product/:canonicalProductId", soon);
router.get("/category/:category", soon);
router.get("/merchant/:merchantId", soon);

export default router;
