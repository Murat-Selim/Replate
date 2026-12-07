import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { createPublicClient, http, isAddress, type Hex } from "viem";
import { base } from "viem/chains";
import { parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { isAllowedFrontendOrigin, runtimeConfig } from "../config.js";

/**
 * Wallet sign-in for private app data. The user signs a SIWE message with a server-issued nonce;
 * the server answers with a short-lived HMAC session token. Nothing here touches funds.
 */
const NONCE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Development only: stable across `tsx watch` restarts so saved sign-ins survive code reloads.
// Production refuses to run sign-in without SESSION_SECRET (see secret()).
const devSecret = createHmac("sha256", "replate-dev-session").update(process.env.DATABASE_URL || "local").digest("hex");

export class SessionError extends Error {
  constructor(message: string, public readonly status = 401, public readonly code = "SESSION_REQUIRED") { super(message); }
}

function secret(): string {
  if (runtimeConfig.sessionSecret) return runtimeConfig.sessionSecret;
  if (runtimeConfig.isProduction) throw new SessionError("Sign-in is not configured", 503, "SESSION_UNAVAILABLE");
  return devSecret;
}

const mac = (value: string) => createHmac("sha256", secret()).update(value).digest("hex");
const sameText = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Stateless nonce: 16 random hex + 12 hex expiry + 32 hex MAC (alphanumeric, as SIWE requires). */
export function issueNonce(now = Date.now()) {
  const random = randomBytes(8).toString("hex");
  const expiry = (now + NONCE_TTL_MS).toString(16).padStart(12, "0");
  return { nonce: `${random}${expiry}${mac(`nonce:${random}${expiry}`).slice(0, 32)}`, expiresAt: new Date(now + NONCE_TTL_MS).toISOString() };
}

export function nonceIsValid(nonce: string, now = Date.now()): boolean {
  if (!/^[0-9a-f]{60}$/.test(nonce)) return false;
  const body = nonce.slice(0, 28);
  if (!sameText(nonce.slice(28), mac(`nonce:${body}`).slice(0, 32))) return false;
  return parseInt(body.slice(16), 16) > now;
}

export function issueSessionToken(wallet: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ w: wallet.toLowerCase(), exp: now + SESSION_TTL_MS })).toString("base64url");
  return { token: `${payload}.${mac(`session:${payload}`)}`, expiresAt: new Date(now + SESSION_TTL_MS).toISOString() };
}

export function readSessionToken(token: string, now = Date.now()): string | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !sameText(signature, mac(`session:${payload}`))) return null;
  try {
    const { w, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { w?: string; exp?: number };
    return typeof w === "string" && /^0x[0-9a-f]{40}$/.test(w) && typeof exp === "number" && exp > now ? w : null;
  } catch { return null; }
}

type Verifier = (args: { address: Hex; message: string; signature: Hex }) => Promise<boolean>;
let verifier: Verifier | undefined;
/** Handles EOAs, deployed smart wallets (ERC-1271) and undeployed Base Accounts (ERC-6492). */
function defaultVerifier(): Verifier {
  const client = createPublicClient({ chain: base, transport: http(runtimeConfig.rpcUrl || "https://base-rpc.publicnode.com", { timeout: 15000 }) });
  return (args) => client.verifyMessage(args);
}
export function setSignatureVerifierForTests(next: Verifier | undefined) { verifier = next; }

export async function verifySignIn(input: { message?: unknown; signature?: unknown }, origin?: string) {
  if (typeof input.message !== "string" || input.message.length > 2000 || typeof input.signature !== "string" || !/^0x[0-9a-fA-F]+$/.test(input.signature)) {
    throw new SessionError("A signed sign-in message is required", 400, "INVALID_SIGN_IN");
  }
  const fields = parseSiweMessage(input.message);
  if (!fields.address || !isAddress(fields.address) || !fields.nonce || !nonceIsValid(fields.nonce)) {
    throw new SessionError("This sign-in request expired. Please try again.", 401, "SIGN_IN_EXPIRED");
  }
  if (fields.chainId !== base.id || !validateSiweMessage({ message: fields, address: fields.address })) {
    throw new SessionError("Sign in on Base to continue", 401, "INVALID_SIGN_IN");
  }
  // In production the signed URI must be one of Replate's own frontends, so a message signed elsewhere is rejected.
  const allowed = (process.env.FRONTEND_URL || "").split(",").map((entry) => entry.trim()).filter(Boolean);
  if (allowed.length) {
    let signedOrigin = "";
    try { signedOrigin = new URL(fields.uri ?? "").origin; } catch { /* rejected below */ }
    if (!isAllowedFrontendOrigin(signedOrigin, allowed) || (origin && origin !== signedOrigin)) {
      throw new SessionError("Sign-in was requested from an unknown site", 401, "INVALID_SIGN_IN");
    }
  }
  const valid = await (verifier ??= defaultVerifier())({ address: fields.address, message: input.message, signature: input.signature as Hex })
    .catch(() => false);
  if (!valid) throw new SessionError("The wallet signature could not be verified", 401, "INVALID_SIGNATURE");
  return { wallet: fields.address.toLowerCase(), ...issueSessionToken(fields.address) };
}

export function sessionWallet(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return null;
  return readSessionToken(header.slice(7).trim()); // Throws SessionError only when sign-in is not configured.
}

/** Express guard: sets res.locals.wallet (lowercase) or answers 401. */
export function requireSession(req: Request, res: Response, next: NextFunction) {
  let wallet: string | null = null;
  try { wallet = sessionWallet(req); } catch (error) {
    if (error instanceof SessionError) return res.status(error.status).json({ success: false, error: error.message, errorCode: error.code });
  }
  if (!wallet) return res.status(401).json({ success: false, error: "Sign in with your wallet to continue", errorCode: "SESSION_REQUIRED" });
  res.locals.wallet = wallet;
  next();
}
