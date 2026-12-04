import { afterAll, describe, expect, it } from "vitest";
import { Client, ScheduleCreateTransaction } from "@hiero-ledger/sdk";
import { proto } from "@hiero-ledger/proto";
import { buildScheduledRiskCheck, MAX_DELAY_SECONDS, MIN_DELAY_SECONDS, scheduleRiskCheck } from "./schedule.js";
import { createFakeExecutor } from "./testUtils.js";

// A client that never connects: enough to freeze, sign and serialize a transaction offline.
const offline = Client.forNetwork({ "127.0.0.1:50211": "0.0.3" });
afterAll(() => offline.close());

const NOW = new Date("2026-12-04T10:00:00.000Z");

describe("buildScheduledRiskCheck", () => {
  it("rejects delays outside the allowed window", () => {
    const { exec } = createFakeExecutor();
    for (const d of [0, MIN_DELAY_SECONDS - 1, MAX_DELAY_SECONDS + 1, NaN]) {
      expect(() => buildScheduledRiskCheck(exec, "0.0.5001", { delaySeconds: d })).toThrow(/delaySeconds/);
    }
    expect(() => buildScheduledRiskCheck(exec, "0.0.5001", { delaySeconds: MIN_DELAY_SECONDS })).not.toThrow();
    expect(() => buildScheduledRiskCheck(exec, "0.0.5001", { delaySeconds: MAX_DELAY_SECONDS })).not.toThrow();
  });

  it("sets expiry, waitForExpiry, memo and admin key", () => {
    const { exec } = createFakeExecutor();
    const { tx, dueAt } = buildScheduledRiskCheck(exec, "0.0.5001", { delaySeconds: 300, now: NOW });
    expect(dueAt.toISOString()).toBe("2026-12-04T10:05:00.000Z");
    expect(tx.waitForExpiry).toBe(true);
    expect(tx.expirationTime?.toDate().toISOString()).toBe(dueAt.toISOString());
    expect(tx.getScheduleMemo).toBe("Aegis risk check 2026-12-04T10:05:00.000Z");
    expect(tx.adminKey?.toString()).toBe(exec.operatorPublicKey.toString());
  });

  it("serializes to a valid on-the-wire body (decoded straight from the protobuf bytes)", async () => {
    const { exec, key } = createFakeExecutor();
    offline.setOperator("0.0.1234", key);
    const { tx, dueAt } = buildScheduledRiskCheck(exec, "0.0.5001", { delaySeconds: 600, now: NOW });

    const frozen = tx.freezeWith(offline);
    await frozen.sign(key);

    const list = proto.TransactionList.decode(frozen.toBytes());
    const signed = proto.SignedTransaction.decode(list.transactionList[0].signedTransactionBytes!);
    const body = proto.TransactionBody.decode(signed.bodyBytes);
    const sc = body.scheduleCreate!;

    expect(sc.waitForExpiry).toBe(true);
    expect(Number(sc.expirationTime!.seconds)).toBe(Math.floor(dueAt.getTime() / 1000));
    expect(sc.memo).toContain("Aegis risk check");
    expect(sc.adminKey).toBeTruthy();

    // the wrapped transaction is an HCS message to our topic, carrying the "due" audit envelope
    const inner = sc.scheduledTransactionBody!.consensusSubmitMessage!;
    expect(Number(inner.topicID!.topicNum)).toBe(5001);
    const msg = JSON.parse(Buffer.from(inner.message!).toString("utf8"));
    expect(msg).toMatchObject({ app: "aegis", type: "scheduled_risk_check", data: { phase: "due" } });
  });
});

describe("scheduleRiskCheck", () => {
  it("submits the schedule and returns HashScan links", async () => {
    const { exec, sent } = createFakeExecutor();
    const r = await scheduleRiskCheck(exec, "0.0.5001", { delaySeconds: 120 });
    expect(sent[0]).toBeInstanceOf(ScheduleCreateTransaction);
    expect(r.scheduleId).toBe("0.0.6001");
    expect(r.scheduleUrl).toBe("https://hashscan.io/testnet/schedule/0.0.6001");
    expect(r.scheduledTransactionId).toMatch(/^0\.0\.1234@/);
    expect(r.dueAt.getTime()).toBeGreaterThan(Date.now());
  });
});
