import { describe, expect, it, vi } from "vitest";
import { DEFAULT_POLICY, type HookPolicy } from "../policy/types.js";
import type { QuoteResult } from "../uniswap/uniswapClient.js";
import { applyGuardrails, computeFloor, createMarketBrain, type MarketSnapshot } from "./marketBrain.js";

const policy = (over: Partial<HookPolicy> = {}): HookPolicy => ({
  ...DEFAULT_POLICY,
  volatilityThresholdBps: 100,
  breakerThresholdBps: 300,
  maxSlippageBps: 100,
  riskMode: "normal",
  ...over,
});

const liveQuote = (over: Partial<QuoteResult> = {}): QuoteResult => ({
  source: "uniswap-api",
  chainId: 84532,
  tokenIn: "0x0000000000000000000000000000000000000000",
  tokenOut: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  amountIn: "1000000000000000000",
  amountOut: "2500000000",
  routing: "CLASSIC",
  priceImpactBps: 10,
  gasFeeUsd: 0.4,
  ...over,
});

const snap = (over: Partial<MarketSnapshot> = {}): MarketSnapshot => ({
  poolId: "0x" + "ab".repeat(32),
  volatilityBps: 20,
  hookStatus: "calm",
  nextFee: 500,
  policy: policy(),
  oraclePriceUsd: "0.01",
  swap: { tokenIn: "0x0000000000000000000000000000000000000000", tokenOut: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", amountIn: "1000000000000000000" },
  quote: liveQuote(),
  ...over,
});

const llm = (d: Record<string, unknown>) =>
  vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({ action: "allow", riskScore: 10, recommendedRiskMode: "normal", maxSlippageBps: 50, confidence: 0.9, reasoning: "calm market", ...d }),
            },
          },
        ],
      }),
      { status: 200 },
    ),
  );
const asFetch = (f: unknown) => f as typeof fetch;

describe("computeFloor", () => {
  it("allows when everything is within limits", () => {
    expect(computeFloor(snap())).toEqual({ action: "allow", reasons: [] });
  });
  it("blocks on ENS lockdown", () => {
    expect(computeFloor(snap({ policy: policy({ riskMode: "lockdown" }) })).action).toBe("block");
  });
  it("blocks above the breaker, defends above the threshold", () => {
    expect(computeFloor(snap({ volatilityBps: 300 })).action).toBe("block");
    expect(computeFloor(snap({ volatilityBps: 150 })).action).toBe("defend");
  });
  it("defends when volatility cannot be read", () => {
    const f = computeFloor(snap({ volatilityBps: null }));
    expect(f).toEqual({ action: "defend", reasons: ["volatility_unavailable"] });
  });
  it("reacts to quote price impact vs ENS max slippage", () => {
    expect(computeFloor(snap({ quote: liveQuote({ priceImpactBps: 150 }) })).action).toBe("defend");
    expect(computeFloor(snap({ quote: liveQuote({ priceImpactBps: 250 }) })).action).toBe("block");
  });
});

describe("applyGuardrails", () => {
  it("never lets the LLM go below the floor and caps slippage to the ENS policy", () => {
    const floor = computeFloor(snap({ volatilityBps: 150 }));
    const { decision, applied } = applyGuardrails(
      { action: "allow", riskScore: 5, recommendedRiskMode: "normal", maxSlippageBps: 900, confidence: 0.9, reasoning: "x" },
      floor,
      policy(),
    );
    expect(decision.action).toBe("defend");
    expect(decision.recommendedRiskMode).toBe("defensive");
    expect(decision.maxSlippageBps).toBe(100);
    expect(decision.riskScore).toBe(40);
    expect(applied).toEqual(expect.arrayContaining(["action_raised_to_defend", "risk_mode_raised_to_defensive", "slippage_capped_to_ens_policy", "risk_score_raised"]));
  });
});

describe("createMarketBrain.evaluate", () => {
  it("hard-blocks on lockdown without calling Groq", async () => {
    const fetchMock = vi.fn();
    const brain = createMarketBrain({ apiKey: "gsk_test_key_123", fetchImpl: asFetch(fetchMock) });
    const r = await brain.evaluate(snap({ policy: policy({ riskMode: "lockdown" }), quote: null }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.decision).toMatchObject({ action: "block", maxSlippageBps: 0, recommendedRiskMode: "lockdown" });
    expect(r.source).toBe("rules");
  });

  it("uses the Groq decision when the market is calm", async () => {
    const fetchMock = llm({});
    const brain = createMarketBrain({ apiKey: "gsk_test_key_123", fetchImpl: asFetch(fetchMock) });
    const r = await brain.evaluate(snap());
    expect(r.source).toBe("groq");
    expect(r.decision.action).toBe("allow");
    expect(r.model).toBe("llama-3.3-70b-versatile");

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.headers.authorization).toBe("Bearer gsk_test_key_123");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ model: "llama-3.3-70b-versatile", response_format: { type: "json_object" } });
  });

  it("clamps an over-optimistic LLM when volatility is above threshold", async () => {
    const brain = createMarketBrain({ apiKey: "gsk_test_key_123", fetchImpl: asFetch(llm({ action: "allow", maxSlippageBps: 500 })) });
    const r = await brain.evaluate(snap({ volatilityBps: 150 }));
    expect(r.decision.action).toBe("defend");
    expect(r.decision.maxSlippageBps).toBe(100);
    expect(r.guardrailsApplied).toContain("action_raised_to_defend");
  });

  it("accepts an LLM that is MORE cautious than the floor", async () => {
    const brain = createMarketBrain({ apiKey: "gsk_test_key_123", fetchImpl: asFetch(llm({ action: "block", riskScore: 85, recommendedRiskMode: "lockdown" })) });
    const r = await brain.evaluate(snap());
    expect(r.decision.action).toBe("block");
    expect(r.decision.maxSlippageBps).toBe(0);
  });

  it("falls back to rules on garbage or failing LLM output", async () => {
    const garbage = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "not json" } }] }), { status: 200 }));
    const r1 = await createMarketBrain({ apiKey: "gsk_test_key_123", fetchImpl: asFetch(garbage) }).evaluate(snap());
    expect(r1.source).toBe("rules");
    expect(r1.warning).toContain("Groq failed");

    const down = vi.fn().mockResolvedValue(new Response("", { status: 503 }));
    const r2 = await createMarketBrain({ apiKey: "gsk_test_key_123", fetchImpl: asFetch(down) }).evaluate(snap());
    expect(r2.source).toBe("rules");
    expect(r2.warning).toContain("503");
  });

  it("works rules-only without an API key", async () => {
    const fetchMock = vi.fn();
    const r = await createMarketBrain({ fetchImpl: asFetch(fetchMock) }).evaluate(snap());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(r.source).toBe("rules");
    expect(r.warning).toContain("GROQ_API_KEY");
    expect(r.decision.action).toBe("allow");
  });

  it("logs uniswap_quote and risk_decision to HCS, compactly", async () => {
    const tryLog = vi.fn().mockResolvedValue({ transactionId: "0.0.1-1-1", sequenceNumber: 7, bytes: 1, truncated: false, txUrl: "u" });
    const brain = createMarketBrain({ apiKey: "gsk_test_key_123", fetchImpl: asFetch(llm({ reasoning: "r".repeat(500) })) }, { tryLog });
    const r = await brain.evaluate(snap());

    expect(tryLog).toHaveBeenCalledTimes(2);
    expect(tryLog.mock.calls[0]![0].type).toBe("uniswap_quote");
    const decisionEvent = tryLog.mock.calls[1]![0];
    expect(decisionEvent.type).toBe("risk_decision");
    expect(decisionEvent.data).toMatchObject({ action: "allow", source: "groq", quoteSource: "uniswap-api" });
    expect((decisionEvent.data.reasoning as string).length).toBeLessThanOrEqual(240);
    expect(Buffer.byteLength(JSON.stringify(decisionEvent))).toBeLessThan(900);
    expect(r.receipts.decision?.sequenceNumber).toBe(7);
  });

  it("skips the quote event when no quote was fetched", async () => {
    const tryLog = vi.fn().mockResolvedValue(null);
    await createMarketBrain({}, { tryLog }).evaluate(snap({ quote: null }));
    expect(tryLog).toHaveBeenCalledTimes(1);
    expect(tryLog.mock.calls[0]![0].type).toBe("risk_decision");
  });
});
