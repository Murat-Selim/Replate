# Replate 🥗

Turn receipts into healthier insights you can verify. Scan a grocery receipt to understand your basket's health and nutrition balance, then save the proof onchain. Replate is a Web3 mini-app built on the **Base** blockchain that encourages healthy grocery shopping and reduces food waste. Users upload grocery receipts, the system analyzes them using Google Cloud Vision OCR + Open Food Facts API, and verified results are recorded on-chain as RP (Replate Points), streaks, and NFT badges.

## Current Status

Production runs on Base mainnet. The canonical `ReplateQuest` proxy is upgraded to V5, and both frontend clients plus the backend use the matching ABI.

Receipt submissions are permanently `FREE` with no contract-level daily limit. Detailed Basket Analysis is the separate x402 product at `$0.05 USDC` per request.

---

## 🚀 Key Features

- **Receipt Analysis**: Google Vision OCR, input validation, normalization, and deterministic receipt hashing.
- **Health & Nutrition Scoring**: Local product catalog classification with optional Open Food Facts enrichment.
- **EIP-712 Receipt Flow**: Users sign receipt data and the client/relayer submits it through `submitReceiptWithSig`.
- **Replay Protection**: Each `receiptHash` can be consumed only once on-chain.
- **Progress and Rewards**: RP (Replate Points), health streaks, weekly reports, and ERC-721 badges.
- **Paid Basket Insights**: Personalized Basket Insights unlocked with a `$0.05 USDC` x402 payment on Base Mainnet.

---

## 🛠 Tech Stack

- **Blockchain**: Base (EVM-compatible)
- **Smart Contracts**: Solidity ^0.8.22 (UUPS Upgradeable, OpenZeppelin)
- **Frontend**: Next.js 16 + React 19 + Tailwind CSS
- **Backend**: Node.js + Express + TypeScript
- **Database**: Hosted PostgreSQL on Neon
- **OCR**: Google Cloud Vision API
- **Food Data**: Open Food Facts API
- **Product Catalog**: Local Turkish retailer/product aliases and nutrition heuristics.
- **Signing**: EIP-712 typed data with nonce and deadline replay protection.
- **Wallet/SDK**: Farcaster Mini-App SDK, Wagmi, Ethers.js
- **Agent Payments**: x402 v2 with Coinbase CDP facilitator and ERC-8021 Builder Code attribution

---

## 🏗 System Architecture

1.  **Receipt Upload**: User uploads a receipt image from either frontend.
2.  **OCR Processing**: Backend validates the image and uses Google Cloud Vision to extract receipt lines.
3.  **Classification**: Local catalog rules classify products; Open Food Facts is optional enrichment.
4.  **Scoring and Hashing**: Health/nutrition scores are calculated and normalized receipt text becomes a deterministic `receiptHash`.
5.  **User Approval**: The user signs receipt data with EIP-712 typed data containing the hash, nonce, and deadline.
6.  **On-Chain Submit**: The client or relayer submits `submitReceiptWithSig` to `ReplateQuest`.
7.  **Rewards**: The contract records RP (Replate Points), weekly reports, streaks, and eligible ERC-721 badges.
8.  **Insight Payment**: An agent or user wallet signs a `$0.05 USDC` x402 payment on Base Mainnet.
9.  **Settlement**: Coinbase CDP verifies and settles the payment to the configured receiver wallet.
10. **Personalized Basket Insights**: The backend returns rule-based recommendations from the stored derived features.

---

## 📄 Smart Contract: `ReplateQuest.sol`

The core logic resides on-chain to ensure transparency and trust.

- **Proxy Address**: [`0x9d646D474ba0D1bF03E61453898c160b7f9e3E90`](https://basescan.org/address/0x9d646D474ba0D1bF03E61453898c160b7f9e3E90) (Base mainnet, chain ID `8453`)
- **V5 Implementation**: [`0x88d905706c0035ff6ef6ea3d25088f7d1be821b0`](https://basescan.org/address/0x88d905706c0035ff6ef6ea3d25088f7d1be821b0#code), verified on BaseScan; supports EIP-1271 smart-wallet signatures.
- **Receipt security**: EIP-712 nonce/deadline checks plus one-time `receiptHash` consumption via `usedReceiptHashes`.
- **Scoring Logic**:
    - **Health Score**: Based on the ratio of healthy vs. unhealthy items.
    - **Nutrition Score**: Based on fruit/vegetable weight relative to household size (General standard: 300g/day).
- **Points System**: Users earn `BASE_POINTS` (50) plus bonuses for high health/nutrition scores and streaks.

---

## 🚦 Getting Started

### Prerequisites

- Node.js 20.19+ (Next.js 16 and the backend's cross-env 10 require a modern Node.js 20 runtime)
- Google Cloud Vision API Credentials
- Base mainnet RPC and Base USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`); Base Sepolia is optional for test deployments.

### Installation

1.  **Clone the repository**:
    ```bash
    git clone https://github.com/Murat-Selim/Replate.git
    cd Replate
    ```

2.  **Install dependencies**:
    ```bash
    cd backend && npm install
    cd ../frontend-baseapp && npm install
    cd ../frontend-farcaster && npm install
    ```

3.  **Environment Setup**:

    Start from `backend/.env.example` for backend configuration. Copy it to `backend/.env` and fill only the services you intend to use. The frontend apps can each use a local `.env.local` with `NEXT_PUBLIC_API_URL=http://localhost:3001`. Never place private credentials in variables prefixed with `NEXT_PUBLIC_`.

    Frontend apps use `NEXT_PUBLIC_API_URL` to talk to the backend.
    For local development, set it to `http://localhost:3001`.
    Set `USE_OFF_API=true` to enrich unknown local-catalog products with Open Food Facts.
    Default network is `baseMainnet` and default contract is `0x9d646D474ba0D1bF03E61453898c160b7f9e3E90`.
    If you deploy a new contract or switch networks:
    - update `CONTRACT_ADDRESS` in `backend/.env`
    - update `NEXT_PUBLIC_CHAIN` and `NEXT_PUBLIC_CONTRACT_ADDRESS` in both frontend apps
    - keep `NEXT_PUBLIC_BUILDER_CODE` aligned with the backend `BUILDER_CODE`
    - copy the refreshed ABI file into each frontend app if the contract interface changed

    Advanced Basket Insights uses hosted PostgreSQL on Neon and the Coinbase CDP x402 facilitator.
    Configure these backend variables in Vercel (Production):

    - `DATABASE_URL`: Neon pooled PostgreSQL connection string.
    - `DATABASE_SSL=require`.
    - `X402_PAY_TO`: a receiver wallet address different from the paying user wallet.
    - `CDP_API_KEY_ID` and `CDP_API_KEY_SECRET`: CDP credentials; mark both Sensitive.
    - Leave `X402_FACILITATOR_URL` and `X402_FACILITATOR_API_KEY` empty when using CDP.
    - `GOOGLE_CREDENTIALS_JSON`: the complete Google Vision service-account JSON; mark Sensitive.
    - `BUILDER_CODE` and `BUILDER_CODE_SUFFIX`: public attribution values; do not mark Sensitive.

    Run the database migrations once after creating the Neon project:

    ```bash
    cd backend
    npm run db:migrate
    ```

    Environment changes require a new Vercel deployment. `DATABASE_URL`, CDP secrets,
    Google credentials, and private keys must never be committed to the repository.
    Verify a receipt transaction with `npm run check:builder -- 0x<tx-hash>` from `backend`.

### Contract Config

The generated ABI is copied into the backend and both frontends. If the Solidity interface changes, run `npm run export-abi` from `backend`.

### Running the Apps

Run each app in its own terminal:

- **Backend**
  ```bash
  cd backend
  npm install
  npm run dev
  ```
- **Base frontend**
  ```bash
  cd frontend-baseapp
  npm install
  npm run dev
  ```
- **Farcaster frontend**
  ```bash
  cd frontend-farcaster
  npm install
  npm run dev
  ```

API resolution works like this in both frontends:

- If `NEXT_PUBLIC_API_URL` is set, requests go there.
- If it is not set and the app runs on `localhost`, requests go to `http://localhost:3001`.
- If it is not set in production, requests stay relative (`/api/...`). This is useful for the Farcaster app when backend routes are deployed behind the same Vercel domain.

## 📡 API Endpoints (Backend)

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/verify-receipt` | `POST` | Validates and analyzes a receipt, returns the normalized `receiptHash`, and can relay on-chain. |
| `/api/analyze-meal` | `POST` | Returns a visual meal-balance estimate and practical recommendation; no exact calorie claim. |
| `/api/receipts/confirmed` | `POST` | Verifies and persists a successful on-chain receipt using the short-lived server-side analysis staged by `/api/verify-receipt`. |
| `/api/receipts/latest?userAddress=0x...` | `GET` | Restores the latest verified receipt for a wallet. |
| `/api/intelligence/advanced` | `POST` | Returns replay-verifiable receipt intelligence after a `$0.05 USDC` x402 payment; the report includes receipt hash, line items, scores, and a source commitment. |
| `/api/intelligence/basket/{receiptId}` | `GET` | Returns structured basket metrics for the receipt owner (`$0.01 USDC`). |
| `/api/intelligence/price/product/{canonicalProductId}/{currencyCode}/{priceUnit}` | `GET` | Returns currency- and unit-scoped price history, recent observations, and store averages (`$0.01 USDC`). |
| `/api/intelligence/spending/me` | `GET` | Returns wallet spending totals, category shares, food/household split, and 30-day changes grouped by currency (`$0.03 USDC`). |
| `/api/intelligence/behavior/me` | `GET` | Returns the paying wallet's behavior intelligence (`$0.02 USDC`). |
| `/api/intelligence/bundle` | `POST` | Returns selected receipt, spending, behavior, and product price intelligence in one request (`$0.03 USDC`). |
| `/api/signals/product/{canonicalProductId}` | `GET` | Soon / Yakında; signal API currently closed. |
| `/api/signals/category/{category}` | `GET` | Soon / Yakında; signal API currently closed. |
| `/api/signals/merchant/{merchantId}` | `GET` | Soon / Yakında; signal API currently closed. |
| `/api/signals/market` | `GET` | Anonymous product and category unit-price statistics over 30 complete UTC days, grouped by currency/unit; no receipt or account required (`$0.01 USDC`). Groups require 20 receipts and 5 contributors; insufficient data returns 409 without settlement. |
| `/.well-known/agent.json` | `GET` | Agent discovery card with x402 and endpoint metadata. |
| `/openapi.json` | `GET` | OpenAPI discovery document with prices, schemas, and authorization rules. |
| `/.well-known/agent-card.json` | `GET` | Alternate agent card route. |
| `/api/user/:address` | `GET` | Returns user summary, streaks and the current week report. |
| `/api/meta/nonce/:address` | `GET` | Returns the current EIP-712 nonce. |
| `/api/meta/receipt-sig` | `POST` | Relays a signed receipt transaction with `receiptHash`. |

The advanced paid report exposes `report.verification`: the receipt hash, canonical line items, scores, `lineItemDigest`, and `sourceCommitment`. Hashes use SHA-256 with the `sorted-object-keys-v1` canonicalization.

---

## x402 Agent Quickstart

For general-purpose anonymous statistics, use `GET /api/signals/market` with no
body or query parameters. It returns product/category mean and median observed
unit prices without exposing individual receipts or wallets. The existing
receipt-specific APIs below retain their owner restrictions. See
[Bazaar setup and Market activation](backend/BAZAAR.md) for schemas, data
thresholds, validation and listing steps.

Agents can call the paid endpoint with the official x402 fetch client. The wrapper
automatically handles the `402 Payment Required` response, signs the payment, retries
the request, and returns the report. The agent wallet needs Base Mainnet USDC.

```text
# Endpoint
POST https://replate-backend61.vercel.app/api/intelligence/advanced

# Test: should return 402 before payment
curl -i -X POST https://replate-backend61.vercel.app/api/intelligence/advanced \
  -H "Content-Type: application/json" \
  -d '{"receiptId":"1","receiptHash":"0x_VERIFIED_RECEIPT_HASH","userAddress":"0x_AGENT_WALLET_ADDRESS"}'

# Payment: $0.05 USDC · Base Mainnet · exact EIP-3009

# Discovery
GET https://replate-backend61.vercel.app/openapi.json
GET https://replate-backend61.vercel.app/.well-known/agent.json
GET https://replate-backend61.vercel.app/.well-known/agent-card.json
```

Install the client:

```bash
npm install @x402/fetch @x402/evm viem dotenv
```

Create `.env` in the agent project:

```env
EVM_PRIVATE_KEY=0x_AGENT_WALLET_PRIVATE_KEY
REPLATE_API_URL=https://replate-backend61.vercel.app
RECEIPT_ID=1
RECEIPT_HASH=0x_VERIFIED_RECEIPT_HASH
```

Create `agent.mjs`:

```js
import "dotenv/config";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";

const signer = privateKeyToAccount(process.env.EVM_PRIVATE_KEY);
const client = new x402Client();

registerExactEvmScheme(client, { signer });

const fetchWithPayment = wrapFetchWithPayment(fetch, client);
const response = await fetchWithPayment(
  `${process.env.REPLATE_API_URL}/api/intelligence/advanced`,
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      receiptId: process.env.RECEIPT_ID,
      receiptHash: process.env.RECEIPT_HASH,
      userAddress: signer.address,
    }),
  },
);

if (!response.ok) {
  throw new Error(`${response.status}: ${await response.text()}`);
}

console.log(await response.json());
```

The request body is Replate-specific: `receiptId` and `receiptHash` identify an
already verified receipt, while `userAddress` must equal the paying wallet. Unlike
a date-based bulletin endpoint, this report cannot be requested without a verified
receipt reference.

Run it with:

```bash
node agent.mjs
```

The receipt must already be verified and the `userAddress` must match the paying
wallet. Never share `EVM_PRIVATE_KEY`; it belongs only to the agent wallet.

---


## Development checks

The following commands are declared in the committed manifests:

```sh
cd backend
npm run compile
npm run test:contracts
```

For the Base frontend, run `npm run lint` and `npm run build` from `frontend-baseapp/`. Run `npm run build` from `frontend-farcaster/`; its current `lint` script still invokes `next lint`, which is not available in Next.js 16, so that script requires migration before use.

Tests and scripts can depend on environment configuration. Read receipt/meal evaluation scripts before running them against external services. The documentation update does not establish that these checks pass or that deployed contracts have been audited.

Hosted client: [Replate](https://replate-webapp.vercel.app). This is the configured project website; hosted availability and onchain state must be checked separately from local builds.
