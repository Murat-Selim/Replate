/** Chat calls for meal photos and the coach: Boundless first, Doubleword as backup. Never logs prompts, photos, answers or keys. */
import { fetchWithX402, isWalletKey, X402PaymentError } from "./boundless-x402.js";

interface Provider {
  name: string;
  model: string;
  extra?: Record<string, unknown>;
  send: (body: string, signal: AbortSignal) => Promise<Response>;
}

export interface ChatRequest {
  messages: unknown[];
  maxTokens: number;
  temperature: number;
  /** Set only for paid meal analyses: their 0.01 USDC fee lands in the server wallet, which then pays Boundless over x402. */
  payFromMealFee?: boolean;
  /** Longest wait for the first provider while a backup is still available. */
  primaryTimeoutMs: number;
  /** Longest wait for all attempts together. */
  totalTimeoutMs: number;
}

const sendWithKey = (url: string, apiKey: string): Provider["send"] => (body, signal) => fetch(url, {
  method: "POST", redirect: "error", signal, headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body,
});

/**
 * Configured providers in the order they are tried. Read per call so a missing key simply skips that provider.
 * Boundless uses its API key when there is one. Without it, meal analyses pay Boundless per request from the wallet
 * that receives the meal fee (the contract's devWallet, same key as VALIDATOR_PRIVATE_KEY); free features never spend from it.
 */
function providers(payFromMealFee = false): Provider[] {
  const boundlessKey = process.env.BOUNDLESS_API_KEY?.trim();
  const walletKey = (process.env.VALIDATOR_PRIVATE_KEY || process.env.PRIVATE_KEY || "").trim();
  const doublewordKey = process.env.OCR_API_KEY?.trim();
  const list: Provider[] = [];
  if (boundlessKey) {
    list.push({ name: "Boundless", model: "qwen/qwen4-35b-a3b", send: sendWithKey("https://api.inference.boundless.network/v1/chat/completions", boundlessKey) });
  } else if (payFromMealFee && isWalletKey(walletKey)) {
    list.push({ name: "Boundless x402", model: "qwen/qwen4-35b-a3b", send: (body, signal) => fetchWithX402(body, walletKey, signal) });
  }
  if (doublewordKey) {
    list.push({ name: "Doubleword", model: "Qwen/Qwen4-35B-A3B-FP8", extra: { service_tier: "priority" }, send: sendWithKey("https://api.doubleword.ai/v1/chat/completions", doublewordKey) });
  }
  return list;
}

export const isAiConfigured = (options: Pick<ChatRequest, "payFromMealFee"> = {}) => providers(options.payFromMealFee).length > 0;

async function callProvider(provider: Provider, request: ChatRequest, timeoutMs: number): Promise<string> {
  const response = await provider.send(JSON.stringify({
    model: provider.model, reasoning_effort: "none", temperature: request.temperature, max_tokens: request.maxTokens,
    stream: false, ...provider.extra, messages: request.messages,
  }), AbortSignal.timeout(timeoutMs));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json() as { choices?: Array<{ finish_reason?: string; message?: { content?: string } }> };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (data.choices?.[0]?.finish_reason !== "stop" || !content) throw new Error("incomplete answer");
  return content;
}

/** Returns the first complete answer; throws when every configured provider fails. */
export async function completeChat(request: ChatRequest): Promise<string> {
  const available = providers(request.payFromMealFee);
  if (!available.length) throw new Error("No AI provider is configured");
  const deadline = Date.now() + request.totalTimeoutMs;
  const failures: string[] = [];
  for (const [index, provider] of available.entries()) {
    const remaining = Math.max(deadline - Date.now(), 1);
    const isLast = index === available.length - 1;
    try {
      return await callProvider(provider, request, isLast ? remaining : Math.min(request.primaryTimeoutMs, remaining));
    } catch (error) {
      // Only the status or error type: provider error bodies can echo user content.
      const reason = error instanceof Error ? (error instanceof X402PaymentError || /^(HTTP \d+|incomplete answer)$/.test(error.message) ? error.message : error.name) : "unknown error";
      failures.push(`${provider.name}: ${reason}`);
      console.warn(`AI provider ${provider.name} failed (${reason})${isLast ? "" : `, trying ${available[index + 1].name}`}`);
    }
  }
  throw new Error(`AI request failed (${failures.join("; ")})`);
}
