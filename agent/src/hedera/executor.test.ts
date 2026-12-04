import { describe, expect, it } from "vitest";
import { PrivateKey } from "@hiero-ledger/sdk";
import { createHederaExecutor } from "./client.js";

describe("createHederaExecutor", () => {
  it("builds a testnet executor from config without touching the network, and closes cleanly", () => {
    const key = PrivateKey.generateECDSA();
    const exec = createHederaExecutor({
      network: "testnet",
      accountId: "0.0.1234",
      privateKey: key.toStringDer(),
      keyType: "ecdsa",
    });
    expect(exec.operatorAccountId.toString()).toBe("0.0.1234");
    expect(exec.operatorPublicKey.toStringRaw()).toBe(key.publicKey.toStringRaw());
    exec.close();
  });
});
