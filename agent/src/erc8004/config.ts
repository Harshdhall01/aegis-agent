import { z } from "zod";

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const addressSchema = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a 20-byte hex address");

export const DEFAULT_ERC8004_IDENTITY_REGISTRY = "0x8004A818BFB912233c491871b3d84c89A494BD9e" as const;
export const DEFAULT_ERC8004_REPUTATION_REGISTRY = "0x8004B663056A597Dffe9eCcC1965A193B7388713" as const;

const schema = z.object({
  ERC8004_IDENTITY_REGISTRY: z.preprocess(
    emptyToUndefined,
    addressSchema.default(DEFAULT_ERC8004_IDENTITY_REGISTRY)
  ),
  ERC8004_REPUTATION_REGISTRY: z.preprocess(
    emptyToUndefined,
    addressSchema.default(DEFAULT_ERC8004_REPUTATION_REGISTRY)
  ),
  ERC8004_AGENT_ID: z.preprocess(
    emptyToUndefined,
    z.string().regex(/^\d+$/, "must be a non-negative integer agentId").optional()
  ),
});

export interface Erc8004Config {
  identityRegistry: `0x${string}`;
  reputationRegistry: `0x${string}`;
  agentId?: bigint;
}

export function loadErc8004Config(env: Record<string, string | undefined> = process.env): Erc8004Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid ERC-8004 configuration:\n${issues}\n(check ERC8004_* in your root .env)`);
  }
  return {
    identityRegistry: parsed.data.ERC8004_IDENTITY_REGISTRY as `0x${string}`,
    reputationRegistry: parsed.data.ERC8004_REPUTATION_REGISTRY as `0x${string}`,
    agentId: parsed.data.ERC8004_AGENT_ID !== undefined ? BigInt(parsed.data.ERC8004_AGENT_ID) : undefined,
  };
}
