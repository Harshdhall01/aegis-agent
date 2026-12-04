import { loadHederaConfig } from "../hedera/config.js";
import { fetchAuditMessages } from "../hedera/mirror.js";
import { hashscanTopicUrl } from "../hedera/hashscan.js";

/** Reads the audit topic back from the public mirror node. Usage: npm run audit-tail --workspace agent -- [limit] */
async function main() {
  const limit = Number(process.argv[2] ?? 10);
  const { topicId } = loadHederaConfig();
  if (!topicId) throw new Error("HCS_TOPIC_ID is empty. Run: npm run hedera-setup --workspace agent");
  const records = await fetchAuditMessages(topicId, { limit });
  console.log(`Topic ${topicId} (${hashscanTopicUrl(topicId)}), newest first:\n`);
  for (const r of records) {
    const label = r.envelope ? `${r.envelope.type}` : "(not an aegis message)";
    console.log(`#${r.sequenceNumber}  ${r.consensusTimestamp}  ${label}  ${r.envelope ? JSON.stringify(r.envelope.data).slice(0, 120) : ""}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
