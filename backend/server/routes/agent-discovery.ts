import { Request, Response, Router } from "express";
import { INTELLIGENCE_PRICING, runtimeConfig } from "../config.js";
import { x402Configured } from "../services/x402.js";
import { MEAL_DESCRIPTION, MEAL_INPUT_EXAMPLE, MEAL_INPUT_SCHEMA, MEAL_RESPONSE_EXAMPLE, MEAL_RESPONSE_SCHEMA } from "../services/meal-discovery.js";
import { INTELLIGENCE_DISCOVERY } from "../services/intelligence-discovery.js";
import { MARKET_DESCRIPTION, MARKET_INPUT_SCHEMA, MARKET_RESPONSE_EXAMPLE, MARKET_RESPONSE_SCHEMA } from "../services/market-discovery.js";

const router = Router();
type Method = "GET" | "POST";
type Price = { usd: string; atomic: string };
type Input = { name: string; in: "path" | "query" | "header" | "json"; required: boolean; description: string };
type Capability = {
  id: string;
  name: string;
  method: Method;
  path: string;
  description: string;
  price?: Price;
  status: "live" | "soon";
  input: Input[];
  output: string[];
  authorization?: string;
};

function baseUrl(req: Request): string {
  const protocol = req.get("x-forwarded-proto")?.split(",")[0] || req.protocol;
  return `${protocol}://${req.get("host")}`;
}

function x402Metadata(price: Price = INTELLIGENCE_PRICING.advancedReceipt) {
  const facilitator = runtimeConfig.x402FacilitatorUrl || "https://api.cdp.coinbase.com/platform/v2/x402";
  return {
    version: 2,
    scheme: "exact",
    network: runtimeConfig.x402Network,
    asset: runtimeConfig.x402Asset,
    price: `$${price.usd}`,
    amountAtomic: price.atomic,
    payTo: runtimeConfig.x402PayTo,
    facilitator,
    builderCode: runtimeConfig.builderCode,
    paymentRequiredHeader: "PAYMENT-REQUIRED",
    paymentSignatureHeader: "PAYMENT-SIGNATURE",
    paymentResponseHeader: "PAYMENT-RESPONSE",
  };
}

const receiptPathInput = (name: string): Input[] => [{ name, in: "path", required: true, description: `Verified ${name}.` }];
const capabilities: Capability[] = [
  { id: "advancedReceipt", name: "Advanced Receipt Intelligence", method: "POST", path: "/api/intelligence/advanced", description: "Generate a replay-verifiable report bound to the verified receipt, line items, scores, and rule versions.", price: INTELLIGENCE_PRICING.advancedReceipt, status: "live", input: [
    { name: "receiptId", in: "json", required: true, description: "Verified receipt ID." },
    { name: "receiptHash", in: "json", required: true, description: "Verified receipt hash." },
    { name: "userAddress", in: "json", required: true, description: "Receipt owner and paying wallet." },
  ], output: ["report.receiptId", "report.healthScore", "report.nutritionScore", "report.verification.receiptHash", "report.verification.lineItems", "report.verification.lineItemDigest", "report.verification.sourceCommitment", "report.verification.hashAlgorithm", "report.verification.canonicalization"], authorization: "receipt owner and x402 payer must match" },
  { id: "mealAnalysis", name: "Meal Photo Analysis", method: "POST", path: "/api/analyze-meal", description: MEAL_DESCRIPTION, price: INTELLIGENCE_PRICING.mealAnalysis, status: "live", input: [
    { name: "imageBase64", in: "json", required: true, description: "Base64-encoded meal photo." },
    { name: "txHash", in: "json", required: true, description: "Confirmed USDC transfer bound to this photo." },
    { name: "payerAddress", in: "json", required: true, description: "Wallet sending the USDC transfer." },
  ], output: ["data.detectedLabels", "data.components", "data.balanceScore", "data.insight", "data.recommendation", "data.plate", "data.items", "data.missingGroups", "data.diversity"] },
  { id: "marketStatistics", name: "Anonymous Market Statistics", method: "GET", path: "/api/signals/market", description: MARKET_DESCRIPTION, price: INTELLIGENCE_PRICING.marketStatistics, status: "live", input: [], output: ["data.period", "data.products", "data.categories", "data.privacy"], authorization: "Any verified x402 payer; no Replate registration or receipt ownership required." },
  { id: "spendingBreakdown", name: "Spending Breakdown", method: "GET", path: "/api/intelligence/spending/me", description: "Return receipt totals, category amounts and 30-day category-share changes grouped by currency, including food and household totals, for the paying wallet.", price: INTELLIGENCE_PRICING.spendingBreakdown, status: "live", input: [], output: ["currencies"] },
  { id: "receiptSpendingBreakdown", name: "Receipt Spending Breakdown", method: "GET", path: "/api/intelligence/spending/receipt/{receiptId}", description: "Return priced-item spending totals and category shares for one verified receipt only, in the receipt currency.", price: INTELLIGENCE_PRICING.receiptSpendingBreakdown, status: "live", input: receiptPathInput("receiptId"), output: ["receiptId", "currencyCode", "pricedItemsTotal", "pricedItemCount", "categories"] },
  { id: "basket", name: "Basket Intelligence", method: "GET", path: "/api/intelligence/basket/{receiptId}", description: "Summarize the verified basket composition and balance.", price: INTELLIGENCE_PRICING.basket, status: "live", input: receiptPathInput("receiptId"), output: ["basketScore", "basketDiversity", "healthyItemRatio", "fruitVegRatio", "categories"] },
  { id: "productPrice", name: "Receipt Product Prices", method: "GET", path: "/api/intelligence/price/receipt/{receiptId}", description: "Return priced line items from this verified receipt only, in one paid request; no cross-receipt or market aggregates.", price: INTELLIGENCE_PRICING.productPrice, status: "live", input: receiptPathInput("receiptId"), output: ["receiptId", "currencyCode", "products"] },
  { id: "behavior", name: "Behavior Intelligence", method: "GET", path: "/api/intelligence/behavior/me", description: "Return privacy-preserving purchase behavior for the paying wallet.", price: INTELLIGENCE_PRICING.behavior, status: "live", input: [{ name: "PAYMENT-SIGNATURE", in: "header", required: false, description: "Optional x402 payment signature; omit it first to receive the 402 payment challenge." }], output: ["purchaseFrequency", "topCategories", "basketTrend", "repeatPurchaseRatio"], authorization: "x402 payer must be a registered wallet" },
  { id: "productSignal", name: "Product Signal", method: "GET", path: "/api/signals/product/{canonicalProductId}", description: "Product signals are coming soon / Yakında.", price: INTELLIGENCE_PRICING.productSignal, status: "soon", input: receiptPathInput("canonicalProductId"), output: ["priceScore", "dealScore", "demandScore", "priceMomentum", "sampleSize", "confidence", "signalVersion", "calculationVersion"] },
  { id: "categorySignal", name: "Category Signal", method: "GET", path: "/api/signals/category/{category}", description: "Category signals are coming soon / Yakında.", price: INTELLIGENCE_PRICING.categorySignal, status: "soon", input: receiptPathInput("category"), output: ["priceMomentum30d", "demandMomentum30d", "observationCount", "confidence", "signalVersion", "calculationVersion"] },
  { id: "merchantSignal", name: "Merchant Signal", method: "GET", path: "/api/signals/merchant/{merchantId}", description: "Merchant signals are coming soon / Yakında.", price: INTELLIGENCE_PRICING.merchantSignal, status: "soon", input: receiptPathInput("merchantId"), output: ["average_basket_value", "price_competitiveness", "category_strength", "deal_frequency", "observation_count", "confidence"] },
];
const publicCapabilities = capabilities.filter((capability) => capability.id === "marketStatistics");

for (const capability of capabilities) {
  const metadata = INTELLIGENCE_DISCOVERY[capability.id];
  if (metadata) {
    capability.description = metadata.description;
    capability.authorization = metadata.authorization;
  }
}

function endpointDescription(capability: Capability): Record<string, unknown> {
  const operation: Record<string, unknown> = {
    operationId: capability.id,
    summary: capability.name,
    description: capability.description,
    "x-status": capability.status,
    "x-bazaar-discoverable": publicCapabilities.includes(capability),
    responses: capability.status === "soon"
      ? { "501": { description: "This capability is coming soon / Yakında." } }
      : {
        "200": {
          description: "JSON intelligence response.",
          content: { "application/json": { schema: responseSchema(capability) } },
        },
        "402": { description: "Payment required; retry with PAYMENT-SIGNATURE." },
        "400": { description: "Invalid request." },
        "404": { description: "Resource not found." },
        "409": { description: "Data or signal is not ready." },
      },
  };
  if (capability.status === "soon") operation.security = [];
  if (capability.status === "live" && capability.price && capability.id !== "mealAnalysis") {
    const payment = x402Metadata(capability.price);
    operation["x-payment-info"] = { price: { mode: "fixed", currency: "USDC", amount: capability.price.usd }, protocols: [{ x402: {} }] };
    operation.x402 = payment;
  }
  if (capability.method === "GET") {
    operation.parameters = capability.input.map((input) => ({ name: input.name, in: input.in, required: input.required, description: input.description, schema: { type: "string" } }));
  } else {
    operation.requestBody = {
      required: true,
      content: { "application/json": { schema: { type: "object", required: capability.input.filter((input) => input.required).map((input) => input.name), properties: Object.fromEntries(capability.input.map((input) => [input.name, { type: input.name === "include" ? "array" : "string", description: input.description }])) } } },
    };
  }
  if (capability.id === "mealAnalysis") {
    operation.requestBody = {
      required: true,
      content: { "application/json": { schema: MEAL_INPUT_SCHEMA, example: MEAL_INPUT_EXAMPLE } },
    };
    operation["x-payment-method"] = "contract-call";
    operation["x-payment-info"] = { price: { mode: "fixed", currency: "USDC", amount: INTELLIGENCE_PRICING.mealAnalysis.usd },
      network: runtimeConfig.x402Network, asset: runtimeConfig.x402Asset,
      contract: runtimeConfig.contractAddress, method: "analyzeMeal(bytes32 imageHash)", quoteUrl: "/api/analyze-meal/payment" };
    delete (operation.responses as Record<string, unknown>)["402"];
    const responses = operation.responses as Record<string, unknown>;
    responses["200"] = {
      description: "Estimated visual meal composition and balance; not an exact nutrition or calorie measurement.",
      content: { "application/json": { schema: MEAL_RESPONSE_SCHEMA, example: MEAL_RESPONSE_EXAMPLE } },
    };
    responses["422"] = { description: "Invalid image, no visible meal, or reverted payment. A completed transfer is not automatically refunded." };
    responses["502"] = { description: "Meal analysis could not finish. Retry the same photo and txHash without paying again." };
    responses["503"] = { description: "Meal analysis payments are unavailable." };
    responses["202"] = { description: "The same paid analysis is processing; poll with the same txHash." };
    responses["409"] = { description: "The USDC transfer is not confirmed yet." };
  }
  if (capability.id === "marketStatistics") {
    operation["x-authorization"] = capability.authorization;
    operation["x-input-schema"] = MARKET_INPUT_SCHEMA;
    const responses = operation.responses as Record<string, unknown>;
    responses["200"] = { description: "Anonymous, receipt-weighted price statistics by currency and unit.",
      content: { "application/json": { schema: MARKET_RESPONSE_SCHEMA, example: MARKET_RESPONSE_EXAMPLE } } };
    responses["409"] = { description: "No group meets the 20-receipt and 5-contributor thresholds; no USDC payment is settled." };
    responses["503"] = { description: "Market statistics or payments are unavailable; no USDC payment is settled." };
  }
  const metadata = INTELLIGENCE_DISCOVERY[capability.id];
  if (metadata) {
    const discovery = metadata.discovery;
    const responses = operation.responses as Record<string, unknown>;
    responses["200"] = { description: "JSON intelligence scoped to the verified x402 payer.",
      content: { "application/json": { schema: discovery.output?.schema, example: discovery.output?.example } } };
    responses["401"] = { description: "The payment payer does not match the request." };
    responses["403"] = { description: "Payment or ownership authorization failed; private data is not returned." };
    responses["503"] = { description: "Payments are not configured." };
    operation["x-authorization"] = metadata.authorization;
    if ("bodyType" in discovery) operation.requestBody = { required: true,
      content: { "application/json": { schema: discovery.inputSchema, example: discovery.input } } };
  }
  return { [capability.method.toLowerCase()]: operation };
}

function agentManifest(origin: string) {
  const payment = x402Metadata(publicCapabilities[0]?.price);
  return {
    name: "Replate Intelligence",
    description: "Replate Intelligence APIs on Base.",
    url: origin,
    version: "1.0.0",
    capabilities: ["x402", "agent-native", "market-statistics"],
    x402: { enabled: x402Configured, facilitator: payment.facilitator, network: payment.network, asset: "USDC", assetAddress: payment.asset, builderCode: payment.builderCode },
    agenticWallets: { compatible: true, skills: ["search-for-service", "pay-for-service"], installCommand: "npx skills add coinbase/agentic-wallet-skills" },
    endpoints: publicCapabilities.map((capability) => ({
      path: capability.path,
      method: capability.method,
      status: capability.status,
      description: capability.description,
      payment: capability.status === "live" && capability.price ? x402Metadata(capability.price) : undefined,
      parameters: capability.input,
      output: capability.output,
      authorization: capability.authorization,
    })),
    tags: ["market-statistics", "food", "nutrition", "prices", "x402", "agent-native"],
    builderCode: payment.builderCode,
    openapiUrl: `${origin}/openapi.json`,
  };
}

function responseSchema(capability: Capability): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const objectFields = new Set(["report", "basket", "price", "behavior", "categories", "purchaseFrequency"]);
  const arrayFields = new Set(["items", "products", "recommendations", "productPrices", "topCategories", "currencies", "storePrices"]);
  const stringFields = new Set(["currencyCode"]);
  for (const field of capability.output) {
    const root = field.split(".")[0];
    if (properties[root]) continue;
    properties[root] = objectFields.has(root)
      ? { type: "object" }
      : arrayFields.has(root)
        ? { type: "array", items: { type: "object" } }
        : stringFields.has(root)
          ? { type: "string" }
        : { type: "number" };
  }
  return { type: "object", properties, additionalProperties: true };
}

function openApiDocument(origin: string) {
  const payment = x402Metadata();
  return {
    openapi: "3.1.0",
    info: {
      title: "Replate Intelligence API",
      version: "1.0.0",
      description: "Meal analysis, anonymous market statistics and owner-authorized receipt intelligence for autonomous agents.",
      "x-guidance": "Public x402 discovery advertises Anonymous Market Statistics. Meal Analysis uses a normal USDC transfer. Private receipt and wallet endpoints remain documented for their owners, with x-bazaar-discoverable=false. Other live paid endpoints return a 402 challenge; pay the listed USDC amount on Base Mainnet and retry with PAYMENT-SIGNATURE. Market Statistics returns 409 without settlement if no cohort is large enough.",
    },
    servers: [{ url: origin }],
    paths: Object.fromEntries(capabilities.map((capability) => [capability.path, endpointDescription(capability)])),
    "x402": payment,
  };
}

router.get("/openapi.json", (req, res) => res.set("Cache-Control", "public, max-age=300").json(openApiDocument(baseUrl(req))));
router.get("/.well-known/agent.json", (req, res) => res.set("Cache-Control", "public, max-age=300").json(agentManifest(baseUrl(req))));
router.get("/.well-known/agent-card.json", (req: Request, res: Response) => {
  const origin = baseUrl(req);
  const payment = x402Metadata(publicCapabilities[0]?.price);
  res.set("Cache-Control", "public, max-age=300").json({
    name: "Replate Intelligence",
    description: "Replate Intelligence APIs on Base.",
    url: origin,
    version: "1.0.0",
    protocolVersion: "0.3.0",
    documentationUrl: `${origin}/openapi.json`,
    capabilities: { streaming: false, pushNotifications: false, stateTransitionHistory: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    skills: publicCapabilities.map((capability) => ({
      id: capability.id,
      name: capability.name,
      description: capability.description,
      tags: capability.id === "marketStatistics" ? ["market-statistics", "food", "prices", "anonymous", "x402"] : ["meal-analysis", "food", "nutrition", "vision", "x402"],
      examples: [`Use ${capability.method} ${capability.path}.`],
      inputModes: ["application/json"],
      outputModes: ["application/json"],
      endpoint: `${origin}${capability.path}`,
      x402: capability.price ? x402Metadata(capability.price) : undefined,
    })),
    openapiUrl: `${origin}/openapi.json`,
    x402: { ...payment, enabled: x402Configured },
  });
});

export default router;
