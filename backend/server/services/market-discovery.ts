import { MARKET_GROUP_LIMIT, MARKET_STATISTICS_VERSION, MIN_MARKET_CONTRIBUTORS } from "./market-statistics.js";
import { MIN_SIGNAL_SAMPLE_SIZE } from "./signal-engine.js";

export const MARKET_DESCRIPTION = "Anonymous product and category price statistics from verified Replate receipts over the previous 30 complete UTC days. Groups are separated by currency and price unit, with at least 20 receipts and 5 contributors each. Returns receipt-weighted mean and median observed unit prices. No receipt ID, user history or Replate account is required. Observed package variants may differ; these are not live market quotes or an inflation index.";
export const MARKET_INPUT_SCHEMA = { type: "object", properties: {}, additionalProperties: false };

const priceProperties = {
  currencyCode: { type: "string", pattern: "^[A-Z]{3}$" },
  priceUnit: { type: "string", enum: ["each", "kg", "liter"] },
  receiptCount: { type: "integer", minimum: MIN_SIGNAL_SAMPLE_SIZE },
  averageUnitPrice: { type: "number", exclusiveMinimum: 0 },
  medianUnitPrice: { type: "number", exclusiveMinimum: 0 },
};
const priceFields = Object.keys(priceProperties);
export const MARKET_RESPONSE_SCHEMA = {
  type: "object", required: ["success", "data"], additionalProperties: false,
  properties: {
    success: { type: "boolean", const: true },
    data: {
      type: "object", required: ["period", "products", "categories", "privacy", "groupLimit", "source", "calculationVersion", "informationalOnly"], additionalProperties: false,
      properties: {
        period: { type: "object", required: ["startDate", "endDateExclusive", "days"], properties: {
          startDate: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }, endDateExclusive: { type: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }, days: { type: "integer", const: 30 },
        } },
        products: { type: "array", maxItems: MARKET_GROUP_LIMIT, items: {
          type: "object", required: ["canonicalProductId", "displayName", ...priceFields], additionalProperties: false,
          properties: { canonicalProductId: { type: "string", pattern: "^[0-9]+$" }, displayName: { type: "string" }, ...priceProperties },
        } },
        categories: { type: "array", maxItems: MARKET_GROUP_LIMIT, items: {
          type: "object", required: ["category", ...priceFields], additionalProperties: false,
          properties: { category: { type: "string" }, ...priceProperties },
        } },
        privacy: { type: "object", required: ["minimumReceipts", "minimumContributors"], properties: {
          minimumReceipts: { type: "integer", const: MIN_SIGNAL_SAMPLE_SIZE }, minimumContributors: { type: "integer", const: MIN_MARKET_CONTRIBUTORS },
        } },
        groupLimit: { type: "integer", const: MARKET_GROUP_LIMIT },
        source: { type: "string", const: "replate-verified-receipts" },
        calculationVersion: { type: "string", const: MARKET_STATISTICS_VERSION },
        informationalOnly: { type: "boolean", const: true },
      },
    },
  },
};

// Synthetic cohort, never copied from a user's receipt.
export const MARKET_RESPONSE_EXAMPLE = {
  success: true,
  data: {
    period: { startDate: "2026-09-20", endDateExclusive: "2026-10-20", days: 30 },
    products: [{ canonicalProductId: "42", displayName: "Example apples", currencyCode: "TRY", priceUnit: "kg", receiptCount: 25, averageUnitPrice: 45.5, medianUnitPrice: 44 }],
    categories: [{ category: "produce", currencyCode: "TRY", priceUnit: "kg", receiptCount: 40, averageUnitPrice: 38.25, medianUnitPrice: 37 }],
    privacy: { minimumReceipts: MIN_SIGNAL_SAMPLE_SIZE, minimumContributors: MIN_MARKET_CONTRIBUTORS },
    groupLimit: MARKET_GROUP_LIMIT,
    source: "replate-verified-receipts",
    calculationVersion: MARKET_STATISTICS_VERSION,
    informationalOnly: true,
  },
};
