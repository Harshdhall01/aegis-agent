import { describe, expect, it, vi } from "vitest";
import { createUniswapClient, fallbackQuote, NATIVE_TOKEN } from "./uniswapClient.js";

const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const SWAPPER = "0x61c84B0441F350A219310D491d20001f842893F3";
const req = { tokenIn: NATIVE_TOKEN, tokenOut: USDC, amountIn: "1000000000000000000", swapper: SWAPPER, tokenOutDecimals: 6 };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const asFetch = (f: unknown) => f as typeof fetch;
const okBody = {
  routing: "CLASSIC",
  quote: { input: { amount: "1000000000000000000" }, output: { amount: "2500000000" }, priceImpact: 0.12, gasFeeUSD: "0.4" },
};

describe("createUniswapClient", () => {
  it("returns a labelled fallback without any network call when no API key is set", async () => {
    const fetchMock = vi.fn();
    const q = await createUniswapClient({ fetchImpl: asFetch(fetchMock) }).getQuote(req);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(q.source).toBe("fallback");
    expect(q.warning).toContain("UNISWAP_API_KEY");
  });

  it("parses a live API quote and sends the right request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(okBody));
    const q = await createUniswapClient({ apiKey: "key-123", fetchImpl: asFetch(fetchMock) }).getQuote({ ...req, slippageBps: 100 });

    expect(q).toMatchObject({ source: "uniswap-api", amountOut: "2500000000", routing: "CLASSIC", priceImpactBps: 12, gasFeeUsd: 0.4 });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://trade-api.gateway.uniswap.org/v1/quote");
    expect(init.headers["x-api-key"]).toBe("key-123");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ type: "EXACT_INPUT", amount: req.amountIn, tokenInChainId: 84532, tokenOutChainId: 84532, slippageTolerance: 1 });
  });

  it("retries on 429 then succeeds", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({}, 429)).mockResolvedValueOnce(json(okBody));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const q = await createUniswapClient({ apiKey: "k-12345", fetchImpl: asFetch(fetchMock), sleep }).getQuote(req);
    expect(q.source).toBe("uniswap-api");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledOnce();
  });

  it("does not retry a 4xx (e.g. no route on testnet) and falls back", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ detail: "No quotes available" }, 404));
    const q = await createUniswapClient({ apiKey: "k-12345", fetchImpl: asFetch(fetchMock) }).getQuote(req);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(q.source).toBe("fallback");
    expect(q.warning).toContain("404");
  });

  it("falls back after exhausting retries on network errors", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNRESET"));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const q = await createUniswapClient({ apiKey: "k-12345", fetchImpl: asFetch(fetchMock), sleep, retries: 2 }).getQuote(req);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(q.source).toBe("fallback");
    expect(q.warning).toContain("ECONNRESET");
  });

  it("falls back (no retry) on a malformed response", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ quote: {} }));
    const q = await createUniswapClient({ apiKey: "k-12345", fetchImpl: asFetch(fetchMock) }).getQuote(req);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(q.source).toBe("fallback");
  });

  it("rejects invalid input instead of silently falling back", async () => {
    const c = createUniswapClient();
    await expect(c.getQuote({ ...req, amountIn: "0" })).rejects.toThrow("amountIn");
    await expect(c.getQuote({ ...req, amountIn: "1.5" })).rejects.toThrow("amountIn");
    await expect(c.getQuote({ ...req, tokenOut: "USDC" })).rejects.toThrow("tokenOut");
  });
});

describe("fallbackQuote", () => {
  it("scales by decimals and rate with exact bigint math", () => {
    const q = fallbackQuote({ ...req, referenceRate: 3000 }, "w");
    expect(q.amountOut).toBe("3000000000"); // 1 ETH * 3000 -> 3000 USDC (6 decimals)
    expect(q.source).toBe("fallback");
    expect(q.priceImpactBps).toBeNull();
  });
});
