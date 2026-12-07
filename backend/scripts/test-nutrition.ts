/** Offline tests for Replate 2.0: sign-in, meal corrections, coach safety and meal plans. */
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";

Object.assign(process.env, { NODE_ENV: "test", DATABASE_URL: "postgres://test@127.0.0.1/nutrition-test", DATABASE_SSL: "",
  X402_PAY_TO: `0x${"2".repeat(40)}`, MEAL_PAYMENT_TO: "", SESSION_SECRET: "s".repeat(40), FRONTEND_URL: "https://replate.test" });

const session = await import("../server/services/session.js");
const { correctMealResult, mealHighlights } = await import("../server/services/meal-records.js");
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

// ── Corrections & highlights ──
const result = scoreMeal(parseMealReading(JSON.stringify({ items: [{ name: "salmon", group: "protein", share: 30 }, { name: "rice", group: "grains", share: 30 }, { name: "fries", group: "processed", share: 40 }], plants: ["rice"], colors: [], visibility: "clear" })));
const first = { id: "1", createdAt: new Date().toISOString(), access: "single" as const, status: "completed", note: "", saved: true, corrected: false, result, highlights: mealHighlights(result) };
const corrected = correctMealResult(result, { remove: ["fries"], add: [{ name: "broccoli", group: "vegetables" }, { name: "x", group: "not-a-group" }] });
assert.deepEqual(corrected.items.map((item) => item.name), ["salmon", "rice", "broccoli"]);
assert.ok(corrected.balanceScore > result.balanceScore, "Removing fries and adding broccoli improves the estimate");
assert.throws(() => correctMealResult(result, { remove: ["salmon", "rice", "fries"] }), /at least one food/);
const notes = mealHighlights(result);
assert.ok(notes.watchouts.some((text) => text.includes("processed")));
assert.ok(notes.uncertainties.some((text) => text.includes("Portion")));
assert.equal(summarizeMeals([{ ...first, result }, { ...first, result: corrected }]).meals, 2);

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

console.log("Replate 2.0: sign-in, corrections, coach safety and meal plans OK");
