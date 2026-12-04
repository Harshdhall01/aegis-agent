import { TopicCreateTransaction, TopicMessageSubmitTransaction, TopicId } from "@hiero-ledger/sdk";
import type { HederaExecutor } from "./client.js";
import { encodeAuditEvent, type AuditEvent } from "./auditEvents.js";
import { hashscanTopicUrl, hashscanTxUrl } from "./hashscan.js";

/**
 * Creates the audit topic. The submit key is the agent's key, so only AegisAgent can write to it:
 * anyone can read the log, nobody else can forge entries.
 */
export async function createAuditTopic(exec: HederaExecutor, memo = "AegisAgent audit log") {
  const tx = new TopicCreateTransaction().setTopicMemo(memo).setSubmitKey(exec.operatorPublicKey);
  const { transactionId, receipt } = await exec.send(tx);
  if (!receipt.topicId) throw new Error("Topic creation returned no topicId");
  const topicId = receipt.topicId.toString();
  return { topicId, transactionId, topicUrl: hashscanTopicUrl(topicId), txUrl: hashscanTxUrl(transactionId) };
}

export interface AuditReceipt {
  transactionId: string;
  sequenceNumber: number;
  bytes: number;
  truncated: boolean;
  txUrl: string;
}

export function createAuditLogger(exec: HederaExecutor, topicId: string) {
  const topic = TopicId.fromString(topicId);

  /** Writes one event to HCS. Throws on failure. */
  async function log(event: AuditEvent, now?: Date): Promise<AuditReceipt> {
    const encoded = encodeAuditEvent(event, now);
    const tx = new TopicMessageSubmitTransaction().setTopicId(topic).setMessage(encoded.text);
    const { transactionId, receipt } = await exec.send(tx);
    return {
      transactionId,
      sequenceNumber: receipt.topicSequenceNumber ? Number(receipt.topicSequenceNumber.toString()) : -1,
      bytes: encoded.bytes,
      truncated: encoded.truncated,
      txUrl: hashscanTxUrl(transactionId),
    };
  }

  /** Same as `log`, but never throws: an audit-log outage must not stop the agent's main loop. */
  async function tryLog(event: AuditEvent): Promise<AuditReceipt | null> {
    try {
      return await log(event);
    } catch (err) {
      console.warn(`[audit] failed to log ${event.type}:`, err instanceof Error ? err.message : err);
      return null;
    }
  }

  return { topicId, topicUrl: hashscanTopicUrl(topicId), log, tryLog };
}

export type AuditLogger = ReturnType<typeof createAuditLogger>;
