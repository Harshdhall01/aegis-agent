import { createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import type { Chain } from "viem";
import { hookAbi, RISK_STATUS, type RiskStatusName } from "./abi.js";
import { RISK_MODE_TO_UINT, UINT_TO_RISK_MODE, type HookPolicy } from "../policy/types.js";

export interface HookClientOptions {
  rpcUrl: string;
  hookAddress: Address;
  /** Needed only for `syncPolicy`. Must be the hook's `agent` or `owner`. */
  privateKey?: Hex;
  chain?: Chain;
}

export function policiesEqual(a: HookPolicy, b: HookPolicy): boolean {
  return (
    a.baseFee === b.baseFee &&
    a.maxFee === b.maxFee &&
    a.volatilityThresholdBps === b.volatilityThresholdBps &&
    a.breakerThresholdBps === b.breakerThresholdBps &&
    a.maxSlippageBps === b.maxSlippageBps &&
    a.riskMode === b.riskMode
  );
}

export function createHookClient(opts: HookClientOptions) {
  const chain: Chain = opts.chain ?? baseSepolia;
  const publicClient = createPublicClient({ chain, transport: http(opts.rpcUrl) });
  const account = opts.privateKey ? privateKeyToAccount(opts.privateKey) : undefined;
  const walletClient = account ? createWalletClient({ account, chain, transport: http(opts.rpcUrl) }) : undefined;
  const address = opts.hookAddress;

  async function readPolicy(): Promise<HookPolicy> {
    const [baseFee, maxFee, volatilityThresholdBps, breakerThresholdBps, maxSlippageBps, riskMode] =
      await publicClient.readContract({ address, abi: hookAbi, functionName: "policy" });
    return {
      baseFee,
      maxFee,
      volatilityThresholdBps,
      breakerThresholdBps,
      maxSlippageBps,
      riskMode: UINT_TO_RISK_MODE[riskMode] ?? "normal",
    };
  }

  async function readRoles() {
    const [owner, agent] = await Promise.all([
      publicClient.readContract({ address, abi: hookAbi, functionName: "owner" }),
      publicClient.readContract({ address, abi: hookAbi, functionName: "agent" }),
    ]);
    return { owner, agent };
  }

  async function getPoolStatus(poolId: Hex): Promise<{
    volatilityBps: bigint;
    nextFee: number;
    status: RiskStatusName;
  }> {
    const [volatilityBps, nextFee, status] = await Promise.all([
      publicClient.readContract({ address, abi: hookAbi, functionName: "currentVolatilityBps", args: [poolId] }),
      publicClient.readContract({ address, abi: hookAbi, functionName: "previewFee", args: [poolId] }),
      publicClient.readContract({ address, abi: hookAbi, functionName: "riskStatus", args: [poolId] }),
    ]);
    return { volatilityBps, nextFee, status: RISK_STATUS[status] ?? "calm" };
  }

  /** Pushes `desired` on-chain only if it differs from the live policy. Returns the tx hash when it wrote. */
  async function syncPolicy(desired: HookPolicy): Promise<{ changed: boolean; txHash?: Hex; current: HookPolicy }> {
    if (!walletClient || !account) throw new Error("syncPolicy needs a private key (AGENT_EVM_PRIVATE_KEY)");
    const current = await readPolicy();
    if (policiesEqual(current, desired)) return { changed: false, current };

    const txHash = await walletClient.writeContract({
      address,
      abi: hookAbi,
      functionName: "setPolicy",
      args: [
        {
          baseFee: desired.baseFee,
          maxFee: desired.maxFee,
          volatilityThresholdBps: desired.volatilityThresholdBps,
          breakerThresholdBps: desired.breakerThresholdBps,
          maxSlippageBps: desired.maxSlippageBps,
          riskMode: RISK_MODE_TO_UINT[desired.riskMode],
        },
      ],
    });
    await publicClient.waitForTransactionReceipt({ hash: txHash });
    return { changed: true, txHash, current };
  }

  return { publicClient, readPolicy, readRoles, getPoolStatus, syncPolicy, signerAddress: account?.address };
}

export type HookClient = ReturnType<typeof createHookClient>;
