import { describe, expect, it } from "vitest";
import { PrivateKey } from "@hiero-ledger/sdk";
import { parseHederaPrivateKey } from "./client.js";

describe("parseHederaPrivateKey", () => {
  it("parses ECDSA in DER, raw and 0x-raw forms to the same key", () => {
    const k = PrivateKey.generateECDSA();
    const pub = k.publicKey.toStringRaw();
    expect(parseHederaPrivateKey(k.toStringDer()).publicKey.toStringRaw()).toBe(pub);
    expect(parseHederaPrivateKey(k.toStringRaw(), "ecdsa").publicKey.toStringRaw()).toBe(pub);
    expect(parseHederaPrivateKey("0x" + k.toStringRaw(), "ecdsa").publicKey.toStringRaw()).toBe(pub);
  });
  it("parses ED25519 in DER and raw forms", () => {
    const k = PrivateKey.generateED25519();
    const pub = k.publicKey.toStringRaw();
    expect(parseHederaPrivateKey(k.toStringDer()).publicKey.toStringRaw()).toBe(pub);
    expect(parseHederaPrivateKey(k.toStringRaw(), "ed25519").publicKey.toStringRaw()).toBe(pub);
  });
  it("trims whitespace", () => {
    const k = PrivateKey.generateECDSA();
    expect(parseHederaPrivateKey(`  ${k.toStringDer()}\n`).publicKey.toStringRaw()).toBe(k.publicKey.toStringRaw());
  });
});
