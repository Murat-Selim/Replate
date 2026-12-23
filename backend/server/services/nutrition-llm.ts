/** Text-only calls to the same realtime model used for meal photos. Never logs prompts, answers or keys. */
import { completeChat, isAiConfigured } from "./ai-client.js";

export const NUTRITION_MODEL = "Qwen/Qwen4-35B-A3B-FP8";

export class NutritionLlmError extends Error {
  constructor(message: string, public readonly code: "LLM_UNAVAILABLE" | "LLM_FAILED" = "LLM_FAILED") { super(message); }
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type Completion = (messages: ChatMessage[], options: { maxTokens: number; temperature: number }) => Promise<string>;

let override: Completion | undefined;
export function setNutritionLlmForTests(next: Completion | undefined) { override = next; }

export async function completeNutritionChat(messages: ChatMessage[], options: { maxTokens?: number; temperature?: number } = {}): Promise<string> {
  const settings = { maxTokens: options.maxTokens ?? 700, temperature: options.temperature ?? 0.3 };
  if (override) return override(messages, settings);
  if (!isAiConfigured()) throw new NutritionLlmError("The AI coach is not configured", "LLM_UNAVAILABLE");
  try {
    return await completeChat({ messages, ...settings, primaryTimeoutMs: 25000, totalTimeoutMs: 45000 });
  } catch {
    throw new NutritionLlmError("AI request could not finish");
  }
}
