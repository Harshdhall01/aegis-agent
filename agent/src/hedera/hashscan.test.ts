import { describe, expect, it } from "vitest";
import { hashscanScheduleUrl, hashscanTopicUrl, hashscanTxUrl, normalizeTransactionId } from "./hashscan.js";

describe("hashscan urls", () => {
  it("normalizes SDK transaction ids", () => {
    expect(normalizeTransactionId("0.0.1234@1700000000.123456789")).toBe("0.0.1234-1700000000-123456789");
    expect(normalizeTransactionId("0.0.1234-1700000000-123456789")).toBe("0.0.1234-1700000000-123456789");
  });
  it("builds testnet links", () => {
    expect(hashscanTxUrl("0.0.9@10.20")).toBe("https://hashscan.io/testnet/transaction/0.0.9-10-20");
    expect(hashscanTopicUrl("0.0.5")).toBe("https://hashscan.io/testnet/topic/0.0.5");
    expect(hashscanScheduleUrl("0.0.6")).toBe("https://hashscan.io/testnet/schedule/0.0.6");
  });
});
