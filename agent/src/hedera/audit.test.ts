import { describe, expect, it, vi } from "vitest";
import { TopicCreateTransaction, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { createAuditLogger, createAuditTopic } from "./audit.js";
import { createFakeExecutor } from "./testUtils.js";

describe("createAuditTopic", () => {
  it("creates a topic that only the agent key can write to", async () => {
    const { exec, sent } = createFakeExecutor();
    const res = await createAuditTopic(exec, "my memo");
    expect(res.topicId).toBe("0.0.5001");
    expect(res.topicUrl).toBe("https://hashscan.io/testnet/topic/0.0.5001");
    expect(res.txUrl).toMatch(/^https:\/\/hashscan\.io\/testnet\/transaction\/0\.0\.1234-\d+-\d+$/);

    const tx = sent[0] as TopicCreateTransaction;
    expect(tx).toBeInstanceOf(TopicCreateTransaction);
    expect(tx.topicMemo).toBe("my memo");
    expect(tx.submitKey?.toString()).toBe(exec.operatorPublicKey.toString());
  });
});

describe("createAuditLogger", () => {
  it("submits the encoded envelope to the topic and returns a verifiable receipt", async () => {
    const { exec, sent } = createFakeExecutor();
    const logger = createAuditLogger(exec, "0.0.5001");
    const r = await logger.log({ type: "ens_policy_check", data: { inSync: true } }, new Date("2026-12-04T10:00:00Z"));

    const tx = sent[0] as TopicMessageSubmitTransaction;
    expect(tx).toBeInstanceOf(TopicMessageSubmitTransaction);
    expect(tx.topicId?.toString()).toBe("0.0.5001");
    const body = JSON.parse(Buffer.from(tx.message!).toString("utf8"));
    expect(body).toMatchObject({ v: 1, app: "aegis", type: "ens_policy_check", data: { inSync: true } });

    expect(r.sequenceNumber).toBe(1);
    expect(r.truncated).toBe(false);
    expect(r.txUrl).toContain("hashscan.io/testnet/transaction/");
  });

  it("tryLog swallows network errors instead of crashing the agent", async () => {
    const { exec } = createFakeExecutor();
    exec.send = async () => {
      throw new Error("BUSY");
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logger = createAuditLogger(exec, "0.0.5001");
    await expect(logger.tryLog({ type: "market_scan", data: {} })).resolves.toBeNull();
    await expect(logger.log({ type: "market_scan", data: {} })).rejects.toThrow("BUSY");
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
