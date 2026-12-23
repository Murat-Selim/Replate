# Replate 2.0 API — AI Nutrition Coach & Base payments

Payments on Base (USDC), personal wellness data offchain (PostgreSQL). Plan: `context/Replate_V2_Revision_Plan.md`.

## Setup

1. `npm run db:migrate` (adds `009_nutrition_coach.sql` and `010_remove_subscriptions.sql`).
2. Set `SESSION_SECRET` (32+ random characters). Without it, production sign-in answers 503; development uses a per-process secret.
3. Optional fair-use limits per wallet: `COACH_DAILY_LIMIT` (30 / day), `MEAL_PLAN_LIMIT` (20 / rolling 30 days).
4. `BOUNDLESS_API_KEY` powers meal photos and the text coach (Qwen4 35B). Without it, each meal analysis pays Boundless over x402 (USDC on Base, at least $0.001, never more than $0.05 signed) from the `VALIDATOR_PRIVATE_KEY` wallet. That wallet is the contract's `devWallet`, so the 0.01 USDC meal fee funds it; if `devWallet` moves to another wallet, keep USDC in this one or set the API key. The free coach and meal plans never spend from it and use Doubleword. `OCR_API_KEY` (Doubleword, same model) takes over when Boundless fails or is not configured; receipts always use it.
5. Frontend (Base App and Farcaster): receipt pages are paused unless `NEXT_PUBLIC_ENABLE_LEGACY_FEATURES=true`; the receipt APIs and the contract are unchanged. Quest, leaderboard, check-in and product-barcode pages and APIs are removed.

## Access model

| Access | How | Verified by |
|---|---|---|
| Pay-per-meal | 0.01 USDC transfer bound to the photo hash (see `MEAL_PAYMENTS.md`) | Chain receipt + calldata commitment; no sign-in needed |
| Private data | SIWE sign-in → Bearer session token (7 days) | Server nonce (10 min), Base chain id, own frontend URI, EOA / ERC-1271 / ERC-6492 signature |

- There is no subscription. Meal analysis is pay-per-meal; the AI coach, meal plans and weekly progress are free for any signed-in wallet within the fair-use limits above.
- A client-sent `paid=true` is never trusted. Every payment is read from Base and recorded once in `x402_payments` (`base-transfer:<txHash>`).
- Coach messages that fail at the model are not counted against the daily limit. At a limit the API answers 429 (`COACH_LIMIT_REACHED` / `PLAN_LIMIT_REACHED`).
- Migration 010 drops the old `subscriptions` table; Plus payments remain in `x402_payments`.

## Endpoints

```text
GET  /api/auth/nonce                     → { nonce, expiresAt }
POST /api/auth/verify    {message, signature} → { token, wallet, expiresAt }

GET  /api/usage                  (auth)  → coach messages today, meal plans in the last 30 days, limits

POST /api/meals/analyze                  {imageBase64, note?, txHash?, payerAddress?}
                                         txHash required (402 PAYMENT_REQUIRED without it)
                                         → { data, mealId, highlights, access }   (202 → retry same request)
POST /api/analyze-meal                   same handler (kept for existing clients)
GET  /api/meals?saved=true       (auth)  private history
GET  /api/meals/:id              (auth)
PATCH /api/meals/:id             (auth)  {saved?, note?, remove?: [name], add?: [{name, group}]} → re-scored deterministically
DELETE /api/meals/:id            (auth)  wipes result and the copy kept with the payment

GET|PUT /api/profile             (auth)  goal, dietaryPreferences, allergies, notes, storeCoachHistory (opt-in)
DELETE /api/profile/data         (auth)  deletes all meals, conversations, plans and preferences

POST /api/coach/message          (auth)  {message, mealId?, history?} → { reply, stored, disclaimer }
GET|DELETE /api/coach/messages   (auth)
POST /api/meal-plans/generate    (auth)  {focus?} → 7-day plan, shopping list, tips
GET  /api/meal-plans/latest      (auth)
GET  /api/progress/weekly        (auth)  saved meals: last 7 days vs previous 7, one focus
```

## AI safety

- Balance numbers always come from deterministic rules (`scoreMeal`), including after user corrections; the model only describes the plate (ADR-003).
- Coach prompt: education only, no diagnosis, no exact calories, respect allergies/preferences, no extreme restriction; user notes and meal names are treated as data.
- Messages that mention emergencies or self-harm get a fixed referral answer without calling the model. Health conditions, pregnancy, children or medication add a "check with a professional" note.
- Meal plans that mention a listed allergen are regenerated once, then rejected.
- Photos are not stored; only their SHA-256 and the analysis result. Nothing personal goes onchain.

## Tests

```text
npm run test:nutrition   # sign-in, corrections, safety, plan parsing
npm run test:meal        # scoring
npx tsx scripts/test-meal-payment.ts
```

These are offline tests (mocked database and chain). Run the migration and one real pay-per-meal analysis on a staging database before launch.
