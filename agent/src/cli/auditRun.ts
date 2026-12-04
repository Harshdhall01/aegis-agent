import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { loadConfig } from "../config.js";
import { loadHederaConfig } from "../hedera/config.js";
import { createHederaExecutor } from "../hedera/client.js";
import { createAuditLogger } from "../hedera/audit.js";
import { scheduleRiskCheck } from "../hedera/schedule.js";
import { readEnsRecords, parseEnsRecords } from "../policy/ensPolicy.js";
import { createHookClient, policiesEqual } from "../hook/hookClient.js";

/**
 * One real audit cycle (no simulated data):
 *   1. read ENS records + the live hook policy
 *   2. log the comparison to HCS
 *   3. schedule the next risk check on-chain via the Hedera Schedule Service
 *   4. log that the check was scheduled
 *
 * Usage: npm run audit-run --workspace agent -- [delaySeconds]   (default 120)
 */
async function main() {
  const delaySeconds = Number(process.argv[2] ?? 120);
  const cfg = loadConfig();
  const hedera = loadHederaConfig();
  if (!hedera.topicId) throw new Error("HCS_TOPIC_ID is empty. Run: npm run hedera-setup --workspace agent");

  const exec = createHederaExecutor(hedera);
  try {
    const logger = createAuditLogger(exec, hedera.topicId);

    // 1. real data
    const ensClient = createPublicClient({ chain: sepolia, transport: http(cfg.sepoliaRpcUrl) });
    const records = await readEnsRecords(ensClient, cfg.ensName);
    const { policy, warnings } = parseEnsRecords(records);
    const hook = createHookClient({ rpcUrl: cfg.baseSepoliaRpcUrl, hookAddress: cfg.hookAddress });
    const onChain = await hook.readPolicy();
    const inSync = policiesEqual(policy, onChain);

    // 2. audit
    const a = await logger.log({
      type: "ens_policy_check",
      data: { ensName: cfg.ensName, hook: cfg.hookAddress, inSync, warnings: warnings.length, desired: policy },
    });
    console.log(`ens_policy_check logged (seq #${a.sequenceNumber}): ${a.txUrl}`);

    // 3. on-chain cron
    const s = await scheduleRiskCheck(exec, hedera.topicId, { delaySeconds });
    console.log(`Risk check scheduled for ${s.dueAt.toISOString()}`);
    console.log(`  schedule: ${s.scheduleUrl}`);
    console.log(`  create tx: ${s.txUrl}`);

    // 4. audit
    const b = await logger.log({
      type: "scheduled_risk_check",
      data: { phase: "created", scheduleId: s.scheduleId, dueAt: s.dueAt.toISOString() },
    });
    console.log(`scheduled_risk_check logged (seq #${b.sequenceNumber}): ${b.txUrl}`);
    console.log(`\nWhen the due time passes, the network itself posts a "due" message to topic ${hedera.topicId}.`);
  } finally {
    exec.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
