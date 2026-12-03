/** Text-only calls to the same realtime model used for meal photos. Never logs prompts, answers or keys. */
export const NUTRITION_MODEL = "Qwen/Qwen3.6-35B-A3B-FP8";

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
  const apiKey = process.env.OCR_API_KEY?.trim();
  if (!apiKey) throw new NutritionLlmError("The AI coach is not configured", "LLM_UNAVAILABLE");
  try {
    const response = await fetch("https://api.doubleword.ai/v1/chat/completions", {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model: NUTRITION_MODEL, reasoning_effort: "none", temperature: settings.temperature, max_tokens: settings.maxTokens,
        stream: false, service_tier: "priority", messages,
      }),
    });
    if (!response.ok) throw new NutritionLlmError(`AI request failed (HTTP ${response.status})`);
    const data = await response.json() as { choices?: Array<{ finish_reason?: string; message?: { content?: string } }> };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (data.choices?.[0]?.finish_reason !== "stop" || !content) throw new NutritionLlmError("AI returned an incomplete answer");
    return content;
  } catch (error) {
    if (error instanceof NutritionLlmError) throw error;
    throw new NutritionLlmError("AI request could not finish");
  }
}
