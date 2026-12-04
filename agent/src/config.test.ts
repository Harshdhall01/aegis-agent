import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const KEY = "0x" + "11".repeat(32);
const ADDR = "0x" + "22".repeat(20);

describe("loadConfig", () => {
  it("loads a valid env and applies defaults", () => {
    const cfg = loadConfig({ SEPOLIA_RPC_URL: "https://rpc.example", HOOK_ADDRESS: ADDR, DEPLOYER_PRIVATE_KEY: KEY });
    expect(cfg.ensName).toBe("aegis-vault.eth");
    expect(cfg.baseSepoliaRpcUrl).toBe("https://sepolia.base.org");
    expect(cfg.agentPrivateKey).toBe(KEY); // falls back to the deployer key
  });

  it("prefers AGENT_EVM_PRIVATE_KEY over the deployer key", () => {
    const other = "0x" + "33".repeat(32);
    const cfg = loadConfig({
      SEPOLIA_RPC_URL: "https://rpc.example",
      HOOK_ADDRESS: ADDR,
      DEPLOYER_PRIVATE_KEY: KEY,
      AGENT_EVM_PRIVATE_KEY: other,
    });
    expect(cfg.agentPrivateKey).toBe(other);
  });

  it("throws a readable error for bad values", () => {
    expect(() => loadConfig({ SEPOLIA_RPC_URL: "nope", HOOK_ADDRESS: "0x123" })).toThrow(/SEPOLIA_RPC_URL/);
    expect(() => loadConfig({ SEPOLIA_RPC_URL: "nope", HOOK_ADDRESS: "0x123" })).toThrow(/HOOK_ADDRESS/);
  });
});
