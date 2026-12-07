import { ethers, Wallet, Contract } from "ethers";
import { REPLATE_QUEST_ABI, CONTRACT_ADDRESS, CONTRACT_CONSTANTS } from "../../src/lib/contract.js";
import { BASE_MAINNET_CHAIN_ID } from "../../src/lib/network.js";
import { runtimeConfig } from "../config.js";

// ─── Sabitler ─────────────────────────────────────────────────────────
// FIX: Duplicate'di, modül seviyesine taşındı
const BUILDER_CODE_SUFFIX = "62635f37746f39316561760b0080218021802180218021802180218021";

// FIX: getRpcList her çağrıda array oluşturuyordu, bir kez hesapla
const RPC_LIST: string[] = [
  process.env.RPC_URL || process.env.BASE_RPC_URL,
  "https://mainnet.base.org",
  "https://base-rpc.publicnode.com",
  "https://base.meowrpc.com",
].filter(Boolean) as string[];


const RECEIPT_TYPES = {
  SubmitReceipt: [
    { name: "user", type: "address" },
    { name: "receiptHash", type: "bytes32" },
    { name: "totalItems", type: "uint8" },
    { name: "healthyItems", type: "uint8" },
    { name: "unhealthyItems", type: "uint8" },
    { name: "fruitVegGrams", type: "uint16" },
    { name: "householdSize", type: "uint8" },
    { name: "daysCovered", type: "uint8" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

function assertWriteConfiguration(): never {
  throw new Error("Blockchain write service is not configured");
}

// ─── Singleton state ──────────────────────────────────────────────────
let provider: ethers.JsonRpcProvider | null = null;
let wallet: Wallet | null = null;
let contract: Contract | null = null;
let currentRpcIndex = 0;

// ─── Interfaces ───────────────────────────────────────────────────────
interface ReceiptSubmission {
  user: string;
  totalItems: number;
  healthyItems: number;
  unhealthyItems: number;
  fruitVegGrams: number;
  householdSize: number;
  daysCovered: number;
}

interface ContractResult {
  healthScore: number;
  nutritionScore: number;
  pointsEarned: number;
  daysCovered: number;
  txHash: string;
  badgeMinted: boolean;
}

// ─── Provider yardımcıları ────────────────────────────────────────────
function buildProvider(rpcUrl: string): ethers.JsonRpcProvider {
  const connection = new ethers.FetchRequest(rpcUrl);
  connection.timeout = 15000;
  return new ethers.JsonRpcProvider(connection);
}

function getContract(): Contract {
  if (!contract) {
    const rpcUrl = RPC_LIST[currentRpcIndex] || RPC_LIST[0];
    const privateKey = process.env.VALIDATOR_PRIVATE_KEY || process.env.PRIVATE_KEY;

    if (!rpcUrl || !privateKey) {
      throw new Error("Missing RPC_URL or VALIDATOR_PRIVATE_KEY in environment");
    }

    provider = buildProvider(rpcUrl);
    wallet = new Wallet(privateKey, provider);
    contract = new Contract(
      process.env.CONTRACT_ADDRESS || CONTRACT_ADDRESS,
      REPLATE_QUEST_ABI,
      wallet
    );
  }
  return contract;
}

// FIX: rotateRpc artık wallet'ı da doğru şekilde günceller
function rotateRpc(): boolean {
  if (currentRpcIndex >= RPC_LIST.length - 1) return false;

  currentRpcIndex++;
  const nextRpc = RPC_LIST[currentRpcIndex];
  const privateKey = process.env.VALIDATOR_PRIVATE_KEY || process.env.PRIVATE_KEY;

  console.log(`🔄 RPC rotation: ${nextRpc}`);

  if (!privateKey) return false;

  provider = buildProvider(nextRpc);
  wallet = new Wallet(privateKey, provider);
  contract = new Contract(
    process.env.CONTRACT_ADDRESS || CONTRACT_ADDRESS,
    REPLATE_QUEST_ABI,
    wallet
  );
  return true;
}

// ─── Retry mekanizması ────────────────────────────────────────────────
async function withRetry<T>(fn: (c: Contract) => Promise<T>): Promise<T> {
  const maxAttempts = 4;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn(getContract());
    } catch (error: any) {
      const isRetryable =
        error?.message?.includes("rate limit") ||
        error?.message?.includes("exceeded maximum retry limit") ||
        error?.message?.includes("429") ||
        error?.message?.includes("500") ||
        error?.message?.includes("SERVER_ERROR") ||
        error?.message?.includes("network") ||
        error?.message?.includes("timeout");

      console.warn(
        `⚠️ Attempt ${attempt + 1}/${maxAttempts} failed:`,
        error.message || error
      );

      if (isRetryable && attempt < maxAttempts - 1) {
        const rotated = rotateRpc();
        if (rotated) continue;
      }

      throw error;
    }
  }

  throw new Error("Failed after multiple retries");
}

// ─── Receipt submission ───────────────────────────────────────────────
export async function submitReceiptToContract(
  data: ReceiptSubmission
): Promise<ContractResult> {
  const rpcUrl = process.env.RPC_URL || process.env.BASE_RPC_URL;
  const privateKey = process.env.VALIDATOR_PRIVATE_KEY || process.env.PRIVATE_KEY;

  if (!rpcUrl || !privateKey) {
    if (runtimeConfig.allowMockContract) return mockContractResponse(data);
    assertWriteConfiguration();
  }

  try {
    return await withRetry(async (c) => {
      console.log("📊 Submitting to contract:", {
        user: data.user,
        totalItems: data.totalItems,
        healthyItems: data.healthyItems,
        fruitVegGrams: data.fruitVegGrams,
      });

      const txRequest = await c.submitReceipt.populateTransaction(
        data.user,
        data.totalItems,
        data.healthyItems,
        data.unhealthyItems,
        data.fruitVegGrams,
        data.householdSize,
        data.daysCovered
      );
      // FIX: BUILDER_CODE_SUFFIX artık modül sabiti
      txRequest.data = txRequest.data + BUILDER_CODE_SUFFIX;

      if (!wallet) throw new Error("Wallet not initialized");

      const tx = await wallet.sendTransaction(txRequest);
      console.log(`📤 Transaction sent: ${tx.hash}`);

      const receipt = await tx.wait();
      if (!receipt) throw new Error("Transaction failed: No receipt returned");

      console.log(`✅ Confirmed in block ${receipt.blockNumber}`);

      const receiptEvent = receipt.logs.find((log: any) =>
        log.topics[0] ===
        ethers.id("ReceiptSubmitted(address,uint8,uint8,uint256,uint256,uint16)")
      );

      const badgeMinted = !!receipt.logs.find((log: any) =>
        log.topics[0] === ethers.id("BadgeMinted(address,uint256)")
      );

      if (receiptEvent) {
        const decoded = ethers.AbiCoder.defaultAbiCoder().decode(
          ["uint8", "uint8", "uint256", "uint16", "uint16"],
          receiptEvent.data
        );
        return {
          healthScore: Number(decoded[0]),
          nutritionScore: Number(decoded[1]),
          pointsEarned: Number(decoded[2]),
          daysCovered: data.daysCovered,
          txHash: tx.hash,
          badgeMinted,
        };
      }

      return { ...calculateScores(data), txHash: tx.hash, badgeMinted };
    });
  } catch (error: any) {
    console.error("❌ Contract submission failed:", error);

    let message = "Failed to submit receipt to blockchain";
    if (error?.revert?.args?.[0]) {
      message = error.revert.args[0];
    } else if (error?.reason) {
      message = error.reason;
    } else if (error?.message?.includes("Already submitted")) {
      message = "Already submitted a receipt today";
    } else if (error?.message) {
      message = error.message;
    }

    throw new Error(message);
  }
}

// ─── User summary ─────────────────────────────────────────────────────
export async function getUserSummary(userAddress: string) {
  const rpcUrl = process.env.RPC_URL || process.env.BASE_RPC_URL;
  const privateKey = process.env.VALIDATOR_PRIVATE_KEY || process.env.PRIVATE_KEY;

  const emptyResult = {
    totalPoints: 0,
    level: 0,
    receiptStreak: 0,
    checkInStreak: 0,
    totalCheckIns: 0,
    receiptCount: 0,
    hasBadge: false,
    lastCheckInDay: 0,
  };

  if (!rpcUrl || !privateKey) return emptyResult;

  try {
    return await withRetry(async (c) => {
      console.log(`📡 getUserSummary: ${c.target} → ${userAddress}`);

      // FIX: Hata yutmak yerine withRetry içinde doğal fırlatılıyor
      const [summary, lastCheckInDay] = await Promise.all([
        c.getUserSummary(userAddress),
        c.lastCheckInDay(userAddress).catch(() => 0),
      ]);

      return {
        totalPoints: Number(summary?._totalPoints || 0),
        level: Number(summary?._level || 0),
        receiptStreak: Number(summary?._receiptStreak || 0),
        checkInStreak: Number(summary?._checkInStreak || 0),
        totalCheckIns: Number(summary?._totalCheckIns || 0),
        receiptCount: Number(summary?._receiptCount || 0),
        hasBadge: !!summary?._hasBadge,
        lastCheckInDay: Number(lastCheckInDay || 0),
      };
    });
  } catch (error: any) {
    console.error("❌ getUserSummary failed:", error.message || error);
    return emptyResult;
  }
}

// ─── Week report ──────────────────────────────────────────────────────
export async function getUserWeekReport(userAddress: string) {
  try {
    const c = getContract();
    const report = await c.getCurrentWeekReport(userAddress);
    return {
      weekPoints: Number(report?.[0] || 0),
      receiptCount: Number(report?.[1] || 0),
      avgHealthScore: Number(report?.[2] || 0),
      avgNutritionScore: Number(report?.[3] || 0),
    };
  } catch (error) {
    console.warn("⚠️ Failed to get week report:", error);
    return { weekPoints: 0, receiptCount: 0, avgHealthScore: 0, avgNutritionScore: 0 };
  }
}

// ─── Hesap yardımcıları ───────────────────────────────────────────────
export function calculateScores(data: ReceiptSubmission): ContractResult {
  const neutralItems = data.totalItems - data.healthyItems - data.unhealthyItems;
  const rawScore = data.healthyItems * 10 + neutralItems * 5;
  const maxScore = data.totalItems * 10;
  const healthScore = Math.round((rawScore * 100) / maxScore);

  const expectedGrams = data.householdSize * data.daysCovered * 300;
  const ratio = (data.fruitVegGrams * 100) / expectedGrams;

  let nutritionScore = 75;
  if (ratio < 30) nutritionScore = 10;
  else if (ratio < 50) nutritionScore = 40;
  else if (ratio < 80) nutritionScore = 75;
  else if (ratio <= 120) nutritionScore = 100;
  else if (ratio <= 150) nutritionScore = 75;
  else nutritionScore = 40;

  let points = 50;
  if (healthScore >= 60) points += healthScore - 50;
  const healthyRatio = (data.healthyItems * 100) / data.totalItems;
  if (healthyRatio >= 80) points += 20;
  else if (healthyRatio >= 50) points += 10;
  if (nutritionScore >= 80) points += 30;
  else if (nutritionScore >= 50) points += 15;
  else if (nutritionScore < 30) points = Math.max(10, points - 20);

  return {
    healthScore,
    nutritionScore,
    pointsEarned: Math.floor(points / CONTRACT_CONSTANTS.POINTS_DIVISOR),
    daysCovered: data.daysCovered,
    txHash: "",
    badgeMinted: false,
  };
}

function mockContractResponse(data: ReceiptSubmission): ContractResult {
  return {
    ...calculateScores(data),
    txHash: "0x0000000000000000000000000000000000000000000000000000000000000000",
    badgeMinted: false,
  };
}

// ─── Meta-Transaction (EIP-712) Functions ─────────────────────────────

/**
 * Get the current EIP-712 nonce for a user from the contract
 */
export async function getUserNonce(userAddress: string): Promise<number> {
  try {
    const c = getContract();
    const nonce = await c.nonces(userAddress);
    return Number(nonce);
  } catch (error: any) {
    console.error("❌ getUserNonce failed:", error.message || error);
    return 0;
  }
}

/**
 * Sign the validator attestation; the user's wallet submits the transaction.
 */
export async function getReceiptValidatorSignature(
  data: ReceiptSubmission,
  receiptHash: string,
  deadline: number,
  signature: string,
  nonce: string
): Promise<string> {
  try {
    return await withRetry(async (c) => {
      if (!wallet) throw new Error("Wallet not initialized");
      const currentNonce = await c.nonces(data.user);
      if (currentNonce !== BigInt(nonce)) {
        throw new Error("Nonce changed. Please sign the receipt again.");
      }

      const validatorSignature = await wallet.signTypedData(
        {
          name: "ReplateQuest",
          version: "1",
          chainId: BASE_MAINNET_CHAIN_ID,
          verifyingContract: process.env.CONTRACT_ADDRESS || CONTRACT_ADDRESS,
        },
        RECEIPT_TYPES,
        {
          user: data.user,
          receiptHash,
          totalItems: data.totalItems,
          healthyItems: data.healthyItems,
          unhealthyItems: data.unhealthyItems,
          fruitVegGrams: data.fruitVegGrams,
          householdSize: data.householdSize,
          daysCovered: data.daysCovered,
          nonce: BigInt(nonce),
          deadline: BigInt(deadline),
        }
      );
      return validatorSignature;
    });
  } catch (error: any) {
    console.error("❌ Receipt validator signature failed:", error);

    let message = "Failed to sign receipt validator attestation";
    if (error?.revert?.args?.[0]) {
      message = error.revert.args[0];
    } else if (error?.reason) {
      message = error.reason;
    } else if (error?.message) {
      message = error.message;
    }

    throw new Error(message);
  }
}
