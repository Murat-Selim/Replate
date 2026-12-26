import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { deleteExpiredReceiptAnalyses } from "../services/receipt-staging.js";

const router = Router();
const digest = (value: string) => createHash("sha256").update(value).digest();

/** Daily Vercel cron (see vercel.json). Vercel sends CRON_SECRET as a bearer token; without the secret it stays closed. */
router.get("/cleanup", async (req, res) => {
  const secret = (process.env.CRON_SECRET || "").trim();
  if (!secret || !timingSafeEqual(digest(req.header("authorization") || ""), digest(`Bearer ${secret}`))) {
    res.status(401).json({ success: false, error: "Unauthorized" });
    return;
  }
  try {
    const deleted = await deleteExpiredReceiptAnalyses();
    console.log(`Expired receipt analyses deleted: ${deleted}`);
    res.json({ success: true, deleted });
  } catch (error) {
    console.error("Expired receipt cleanup failed:", error);
    res.status(500).json({ success: false, error: "Cleanup failed" });
  }
});

export default router;
