import { Router, Request, Response } from "express";
import { getUserSummary, getUserWeekReport } from "../services/contract.js";

const router = Router();

// Get user summary
router.get("/:address", async (req: Request, res: Response) => {
  try {
    const address = req.params.address as string;

    if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
      res.status(400).json({ success: false, error: "Invalid address" });
      return;
    }

    const summary = await getUserSummary(address);
    const weekReport = await getUserWeekReport(address);

    res.json({
      success: true,
      data: {
        ...summary,
        weekReport,
      },
    });
  } catch (error) {
    console.error("❌ User summary fetch failed:", error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Internal server error",
    });
  }
});

export default router;
