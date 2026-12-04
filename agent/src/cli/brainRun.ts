import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { loadConfig } from "../config.js";
import { loadHederaConfig } from "../hedera/config.js";
import { createHederaExecutor } from "../hedera/client.js";
import { createAuditLogger, type AuditLogger } from "../hedera/audit.js";
import { readEnsRecords, parseEnsRecords } from "../policy/ensPolicy.js";
import { createHookClient } from "../hook/hookClient.js";
import { createUniswapClient, NATIVE_TOKEN, type QuoteResult } from "../uniswap/uniswapClient.js";
import { createMarketBrain, type MarketSnapshot } from "../brain/marketBrain.js";
import { loadBrainConfig } from "../brain/config.js";

const BASE_SEPOLIA_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const DEPLOYER = "0x61c84B0441F350A219310D491d20001f842893F3";

/**
 * One real risk-brain cycle:
 *   ENS policy -> hook volatility -> Uniswap quote (if ENS allows execution) -> Groq decision -> HCS audit
 *
 * Usage: npm run brain-run --workspace agent -- [tokenIn] [tokenOut] [amountInBaseUnits]
 *        [--rate=3000] [--out-decimals=6] [--no-log]
 * Defaults: native ETH -> Base Sepolia USDC, 0.01 ETH.
 */
function flag(name: string, fallback: string): string {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : fallback;
}

async function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const [tokenIn = NATIVE_TOKEN, tokenOut = BASE_SEPOLIA_USDC, amountIn = "10000000000000000"] = args;
  const noLog = process.argv.includes("--no-log");

  const cfg = loadConfig();
  const brainCfg = loadBrainConfig();

  // 1. ENS policy (source of truth)
  const ensClient = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpcUrl) });
  const { policy, oraclePriceUsd, warnings } = parseEnsRecords(await readEnsRecords(ensClient, cfg.ensName));
  console.log(`ENS ${cfg.ensName}: mode=${policy.riskMode} vol>=${policy.volatilityThresholdBps}bps breaker>=${policy.breakerThresholdBps}bps slip<=${policy.maxSlippageBps}bps`);
  if (warnings.length) console.warn(`  ENS warnings: ${warnings.join("; ")}`);

  // 2. Hook volatility
  const hook = createHookClient({ rpcUrl: cfg.baseSepoliaRpcUrl, hookAddress: cfg.hookAddress });
  let volatilityBps: number | null = null;
  let hookStatus: string | null = null;
  let nextFee: number | null = null;
  if (brainCfg.poolId) {
    try {
      const st = await hook.getPoolStatus(brainCfg.poolId);
      volatilityBps = Number(st.volatilityBps);
      hookStatus = st.status;
      nextFee = st.nextFee;
      console.log(`Hook pool ${brainCfg.poolId.slice(0, 10)}…: volatility=${volatilityBps}bps status=${hookStatus} nextFee=${nextFee}`);
    } catch (e) {
      console.warn(`Could not read pool status: ${e instanceof Error ? e.message : e}`);
    }
  } else {
    console.warn("POOL_ID not set: volatility unavailable (the brain will be defensive). Set POOL_ID in .env.");
  }

  // 3. Quote, only when ENS policy allows execution
  let quote: QuoteResult | null = null;
  if (policy.riskMode === "lockdown") {
    console.log("ENS riskMode=lockdown: skipping Uniswap quote.");
  } else {
    const uniswap = createUniswapClient({ apiKey: brainCfg.uniswapApiKey, baseUrl: brainCfg.uniswapApiUrl });
    quote = await uniswap.getQuote({
      tokenIn,
      tokenOut,
      amountIn,
      swapper: brainCfg.swapperAddress ?? DEPLOYER,
      slippageBps: policy.maxSlippageBps,
      tokenOutDecimals: Number(flag("out-decimals", "6")),
      referenceRate: Number(flag("rate", "3000")),
    });
    console.log(`Quote [${quote.source}]: ${quote.amountIn} -> ${quote.amountOut} impact=${quote.priceImpactBps ?? "n/a"}bps`);
    if (quote.warning) console.warn(`  ${quote.warning}`);
  }

  // 4. Hedera audit (optional)
  let exec: ReturnType<typeof createHederaExecutor> | undefined;
  let logger: AuditLogger | undefined;
  if (!noLog) {
    try {
      const h = loadHederaConfig();
      if (h.topicId) {
        exec = createHederaExecutor(h);
        logger = createAuditLogger(exec, h.topicId);
      } else console.warn("HCS_TOPIC_ID empty: decision will not be logged.");
    } catch (e) {
      console.warn(`Hedera not configured, decision will not be logged: ${e instanceof Error ? e.message : e}`);
    }
  }

  try {
    const brain = createMarketBrain({ apiKey: brainCfg.groqApiKey, model: brainCfg.groqModel }, logger);
    const snapshot: MarketSnapshot = {
      poolId: brainCfg.poolId ?? null,
      volatilityBps,
      hookStatus,
      nextFee,
      policy,
      oraclePriceUsd,
      swap: { tokenIn, tokenOut, amountIn },
      quote,
    };
    const r = await brain.evaluate(snapshot);
    const d = r.decision;
    console.log(`\nDECISION: ${d.action.toUpperCase()}  (score ${d.riskScore}, mode ${d.recommendedRiskMode}, maxSlippage ${d.maxSlippageBps}bps, confidence ${d.confidence})`);
    console.log(`  source: ${r.source}${r.model ? ` (${r.model})` : ""}`);
    console.log(`  reasoning: ${d.reasoning}`);
    if (r.floor.reasons.length) console.log(`  floor: ${r.floor.reasons.join(", ")}`);
    if (r.guardrailsApplied.length) console.log(`  guardrails applied: ${r.guardrailsApplied.join(", ")}`);
    if (r.warning) console.warn(`  ${r.warning}`);
    if (r.receipts.quote) console.log(`  uniswap_quote logged (seq #${r.receipts.quote.sequenceNumber}): ${r.receipts.quote.txUrl}`);
    if (r.receipts.decision) console.log(`  risk_decision logged (seq #${r.receipts.decision.sequenceNumber}): ${r.receipts.decision.txUrl}`);
  } finally {
    exec?.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
