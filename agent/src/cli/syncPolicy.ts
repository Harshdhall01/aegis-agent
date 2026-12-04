import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { loadConfig } from "../config.js";
import { readEnsRecords, parseEnsRecords } from "../policy/ensPolicy.js";
import { createHookClient } from "../hook/hookClient.js";

/** ENS text records -> validated policy -> hook.setPolicy (only if something changed). */
async function main() {
  const cfg = loadConfig();
  if (!cfg.agentPrivateKey) throw new Error("Set AGENT_EVM_PRIVATE_KEY (or DEPLOYER_PRIVATE_KEY) in .env");

  const ensClient = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpcUrl) });
  const records = await readEnsRecords(ensClient, cfg.ensName);
  const { policy, warnings } = parseEnsRecords(records);
  warnings.forEach((w) => console.warn("warning:", w));

  const hook = createHookClient({
    rpcUrl: cfg.baseSepoliaRpcUrl,
    hookAddress: cfg.hookAddress,
    privateKey: cfg.agentPrivateKey,
  });

  const roles = await hook.readRoles();
  const me = hook.signerAddress!.toLowerCase();
  if (me !== roles.owner.toLowerCase() && me !== roles.agent.toLowerCase()) {
    throw new Error(`Signer ${hook.signerAddress} is neither hook owner (${roles.owner}) nor agent (${roles.agent})`);
  }

  const result = await hook.syncPolicy(policy);
  if (!result.changed) {
    console.log("Policy already in sync with ENS. Nothing to do.");
    return;
  }
  console.log("Policy updated on-chain.");
  console.log(`tx: https://sepolia.basescan.org/tx/${result.txHash}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
