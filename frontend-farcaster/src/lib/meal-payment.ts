import { encodeFunctionData, erc20Abi, sha256, type Hex, type PublicClient, type WalletClient } from "viem";
import { base } from "viem/chains";
import { getApiUrl } from "@/lib/api";
import { DATA_SUFFIX } from "@/lib/farcasterConfig";
import { CONTRACT_ADDRESS } from "@/lib/network";
import type { MealAnalysis } from "@/lib/intelligence";
import type { MealHighlights } from "@/lib/nutrition";

export interface MealAnalysisResponse { data: MealAnalysis; mealId: string | null; highlights: MealHighlights | null; access: "single" }

const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const MEAL_FEE = BigInt(10000);
const ANALYZE_MEAL_ABI = [{
    type: "function", name: "analyzeMeal", stateMutability: "nonpayable",
    inputs: [{ name: "imageHash", type: "bytes32" }], outputs: [{ name: "requestId", type: "uint256" }],
}] as const;
const pendingPayments = new Map<string, Hex>();

export async function requestMealAnalysis(
    walletClient: WalletClient,
    imageBase64: string,
    options: { smartWallet?: boolean; publicClient?: PublicClient; onPayment?: (hash: Hex | null) => void; note?: string } = {},
): Promise<MealAnalysisResponse> {
    const account = walletClient.account;
    if (!account) throw new Error("Connect a Base wallet to pay for meal analysis.");
    const image = imageBase64.split(",")[1] || imageBase64;
    const imageHash = sha256(Uint8Array.from(atob(image), (character) => character.charCodeAt(0)));
    const key = `replate:meal-payment:8453:${account.address.toLowerCase()}:${imageHash}`;
    let txHash = pendingPayments.get(key);
    if (!txHash) {
        try {
            const saved = window.localStorage.getItem(key);
            if (/^0x[a-fA-F0-9]{64}$/.test(saved || "")) txHash = saved as Hex;
        } catch { /* Keep the payment in memory when storage is disabled. */ }
    }
    if (!txHash) {
        const quoteResponse = await fetch(getApiUrl("/api/analyze-meal/payment"), { signal: AbortSignal.timeout(20000) });
        const quote = await quoteResponse.json().catch(() => ({}));
        if (!quoteResponse.ok || !quote.success) throw new Error(quote.error || "Meal analysis payments are unavailable.");
        const payment = quote.payment;
        if (payment?.chainId !== 8453 || payment?.asset?.toLowerCase() !== USDC.toLowerCase()
            || payment?.amount !== "10000" || payment?.contract?.toLowerCase() !== CONTRACT_ADDRESS.toLowerCase()) {
            throw new Error("Unexpected meal payment details. No transaction was sent.");
        }
        if (await walletClient.getChainId() !== 8453) await walletClient.switchChain({ id: 8453 });
        // Paid on-chain: ReplateQuest.analyzeMeal(imageHash) pulls 0.01 USDC and emits MealAnalysisRequested.
        const approve = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [CONTRACT_ADDRESS, MEAL_FEE] });
        const analyze = encodeFunctionData({ abi: ANALYZE_MEAL_ABI, functionName: "analyzeMeal", args: [imageHash] });
        if (options.smartWallet) {
            // Base reads the builder code from the end of userOp.callData, so the wallet appends it, not an inner call.
            const calls = await walletClient.sendCallsSync({ account, chain: base,
                capabilities: { dataSuffix: { value: DATA_SUFFIX, optional: true } },
                calls: [{ to: USDC, data: approve }, { to: CONTRACT_ADDRESS, data: analyze }] });
            txHash = calls.receipts?.at(-1)?.transactionHash;
            if (!txHash) throw new Error("The wallet did not return a transaction hash. Check your wallet history before paying again.");
        } else {
            const publicClient = options.publicClient;
            if (!publicClient) throw new Error("Base network is not ready. Try again in a moment.");
            const allowance = await publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [account.address, CONTRACT_ADDRESS] });
            if (allowance < MEAL_FEE) {
                const approveHash = await walletClient.writeContract({ account, chain: base, address: USDC, abi: erc20Abi,
                    functionName: "approve", args: [CONTRACT_ADDRESS, MEAL_FEE], dataSuffix: DATA_SUFFIX });
                const approval = await publicClient.waitForTransactionReceipt({ hash: approveHash });
                if (approval.status !== "success") throw new Error("USDC approval failed. No payment was made.");
            }
            txHash = await walletClient.writeContract({ account, chain: base, address: CONTRACT_ADDRESS, abi: ANALYZE_MEAL_ABI,
                functionName: "analyzeMeal", args: [imageHash], dataSuffix: DATA_SUFFIX });
        }
        pendingPayments.set(key, txHash);
        try { window.localStorage.setItem(key, txHash); } catch { /* Retain it in memory for retries. */ }
    }
    options.onPayment?.(txHash);
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
        const response = await fetch(getApiUrl("/api/analyze-meal"), {
            method: "POST", signal: AbortSignal.timeout(60000), headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageBase64: image, payerAddress: account.address, txHash, note: options.note || "" }),
        });
        const body = await response.json().catch(() => ({}));
        if (response.status === 202 || (response.status === 409 && body.errorCode === "PAYMENT_PENDING")) {
            await new Promise((resolve) => setTimeout(resolve, 3000));
            continue;
        }
        if (body.errorCode === "PAYMENT_REVERTED") {
            pendingPayments.delete(key);
            try { window.localStorage.removeItem(key); } catch { /* Storage may be disabled. */ }
            options.onPayment?.(null);
        }
        if (!response.ok || !body.success || !body.data) throw new Error(body.error || "Analysis could not finish. Retry with the same photo to reuse your payment.");
        return body as MealAnalysisResponse;
    }
    throw new Error("Your payment is saved. Retry with the same photo to resume without paying again.");
}
