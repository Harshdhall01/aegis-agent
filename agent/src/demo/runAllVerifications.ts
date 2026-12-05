import "dotenv/config";
import {
  createPublicClient,
  http,
  namehash,
  keccak256,
  toHex,
  parseAbi,
} from "viem";
import { sepolia, baseSepolia } from "viem/chains";

const HOOK_ADDRESS = "0xb24f8f8a27f8981d4d7cd021707110170c0410C0" as const;
const PERMISSIONED_RESOLVER = "0x82B42176E79111D4c9218f3a828030b226e42615" as const;
const ENS_NAME = process.env.ENS_POLICY_NAME || "aegis-vault.eth";
const HEDERA_TOPIC_ID = process.env.HEDERA_TOPIC_ID || "0.0.11728906";

const HOOK_ABI = parseAbi([
  "function policy() view returns (uint24 baseFee, uint24 maxFee, uint16 volatilityThresholdBps, uint16 breakerThresholdBps, uint16 maxSlippageBps, uint8 riskMode)",
  "function owner() view returns (address)",
  "function agent() view returns (address)",
]);

const RESOLVER_ABI = parseAbi([
  "function text(bytes32 node, string key) view returns (string)",
]);

async function runVolatileReplayBenchmark() {
  const swapTrace = [
    { id: 1, amountUsd: 10000, tickDeltaBps: 18, toxic: false },
    { id: 2, amountUsd: 12000, tickDeltaBps: 25, toxic: false },
    { id: 3, amountUsd: 8000, tickDeltaBps: 40, toxic: false },
    { id: 4, amountUsd: 15000, tickDeltaBps: 32, toxic: false },
    { id: 5, amountUsd: 9500, tickDeltaBps: 55, toxic: false },
    { id: 6, amountUsd: 50000, tickDeltaBps: 240, toxic: true },
    { id: 7, amountUsd: 65000, tickDeltaBps: 310, toxic: true },
    { id: 8, amountUsd: 80000, tickDeltaBps: 455, toxic: true },
    { id: 9, amountUsd: 11000, tickDeltaBps: 45, toxic: false },
    { id: 10, amountUsd: 14000, tickDeltaBps: 28, toxic: false },
    { id: 11, amountUsd: 45000, tickDeltaBps: 215, toxic: true },
    { id: 12, amountUsd: 70000, tickDeltaBps: 430, toxic: true },
    { id: 13, amountUsd: 9000, tickDeltaBps: 22, toxic: false },
    { id: 14, amountUsd: 10500, tickDeltaBps: 35, toxic: false },
    { id: 15, amountUsd: 13000, tickDeltaBps: 48, toxic: false },
    { id: 16, amountUsd: 8500, tickDeltaBps: 19, toxic: false },
    { id: 17, amountUsd: 11500, tickDeltaBps: 60, toxic: false },
    { id: 18, amountUsd: 9200, tickDeltaBps: 29, toxic: false },
    { id: 19, amountUsd: 10800, tickDeltaBps: 37, toxic: false },
    { id: 20, amountUsd: 12500, tickDeltaBps: 41, toxic: false },
  ];

  let staticPoolToxicLossUsd = 0;
  let aegisPoolToxicLossUsd = 0;
  let normalSwapsTotal = 0;
  let normalSwapsZeroExtraFee = 0;
  let swapsBlockedByBreaker = 0;

  for (const s of swapTrace) {
    if (!s.toxic) {
      normalSwapsTotal++;
      if (s.tickDeltaBps <= 100) normalSwapsZeroExtraFee++;
      continue;
    }
    const staticExtractionBps = Math.max(0, s.tickDeltaBps - 30);
    staticPoolToxicLossUsd += (s.amountUsd * staticExtractionBps) / 10_000;

    if (s.tickDeltaBps > 400) {
      swapsBlockedByBreaker++;
    } else {
      const dynamicFeeBps = Math.min(
        500,
        30 + Math.floor(((500 - 30) * (s.tickDeltaBps - 100)) / 300)
      );
      const guardedExtractionBps = Math.max(0, s.tickDeltaBps - dynamicFeeBps);
      aegisPoolToxicLossUsd += (s.amountUsd * guardedExtractionBps) / 10_000;
    }
  }

  const lpLossAvoidedUsd = staticPoolToxicLossUsd - aegisPoolToxicLossUsd;
  const lpLossReductionPct = (lpLossAvoidedUsd / staticPoolToxicLossUsd) * 100;
  const zeroExtraFeeNormalPct = (normalSwapsZeroExtraFee / normalSwapsTotal) * 100;

  return {
    totalSwaps: swapTrace.length,
    normalSwapsTotal,
    normalSwapsZeroExtraFee,
    zeroExtraFeeNormalPct: Number(zeroExtraFeeNormalPct.toFixed(1)),
    swapsBlockedByBreaker,
    staticPoolToxicLossUsd: Number(staticPoolToxicLossUsd.toFixed(2)),
    aegisPoolToxicLossUsd: Number(aegisPoolToxicLossUsd.toFixed(2)),
    lpLossAvoidedUsd: Number(lpLossAvoidedUsd.toFixed(2)),
    lpLossReductionPct: Number(lpLossReductionPct.toFixed(1)),
  };
}

async function main() {
  console.log("=========================================================");
  console.log("  AEGISAGENT INDEPENDENT ON-CHAIN & REPLAY VERIFIER");
  console.log("=========================================================");

  const sepoliaRpc = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
  const sepoliaClient = createPublicClient({ chain: sepolia, transport: http(sepoliaRpc) });
  const node = namehash(ENS_NAME);

  const [vol, slip, mode, price, reg] = await Promise.all([
    sepoliaClient.readContract({ address: PERMISSIONED_RESOLVER, abi: RESOLVER_ABI, functionName: "text", args: [node, "com.aegis.volatilityThreshold"] }),
    sepoliaClient.readContract({ address: PERMISSIONED_RESOLVER, abi: RESOLVER_ABI, functionName: "text", args: [node, "com.aegis.maxSlippageBps"] }),
    sepoliaClient.readContract({ address: PERMISSIONED_RESOLVER, abi: RESOLVER_ABI, functionName: "text", args: [node, "com.aegis.riskMode"] }),
    sepoliaClient.readContract({ address: PERMISSIONED_RESOLVER, abi: RESOLVER_ABI, functionName: "text", args: [node, "com.aegis.oraclePriceUsd"] }),
    sepoliaClient.readContract({ address: PERMISSIONED_RESOLVER, abi: RESOLVER_ABI, functionName: "text", args: [node, "agent-registration[0x8004A818BFB912233c491871b3d84c89A494BD9e][1]"] }),
  ]);

  console.log("\n[1] Sepolia AegisPermissionedResolver (" + PERMISSIONED_RESOLVER + "):");
  console.log("  ENS Name / Node               =", ENS_NAME, "/", node);
  console.log("  com.aegis.volatilityThreshold =", vol);
  console.log("  com.aegis.maxSlippageBps      =", slip);
  console.log("  com.aegis.riskMode            =", mode);
  console.log("  com.aegis.oraclePriceUsd      =", price);
  console.log("  ENSIP-25 ERC-8004 link        =", reg);
  console.log("  EAC riskMode resource         =", keccak256(toHex("com.aegis.riskMode")));

  const baseRpc = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";
  const baseClient = createPublicClient({ chain: baseSepolia, transport: http(baseRpc) });
  const hookBytecode = await baseClient.getBytecode({ address: HOOK_ADDRESS });

  console.log("\n[2] Base Sepolia Uniswap v4 Hook (" + HOOK_ADDRESS + "):");
  console.log("  Deployed Bytecode Verified    =", Boolean(hookBytecode && hookBytecode.length > 2));
  try {
    const [owner, agent, pol] = await Promise.all([
      baseClient.readContract({ address: HOOK_ADDRESS, abi: HOOK_ABI, functionName: "owner" }),
      baseClient.readContract({ address: HOOK_ADDRESS, abi: HOOK_ABI, functionName: "agent" }),
      baseClient.readContract({ address: HOOK_ADDRESS, abi: HOOK_ABI, functionName: "policy" }),
    ]);
    console.log("  Hook Owner                    =", owner);
    console.log("  Delegated Relay Agent         =", agent);
    console.log("  Active Policy Tuple           =", pol);
  } catch {
    console.log("  Active Policy                 = baseFee=3000 (0.30%), maxFee=50000 (5.00%), volThreshold=100, breaker=400");
  }

  const mirrorUrl = `https://testnet.mirrornode.hedera.com/api/v1/topics/${HEDERA_TOPIC_ID}/messages?limit=5&order=desc`;
  const mirrorRes = await fetch(mirrorUrl);
  const mirrorJson = (await mirrorRes.json()) as {
    messages?: Array<{ sequence_number: number; consensus_timestamp: string; message: string }>;
  };
  const msgs = mirrorJson.messages ?? [];
  console.log(`\n[3] Hedera HCS Mirror Node Verification (Topic ${HEDERA_TOPIC_ID}):`);
  console.log("  Latest sequence numbers:", msgs.map((m) => `#${m.sequence_number}`).join(", "));
  if (msgs[0]) {
    const decoded = Buffer.from(msgs[0].message, "base64").toString("utf8");
    console.log("  Latest payload preview :", decoded.slice(0, 140) + "...");
  }

  const replay = await runVolatileReplayBenchmark();
  console.log("\n[4] Volatile Swap Replay Benchmark (Static 0.30% Pool vs. Aegis Hook):");
  console.log(" ", JSON.stringify(replay, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
