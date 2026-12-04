import { describe, expect, it } from "vitest";
import { decodeAuditEnvelope, encodeAuditEvent, MAX_HCS_MESSAGE_BYTES } from "./auditEvents.js";

describe("encodeAuditEvent", () => {
  const now = new Date("2026-12-04T10:00:00.000Z");

  it("wraps an event in a versioned envelope", () => {
    const e = encodeAuditEvent({ type: "market_scan", data: { poolId: "0xabc", volatilityBps: 42 } }, now);
    expect(JSON.parse(e.text)).toEqual({
      v: 1,
      app: "aegis",
      type: "market_scan",
      ts: "2026-12-04T10:00:00.000Z",
      data: { poolId: "0xabc", volatilityBps: 42 },
    });
    expect(e.truncated).toBe(false);
    expect(e.bytes).toBe(Buffer.byteLength(e.text));
  });

  it("serializes bigint values", () => {
    const e = encodeAuditEvent({ type: "market_scan", data: { vol: 123n } }, now);
    expect(JSON.parse(e.text).data.vol).toBe("123");
  });

  it("never exceeds one HCS message, replacing oversized data with a digest", () => {
    const e = encodeAuditEvent({ type: "uniswap_quote", data: { blob: "x".repeat(5000), other: 1 } }, now);
    expect(e.truncated).toBe(true);
    expect(e.bytes).toBeLessThanOrEqual(MAX_HCS_MESSAGE_BYTES);
    const parsed = JSON.parse(e.text);
    expect(parsed.data.truncated).toBe(true);
    expect(parsed.data.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.data.keys).toEqual(["blob", "other"]);
  });

  it("handles multi-byte characters when measuring size", () => {
    const e = encodeAuditEvent({ type: "risk_decision", data: { note: "₹".repeat(400) } }, now); // 3 bytes each
    expect(e.bytes).toBeLessThanOrEqual(MAX_HCS_MESSAGE_BYTES);
    expect(e.truncated).toBe(true);
  });
});

describe("decodeAuditEnvelope", () => {
  it("round-trips our messages and rejects foreign ones", () => {
    const e = encodeAuditEvent({ type: "agent_boot", data: { a: 1 } });
    expect(decodeAuditEnvelope(e.text)?.type).toBe("agent_boot");
    expect(decodeAuditEnvelope("hello")).toBeNull();
    expect(decodeAuditEnvelope(JSON.stringify({ app: "other", v: 1, type: "x" }))).toBeNull();
  });
});
