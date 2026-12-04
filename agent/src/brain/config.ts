import { z } from "zod";

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const schema = z.object({
  GROQ_API_KEY: z.preprocess(emptyToUndefined, z.string().min(10).optional()),
  GROQ_MODEL: z.preprocess(emptyToUndefined, z.string().default("llama-3.3-70b-versatile")),
  UNISWAP_API_KEY: z.preprocess(emptyToUndefined, z.string().min(5).optional()),
  UNISWAP_API_URL: z.preprocess(emptyToUndefined, z.string().url().default("https://trade-api.gateway.uniswap.org/v1")),
  /** bytes32 pool id of the pool guarded by the hook. */
  POOL_ID: z.preprocess(emptyToUndefined, z.string().regex(/^0x[0-9a-fA-F]{64}$/, "must be a 32-byte hex pool id").optional()),
  SWAPPER_ADDRESS: z.preprocess(emptyToUndefined, z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional()),
});

export interface BrainConfig {
  groqApiKey?: string;
  groqModel: string;
  uniswapApiKey?: string;
  uniswapApiUrl: string;
  poolId?: `0x${string}`;
  swapperAddress?: string;
}

export function loadBrainConfig(env: Record<string, string | undefined> = process.env): BrainConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid brain configuration:\n${issues}\n(check GROQ_*, UNISWAP_*, POOL_ID in your root .env)`);
  }
  const e = parsed.data;
  return {
    groqApiKey: e.GROQ_API_KEY,
    groqModel: e.GROQ_MODEL,
    uniswapApiKey: e.UNISWAP_API_KEY,
    uniswapApiUrl: e.UNISWAP_API_URL,
    poolId: e.POOL_ID as `0x${string}` | undefined,
    swapperAddress: e.SWAPPER_ADDRESS,
  };
}
