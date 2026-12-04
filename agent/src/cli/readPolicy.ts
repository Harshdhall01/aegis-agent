import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { loadConfig } from "../config.js";
import { readEnsRecords, parseEnsRecords } from "../policy/ensPolicy.js";
import { createHookClient, policiesEqual } from "../hook/hookClient.js";

/** Dry run: show ENS records, the policy they imply, and the live on-chain policy. Sends no transactions. */
async function main() {
  const cfg = loadConfig();
  const ensClient = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpcUrl) });

  console.log(`ENS name : ${cfg.ensName} (Sepolia)`);
  const records = await readEnsRecords(ensClient, cfg.ensName);
  console.log("ENS text records:", records);

  const { policy, oraclePriceUsd, warnings } = parseEnsRecords(records);
  warnings.forEach((w) => console.warn("  warning:", w));
  console.log("Desired policy  :", policy, `| oracle price $${oraclePriceUsd}`);

  const hook = createHookClient({ rpcUrl: cfg.baseSepoliaRpcUrl, hookAddress: cfg.hookAddress });
  const onChain = await hook.readPolicy();
  console.log("On-chain policy :", onChain);
  console.log(policiesEqual(policy, onChain) ? "IN SYNC" : "OUT OF SYNC, run: npm run sync-policy --workspace agent");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
