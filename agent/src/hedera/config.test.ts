import { describe, expect, it } from "vitest";
import { loadHederaConfig } from "./config.js";

const KEY = "11".repeat(32);

describe("loadHederaConfig", () => {
  it("loads a valid env with defaults", () => {
    const c = loadHederaConfig({ HEDERA_ACCOUNT_ID: "0.0.1234", HEDERA_PRIVATE_KEY: KEY });
    expect(c).toMatchObject({ network: "testnet", accountId: "0.0.1234", keyType: "ecdsa", topicId: undefined });
  });
  it("treats empty HCS_TOPIC_ID and HEDERA_KEY_TYPE as unset", () => {
    const c = loadHederaConfig({
      HEDERA_ACCOUNT_ID: "0.0.1234",
      HEDERA_PRIVATE_KEY: KEY,
      HCS_TOPIC_ID: "",
      HEDERA_KEY_TYPE: "",
    });
    expect(c.topicId).toBeUndefined();
    expect(c.keyType).toBe("ecdsa");
  });
  it("accepts a topic id and ed25519", () => {
    const c = loadHederaConfig({
      HEDERA_ACCOUNT_ID: "0.0.1234",
      HEDERA_PRIVATE_KEY: KEY,
      HCS_TOPIC_ID: "0.0.5555",
      HEDERA_KEY_TYPE: "ed25519",
    });
    expect(c.topicId).toBe("0.0.5555");
    expect(c.keyType).toBe("ed25519");
  });
  it("rejects bad ids and mainnet", () => {
    expect(() => loadHederaConfig({ HEDERA_ACCOUNT_ID: "1234", HEDERA_PRIVATE_KEY: KEY })).toThrow(/HEDERA_ACCOUNT_ID/);
    expect(() =>
      loadHederaConfig({ HEDERA_ACCOUNT_ID: "0.0.1", HEDERA_PRIVATE_KEY: KEY, HEDERA_NETWORK: "mainnet" }),
    ).toThrow(/HEDERA_NETWORK/);
    expect(() => loadHederaConfig({})).toThrow(/HEDERA_PRIVATE_KEY/);
  });
});
