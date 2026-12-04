import { z } from "zod";

export const UNISWAP_TRADE_API_URL = "https://trade-api.gateway.uniswap.org/v1";
export const NATIVE_TOKEN = "0x0000000000000000000000000000000000000000";
export const BASE_SEPOLIA_CHAIN_ID = 84532;

export interface QuoteRequest {
  tokenIn: string;
  tokenOut: string;
  /** Base units (wei-style), decimal string. EXACT_INPUT only. */
  amountIn: string;
  swapper: string;
  chainId?: number;
  tokenInDecimals?: number;
  tokenOutDecimals?: number;
  /** Sent to the API as slippageTolerance (percent). */
  slippageBps?: number;
  /** Only used by the fallback: output tokens per 1 input token (human units). */
  referenceRate?: number;
}

export interface QuoteResult {
  source: "uniswap-api" | "fallback";
  chainId: number;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  amountOut: string;
  routing: string | null;
  priceImpactBps: number | null;
  gasFeeUsd: number | null;
  warning?: string;
}

const numLike = z.union([z.number(), z.string()]).optional();
const amountObj = z.object({ amount: z.string().optional() }).passthrough();
const apiResponseSchema = z
  .object({
    routing: z.string().optional(),
    quote: z
      .object({
        input: amountObj.optional(),
        output: amountObj.optional(),
        orderInfo: z
          .object({
            outputs: z.array(z.object({ startAmount: z.string().optional() }).passthrough()).optional(),
          })
          .passthrough()
          .optional(),
        priceImpact: numLike,
        gasFeeUSD: numLike,
      })
      .passthrough(),
  })
  .passthrough();

class QuoteParseError extends Error {}

function toNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function assertValid(req: QuoteRequest) {
  if (!/^\d+$/.test(req.amountIn) || BigInt(req.amountIn) <= 0n) {
    throw new Error(`amountIn must be a positive integer string in base units, got "${req.amountIn}"`);
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(req.tokenIn)) throw new Error(`tokenIn is not an address: ${req.tokenIn}`);
  if (!/^0x[0-9a-fA-F]{40}$/.test(req.tokenOut)) throw new Error(`tokenOut is not an address: ${req.tokenOut}`);
  if (!/^0x[0-9a-fA-F]{40}$/.test(req.swapper)) throw new Error(`swapper is not an address: ${req.swapper}`);
}

/** Deterministic, clearly-labelled illustrative quote. Never presented as a live price. */
export function fallbackQuote(req: QuoteRequest, warning: string): QuoteResult {
  const inDec = BigInt(req.tokenInDecimals ?? 18);
  const outDec = BigInt(req.tokenOutDecimals ?? 18);
  const rateMicro = BigInt(Math.round((req.referenceRate ?? 1) * 1_000_000));
  const amountOut = (BigInt(req.amountIn) * rateMicro * 10n ** outDec) / (1_000_000n * 10n ** inDec);
  return {
    source: "fallback",
    chainId: req.chainId ?? BASE_SEPOLIA_CHAIN_ID,
    tokenIn: req.tokenIn,
    tokenOut: req.tokenOut,
    amountIn: req.amountIn,
    amountOut: amountOut.toString(),
    routing: null,
    priceImpactBps: null,
    gasFeeUsd: null,
    warning,
  };
}

function parseApiQuote(json: unknown, req: QuoteRequest): QuoteResult {
  const parsed = apiResponseSchema.safeParse(json);
  if (!parsed.success) throw new QuoteParseError("unexpected response shape from Uniswap API");
  const q = parsed.data.quote;
  const amountOut = q.output?.amount ?? q.orderInfo?.outputs?.[0]?.startAmount;
  if (!amountOut || !/^\d+$/.test(amountOut)) throw new QuoteParseError("response has no output amount");
  const impactPct = toNumber(q.priceImpact);
  return {
    source: "uniswap-api",
    chainId: req.chainId ?? BASE_SEPOLIA_CHAIN_ID,
    tokenIn: req.tokenIn,
    tokenOut: req.tokenOut,
    amountIn: q.input?.amount && /^\d+$/.test(q.input.amount) ? q.input.amount : req.amountIn,
    amountOut,
    routing: parsed.data.routing ?? null,
    // The API reports price impact as a percentage.
    priceImpactBps: impactPct === null ? null : Math.round(impactPct * 100),
    gasFeeUsd: toNumber(q.gasFeeUSD),
  };
}

export interface UniswapClientOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export function createUniswapClient(opts: UniswapClientOptions = {}) {
  const baseUrl = (opts.baseUrl ?? UNISWAP_TRADE_API_URL).replace(/\/$/, "");
  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const retries = opts.retries ?? 2;
  const retryDelayMs = opts.retryDelayMs ?? 300;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  async function timedFetch(url: string, init: RequestInit): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await doFetch(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetches a quote from the Uniswap Trading API. Never throws for network / API problems:
   * it degrades to a clearly-labelled fallback quote so the agent loop keeps running.
   * It does throw for invalid input (a programming error).
   */
  async function getQuote(req: QuoteRequest): Promise<QuoteResult> {
    assertValid(req);
    if (!opts.apiKey) {
      return fallbackQuote(req, "UNISWAP_API_KEY not set: returning illustrative fallback quote");
    }
    const chainId = req.chainId ?? BASE_SEPOLIA_CHAIN_ID;
    const body = {
      type: "EXACT_INPUT",
      amount: req.amountIn,
      tokenInChainId: chainId,
      tokenOutChainId: chainId,
      tokenIn: req.tokenIn,
      tokenOut: req.tokenOut,
      swapper: req.swapper,
      ...(req.slippageBps !== undefined ? { slippageTolerance: req.slippageBps / 100 } : {}),
      routingPreference: "BEST_PRICE",
    };

    let lastError = "unknown error";
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await timedFetch(`${baseUrl}/quote`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": opts.apiKey,
            "x-universal-router-version": "2.0",
          },
          body: JSON.stringify(body),
        });
        if (res.ok) return parseApiQuote(await res.json(), req);
        const text = (await res.text().catch(() => "")).slice(0, 160);
        lastError = `HTTP ${res.status} ${text}`.trim();
        if (res.status !== 429 && res.status < 500) break; // 4xx (e.g. no route on testnet): retrying won't help
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (err instanceof QuoteParseError) break;
      }
      if (attempt < retries) await sleep(retryDelayMs * 2 ** attempt);
    }
    return fallbackQuote(req, `Uniswap API unavailable (${lastError}); returning illustrative fallback quote`);
  }

  return { getQuote };
}

export type UniswapClient = ReturnType<typeof createUniswapClient>;
