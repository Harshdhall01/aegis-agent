import { NextResponse } from "next/server";
import { createPublicClient, http, parseAbi } from "viem";
import { sepolia, baseSepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { AEGIS_CONFIG, EXPLORERS } from "@/lib/constants";

export const dynamic = "force-dynamic";

const HOOK_ABI = parseAbi([
  "function policy() external view returns (uint24 baseFee, uint24 maxFee, uint16 volatilityThresholdBps, uint16 breakerThresholdBps, uint16 maxSlippageBps, uint8 riskMode)",
]);

const RISK_MODES = ["normal", "defensive", "lockdown"] as const;

export interface HcsEventItem {
  sequenceNumber: number;
  consensusTimestamp: string;
  isoTime: string;
  type: string;
  data: Record<string, unknown>;
  txUrl: string;
}

async function readEnsLive() {
  const client = createPublicClient({
    chain: sepolia,
    transport: http(AEGIS_CONFIG.sepoliaRpcUrl),
  });
  const name = normalize(AEGIS_CONFIG.ensName);
  const keys = [
    "com.aegis.volatilityThreshold",
    "com.aegis.maxSlippageBps",
    "com.aegis.riskMode",
    "com.aegis.oraclePriceUsd",
  ] as const;

  const results = await Promise.allSettled(
    keys.map((key) => client.getEnsText({ name, key }))
  );

  const raw: Record<string, string | null> = {};
  keys.forEach((k, idx) => {
    const r = results[idx];
    raw[k] = r.status === "fulfilled" ? r.value : null;
  });

  return {
    ensName: AEGIS_CONFIG.ensName,
    source: results.some((r) => r.status === "fulfilled" && r.value !== null)
      ? "sepolia-live"
      : "fallback",
    records: {
      volatilityThreshold: raw["com.aegis.volatilityThreshold"] ?? "100",
      maxSlippageBps: raw["com.aegis.maxSlippageBps"] ?? "100",
      riskMode: raw["com.aegis.riskMode"] ?? "normal",
      oraclePriceUsd: raw["com.aegis.oraclePriceUsd"] ?? "0.01",
    },
    explorerUrl: EXPLORERS.sepoliaEns(AEGIS_CONFIG.ensName),
  };
}

async function readHookLive() {
  const client = createPublicClient({
    chain: baseSepolia,
    transport: http(AEGIS_CONFIG.baseSepoliaRpcUrl),
  });

  try {
    const [baseFee, maxFee, volatilityThresholdBps, breakerThresholdBps, maxSlippageBps, riskModeUint] =
      await client.readContract({
        address: AEGIS_CONFIG.hookAddress,
        abi: HOOK_ABI,
        functionName: "policy",
      });

    return {
      source: "base-sepolia-live",
      hookAddress: AEGIS_CONFIG.hookAddress,
      poolManager: AEGIS_CONFIG.poolManagerAddress,
      baseFee: Number(baseFee),
      maxFee: Number(maxFee),
      volatilityThresholdBps: Number(volatilityThresholdBps),
      breakerThresholdBps: Number(breakerThresholdBps),
      maxSlippageBps: Number(maxSlippageBps),
      riskMode: RISK_MODES[Number(riskModeUint)] ?? "normal",
      explorerUrl: EXPLORERS.baseSepoliaAddress(AEGIS_CONFIG.hookAddress),
    };
  } catch {
    return {
      source: "fallback",
      hookAddress: AEGIS_CONFIG.hookAddress,
      poolManager: AEGIS_CONFIG.poolManagerAddress,
      baseFee: 3000,
      maxFee: 50000,
      volatilityThresholdBps: 100,
      breakerThresholdBps: 400,
      maxSlippageBps: 100,
      riskMode: "normal",
      explorerUrl: EXPLORERS.baseSepoliaAddress(AEGIS_CONFIG.hookAddress),
    };
  }
}

async function readHcsMessages(): Promise<{
  source: string;
  topicId: string;
  topicUrl: string;
  scheduleId: string;
  scheduleUrl: string;
  events: HcsEventItem[];
  x402Count: number;
  totalTinybarsEarned: string;
}> {
  const topicId = AEGIS_CONFIG.hcsTopicId;
  const url = `${AEGIS_CONFIG.hederaMirrorUrl.replace(/\/+$/, "")}/topics/${topicId}/messages?limit=25&order=desc`;

  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Mirror ${res.status}`);

    const json = (await res.json()) as {
      messages?: Array<{
        sequence_number: number;
        consensus_timestamp: string;
        message: string;
        payer_account_id?: string;
      }>;
    };

    const events: HcsEventItem[] = [];
    let x402Count = 0;
    let tinybarsSum = 0n;

    for (const m of json.messages ?? []) {
      let decodedText = "";
      try {
        decodedText = Buffer.from(m.message, "base64").toString("utf8");
      } catch {
        continue;
      }

      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(decodedText) as Record<string, unknown>;
      } catch {
        parsed = { type: "raw_message", data: { text: decodedText } };
      }

      const type = typeof parsed?.type === "string" ? parsed.type : "hcs_event";
      const data =
        parsed?.data && typeof parsed.data === "object"
          ? (parsed.data as Record<string, unknown>)
          : {};

      if (type === "x402_oracle_query" || type === "x402_receipt") {
        x402Count += 1;
        if (typeof data.paidTinybars === "string" && /^\d+$/.test(data.paidTinybars)) {
          tinybarsSum += BigInt(data.paidTinybars);
        }
      }

      const [secStr, nanoStr = "0"] = m.consensus_timestamp.split(".");
      const isoTime =
        typeof parsed?.ts === "string"
          ? parsed.ts
          : new Date(Number(secStr) * 1000).toISOString();
      const payer = m.payer_account_id || AEGIS_CONFIG.hederaAccountId;
      const txId = `${payer}-${secStr}-${nanoStr}`;

      events.push({
        sequenceNumber: m.sequence_number,
        consensusTimestamp: m.consensus_timestamp,
        isoTime,
        type,
        data,
        txUrl: EXPLORERS.hashscanTx(txId),
      });
    }

    return {
      source: "hedera-mirror-live",
      topicId,
      topicUrl: EXPLORERS.hashscanTopic(topicId),
      scheduleId: AEGIS_CONFIG.hederaScheduleId,
      scheduleUrl: EXPLORERS.hashscanSchedule(AEGIS_CONFIG.hederaScheduleId),
      events,
      x402Count,
      totalTinybarsEarned: tinybarsSum.toString(),
    };
  } catch {
    return {
      source: "fallback",
      topicId,
      topicUrl: EXPLORERS.hashscanTopic(topicId),
      scheduleId: AEGIS_CONFIG.hederaScheduleId,
      scheduleUrl: EXPLORERS.hashscanSchedule(AEGIS_CONFIG.hederaScheduleId),
      events: [],
      x402Count: 0,
      totalTinybarsEarned: "0",
    };
  }
}

async function checkA2AServer() {
  try {
    const res = await fetch(`${AEGIS_CONFIG.a2aBaseUrl.replace(/\/+$/, "")}/.well-known/agent.json`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return { online: false, card: null };
    const card = await res.json();
    return { online: true, card };
  } catch {
    return { online: false, card: null };
  }
}

export async function GET() {
  const [ens, hook, hedera, a2a] = await Promise.all([
    readEnsLive(),
    readHookLive(),
    readHcsMessages(),
    checkA2AServer(),
  ]);

  const inSync =
    Number(ens.records.volatilityThreshold) === hook.volatilityThresholdBps &&
    Number(ens.records.maxSlippageBps) === hook.maxSlippageBps &&
    ens.records.riskMode === hook.riskMode;

  return NextResponse.json({
    fetchedAt: new Date().toISOString(),
    inSync,
    ens,
    hook,
    hedera,
    a2a,
    erc8004: {
      agentId: AEGIS_CONFIG.erc8004AgentId,
      identityRegistry: AEGIS_CONFIG.erc8004IdentityRegistry,
      reputationRegistry: AEGIS_CONFIG.erc8004ReputationRegistry,
      score: 95,
      tag1: "starred",
      tag2: "x402-oracle",
      registryUrl: EXPLORERS.baseSepoliaAddress(AEGIS_CONFIG.erc8004IdentityRegistry),
    },
  });
}
