import assert from "node:assert/strict";
import { completeChat, isAiConfigured } from "../server/services/ai-client.js";
import { analyzeMealPhoto } from "../server/services/meal-analysis.js";
import { completeNutritionChat } from "../server/services/nutrition-llm.js";

// Offline: every provider call is answered here, nothing leaves the machine.
type Reply = "ok" | "refused" | "http" | "network" | "cut" | "hang";
const hosts = { boundless: "api.inference.boundless.network", doubleword: "api.doubleword.ai" };
let replies: Record<string, Reply> = {};
let answer = "hello";
let rpcHangs = false;
let payments: any[] = [];
const usdc = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const goodOffer = { scheme: "upto", network: "eip155:8453", amount: "20000", asset: usdc, payTo: `0x${"7".repeat(40)}`, maxTimeoutSeconds: 180,
  extra: { name: "USD Coin", version: "2", facilitatorAddress: `0x${"8".repeat(40)}`, assetTransferMethod: "permit2" } };
const quote = { x402Version: 2, resource: { url: "https://api.inference.boundless.network/x402/v1/chat/completions" }, accepts: [goodOffer],
  extensions: { eip2612GasSponsoring: { info: { version: "1" } } } };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64");
let calls: Array<{ host: string; auth: string; body: any }> = [];
globalThis.fetch = (async (input: string, init: RequestInit) => {
  const host = new URL(input).host;
  // Base RPC reads made while signing: zero allowance and nonce, like a fresh wallet.
  if (!Object.values(hosts).includes(host)) {
    if (rpcHangs) return new Promise(() => undefined);
    return Response.json({ jsonrpc: "2.0", id: JSON.parse(String(init.body)).id, result: `0x${"0".repeat(64)}` });
  }
  calls.push({ host, auth: (init.headers as Record<string, string>).Authorization, body: JSON.parse(String(init.body)) });
  const reply = replies[host] ?? "ok";
  if (new URL(input).pathname.startsWith("/x402/")) {
    const signature = new Headers(init.headers).get("payment-signature");
    if (!signature) return new Response(JSON.stringify(quote), { status: 402, headers: { "payment-required": encode(quote) } });
    payments.push(JSON.parse(Buffer.from(signature, "base64").toString()));
    if (reply === "refused") return new Response(JSON.stringify({ error: "permit2_insufficient_balance" }), { status: 402 });
    if (reply === "ok") return Response.json({ choices: [{ finish_reason: "stop", message: { content: answer } }] },
      { headers: { "payment-response": encode({ success: true, transaction: "0xabc", network: "eip155:8453", amount: "1000" }) } });
  }
  if (reply === "network") throw new TypeError("fetch failed");
  if (reply === "hang") {
    // A plain timer keeps the process alive; AbortSignal.timeout alone does not.
    return new Promise((_resolve, reject) => {
      const keepAlive = setTimeout(() => reject(new Error("the call was never aborted")), 5000);
      init.signal!.addEventListener("abort", () => { clearTimeout(keepAlive); reject(init.signal!.reason); });
    });
  }
  if (reply === "http") return new Response("SECRET provider body", { status: 400 });
  return Response.json({ choices: [{ finish_reason: reply === "cut" ? "length" : "stop", message: { content: answer } }] });
}) as typeof fetch;
const warnings: string[] = [];
console.warn = (...args: unknown[]) => { warnings.push(args.join(" ")); };

const request = { messages: [{ role: "user", content: "hi" }], maxTokens: 10, temperature: 0, primaryTimeoutMs: 50, totalTimeoutMs: 100 };
const run = async (next: Record<string, Reply>) => { replies = next; calls = []; return completeChat(request); };
const called = () => calls.map(({ host }) => host);

delete process.env.PRIVATE_KEY;
delete process.env.VALIDATOR_PRIVATE_KEY;
process.env.BOUNDLESS_API_KEY = "boundless-key";
process.env.OCR_API_KEY = "doubleword-key";

assert.equal(await run({}), "hello");
assert.deepEqual(called(), [hosts.boundless], "a working primary is the only provider called");
assert.equal(calls[0].auth, "Bearer boundless-key");
assert.equal(calls[0].body.model, "qwen/qwen4-35b-a3b");
assert.equal("service_tier" in calls[0].body, false);

for (const failure of ["http", "network", "cut", "hang"] as const) {
  assert.equal(await run({ [hosts.boundless]: failure }), "hello", `${failure} falls back`);
  assert.deepEqual(called(), [hosts.boundless, hosts.doubleword]);
  assert.equal(calls[1].auth, "Bearer doubleword-key", "each provider only gets its own key");
  assert.equal(calls[1].body.model, "Qwen/Qwen4-35B-A3B-FP8");
  assert.equal(calls[1].body.service_tier, "priority");
}
await assert.rejects(run({ [hosts.boundless]: "http", [hosts.doubleword]: "hang" }), /Boundless: HTTP 400; Doubleword: TimeoutError/);
assert.ok(warnings.length && warnings.every((line) => !/SECRET|-key/.test(line)), "logs carry no provider bodies or keys");

// Both features go through the shared client.
replies = { [hosts.boundless]: "http" }; calls = [];
assert.equal(await completeNutritionChat([{ role: "user", content: "hi" }]), "hello");
assert.deepEqual(called(), [hosts.boundless, hosts.doubleword]);
answer = JSON.stringify({ items: [{ name: "rice", group: "grains", share: 100 }], plants: ["rice"], colors: [], visibility: "clear" });
calls = [];
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000)]).toString("base64");
assert.equal((await analyzeMealPhoto(jpeg)).items[0].name, "rice");
assert.deepEqual(called(), [hosts.boundless, hosts.doubleword]);
assert.match(calls[1].body.messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,/);

// x402: without an API key the wallet that receives the meal fee pays Boundless, for meal analyses only.
const walletKey = `0x${"5".repeat(64)}`;
const infos: string[] = [];
console.info = (...args: unknown[]) => { infos.push(args.join(" ")); };
const slow = { ...request, payFromMealFee: true, primaryTimeoutMs: 5000, totalTimeoutMs: 10000 };
const pay = async (next: Record<string, Reply> = {}, options = slow) => { replies = next; calls = []; payments = []; return completeChat(options); };
answer = "hello";
process.env.VALIDATOR_PRIVATE_KEY = walletKey;
await pay();
assert.equal(calls[0].auth, "Bearer boundless-key", "an API key wins over the wallet");
delete process.env.BOUNDLESS_API_KEY;
assert.equal(await pay(), "hello");
assert.deepEqual(called(), [hosts.boundless, hosts.boundless], "quote, then the paid request");
assert.equal(calls[1].body.model, "qwen/qwen4-35b-a3b");
assert.deepEqual(payments[0].payload.permit2Authorization.permitted, { token: usdc, amount: "20000" }, "signs exactly the quoted hold");
assert.equal(payments[0].extensions.eip2612GasSponsoring.info.amount, "20000", "the gas-free permit is limited to the hold");
assert.match(infos[0], /\$0\.001, tx 0xabc/);
for (const [name, offer] of Object.entries({
  "too expensive": { ...goodOffer, amount: "50001" }, "other token": { ...goodOffer, asset: `0x${"9".repeat(40)}` }, "other chain": { ...goodOffer, network: "eip155:1" },
})) {
  quote.accepts = [offer];
  assert.equal(await pay(), "hello", name);
  assert.equal(payments.length, 0, `${name}: nothing is signed`);
  assert.deepEqual(called(), [hosts.boundless, hosts.doubleword], name);
}
quote.accepts = [goodOffer];
assert.equal(await pay({ [hosts.boundless]: "refused" }), "hello", "a refused payment (e.g. empty wallet) falls back");
assert.deepEqual(called(), [hosts.boundless, hosts.boundless, hosts.doubleword]);
assert.match(warnings.at(-1)!, /Boundless x402 failed \(payment refused: permit2_insufficient_balance\), trying Doubleword/);
rpcHangs = true;
assert.equal(await pay({}, { ...slow, primaryTimeoutMs: 300 }), "hello", "a stuck Base RPC falls back");
assert.equal(payments.length, 0);
rpcHangs = false;
assert.ok([...infos, ...warnings].every((line) => !line.includes("5".repeat(20))), "the wallet key is never logged");
assert.ok(calls.every(({ body }) => !JSON.stringify(body).includes("5".repeat(20))), "the wallet key is never sent");
replies = {}; calls = []; payments = [];
await completeNutritionChat([{ role: "user", content: "hi" }]);
assert.deepEqual(called(), [hosts.doubleword], "the free coach never spends from the wallet");
answer = JSON.stringify({ items: [{ name: "rice", group: "grains", share: 100 }], plants: ["rice"], colors: [], visibility: "clear" });
calls = [];
await analyzeMealPhoto(jpeg);
assert.deepEqual(called(), [hosts.boundless, hosts.boundless], "a meal analysis pays Boundless");
assert.equal(payments.length, 1);
process.env.VALIDATOR_PRIVATE_KEY = "not-a-key";
await pay();
assert.deepEqual(called(), [hosts.doubleword], "a malformed wallet key is ignored");
process.env.VALIDATOR_PRIVATE_KEY = walletKey;

await run({});
assert.deepEqual(called(), [hosts.doubleword], "without a Boundless key Doubleword is used directly");
delete process.env.OCR_API_KEY;
assert.equal(isAiConfigured(), false);
assert.equal(isAiConfigured({ payFromMealFee: true }), true);
await assert.rejects(completeNutritionChat([{ role: "user", content: "hi" }]), { code: "LLM_UNAVAILABLE" });

console.log("ai client: primary, fallback, timeout, x402 payment and missing-key checks passed");
