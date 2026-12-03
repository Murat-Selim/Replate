import { ethers } from "ethers";
import type { PoolClient } from "pg";
import { INTELLIGENCE_PRICING, PLUS_PLAN, runtimeConfig } from "../config.js";
import { getDatabasePool } from "../db.js";
import { MealPaymentError, mealPaymentInfo } from "./meal-payment.js";

const token = new ethers.Interface(["event Transfer(address indexed from, address indexed to, uint256 value)"]);

export interface Subscription {
  id: string;
  startsAt: string;
  endsAt: string;
  analysisLimit: number;
  analysesUsed: number;
  mealPlanLimit: number;
  mealPlansUsed: number;
}

export function plusQuote() {
  const { chainId, asset, payTo } = mealPaymentInfo();
  return {
    chainId, asset, payTo,
    amount: INTELLIGENCE_PRICING.plusMembership.atomic,
    price: INTELLIGENCE_PRICING.plusMembership.usd,
    periodDays: PLUS_PLAN.periodDays,
    analysisLimit: PLUS_PLAN.analysisLimit,
    mealPlanLimit: PLUS_PLAN.mealPlanLimit,
    coachDailyLimit: PLUS_PLAN.coachDailyLimit,
    autoRenew: false,
  };
}

const toSubscription = (row: Record<string, any>): Subscription => ({
  id: String(row.id),
  startsAt: new Date(row.starts_at).toISOString(),
  endsAt: new Date(row.ends_at).toISOString(),
  analysisLimit: Number(row.analysis_limit),
  analysesUsed: Number(row.analyses_used),
  mealPlanLimit: Number(row.meal_plan_limit),
  mealPlansUsed: Number(row.meal_plans_used),
});

/** The membership period covering now; renewals bought early start when the current one ends. */
export async function activeSubscription(wallet: string, client: Pick<PoolClient, "query"> = getDatabasePool()): Promise<Subscription | null> {
  const { rows } = await client.query(
    `SELECT * FROM subscriptions WHERE user_wallet = $1 AND starts_at <= NOW() AND ends_at > NOW()
     ORDER BY starts_at ASC LIMIT 1`, [wallet],
  );
  return rows[0] ? toSubscription(rows[0]) : null;
}

export async function billingStatus(wallet: string) {
  const pool = getDatabasePool();
  const [current, latest, coach] = await Promise.all([
    activeSubscription(wallet),
    pool.query("SELECT MAX(ends_at) AS ends_at FROM subscriptions WHERE user_wallet = $1 AND ends_at > NOW()", [wallet]),
    pool.query("SELECT messages FROM coach_usage WHERE user_wallet = $1 AND usage_date = CURRENT_DATE", [wallet]),
  ]);
  const paidThrough = latest.rows[0]?.ends_at ? new Date(latest.rows[0].ends_at).toISOString() : null;
  return {
    plan: current ? "plus" as const : "free" as const,
    subscription: current,
    paidThrough,
    coach: { usedToday: Number(coach.rows[0]?.messages ?? 0), dailyLimit: PLUS_PLAN.coachDailyLimit },
    quote: plusQuote(),
  };
}

/** Checks a confirmed Base USDC transfer of exactly the Plus price from the signed-in wallet to Replate. */
export function assertPlusTransfer(
  receipt: { status: number | null; logs: ReadonlyArray<{ address: string; topics: readonly string[]; data: string }> },
  wallet: string,
) {
  const quote = plusQuote();
  if (receipt.status !== 1) throw new MealPaymentError("Payment transaction reverted. You can try a new payment.", 422, "PAYMENT_REVERTED");
  if (wallet.toLowerCase() === quote.payTo.toLowerCase()) throw new MealPaymentError("Use a wallet different from the payment recipient", 400, "SELF_PAYMENT");
  const paid = receipt.logs.some((log) => {
    if (log.address.toLowerCase() !== quote.asset.toLowerCase()) return false;
    try {
      const event = token.parseLog({ topics: [...log.topics], data: log.data });
      return event?.name === "Transfer" && event.args.from.toLowerCase() === wallet.toLowerCase()
        && event.args.to.toLowerCase() === quote.payTo.toLowerCase() && event.args.value === BigInt(quote.amount);
    } catch { return false; }
  });
  if (!paid) throw new MealPaymentError(`A confirmed ${quote.price} USDC transfer from your wallet is required`, 403, "INVALID_PAYMENT");
}

/**
 * Activates (or extends) Replate Plus for one verified payment. Idempotent per transaction:
 * repeating the call returns the same membership period and never adds a second one.
 */
export async function activatePlus(wallet: string, txHashInput: string): Promise<Subscription> {
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHashInput)) throw new MealPaymentError("A payment transaction hash is required", 400, "INVALID_PAYMENT_REQUEST");
  const txHash = txHashInput.toLowerCase();
  const identifier = `base-transfer:${txHash}`;
  const pool = getDatabasePool();
  const existing = await pool.query("SELECT * FROM subscriptions WHERE payment_identifier = $1", [identifier]);
  if (existing.rows[0]) {
    if (existing.rows[0].user_wallet !== wallet) throw new MealPaymentError("This payment belongs to another wallet", 403, "PAYMENT_ALREADY_USED");
    return toSubscription(existing.rows[0]);
  }

  let builderCodeAttributed = false;
  const request = new ethers.FetchRequest(runtimeConfig.rpcUrl || "https://base-rpc.publicnode.com");
  request.timeout = 15000;
  const provider = new ethers.JsonRpcProvider(request, 8453, { staticNetwork: true });
  try {
    const [transaction, receipt] = await Promise.all([provider.getTransaction(txHash), provider.getTransactionReceipt(txHash)]);
    if (!transaction || !receipt) throw new MealPaymentError("Waiting for payment confirmation", 409, "PAYMENT_PENDING");
    assertPlusTransfer(receipt, wallet);
    builderCodeAttributed = transaction.data.toLowerCase().includes(runtimeConfig.builderCodeSuffix.toLowerCase());
  } finally { provider.destroy(); }

  const quote = plusQuote();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO x402_payments
       (user_wallet, payer_wallet, payer_address, amount, asset, network, payment_status, transaction_hash,
        payment_identifier, resource_type, resource_id, endpoint, source_snapshot, settled_at, builder_code_attributed)
       VALUES ($1,$1,$1,$2,$3,'eip155:8453','settled',$4,$5,'plus_subscription',$1,'POST /api/billing/subscription',$6,NOW(),$7)
       ON CONFLICT (payment_identifier) DO NOTHING`,
      [wallet, quote.amount, quote.asset, txHash, identifier, { state: "completed" }, builderCodeAttributed],
    );
    const ledger = await client.query("SELECT payer_wallet, resource_type FROM x402_payments WHERE payment_identifier = $1", [identifier]);
    if (ledger.rows[0]?.payer_wallet?.toLowerCase() !== wallet || ledger.rows[0]?.resource_type !== "plus_subscription") {
      throw new MealPaymentError("This payment was already used for something else", 403, "PAYMENT_ALREADY_USED");
    }
    // Serialize renewals per wallet so two payments never get overlapping periods.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`replate-plus:${wallet}`]);
    const again = await client.query("SELECT * FROM subscriptions WHERE payment_identifier = $1", [identifier]);
    if (again.rows[0]) { await client.query("COMMIT"); return toSubscription(again.rows[0]); }
    const { rows } = await client.query(
      `INSERT INTO subscriptions
       (user_wallet, payment_identifier, transaction_hash, amount, starts_at, ends_at, analysis_limit, meal_plan_limit)
       SELECT $1, $2, $3, $4, s.start, s.start + make_interval(days => $5), $6, $7
       FROM (SELECT GREATEST(NOW(), COALESCE(MAX(ends_at), NOW())) AS start FROM subscriptions WHERE user_wallet = $1) s
       RETURNING *`,
      [wallet, identifier, txHash, quote.amount, PLUS_PLAN.periodDays, PLUS_PLAN.analysisLimit, PLUS_PLAN.mealPlanLimit],
    );
    await client.query("COMMIT");
    return toSubscription(rows[0]);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}
