import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { ENV_PATH } from "../config.js";
import { loadHederaConfig } from "../hedera/config.js";
import { createHederaExecutor } from "../hedera/client.js";
import { createAuditTopic, createAuditLogger } from "../hedera/audit.js";
import { hashscanAccountUrl, hashscanTopicUrl } from "../hedera/hashscan.js";
import { upsertEnvVar } from "../util/env.js";

/** One-time setup: create the HCS audit topic (if HCS_TOPIC_ID is empty), save it to .env, write a boot event. */
async function main() {
  const cfg = loadHederaConfig();
  const exec = createHederaExecutor(cfg);
  try {
    console.log(`Operator : ${cfg.accountId}  ${hashscanAccountUrl(cfg.accountId)}`);

    let topicId = cfg.topicId;
    if (topicId) {
      console.log(`Using existing HCS topic ${topicId}`);
    } else {
      const created = await createAuditTopic(exec);
      topicId = created.topicId;
      console.log(`Created HCS topic ${topicId}`);
      console.log(`  create tx: ${created.txUrl}`);
      const current = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
      writeFileSync(ENV_PATH, upsertEnvVar(current, "HCS_TOPIC_ID", topicId));
      console.log(`Saved HCS_TOPIC_ID=${topicId} to ${ENV_PATH}`);
    }

    const logger = createAuditLogger(exec, topicId);
    const receipt = await logger.log({
      type: "agent_boot",
      data: { agent: "AegisAgent", operator: cfg.accountId, network: cfg.network },
    });
    console.log(`Boot event logged (seq #${receipt.sequenceNumber}): ${receipt.txUrl}`);
    console.log(`Topic on HashScan: ${hashscanTopicUrl(topicId)}`);
  } finally {
    exec.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
