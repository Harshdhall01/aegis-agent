import { normalize } from "viem/ens";
import type { PublicClient } from "viem";
import {
  BREAKER_MULTIPLIER,
  DEFAULT_POLICY,
  ENS_KEYS,
  type EnsKey,
  type HookPolicy,
  type RiskMode,
} from "./types.js";

export type EnsRecords = Record<EnsKey, string | null>;

export interface ParsedPolicy {
  policy: HookPolicy;
  /** Price (USD, decimal string) the x402 risk oracle charges per query. */
  oraclePriceUsd: string;
  /** Human-readable problems found. Invalid or missing values fall back to the defaults. */
  warnings: string[];
}

const RISK_MODES: RiskMode[] = ["normal", "defensive", "lockdown"];

function parseIntInRange(
  raw: string | null,
  key: string,
  min: number,
  max: number,
  fallback: number,
  warnings: string[],
): number {
  if (raw === null || raw.trim() === "") {
    warnings.push(`${key} not set, using default ${fallback}`);
    return fallback;
  }
  const v = raw.trim();
  if (!/^\d+$/.test(v)) {
    warnings.push(`${key}="${raw}" is not a whole number, using default ${fallback}`);
    return fallback;
  }
  const n = Number(v);
  if (n < min || n > max) {
    warnings.push(`${key}=${n} outside [${min}, ${max}], using default ${fallback}`);
    return fallback;
  }
  return n;
}

/**
 * Turn raw ENS text records into a validated hook policy.
 * Safety rule: the agent never pushes a garbage value on-chain. Anything invalid falls back to a default.
 */
export function parseEnsRecords(records: Partial<EnsRecords>, base: HookPolicy = DEFAULT_POLICY): ParsedPolicy {
  const warnings: string[] = [];
  const get = (k: EnsKey) => records[k] ?? null;

  const volatilityThresholdBps = parseIntInRange(
    get(ENS_KEYS.volatilityThreshold),
    ENS_KEYS.volatilityThreshold,
    1,
    100_000,
    base.volatilityThresholdBps,
    warnings,
  );
  const maxSlippageBps = parseIntInRange(
    get(ENS_KEYS.maxSlippageBps),
    ENS_KEYS.maxSlippageBps,
    1,
    10_000,
    base.maxSlippageBps,
    warnings,
  );

  let riskMode = base.riskMode;
  const rawMode = get(ENS_KEYS.riskMode);
  if (rawMode === null || rawMode.trim() === "") {
    warnings.push(`${ENS_KEYS.riskMode} not set, using default "${base.riskMode}"`);
  } else if (RISK_MODES.includes(rawMode.trim().toLowerCase() as RiskMode)) {
    riskMode = rawMode.trim().toLowerCase() as RiskMode;
  } else {
    warnings.push(`${ENS_KEYS.riskMode}="${rawMode}" is not one of ${RISK_MODES.join("|")}, using "${base.riskMode}"`);
  }

  let oraclePriceUsd = "0.01";
  const rawPrice = get(ENS_KEYS.oraclePriceUsd);
  if (rawPrice === null || rawPrice.trim() === "") {
    warnings.push(`${ENS_KEYS.oraclePriceUsd} not set, using default ${oraclePriceUsd}`);
  } else if (/^\d+(\.\d{1,6})?$/.test(rawPrice.trim()) && Number(rawPrice) > 0) {
    oraclePriceUsd = rawPrice.trim();
  } else {
    warnings.push(`${ENS_KEYS.oraclePriceUsd}="${rawPrice}" is not a positive decimal, using ${oraclePriceUsd}`);
  }

  return {
    policy: {
      ...base,
      volatilityThresholdBps,
      breakerThresholdBps: volatilityThresholdBps * BREAKER_MULTIPLIER,
      maxSlippageBps,
      riskMode,
    },
    oraclePriceUsd,
    warnings,
  };
}

/** Reads the four `com.aegis.*` text records for `ensName` (Sepolia). Missing records come back as null. */
export async function readEnsRecords(client: Pick<PublicClient, "getEnsText">, ensName: string): Promise<EnsRecords> {
  const name = normalize(ensName);
  const keys = Object.values(ENS_KEYS) as EnsKey[];
  const values = await Promise.all(keys.map((key) => client.getEnsText({ name, key }).catch(() => null)));
  return Object.fromEntries(keys.map((k, i) => [k, values[i] ?? null])) as EnsRecords;
}
