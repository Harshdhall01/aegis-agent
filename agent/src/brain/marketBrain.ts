import { z } from "zod";
import type { HookPolicy, RiskMode } from "../policy/types.js";
import type { QuoteResult } from "../uniswap/uniswapClient.js";
import type { AuditLogger, AuditReceipt } from "../hedera/audit.js";

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

export const ACTIONS = ["allow", "defend", "block"] as const;
export type Action = (typeof ACTIONS)[number];

const ACTION_RANK: Record<Action, number> = { allow: 0, defend: 1, block: 2 };
const MODE_RANK: Record<RiskMode, number> = { normal: 0, defensive: 1, lockdown: 2 };
const ACTION_TO_MODE: Record<Action, RiskMode> = { allow: "normal", defend: "defensive", block: "lockdown" };
const MIN_SCORE: Record<Action, number> = { allow: 0, defend: 40, block: 80 };

export const decisionSchema = z.object({
  action: z.enum(ACTIONS),
  riskScore: z.coerce.number().min(0).max(100).transform(Math.round),
  recommendedRiskMode: z.enum(["normal", "defensive", "lockdown"]),
  maxSlippageBps: z.coerce.number().min(0).max(10_000).transform(Math.round),
  confidence: z.coerce.number().min(0).max(1),
  reasoning: z.string().min(1).max(600),
});
export type Decision = z.infer<typeof decisionSchema>;

export interface MarketSnapshot {
  poolId: string | null;
  /** Rolling tick volatility from the hook, in bps. null = could not be read. */
  volatilityBps: number | null;
  hookStatus: string | null;
  nextFee: number | null;
  /** Policy parsed from ENS (the source of truth). */
  policy: HookPolicy;
  oraclePriceUsd: string;
  swap: { tokenIn: string; tokenOut: string; amountIn: string };
  /** null when ENS policy forbids execution (lockdown) so no quote was fetched. */
  quote: QuoteResult | null;
}

export interface Floor {
  action: Action;
  reasons: string[];
}

/**
 * Hard, deterministic limits derived from ENS policy + hook + quote.
 * The LLM can be MORE cautious than this floor, never less.
 */
export function computeFloor(s: MarketSnapshot): Floor {
  const reasons: string[] = [];
  let rank = 0;
  const raise = (a: Action, reason: string) => {
    rank = Math.max(rank, ACTION_RANK[a]);
    reasons.push(reason);
  };
  const { policy, volatilityBps: vol, quote } = s;

  if (policy.riskMode === "lockdown") raise("block", "ens_risk_mode_lockdown");
  if (policy.riskMode === "defensive") raise("defend", "ens_risk_mode_defensive");

  if (vol === null) raise("defend", "volatility_unavailable");
  else if (vol >= policy.breakerThresholdBps) raise("block", "volatility_above_breaker");
  else if (vol >= policy.volatilityThresholdBps) raise("defend", "volatility_above_threshold");

  if (quote && quote.priceImpactBps !== null) {
    if (quote.priceImpactBps > policy.maxSlippageBps * 2) raise("block", "price_impact_far_above_max_slippage");
    else if (quote.priceImpactBps > policy.maxSlippageBps) raise("defend", "price_impact_above_max_slippage");
  }
  return { action: ACTIONS[rank]!, reasons };
}

const maxMode = (a: RiskMode, b: RiskMode): RiskMode => (MODE_RANK[a] >= MODE_RANK[b] ? a : b);

export function rulesDecision(s: MarketSnapshot, floor: Floor): Decision {
  const { policy } = s;
  const action = floor.action;
  return {
    action,
    riskScore: { allow: 15, defend: 55, block: 90 }[action],
    recommendedRiskMode: maxMode(ACTION_TO_MODE[action], policy.riskMode),
    maxSlippageBps: action === "block" ? 0 : action === "defend" ? Math.max(1, Math.floor(policy.maxSlippageBps / 2)) : policy.maxSlippageBps,
    confidence: 1,
    reasoning: floor.reasons.length
      ? `Rules: ${floor.reasons.join(", ")}`
      : "Rules: volatility, ENS policy and quote are all within limits",
  };
}

/** Clamp the LLM output so it can only be equal or more conservative than the deterministic floor. */
export function applyGuardrails(llm: Decision, floor: Floor, policy: HookPolicy): { decision: Decision; applied: string[] } {
  const applied: string[] = [];
  let action = llm.action;
  if (ACTION_RANK[floor.action] > ACTION_RANK[action]) {
    action = floor.action;
    applied.push(`action_raised_to_${floor.action}`);
  }

  let mode = llm.recommendedRiskMode;
  const minMode = maxMode(ACTION_TO_MODE[action], policy.riskMode);
  if (MODE_RANK[minMode] > MODE_RANK[mode]) {
    mode = minMode;
    applied.push(`risk_mode_raised_to_${minMode}`);
  }

  let slippage = llm.maxSlippageBps;
  if (action === "block") slippage = 0;
  else if (slippage > policy.maxSlippageBps) {
    slippage = policy.maxSlippageBps;
    applied.push("slippage_capped_to_ens_policy");
  }

  let score = llm.riskScore;
  if (score < MIN_SCORE[action]) {
    score = MIN_SCORE[action];
    applied.push("risk_score_raised");
  }

  return {
    decision: { ...llm, action, recommendedRiskMode: mode, maxSlippageBps: slippage, riskScore: score },
    applied,
  };
}

function buildMessages(s: MarketSnapshot, floor: Floor) {
  const system = [
    "You are the risk brain of AegisAgent, an autonomous guardian for a Uniswap v4 pool protected by a volatility hook.",
    "Decide whether a swap should be allowed, defended (tighter slippage / higher fee) or blocked.",
    "The ENS policy is the source of truth and the deterministic floor below can never be relaxed; you may only be equally or more cautious.",
    "Respond with ONE JSON object and nothing else, with exactly these keys:",
    '{"action":"allow|defend|block","riskScore":0-100,"recommendedRiskMode":"normal|defensive|lockdown","maxSlippageBps":integer,"confidence":0-1,"reasoning":"max 2 short sentences"}',
  ].join("\n");

  const facts = {
    ensPolicy: {
      riskMode: s.policy.riskMode,
      volatilityThresholdBps: s.policy.volatilityThresholdBps,
      breakerThresholdBps: s.policy.breakerThresholdBps,
      maxSlippageBps: s.policy.maxSlippageBps,
    },
    pool: { id: s.poolId, volatilityBps: s.volatilityBps, hookStatus: s.hookStatus, nextFee: s.nextFee },
    swap: s.swap,
    quote: s.quote
      ? {
          source: s.quote.source,
          isLive: s.quote.source === "uniswap-api",
          routing: s.quote.routing,
          amountOut: s.quote.amountOut,
          priceImpactBps: s.quote.priceImpactBps,
          gasFeeUsd: s.quote.gasFeeUsd,
        }
      : null,
    deterministicFloor: { action: floor.action, reasons: floor.reasons },
  };
  return [
    { role: "system", content: system },
    { role: "user", content: JSON.stringify(facts) },
  ];
}

export interface BrainOptions {
  apiKey?: string;
  model?: string;
  url?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface BrainResult {
  decision: Decision;
  source: "groq" | "rules";
  model: string | null;
  floor: Floor;
  guardrailsApplied: string[];
  warning?: string;
  receipts: { quote: AuditReceipt | null; decision: AuditReceipt | null };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function createMarketBrain(opts: BrainOptions = {}, logger?: Pick<AuditLogger, "tryLog">) {
  const model = opts.model ?? DEFAULT_GROQ_MODEL;
  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 10_000;

  async function callGroq(s: MarketSnapshot, floor: Floor): Promise<Decision> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(opts.url ?? GROQ_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${opts.apiKey}` },
        body: JSON.stringify({
          model,
          messages: buildMessages(s, floor),
          temperature: 0.1,
          max_tokens: 400,
          response_format: { type: "json_object" },
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = json.choices?.[0]?.message?.content;
      if (!content) throw new Error("empty completion");
      const cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      return decisionSchema.parse(JSON.parse(cleaned));
    } finally {
      clearTimeout(timer);
    }
  }

  async function evaluate(s: MarketSnapshot): Promise<BrainResult> {
    const floor = computeFloor(s);
    let llm: Decision | null = null;
    let warning: string | undefined;

    if (floor.action === "block") {
      // Hard block: deterministic, no LLM call needed (fast, free, and not negotiable).
    } else if (!opts.apiKey) {
      warning = "GROQ_API_KEY not set: rules-only decision";
    } else {
      try {
        llm = await callGroq(s, floor);
      } catch (err) {
        warning = `Groq failed (${err instanceof Error ? err.message : String(err)}): rules-only decision`;
      }
    }

    const { decision, applied } = llm
      ? applyGuardrails(llm, floor, s.policy)
      : { decision: rulesDecision(s, floor), applied: [] as string[] };

    const receipts: BrainResult["receipts"] = { quote: null, decision: null };
    if (logger) {
      if (s.quote) {
        receipts.quote = await logger.tryLog({
          type: "uniswap_quote",
          data: {
            source: s.quote.source,
            routing: s.quote.routing,
            chainId: s.quote.chainId,
            tokenIn: s.quote.tokenIn,
            tokenOut: s.quote.tokenOut,
            amountIn: s.quote.amountIn,
            amountOut: s.quote.amountOut,
            priceImpactBps: s.quote.priceImpactBps,
          },
        });
      }
      receipts.decision = await logger.tryLog({
        type: "risk_decision",
        data: {
          action: decision.action,
          riskScore: decision.riskScore,
          riskMode: decision.recommendedRiskMode,
          maxSlippageBps: decision.maxSlippageBps,
          source: llm ? "groq" : "rules",
          model: llm ? model : null,
          volatilityBps: s.volatilityBps,
          quoteSource: s.quote?.source ?? null,
          floor: floor.reasons.slice(0, 4),
          guardrails: applied.slice(0, 4),
          reasoning: clip(decision.reasoning, 240),
        },
      });
    }

    return { decision, source: llm ? "groq" : "rules", model: llm ? model : null, floor, guardrailsApplied: applied, warning, receipts };
  }

  return { evaluate };
}

export type MarketBrain = ReturnType<typeof createMarketBrain>;
