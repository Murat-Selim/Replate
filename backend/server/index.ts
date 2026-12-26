import express from "express";
import cors from "cors";
import helmet from "helmet";
import * as dotenv from "dotenv";
import { isAllowedFrontendOrigin, validateRuntimeConfig } from "./config.js";

import verifyReceiptRouter from "./routes/verify-receipt.js";
import confirmedReceiptRouter from "./routes/confirmed-receipt.js";
import intelligenceRouter from "./routes/intelligence.js";
import signalsRouter from "./routes/signals.js";
import userRouter from "./routes/user.js";
import metaRouter from "./routes/meta.js";
import agentDiscoveryRouter from "./routes/agent-discovery.js";
import mealRouter from "./routes/meal.js";
import authRouter from "./routes/auth.js";
import nutritionRouter from "./routes/nutrition.js";
import cronRouter from "./routes/cron.js";
import { getDatabaseStatus } from "./db.js";
import { createX402Middleware } from "./services/x402.js";


dotenv.config();
validateRuntimeConfig();

// Trigger reload dummy comment 1
const app = express();
// Vercel terminates TLS before Express; x402 must advertise the public HTTPS URL.
if (process.env.VERCEL === "1") app.set("trust proxy", 1);
const PORT = process.env.PORT || 3001;

// Middleware
app.use(helmet({ crossOriginResourcePolicy: false }));

// CORS: env'den frontend URL'lerini al (virgülle ayrılmış liste desteklenir)
// FRONTEND_URL="https://replate-app.vercel.app,http://localhost:3000"
const rawOrigins = process.env.FRONTEND_URL || "";
const allowedOrigins = rawOrigins
  ? rawOrigins.split(",").map((o) => o.trim())
  : [];

app.use(cors({
  origin: (origin, callback) => {
    // Same-origin veya sunucu-sunucu istekleri (origin yok)
    if (!origin) return callback(null, true);
    // Tanımlı liste varsa kontrol et
    if (allowedOrigins.length > 0) {
      if (isAllowedFrontendOrigin(origin, allowedOrigins)) {
        return callback(null, true);
      }
      return callback(new Error("CORS: origin not allowed"));
    }
    // FRONTEND_URL set edilmemişse tüm origin'lere izin ver (geliştirme modu)
    return callback(null, true);
  },
  credentials: true,
  exposedHeaders: ["PAYMENT-REQUIRED", "PAYMENT-RESPONSE"],
}));

// Request Logger
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

app.use(express.json({ limit: "10mb" })); // For base64 image uploads

const x402Middleware = createX402Middleware();
if (x402Middleware) app.use(x402Middleware);

// Health check & Root
app.get("/", (req, res) => {
  res.json({ status: "ok", message: "Replate API is running! 🚀" });
});

app.get("/api/health", async (_req, res) => {
  const database = await getDatabaseStatus();
  res.json({
    status: database.status === "ok" ? "ok" : "degraded",
    database: database.status,
    verifiedDataWrites: database.status === "ok" ? "enabled" : "disabled",
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use(agentDiscoveryRouter);
app.use("/api/verify-receipt", verifyReceiptRouter);
app.use("/api/receipts", confirmedReceiptRouter);
app.use("/api/intelligence", intelligenceRouter);
app.use("/api/signals", signalsRouter);
app.use("/api/analyze-meal", mealRouter);
app.use("/api/auth", authRouter);
app.use("/api", nutritionRouter);
app.use("/api/user", userRouter);
app.use("/api/meta", metaRouter);
app.use("/api/cron", cronRouter);

// Start server - only if not running on Vercel
if (process.env.NODE_ENV !== "production" || !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`🚀 Replate API server running on port ${PORT}`);
    console.log(`📋 Health check: http://localhost:${PORT}/health`);
  });
}

export default app;
