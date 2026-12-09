# Meal Analysis payments

`POST /api/analyze-meal` is paid **on-chain through the ReplateQuest contract** on
Base mainnet: one `analyzeMeal(bytes32 imageHash)` call costs 0.01 USDC. It does not
accept x402 payment signatures. Receipt intelligence and market APIs retain their
x402 payment flow.

1. Fetch `GET /api/analyze-meal/payment`. Do not send a transaction unless this
   returns a successful quote (`contract`, `asset`, `amount`).
2. Hash the decoded photo bytes with SHA-256. Approve `amount` (10000 atomic units)
   of Base USDC for `contract`, then call `analyzeMeal(imageHash)` on it. The
   contract forwards the fee to its `devWallet` and emits
   `MealAnalysisRequested(user, imageHash, requestId, fee)`. Base Account wallets
   batch both calls into one transaction.
3. Submit `{ imageBase64, txHash, payerAddress }` (the `analyzeMeal` transaction).
4. HTTP 409 with `PAYMENT_PENDING` means the transaction is not yet confirmed; HTTP
   202 means the same analysis is running. Retry the same request and payment.
5. On success, the result is saved against that transaction and photo. Repeating
   the same request returns the saved result without another payment or model
   call. A transaction cannot buy analysis of a different photo.

The server checks successful confirmation and a `MealAnalysisRequested` event from
the configured `CONTRACT_ADDRESS` with the payer, the photo hash and at least the
price. Concurrent requests claim the analysis atomically. A failed or interrupted
model call can resume with the same payment. The photo itself is never put
on-chain; only its hash is.

The payment happens before analysis. Network fees may apply. A confirmed payment
is not automatically refunded if the image contains no food or analysis fails.

The validator can change the fee with `setMealAnalysisFee` (max 1 USDC, 0
disables); the backend price in `INTELLIGENCE_PRICING.mealAnalysis` and the web
clients must be updated with it. Deploy the contract upgrade
(`npm run upgrade:mainnet:v7`) before the backend and web clients.
