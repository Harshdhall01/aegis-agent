import { describe, expect, it, vi } from "vitest";
import { parseEnsRecords, readEnsRecords } from "./ensPolicy.js";
import { DEFAULT_POLICY, ENS_KEYS } from "./types.js";

describe("parseEnsRecords", () => {
  it("maps valid records to a policy", () => {
    const { policy, oraclePriceUsd, warnings } = parseEnsRecords({
      [ENS_KEYS.maxSlippageBps]: "50",
      [ENS_KEYS.volatilityThreshold]: "250",
      [ENS_KEYS.riskMode]: "Defensive",
      [ENS_KEYS.oraclePriceUsd]: "0.05",
    });
    expect(policy.maxSlippageBps).toBe(50);
    expect(policy.volatilityThresholdBps).toBe(250);
    expect(policy.breakerThresholdBps).toBe(1000); // 4x multiplier
    expect(policy.riskMode).toBe("defensive");
    expect(oraclePriceUsd).toBe("0.05");
    expect(warnings).toHaveLength(0);
  });

  it("falls back to defaults when records are missing", () => {
    const { policy, warnings } = parseEnsRecords({});
    expect(policy).toEqual(DEFAULT_POLICY);
    expect(warnings.length).toBe(4);
  });

  it("rejects garbage and keeps safe defaults", () => {
    const { policy, oraclePriceUsd, warnings } = parseEnsRecords({
      [ENS_KEYS.maxSlippageBps]: "-5",
      [ENS_KEYS.volatilityThreshold]: "abc",
      [ENS_KEYS.riskMode]: "yolo",
      [ENS_KEYS.oraclePriceUsd]: "free",
    });
    expect(policy).toEqual(DEFAULT_POLICY);
    expect(oraclePriceUsd).toBe("0.01");
    expect(warnings).toHaveLength(4);
  });

  it("rejects out-of-range numbers", () => {
    const { policy, warnings } = parseEnsRecords({
      [ENS_KEYS.maxSlippageBps]: "20000", // > 10000
      [ENS_KEYS.volatilityThreshold]: "0", // < 1
      [ENS_KEYS.riskMode]: "normal",
      [ENS_KEYS.oraclePriceUsd]: "0.01",
    });
    expect(policy.maxSlippageBps).toBe(DEFAULT_POLICY.maxSlippageBps);
    expect(policy.volatilityThresholdBps).toBe(DEFAULT_POLICY.volatilityThresholdBps);
    expect(warnings).toHaveLength(2);
  });

  it("accepts lockdown mode and trims whitespace", () => {
    const { policy } = parseEnsRecords({
      [ENS_KEYS.maxSlippageBps]: " 75 ",
      [ENS_KEYS.volatilityThreshold]: " 120 ",
      [ENS_KEYS.riskMode]: " lockdown ",
      [ENS_KEYS.oraclePriceUsd]: "1",
    });
    expect(policy.riskMode).toBe("lockdown");
    expect(policy.maxSlippageBps).toBe(75);
    expect(policy.volatilityThresholdBps).toBe(120);
  });

  it("always produces a policy the contract would accept", () => {
    for (const thr of ["1", "50", "100000"]) {
      const { policy } = parseEnsRecords({ [ENS_KEYS.volatilityThreshold]: thr });
      expect(policy.breakerThresholdBps).toBeGreaterThan(policy.volatilityThresholdBps);
      expect(policy.baseFee).toBeLessThanOrEqual(policy.maxFee);
      expect(policy.maxFee).toBeLessThanOrEqual(100_000);
    }
  });
});

describe("readEnsRecords", () => {
  it("reads all four keys and tolerates failures", async () => {
    const getEnsText = vi.fn(async ({ key }: { name: string; key: string }) => {
      if (key === ENS_KEYS.riskMode) throw new Error("resolver exploded");
      if (key === ENS_KEYS.oraclePriceUsd) return null;
      return "42";
    });
    const records = await readEnsRecords({ getEnsText } as never, "Aegis-Vault.eth");
    expect(getEnsText).toHaveBeenCalledTimes(4);
    expect(getEnsText.mock.calls[0][0].name).toBe("aegis-vault.eth"); // normalized
    expect(records[ENS_KEYS.maxSlippageBps]).toBe("42");
    expect(records[ENS_KEYS.riskMode]).toBeNull();
    expect(records[ENS_KEYS.oraclePriceUsd]).toBeNull();
  });
});
