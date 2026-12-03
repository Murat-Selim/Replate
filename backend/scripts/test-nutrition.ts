/** Offline tests for Replate 2.0: sign-in, Plus payments, Plus analysis allowance, corrections and coach safety. */
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { Pool } from "pg";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";

Object.assign(process.env, { NODE_ENV: "test", DATABASE_URL: "postgres://test@127.0.0.1/nutrition-test", DATABASE_SSL: "",
  X402_PAY_TO: `0x${"2".repeat(40)}`, MEAL_PAYMENT_TO: "", SESSION_SECRET: "s".repeat(40), FRONTEND_URL: "https://replate.test" });

const session = await import("../server/services/session.js");
const { assertPlusTransfer, plusQuote } = await import("../server/services/billing.js");
const { correctMealResult, mealHighlights, runPlusMealAnalysis } = await import("../server/services/meal-records.js");
const { coachSafety, parseMealPlan, planMentionsAllergen, summarizeMeals } = await import("../server/services/nutrition-coach.js");
const { parseMealReading, scoreMeal } = await import("../server/services/meal-analysis.js");

// ── Sign-in ──
const account = privateKeyToAccount(`0x${"7".repeat(64)}`);
const { nonce } = session.issueNonce();
assert.ok(session.nonceIsValid(nonce));
assert.ok(!session.nonceIsValid(nonce.replace(/.$/, (c) => (c === "0" ? "1" : "0"))), "tampered nonce");
assert.ok(!session.nonceIsValid(session.issueNonce(Date.now() - 11 * 60 * 1000).nonce), "expired nonce");
const message = createSiweMessage({ address: account.address, chainId: 8453, domain: "replate.test", nonce, uri: "https://replate.test", version: "1" });
session.setSignatureVerifierForTests(async ({ address, message: signed, signature }) =>
  address.toLowerCase() === account.address.toLowerCase() && ethers.verifyMessage(signed, signature).toLowerCase() === address.toLowerCase());
const signature = await account.signMessage({ message });
const signedIn = await session.verifySignIn({ message, signature }, "https://replate.test");
assert.equal(signedIn.wallet, account.address.toLowerCase());
assert.equal(session.readSessionToken(signedIn.token), account.address.toLowerCase());
assert.equal(session.readSessionToken(`${signedIn.token.split(".")[0]}.${"0".repeat(64)}`), null, "forged token");
assert.equal(session.readSessionToken(signedIn.token, Date.now() + 8 * 24 * 60 * 60 * 1000), null, "expired token");
await assert.rejects(session.verifySignIn({ message, signature }, "https://evil.test"), /unknown site/);
const foreign = createSiweMessage({ address: account.address, chainId: 8453, domain: "evil.test", nonce, uri: "https://evil.test", version: "1" });
await assert.rejects(session.verifySignIn({ message: foreign, signature: await account.signMessage({ message: foreign }) }), /unknown site/);
await assert.rejects(session.verifySignIn({ message, signature: await privateKeyToAccount(`0x${"8".repeat(64)}`).signMessage({ message }) }), /could not be verified/);
const otherChain = createSiweMessage({ address: account.address, chainId: 1, domain: "replate.test", nonce, uri: "https://replate.test", version: "1" });
await assert.rejects(session.verifySignIn({ message: otherChain, signature: await account.signMessage({ message: otherChain }) }), /Base/);

// ── Plus payment validation ──
const token = new ethers.Interface(["event Transfer(address indexed from,address indexed to,uint256 value)"]);
const quote = plusQuote();
assert.equal(quote.amount, "4990000");
const wallet = account.address.toLowerCase();
const log = (from = wallet, to = quote.payTo, amount = 4990000n, asset = quote.asset) => ({ address: asset, ...token.encodeEventLog(token.getEvent("Transfer")!, [from, to, amount]) });
assertPlusTransfer({ status: 1, logs: [log()] }, wallet);
for (const bad of [log(wallet, quote.payTo, 10000n), log(`0x${"3".repeat(40)}`), log(wallet, wallet), log(wallet, quote.payTo, 4990000n, wallet)]) {
  assert.throws(() => assertPlusTransfer({ status: 1, logs: [bad] }, wallet), /transfer/);
}
assert.throws(() => assertPlusTransfer({ status: 0, logs: [log()] }, wallet), /reverted/);

// ── Plus analysis allowance (in-memory database) ──
const image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6x0AAAAASUVORK5CYII=";
const otherImage = Buffer.concat([Buffer.from(image, "base64"), Buffer.from([0])]).toString("base64");
const subscription = { id: "1", user_wallet: wallet, starts_at: new Date(Date.now() - 1000), ends_at: new Date(Date.now() + 86400000), analysis_limit: 2, analyses_used: 0, meal_plan_limit: 1, meal_plans_used: 0 };
let subscriptionActive = true;
const meals: Array<Record<string, any>> = [];
const query = async (sql: string, values: any[] = []) => {
  if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
  if (sql.includes("FROM subscriptions WHERE user_wallet")) return { rows: subscriptionActive ? [subscription] : [] };
  if (sql.includes("INSERT INTO meal_analyses")) {
    if (meals.some((meal) => meal.subscription_id === values[2] && meal.image_hash === values[1])) return { rows: [] };
    const row = { id: String(meals.length + 1), user_wallet: values[0], image_hash: values[1], access: "plus", subscription_id: values[2], status: "pending", user_note: values[3], created_at: new Date(), result: null };
    meals.push(row);
    return { rows: [{ id: row.id }] };
  }
  if (sql.includes("SET analyses_used")) {
    if (subscription.analyses_used >= subscription.analysis_limit) return { rows: [] };
    subscription.analyses_used++;
    return { rows: [{ id: "1" }] };
  }
  if (sql.startsWith("SELECT id FROM meal_analyses")) return { rows: meals.filter((meal) => meal.subscription_id === values[0] && meal.image_hash === values[1]) };
  const meal = meals.find((entry) => entry.id === values[0]);
  if (sql.startsWith("SELECT * FROM meal_analyses")) return { rows: meal && meal.user_wallet === values[1] ? [meal] : [] };
  if (sql.includes("status = 'processing'")) {
    if (!meal || !["pending", "failed"].includes(meal.status)) return { rows: [] };
    Object.assign(meal, { status: "processing", claim: values[1] });
    return { rows: [{ id: meal.id }] };
  }
  if (sql.includes("status = 'completed'")) {
    if (meal?.claim !== values[1]) return { rows: [] };
    Object.assign(meal, { status: "completed", result: values[2], claim: null });
    return { rows: [meal] };
  }
  if (sql.includes("status = 'failed'")) { if (meal?.claim === values[1]) Object.assign(meal, { status: "failed", claim: null }); return { rows: [] }; }
  throw Error(`Unexpected SQL: ${sql}`);
};
const originalQuery = Pool.prototype.query;
const originalConnect = Pool.prototype.connect;
Pool.prototype.query = query as never;
Pool.prototype.connect = (async () => ({ query, release() {} })) as never;
try {
  const result = scoreMeal(parseMealReading(JSON.stringify({ items: [{ name: "salmon", group: "protein", share: 30 }, { name: "rice", group: "grains", share: 30 }, { name: "fries", group: "processed", share: 40 }], plants: ["rice"], colors: [], visibility: "clear" })));
  let calls = 0;
  const analyze = async () => { calls++; return result; };
  const first = await runPlusMealAnalysis(wallet, { imageBase64: image }, analyze);
  assert.equal(first?.status, "completed");
  assert.equal(subscription.analyses_used, 1);
  const again = await runPlusMealAnalysis(wallet, { imageBase64: image }, analyze);
  assert.equal(again?.id, first?.id);
  assert.equal(calls, 1, "Same photo returns the saved result");
  assert.equal(subscription.analyses_used, 1, "Same photo never uses a second allowance");
  await assert.rejects(runPlusMealAnalysis(wallet, { imageBase64: otherImage }, async () => { throw Error("model down"); }), /model down/);
  assert.equal(subscription.analyses_used, 2);
  assert.equal((await runPlusMealAnalysis(wallet, { imageBase64: otherImage }, analyze))?.status, "completed", "Failed analysis retries for free");
  assert.equal(subscription.analyses_used, 2);
  const third = Buffer.concat([Buffer.from(image, "base64"), Buffer.from([1])]).toString("base64");
  await assert.rejects(runPlusMealAnalysis(wallet, { imageBase64: third }, analyze), (error: any) => error.code === "PLUS_LIMIT_REACHED");
  subscriptionActive = false;
  await assert.rejects(runPlusMealAnalysis(wallet, { imageBase64: third }, analyze), (error: any) => error.code === "PLUS_REQUIRED" && error.status === 402);

  // ── Corrections & highlights ──
  const corrected = correctMealResult(result, { remove: ["fries"], add: [{ name: "broccoli", group: "vegetables" }, { name: "x", group: "not-a-group" }] });
  assert.deepEqual(corrected.items.map((item) => item.name), ["salmon", "rice", "broccoli"]);
  assert.ok(corrected.balanceScore > result.balanceScore, "Removing fries and adding broccoli improves the estimate");
  assert.throws(() => correctMealResult(result, { remove: ["salmon", "rice", "fries"] }), /at least one food/);
  const notes = mealHighlights(result);
  assert.ok(notes.watchouts.some((text) => text.includes("processed")));
  assert.ok(notes.uncertainties.some((text) => text.includes("Portion")));
  assert.equal(summarizeMeals([{ ...first!, result }, { ...first!, result: corrected }]).meals, 2);
} finally {
  Pool.prototype.query = originalQuery;
  Pool.prototype.connect = originalConnect;
}

// ── Coach safety & meal plans ──
assert.ok(coachSafety("I have chest pain after eating").urgent);
assert.ok(coachSafety("I want to hurt myself").urgent);
assert.ok(coachSafety("I'm pregnant, what should I eat?").sensitive);
assert.ok(!coachSafety("How can I add more protein to breakfast?").urgent);
const planJson = JSON.stringify({ focus: "More vegetables", days: Array.from({ length: 7 }, () => ({ breakfast: "Oats with berries", lunch: "Lentil salad", dinner: "Salmon, bulgur and greens", snack: "Walnuts" })), shoppingList: ["oats", "lentils"], tips: ["Batch-cook bulgur"] });
const plan = parseMealPlan(`Sure! ${planJson}`);
assert.equal(plan.days[6].day, "Sunday");
assert.equal(planMentionsAllergen(plan, ["walnuts"]), "walnuts");
assert.equal(planMentionsAllergen(plan, ["peanut"]), null);
assert.throws(() => parseMealPlan(JSON.stringify({ days: [{ breakfast: "x", lunch: "y", dinner: "z" }] })), /could not be generated/);

console.log("Replate 2.0: sign-in, Plus payment checks, Plus allowance idempotency, corrections, coach safety and meal plans OK");
