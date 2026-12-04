import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { loadConfig } from "../config.js";
import { loadHederaConfig } from "../hedera/config.js";
import { createHederaExecutor } from "../hedera/client.js";
import { createAuditLogger, type AuditLogger } from "../hedera/audit.js";
import { readEnsRecords, parseEnsRecords } from "../policy/ensPolicy.js";
import { createHookClient } from "../hook/hookClient.js";
import { createUniswapClient, NATIVE_TOKEN } from "../uniswap/uniswapClient.js";
import { createMarketBrain } from "../brain/marketBrain.js";
import { loadBrainConfig } from "../brain/config.js";
import { X402PaymentGate } from "../a2a/x402.js";
import { createA2AServer } from "../a2a/server.js";

const DEPLOYER = "0x61c84B0441F350A219310D491d20001f842893F3";

async function main() {
  const cfg = loadConfig();
  const brainCfg = loadBrainConfig();
  const hederaCfg = loadHederaConfig();

  const port = Number(process.env.PORT ?? "4020");
  const baseUrl = process.env.A2A_BASE_URL ?? `http://localhost:${port}`;
  const mirrorBaseUrl = process.env.HEDERA_MIRROR_URL ?? "https://testnet.mirrornode.hedera.com/api/v1";

  const ensClient = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpcUrl) });
  const hook = createHookClient({ rpcUrl: cfg.baseSepoliaRpcUrl, hookAddress: cfg.hookAddress });
  const uniswap = createUniswapClient({ apiKey: brainCfg.uniswapApiKey, baseUrl: brainCfg.uniswapApiUrl });

  let exec: ReturnType<typeof createHederaExecutor> | undefined;
  let auditLogger: AuditLogger | undefined;
  if (hederaCfg.topicId) {
    exec = createHederaExecutor(hederaCfg);
    auditLogger = createAuditLogger(exec, hederaCfg.topicId);
  }

  const brain = createMarketBrain({ apiKey: brainCfg.groqApiKey, model: brainCfg.groqModel }, auditLogger);

  const paymentGate = new X402PaymentGate({
    payToAccountId: hederaCfg.accountId,
    mirrorBaseUrl,
    fallbackHbarUsd: Number(process.env.X402_FALLBACK_HBAR_USD ?? "0.10"),
    challengeTtlSec: Number(process.env.X402_CHALLENGE_TTL_SEC ?? "300"),
  });

  const { server } = createA2AServer({
    baseUrl,
    ensName: cfg.ensName,
    hookAddress: cfg.hookAddress,
    defaultPoolId: brainCfg.poolId,
    signerPrivateKey: cfg.deployerPrivateKey,
    payToAccountId: hederaCfg.accountId,
    paymentGate,
    auditLogger,
    pipeline: {
      async readPolicy() {
        return parseEnsRecords(await readEnsRecords(ensClient, cfg.ensName));
      },
      async readPoolStatus(poolId) {
        if (!poolId) return { volatilityBps: null, hookStatus: null, nextFee: null };
        try {
          const st = await hook.getPoolStatus(poolId);
          return {
            volatilityBps: Number(st.volatilityBps),
            hookStatus: st.status,
            nextFee: st.nextFee,
          };
        } catch {
          return { volatilityBps: null, hookStatus: null, nextFee: null };
        }
      },
      async getQuote({ tokenIn, tokenOut, amountIn, slippageBps }) {
        return uniswap.getQuote({
          tokenIn: tokenIn || NATIVE_TOKEN,
          tokenOut,
          amountIn,
          swapper: brainCfg.swapperAddress ?? DEPLOYER,
          slippageBps,
          tokenOutDecimals: 6,
          referenceRate: 3000,
        });
      },
      async evaluateBrain(snapshot) {
        return brain.evaluate(snapshot);
      },
    },
  });

  server.listen(port, () => {
    console.log(`AegisAgent A2A + x402 Server listening on ${baseUrl}`);
    console.log(`  Agent Card : ${baseUrl}/.well-known/agent.json`);
    console.log(`  A2A RPC    : ${baseUrl}/a2a`);
    console.log(`  Pay-to     : ${hederaCfg.accountId} (Hedera Testnet HBAR)`);
  });

  const shutdown = () => {
    server.close();
    exec?.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
