import { Router } from "express";
import { issueNonce, requireSession, SessionError, verifySignIn } from "../services/session.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });

router.get("/nonce", (_req, res) => {
  try { return res.json({ success: true, ...issueNonce() }); } catch (error) {
    const status = error instanceof SessionError ? error.status : 503;
    return res.status(status).json({ success: false, error: "Sign-in is unavailable" });
  }
});

router.post("/verify", async (req, res) => {
  try {
    const session = await verifySignIn(req.body ?? {}, typeof req.headers.origin === "string" ? req.headers.origin : undefined);
    return res.json({ success: true, ...session });
  } catch (error) {
    if (error instanceof SessionError) {
      // No message, signature or address in logs: the code is enough to tell expired nonces from rejected signatures.
      console.warn("Sign-in rejected", error.code);
      return res.status(error.status).json({ success: false, error: error.message, errorCode: error.code });
    }
    console.error("Sign-in failed", error instanceof Error ? error.message : error);
    return res.status(500).json({ success: false, error: "Sign-in failed" });
  }
});

router.get("/me", requireSession, (_req, res) => res.json({ success: true, wallet: res.locals.wallet }));

export default router;
