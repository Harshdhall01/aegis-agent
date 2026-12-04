import { config as loadDotenv } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const here = dirname(fileURLToPath(import.meta.url));
// The single .env lives in the repo root (agent/src -> ../../.env)
export const ENV_PATH = resolve(here, "../../.env");
loadDotenv({ path: ENV_PATH });

const hexKey = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "must be a 0x-prefixed 32-byte hex private key");
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x-prefixed 20-byte address");

const schema = z.object({
  SEPOLIA_RPC_URL: z.string().url(),
  BASE_SEPOLIA_RPC_URL: z.string().url().default("https://sepolia.base.org"),
  NEXT_PUBLIC_ENS_NAME: z.string().min(3).default("aegis-vault.eth"),
  HOOK_ADDRESS: address,
  // The wallet that calls hook.setPolicy. Falls back to the deployer (who is the hook owner).
  AGENT_EVM_PRIVATE_KEY: hexKey.optional(),
  DEPLOYER_PRIVATE_KEY: hexKey.optional(),
});

export interface AgentConfig {
  sepoliaRpcUrl: string;
  baseSepoliaRpcUrl: string;
  ensName: string;
  hookAddress: `0x${string}`;
  agentPrivateKey?: `0x${string}`;
}

/** Pure + testable: pass any env-like object. */
export function loadConfig(env: Record<string, string | undefined> = process.env): AgentConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}\n(check your root .env, see .env.example)`);
  }
  const e = parsed.data;
  return {
    sepoliaRpcUrl: e.SEPOLIA_RPC_URL,
    baseSepoliaRpcUrl: e.BASE_SEPOLIA_RPC_URL,
    ensName: e.NEXT_PUBLIC_ENS_NAME,
    hookAddress: e.HOOK_ADDRESS as `0x${string}`,
    agentPrivateKey: (e.AGENT_EVM_PRIVATE_KEY ?? e.DEPLOYER_PRIVATE_KEY) as `0x${string}` | undefined,
  };
}
