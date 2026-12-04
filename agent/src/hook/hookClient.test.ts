import { describe, expect, it } from "vitest";
import { policiesEqual } from "./hookClient.js";
import { DEFAULT_POLICY } from "../policy/types.js";

describe("policiesEqual", () => {
  it("detects equality and every single-field difference", () => {
    expect(policiesEqual(DEFAULT_POLICY, { ...DEFAULT_POLICY })).toBe(true);
    for (const patch of [
      { baseFee: 1 },
      { maxFee: 1 },
      { volatilityThresholdBps: 1 },
      { breakerThresholdBps: 1 },
      { maxSlippageBps: 1 },
      { riskMode: "lockdown" as const },
    ]) {
      expect(policiesEqual(DEFAULT_POLICY, { ...DEFAULT_POLICY, ...patch })).toBe(false);
    }
  });
});
