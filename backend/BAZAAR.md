# Replate Intelligence on Coinbase Bazaar / Agentic Market

> Meal Analysis now uses a normal 0.01 USDC transfer on Base and is excluded from x402/Bazaar discovery. See [Meal payments](MEAL_PAYMENTS.md).

Discovery uses the installed `@x402/extensions` 2.22 SDK and the existing x402 v2
CDP Facilitator on Base mainnet. Market Statistics adds a general-purpose GET
resource at 0.01 USDC; existing routes and prices are preserved. All examples in
the public discovery metadata are synthetic.

## Public discovery resources

| Method | Existing route | USDC / successful call | Authorization |
| --- | --- | --- | --- |
| GET | `/api/signals/market` | 0.01 | Any x402 payer; no receipt or Replate registration |

Market Statistics declares `extensions.bazaar` and appears in the public agent
manifest and agent card. Their descriptions, input/output schemas and synthetic
examples use `declareDiscoveryExtension`. Barcode is excluded from this scope;
its existing application route is unchanged. Product, Category and Merchant
Signals remain coming soon / 501 and are not advertised as working services.

Advanced Receipt, Basket, Receipt Prices, Receipt Spending and personal Behavior
and Spending keep their existing routes, x402 prices, payment verification,
owner restrictions and private cache headers. They do not declare Bazaar
metadata. `/openapi.json` retains their owner-facing documentation with
`x-bazaar-discoverable: false`; only current public x402 operations are marked true; Meal is marked false.
Recommendations remain part of existing reports, with no separate endpoint.

## Anonymous Market Statistics (general-purpose GET)

```http
GET https://replate-backend61.vercel.app/api/signals/market
```

- Price: **0.01 USDC per successful call**, Base mainnet (`eip155:8453`).
- No body, query parameters, receipt ID, wallet history or Replate account.
- Returns product and spending-category groups with `currencyCode`, `priceUnit`,
  `receiptCount`, `averageUnitPrice` and `medianUnitPrice`.
- Each group requires **20 distinct receipts and 5 distinct contributors**.
  Wallets, individual receipt IDs/hashes, stores, timestamps and raw receipt
  lines are never returned. Contributor IDs/counts remain internal.
- Uses the previous 30 complete UTC receipt dates, excluding receipts verified
  after the end of that window. Arbitrary date/cohort filters are rejected.
- Only observations with a known currency/unit, positive finite unit price,
  printed receipt total, known spending category and normalization confidence
  of at least 0.8 are eligible. Duplicate lines in one receipt are averaged
  before the group mean/median; they cannot inflate the receipt threshold.
- Groups never combine currencies or units. Each array returns at most 100
  groups, ordered by receipt count and then group identity.
- These are receipt-weighted observations of catalog products/package variants,
  not live store quotes or a fixed-basket inflation index. Category means can
  change with the product mix; no price-momentum claim is made.
- If both arrays are empty, returns `409 / INSUFFICIENT_MARKET_DATA` without
  settling a payment. Database failures return 503 without settlement.
- OpenAPI and Bazaar provide matching schemas and a synthetic example. An
  unsigned request always returns the 402 discovery challenge before any data query.

### Activate the GET resource after deployment

1. Deploy the backend and check the unsigned GET response for 402,
   `PAYMENT-REQUIRED`, HTTPS `resource.url`, and a GET `extensions.bazaar` block.
2. Validate the public resource without making a payment:

   ```http
   POST https://api.cdp.coinbase.com/platform/v2/x402/validate
   Content-Type: application/json

   {"resource":"https://replate-backend61.vercel.app/api/signals/market","method":"GET"}
   ```

3. Once real data meets the cohort thresholds, complete one successful paid
   GET through the CDP Facilitator. The buyer must preserve the discovery
   extension in its payment payload. A 409 or validation success does not
   activate the listing. Never insert synthetic observations into production
   to bypass the thresholds.
4. Check `EXTENSION-RESPONSES` and Coinbase discovery search as described below.
   The new route is listed separately from the existing Meal resource.

## Public Meal Analysis

- Resource: `https://replate-backend61.vercel.app/api/analyze-meal`
- Method: `POST`, JSON body: `{ "imageBase64": "<base64 meal photo>" }`
- Price: **0.01 USDC per successful call**, Base mainnet (`eip155:8453`).
- No receipt ID, receipt verification or Replate registration is required.
- Returns estimated food groups, visible foods, plate shares, plant diversity,
  balance score and a practical suggestion. No exact calories or medical assessment.
- Input/output schemas and examples: `/openapi.json`.

## Meal listing process

1. Deploy the changes. On Vercel, system environment variables must be enabled
   (`VERCEL=1`) so Express trusts the platform proxy and advertises HTTPS.
2. Send an **unsigned** POST with `{}` to the resource. It should return HTTP 402,
   a `PAYMENT-REQUIRED` header, `resource.url` using HTTPS, and `extensions.bazaar`
   containing the POST body schema and JSON output example. No analysis runs.
3. Validate with Coinbase (no payment signature or API key is required):

   ```http
   POST https://api.cdp.coinbase.com/platform/v2/x402/validate
   Content-Type: application/json

   {"resource":"https://replate-backend61.vercel.app/api/analyze-meal","method":"POST"}
   ```

   Expected: `valid: true`, `simulation.outcome: "accepted"`. Validation alone
   does not create a listing or guarantee content-policy acceptance.
4. Complete **one real successful paid call** using an actual meal photo and the
   CDP Facilitator. This requires explicit approval for the 0.01 USDC payment
   and forwarding the photo to the configured model provider. A tiny PNG in the
   discovery example is for transport/schema illustration, not a food-analysis demo.
   The buyer's x402 client must preserve the `resource` and `bazaar` extension
   from the 402 challenge in its payment payload.
5. Check the facilitator's `EXTENSION-RESPONSES` header when available:
   `bazaar.status` may be `success`, `processing`, or `rejected`. Processing is
   not confirmation of a listing. Allow up to 15 minutes for indexing.
6. Check the catalog without sending a payment:

   ```http
   GET https://api.cdp.coinbase.com/platform/v2/x402/discovery/search?urlSubstring=replate-backend61.vercel.app&limit=20
   ```

There is no separate seller registration form. Indexing, search ranking and
editorial featuring are separate. Product, Category and Merchant Signals still
return 501 and are not published as working paid resources by this change.

## Server configuration

`CDP_API_KEY_ID`, `CDP_API_KEY_SECRET`, `X402_PAY_TO`, `BOUNDLESS_API_KEY`, `OCR_API_KEY` and the database
connection stay on the server. Keys are never part of Bazaar metadata. The public
payment recipient address is expected to appear in the 402 payment challenge.

Sources:

- [Coinbase seller discovery](https://docs.cdp.coinbase.com/x402/seller/get-discovered)
- [Coinbase endpoint validation](https://docs.cdp.coinbase.com/api-reference/v2/rest-api/x402-facilitator/validate-x402-endpoint)

## Audit and verification — 2026-10-16

- Installed official SDK versions: `@x402/core`, `@x402/express`, `@x402/evm`,
  `@x402/extensions` 2.22.0. Existing exact EVM scheme, CDP extensions and builder
  attribution remain registered.
- Fixed Basket settlement resource resolution: it omitted `receiptId`, causing
  the ownership pre-settlement check to reject valid owners.
- Fixed Advanced's first-payment deadlock: the handler required a settled
  entitlement before the SDK could settle its buffered response. It now checks
  receipt ownership/hash before building that response; the SDK releases it only
  after successful settlement. The retry endpoint still requires the original
  settled entitlement.
- Offline checks: `node node_modules/tsx/dist/cli.mjs scripts/test-bazaar.ts`.
  At that audit, it covered all seven v2 402 declarations, Meal's Bazaar schema, absence of Bazaar
  metadata on private routes, Meal-only public manifests, owner response schemas,
  wrong owner/hash/payer, unregistered and registered stranger wallets, rejected
  signatures, first-call settlement, failed-settlement response privacy and
  private cache headers. The facilitator and database are mocks; these are not
  live settlement claims.
- Receipt price pre-settlement regression checks:
  `node node_modules/tsx/dist/cli.mjs scripts/test-receipt-spending.ts`.
- Backend TypeScript check: `node node_modules/typescript/bin/tsc --noEmit --incremental false`.
- Meal was verified in the live Coinbase Bazaar search and Agentic Market global
  search, and the Agentic validator displayed **Found on Bazaar**. Coinbase
  validation returned `valid: true`, simulation `accepted`.
- The previously completed Meal payment was checked read-only against Base:
  [0x599107…656339](https://basescan.org/tx/0x599107396c747dabf9f3eb855b54b976a3acb792899b82811b6024d414656339),
  block 52688839, successful receipt and matching 0.01 USDC transfer to the
  configured recipient. No new mainnet payment was made for this audit.

Only Meal was in the 2026-10-16 listing scope. No activation payments for private
receipt or wallet APIs are needed. If public aggregate Signals are implemented
later, their data quality, privacy and successful CDP settlement must be verified
before claiming a listing. Validation alone does not perform a payment.

## Market verification — 2026-10-20

- The current deployed agent manifest and Coinbase search were checked read-only:
  only `/api/analyze-meal` was listed before this change.
- The new aggregation query was run read-only against the configured PostgreSQL
  database. It executed successfully; **zero product and zero category groups**
  met the thresholds. Market cannot complete its first successful paid call
  until enough eligible observations exist.
- Run `npm run test:bazaar` for local mock-facilitator checks, including Market's
  GET discovery schema, unregistered payer access, output identity isolation,
  no settlement for empty/unavailable data or custom cohorts, settlement-failure
  response suppression, and the existing private-owner regressions.
- Deployment and a real mainnet activation payment have not been performed by
  this change. Payment requires explicit approval of the 0.01 USDC charge.
