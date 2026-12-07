import type { PoolClient } from "pg";
import { MIN_SIGNAL_SAMPLE_SIZE } from "./signal-engine.js";

export const MIN_MARKET_CONTRIBUTORS = 5;
export const MARKET_STATISTICS_VERSION = "market-statistics-v1";
export const MARKET_GROUP_LIMIT = 100;

type Db = Pick<PoolClient, "query">;

export async function buildMarketStatistics(db: Db, now = new Date()) {
  const end = new Date(now);
  end.setUTCHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 30);
  const startDate = start.toISOString().slice(0, 10);
  const endDateExclusive = end.toISOString().slice(0, 10);

  const aggregate = async (kind: "products" | "categories") => {
    // Only these fixed dimensions are interpolated; callers cannot select a cohort.
    const dimensions = kind === "products" ? "cp.id AS product_id, cp.display_name" : "ri.spending_category AS category";
    const groupBy = kind === "products" ? "cp.id, cp.display_name" : "ri.spending_category";
    const output = kind === "products" ? "product_id, display_name" : "category";
    const result = await db.query(
      `WITH receipt_prices AS (
         SELECT ${dimensions}, r.id AS receipt_id, r.user_id, r.currency_code, ri.price_unit,
                AVG(ri.unit_price) AS unit_price
         FROM receipt_items ri
         JOIN receipts r ON r.id = ri.receipt_id
         JOIN canonical_products cp ON cp.id = ri.canonical_product_id
         WHERE r.receipt_date >= $1::date AND r.receipt_date < $2::date
           AND r.verified_at < ($2::date::timestamp AT TIME ZONE 'UTC')
           AND r.total_spent_source = 'receipt_total'
           AND r.currency_code ~ '^[A-Z]{3}$'
           AND ri.price_unit IN ('each', 'kg', 'liter')
           AND ri.unit_price > 0 AND ri.unit_price < 'Infinity'::numeric
           AND ri.normalization_confidence >= 0.8 AND ri.spending_category <> 'other'
         GROUP BY ${groupBy}, r.id, r.user_id, r.currency_code, ri.price_unit
       )
       SELECT ${output}, currency_code, price_unit,
              COUNT(DISTINCT receipt_id) AS receipt_count, COUNT(DISTINCT user_id) AS contributor_count,
              ROUND(AVG(unit_price), 4) AS average_unit_price,
              ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY unit_price))::numeric, 4) AS median_unit_price
       FROM receipt_prices
       GROUP BY ${output}, currency_code, price_unit
       HAVING COUNT(DISTINCT receipt_id) >= $3 AND COUNT(DISTINCT user_id) >= $4
       ORDER BY receipt_count DESC, ${output}, currency_code, price_unit
       LIMIT ${MARKET_GROUP_LIMIT}`,
      [startDate, endDateExclusive, MIN_SIGNAL_SAMPLE_SIZE, MIN_MARKET_CONTRIBUTORS],
    );
    return result.rows.map((row) => ({
      ...(kind === "products"
        ? { canonicalProductId: String(row.product_id), displayName: String(row.display_name) }
        : { category: String(row.category) }),
      currencyCode: String(row.currency_code),
      priceUnit: String(row.price_unit),
      receiptCount: Number(row.receipt_count),
      averageUnitPrice: Number(row.average_unit_price),
      medianUnitPrice: Number(row.median_unit_price),
    }));
  };

  const [products, categories] = await Promise.all([aggregate("products"), aggregate("categories")]);
  if (!products.length && !categories.length) return null;
  return {
    period: { startDate, endDateExclusive, days: 30 },
    products,
    categories,
    privacy: { minimumReceipts: MIN_SIGNAL_SAMPLE_SIZE, minimumContributors: MIN_MARKET_CONTRIBUTORS },
    groupLimit: MARKET_GROUP_LIMIT,
    source: "replate-verified-receipts",
    calculationVersion: MARKET_STATISTICS_VERSION,
    informationalOnly: true,
  };
}
