import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "../config.js";
import { loadHederaConfig } from "../hedera/config.js";
import { loadErc8004Config } from "../erc8004/config.js";
import { buildRegistrationDataUri, createErc8004Client } from "../erc8004/erc8004Client.js";
import { upsertEnvVar } from "../util/env.js";

/**
 * Registers AegisAgent on Base Sepolia ERC-8004 IdentityRegistry (or prints dry-run URI if --dry-run / no key).
 * Usage: npm run erc8004-register --workspace agent [-- --dry-run]
 */
async function main() {
  const cfg = loadConfig();
  const ercCfg = loadErc8004Config();
  const dryRun = process.argv.includes("--dry-run");

  let topicId: string | undefined;
  try {
    topicId = loadHederaConfig().topicId;
  } catch {
    /* optional */
  }

  const baseUrl = process.env.A2A_BASE_URL ?? `http://localhost:${process.env.PORT ?? "4020"}`;
  const agentURI = buildRegistrationDataUri({
    name: "AegisAgent",
    description:
      "Autonomous DeFi Risk & Liquidity Guardrail Agent governed by ENS (aegis-vault.eth), guarding Uniswap v4 pools on Base Sepolia, selling x402 risk intelligence, and auditing decisions on Hedera HCS.",
    ensName: cfg.ensName,
    a2aUrl: baseUrl,
    hederaTopicId: topicId,
    agentId: ercCfg.agentId?.toString(),
    identityRegistry: ercCfg.identityRegistry,
  });

  console.log(`ERC-8004 IdentityRegistry : ${ercCfg.identityRegistry} (Base Sepolia)`);
  console.log(`ENS Identity              : ${cfg.ensName}`);
  console.log(`Hedera HCS Topic          : ${topicId ?? "not set"}`);
  console.log(`Agent Registration URI    : ${agentURI.slice(0, 88)}... (${agentURI.length} chars)`);

  if (dryRun || !cfg.deployerPrivateKey) {
    console.log(
      dryRun
        ? "\nDry-run mode: skipping on-chain transaction."
        : "\nDEPLOYER_PRIVATE_KEY not set in .env: skipping on-chain registration."
    );
    return;
  }

  const client = createErc8004Client({
    rpcUrl: cfg.baseSepoliaRpcUrl,
    identityRegistry: ercCfg.identityRegistry,
    reputationRegistry: ercCfg.reputationRegistry,
    privateKey: cfg.deployerPrivateKey,
  });

  console.log("\nSubmitting register(agentURI) transaction to Base Sepolia ...");
  const { txHash, agentId } = await client.registerAgent(agentURI);
  console.log(`Tx Confirmed : https://sepolia.basescan.org/tx/${txHash}`);
  if (agentId !== null) {
    console.log(`Registered Agent ID : ${agentId.toString()}`);
    const rootEnvPath = resolve(process.cwd(), ".env");
    const fallbackEnvPath = resolve(process.cwd(), "..", ".env");
    const envFile = existsSync(rootEnvPath) ? rootEnvPath : existsSync(fallbackEnvPath) ? fallbackEnvPath : null;
    if (envFile) {
      const updated = upsertEnvVar(readFileSync(envFile, "utf8"), "ERC8004_AGENT_ID", agentId.toString());
      writeFileSync(envFile, updated, "utf8");
      console.log(`Saved ERC8004_AGENT_ID=${agentId.toString()} to ${envFile}`);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
