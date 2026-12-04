import { decodeAuditEnvelope, type AuditEnvelope } from "./auditEvents.js";

export const MIRROR_NODE_TESTNET = "https://testnet.mirrornode.hedera.com";

export interface AuditRecord {
  sequenceNumber: number;
  consensusTimestamp: string;
  payerAccountId: string | null;
  /** Null when the message is not an Aegis audit envelope. */
  envelope: AuditEnvelope | null;
  raw: string;
}

interface MirrorMessage {
  sequence_number: number;
  consensus_timestamp: string;
  payer_account_id?: string | null;
  message: string; // base64
}

/** Reads the audit log back from the public mirror node (what the dashboard and judges see). */
export async function fetchAuditMessages(
  topicId: string,
  opts: { limit?: number; order?: "asc" | "desc"; baseUrl?: string; fetchImpl?: typeof fetch } = {},
): Promise<AuditRecord[]> {
  const { limit = 25, order = "desc", baseUrl = MIRROR_NODE_TESTNET, fetchImpl = fetch } = opts;
  const url = `${baseUrl}/api/v1/topics/${topicId}/messages?limit=${limit}&order=${order}`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Mirror node ${res.status} for ${url}`);
  const body = (await res.json()) as { messages?: MirrorMessage[] };
  return (body.messages ?? []).map((m) => {
    const raw = Buffer.from(m.message, "base64").toString("utf8");
    return {
      sequenceNumber: m.sequence_number,
      consensusTimestamp: m.consensus_timestamp,
      payerAccountId: m.payer_account_id ?? null,
      envelope: decodeAuditEnvelope(raw),
      raw,
    };
  });
}
