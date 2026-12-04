import { createHash } from "node:crypto";

/** Everything the agent writes to its Hedera Consensus Service audit topic. */
export const AUDIT_EVENT_TYPES = [
  "agent_boot",
  "market_scan",
  "ens_policy_check",
  "policy_sync",
  "uniswap_quote",
  "risk_decision",
  "x402_receipt",
  "x402_oracle_query",
  "erc8004_feedback",
  "scheduled_risk_check",
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

export interface AuditEvent {
  type: AuditEventType;
  data: Record<string, unknown>;
}

export interface AuditEnvelope extends AuditEvent {
  v: 1;
  app: "aegis";
  ts: string;
}

/** HCS accepts 1024 bytes per message. Stay a little under so a message is always a single transaction. */
export const MAX_HCS_MESSAGE_BYTES = 1024;
export const SAFE_MESSAGE_BYTES = 1000;

const replacer = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

export interface EncodedAuditEvent {
  text: string;
  bytes: number;
  /** True when `data` was replaced by a digest because the full event would not fit in one HCS message. */
  truncated: boolean;
}

export function encodeAuditEvent(event: AuditEvent, now: Date = new Date()): EncodedAuditEvent {
  const envelope: AuditEnvelope = { v: 1, app: "aegis", type: event.type, ts: now.toISOString(), data: event.data };
  let text = JSON.stringify(envelope, replacer);
  let truncated = false;

  if (Buffer.byteLength(text) > SAFE_MESSAGE_BYTES) {
    const fullData = JSON.stringify(event.data, replacer);
    envelope.data = {
      truncated: true,
      originalBytes: Buffer.byteLength(fullData),
      sha256: createHash("sha256").update(fullData).digest("hex"),
      keys: Object.keys(event.data).slice(0, 12),
    };
    text = JSON.stringify(envelope, replacer);
    truncated = true;
  }
  return { text, bytes: Buffer.byteLength(text), truncated };
}

export function decodeAuditEnvelope(text: string): AuditEnvelope | null {
  try {
    const v = JSON.parse(text);
    if (v && v.app === "aegis" && v.v === 1 && typeof v.type === "string") return v as AuditEnvelope;
  } catch {
    /* not ours */
  }
  return null;
}
