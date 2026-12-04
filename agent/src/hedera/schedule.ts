import { ScheduleCreateTransaction, Timestamp, TopicId, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import type { HederaExecutor } from "./client.js";
import { encodeAuditEvent } from "./auditEvents.js";
import { hashscanScheduleUrl, hashscanTxUrl } from "./hashscan.js";

/** Hedera allows scheduling up to 62 days ahead (HIP-423). Stay safely inside that. */
export const MIN_DELAY_SECONDS = 60;
export const MAX_DELAY_SECONDS = 60 * 24 * 60 * 60;

export interface ScheduleRiskCheckOptions {
  delaySeconds: number;
  now?: Date;
}

/**
 * Builds the on-chain "cron" entry: a ScheduleCreateTransaction wrapping an HCS message that the network
 * itself submits at `dueAt` (waitForExpiry = true). The agent watches the topic, sees the message arrive,
 * runs its risk scan, and schedules the next one.
 */
export function buildScheduledRiskCheck(
  exec: Pick<HederaExecutor, "operatorPublicKey">,
  topicId: string,
  opts: ScheduleRiskCheckOptions,
) {
  const { delaySeconds, now = new Date() } = opts;
  if (!Number.isFinite(delaySeconds) || delaySeconds < MIN_DELAY_SECONDS || delaySeconds > MAX_DELAY_SECONDS) {
    throw new Error(`delaySeconds must be between ${MIN_DELAY_SECONDS} and ${MAX_DELAY_SECONDS}`);
  }
  const dueAt = new Date(now.getTime() + delaySeconds * 1000);

  const message = encodeAuditEvent(
    { type: "scheduled_risk_check", data: { phase: "due", dueAt: dueAt.toISOString() } },
    dueAt,
  );
  const inner = new TopicMessageSubmitTransaction().setTopicId(TopicId.fromString(topicId)).setMessage(message.text);

  const tx = new ScheduleCreateTransaction()
    .setScheduledTransaction(inner)
    .setScheduleMemo(`Aegis risk check ${dueAt.toISOString()}`.slice(0, 100))
    .setExpirationTime(Timestamp.fromDate(dueAt))
    .setWaitForExpiry(true)
    .setAdminKey(exec.operatorPublicKey); // lets the agent cancel the schedule later

  return { tx, dueAt, message: message.text };
}

export async function scheduleRiskCheck(exec: HederaExecutor, topicId: string, opts: ScheduleRiskCheckOptions) {
  const { tx, dueAt } = buildScheduledRiskCheck(exec, topicId, opts);
  const { transactionId, receipt } = await exec.send(tx);
  if (!receipt.scheduleId) throw new Error("Schedule creation returned no scheduleId");
  const scheduleId = receipt.scheduleId.toString();
  return {
    scheduleId,
    scheduledTransactionId: receipt.scheduledTransactionId?.toString() ?? null,
    transactionId,
    dueAt,
    scheduleUrl: hashscanScheduleUrl(scheduleId),
    txUrl: hashscanTxUrl(transactionId),
  };
}
