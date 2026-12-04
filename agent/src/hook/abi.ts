import { parseAbi } from "viem";

/** The slice of AegisVolatilityGuardHook the agent and dashboard use. */
export const hookAbi = parseAbi([
  "function owner() view returns (address)",
  "function agent() view returns (address)",
  "function policy() view returns (uint24 baseFee, uint24 maxFee, uint32 volatilityThresholdBps, uint32 breakerThresholdBps, uint32 maxSlippageBps, uint8 riskMode)",
  "function setPolicy((uint24 baseFee, uint24 maxFee, uint32 volatilityThresholdBps, uint32 breakerThresholdBps, uint32 maxSlippageBps, uint8 riskMode) newPolicy)",
  "function currentVolatilityBps(bytes32 id) view returns (uint256)",
  "function previewFee(bytes32 id) view returns (uint24)",
  "function riskStatus(bytes32 id) view returns (uint8)",
  "function effectiveThresholds() view returns (uint256 elevatedBps, uint256 breakerBps)",
  "event PolicyUpdated(address indexed by, (uint24 baseFee, uint24 maxFee, uint32 volatilityThresholdBps, uint32 breakerThresholdBps, uint32 maxSlippageBps, uint8 riskMode) policy)",
  "event VolatilityUpdated(bytes32 indexed poolId, int24 tick, uint256 volatilityBps, uint8 status)",
]);

export const RISK_STATUS = ["calm", "elevated", "tripped", "locked"] as const;
export type RiskStatusName = (typeof RISK_STATUS)[number];
