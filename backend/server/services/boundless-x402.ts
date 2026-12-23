/** Pays Boundless per request in USDC on Base (x402 "upto": only actual use is charged, at least $0.001). Never logs the wallet key. */
const CHAT_URL = "https://api.inference.boundless.network/x402/v1/chat/completions";
const NETWORK = "eip155:8453";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
/** Never sign for more than $0.05; the largest accepted meal photo is quoted at about $0.035. */
const MAX_HOLD_ATOMIC = 50_000n;

export const isWalletKey = (value: string) => /^0x[a-fA-F0-9]{64}$/.test(value);

/** Carries only a safe, fixed description that may be logged. */
export class X402PaymentError extends Error {}

/** The payment library reads the chain without a signal of its own, so stop waiting for it when time is up. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Asks for the price, signs it with the server wallet and returns the paid response. */
export async function fetchWithX402(body: string, walletKey: string, signal: AbortSignal): Promise<Response> {
  const post = (headers: Record<string, string> = {}) => fetch(CHAT_URL, {
    method: "POST", redirect: "error", signal, headers: { "Content-Type": "application/json", ...headers }, body,
  });
  const quoteResponse = await post();
  if (quoteResponse.status !== 402) return quoteResponse;

  const [{ x402Client, x402HTTPClient }, { UptoEvmScheme }, { privateKeyToAccount }] = await Promise.all([
    import("@x402/core/client"), import("@x402/evm/upto/client"), import("viem/accounts"),
  ]);
  const rpcUrl = (process.env.RPC_URL || process.env.BASE_RPC_URL || "").trim() || "https://base-rpc.publicnode.com";
  const account = privateKeyToAccount(walletKey as `0x${string}`);
  const client = new x402HTTPClient(new x402Client().register(NETWORK, new UptoEvmScheme(account, { rpcUrl })));
  const quote = client.getPaymentRequiredResponse((name) => quoteResponse.headers.get(name), await quoteResponse.json());
  const offer = quote.accepts.find(({ scheme, network, asset }) => scheme === "upto" && network === NETWORK && asset.toLowerCase() === USDC);
  if (!offer) throw new X402PaymentError("no USDC offer on Base");
  if (BigInt(offer.amount) > MAX_HOLD_ATOMIC) throw new X402PaymentError("price above the limit");

  // Sign only the offer checked above.
  const payment = await untilAborted(client.createPaymentPayload({ ...quote, accepts: [offer] }), signal);
  const response = await post(client.encodePaymentSignatureHeader(payment));
  if (response.status === 402) {
    // The gateway's short code (e.g. permit2_insufficient_balance) tells the owner to top up the wallet.
    const { error } = await response.json().catch(() => ({})) as { error?: unknown };
    throw new X402PaymentError(`payment refused${typeof error === "string" && /^[a-z0-9_]{1,60}$/i.test(error) ? `: ${error}` : ""}`);
  }
  if (response.ok) {
    try {
      const settled = client.getPaymentSettleResponse((name) => response.headers.get(name));
      console.info(`Boundless x402 payment: ${settled.amount ? `$${Number(settled.amount) / 1e6}` : "settled"}, tx ${settled.transaction}`);
    } catch { console.warn("Boundless x402 answer carried no payment receipt"); }
  }
  return response;
}
