# Replate 2.0 API — AI Nutrition Coach & Base payments

Payments on Base (USDC), personal wellness data offchain (PostgreSQL). Plan: `context/Replate_V2_Revision_Plan.md`.

## Setup

1. `npm run db:migrate` (adds `009_nutrition_coach.sql`).
2. Set `SESSION_SECRET` (32+ random characters). Without it, production sign-in answers 503; development uses a per-process secret.
3. Optional limits: `PLUS_ANALYSIS_LIMIT` (150 / 30 days), `PLUS_MEAL_PLAN_LIMIT` (20 / 30 days), `PLUS_COACH_DAILY_LIMIT` (30 / day).
4. `OCR_API_KEY` powers both meal photos and the text coach (same Doubleword model).
5. Frontend: legacy receipt/quest/leaderboard pages are hidden unless `NEXT_PUBLIC_ENABLE_LEGACY_FEATURES=true`. Their APIs and the contract are unchanged.

## Access model

| Access | How | Verified by |
|---|---|---|
| Pay-per-meal | 0.01 USDC transfer bound to the photo hash (see `MEAL_PAYMENTS.md`) | Chain receipt + calldata commitment; no sign-in needed |
| Replate Plus | 4.99 USDC transfer from the signed-in wallet, 30 days, manual renewal | Chain receipt; `subscriptions` row per payment |
| Private data | SIWE sign-in → Bearer session token (7 days) | Server nonce (10 min), Base chain id, own frontend URI, EOA / ERC-1271 / ERC-6492 signature |

- A client-sent `paid=true` is never trusted. Every payment is read from Base and recorded once in `x402_payments` (`base-transfer:<txHash>`); `resource_type` separates `meal_analysis` from `plus_subscription`, so one payment can never serve both.
- Buying Plus while active adds a period that starts when the current one ends. Nothing renews automatically.
- Plus analysis: the first request for a photo in a period uses one allowance; the same photo again (retry, failure, double click) never uses another. At the limit the API answers 429 `PLUS_LIMIT_REACHED`; nothing is charged.
- Coach messages and meal plans that fail at the model are refunded to the allowance.

## Endpoints

```text
GET  /api/auth/nonce                     → { nonce, expiresAt }
POST /api/auth/verify    {message, signature} → { token, wallet, expiresAt }

GET  /api/billing/quote                  → single + plus prices, recipient, limits
GET  /api/billing/status         (auth)  → plan free|plus, current period, usage, paidThrough
POST /api/billing/subscription   (auth)  {txHash} → activates/extends Plus (409 PAYMENT_PENDING → retry)

POST /api/meals/analyze                  {imageBase64, note?, txHash?, payerAddress?}
                                         txHash → pay-per-meal; no txHash + Plus session → Plus
                                         → { data, mealId, highlights, access }   (202 → retry same request)
POST /api/analyze-meal                   same handler (kept for existing clients)
GET  /api/meals?saved=true       (auth)  private history
GET  /api/meals/:id              (auth)
PATCH /api/meals/:id             (auth)  {saved?, note?, remove?: [name], add?: [{name, group}]} → re-scored deterministically
DELETE /api/meals/:id            (auth)  wipes result and the copy kept with the payment

GET|PUT /api/profile             (auth)  goal, dietaryPreferences, allergies, notes, storeCoachHistory (opt-in)
DELETE /api/profile/data         (auth)  deletes all meals, conversations, plans and preferences

POST /api/coach/message          (Plus)  {message, mealId?, history?} → { reply, stored, disclaimer }
GET|DELETE /api/coach/messages   (auth)
POST /api/meal-plans/generate    (Plus)  {focus?} → 7-day plan, shopping list, tips
GET  /api/meal-plans/latest      (auth)
GET  /api/progress/weekly        (Plus)  saved meals: last 7 days vs previous 7, one focus
```

## AI safety

- Balance numbers always come from deterministic rules (`scoreMeal`), including after user corrections; the model only describes the plate (ADR-003).
- Coach prompt: education only, no diagnosis, no exact calories, respect allergies/preferences, no extreme restriction; user notes and meal names are treated as data.
- Messages that mention emergencies or self-harm get a fixed referral answer without calling the model. Health conditions, pregnancy, children or medication add a "check with a professional" note.
- Meal plans that mention a listed allergen are regenerated once, then rejected.
- Photos are not stored; only their SHA-256 and the analysis result. Nothing personal goes onchain.

## Tests

```text
npm run test:nutrition   # sign-in, Plus payment checks, allowance idempotency, corrections, safety, plan parsing
npm run test:meal        # scoring
npx tsx scripts/test-meal-payment.ts
```

These are offline tests (mocked database and chain). Run the migration and one real Plus purchase on a staging database before launch.
