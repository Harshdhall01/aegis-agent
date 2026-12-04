export type RiskMode = "normal" | "defensive" | "lockdown";

/** Mirrors `AegisVolatilityGuardHook.Policy` on-chain. */
export interface HookPolicy {
  baseFee: number; // hundredths of a bip (3000 = 0.30%)
  maxFee: number;
  volatilityThresholdBps: number;
  breakerThresholdBps: number;
  maxSlippageBps: number;
  riskMode: RiskMode;
}

export const RISK_MODE_TO_UINT: Record<RiskMode, number> = { normal: 0, defensive: 1, lockdown: 2 };
export const UINT_TO_RISK_MODE: RiskMode[] = ["normal", "defensive", "lockdown"];

/** ENS text-record keys used as live governance parameters. */
export const ENS_KEYS = {
  maxSlippageBps: "com.aegis.maxSlippageBps",
  volatilityThreshold: "com.aegis.volatilityThreshold",
  riskMode: "com.aegis.riskMode",
  oraclePriceUsd: "com.aegis.oraclePriceUsd",
} as const;

export type EnsKey = (typeof ENS_KEYS)[keyof typeof ENS_KEYS];

/** Safe defaults, identical to the DeployHook.s.sol defaults. Used when a record is missing or invalid. */
export const DEFAULT_POLICY: HookPolicy = {
  baseFee: 3000,
  maxFee: 50_000,
  volatilityThresholdBps: 100,
  breakerThresholdBps: 400,
  maxSlippageBps: 100,
  riskMode: "normal",
};

/** ENS has a single volatility knob; the breaker trips at this multiple of it. */
export const BREAKER_MULTIPLIER = 4;
