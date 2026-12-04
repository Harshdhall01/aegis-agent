import { z } from "zod";

// Empty strings in .env (e.g. `HCS_TOPIC_ID=`) should count as "not set".
const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const entityId = z.string().regex(/^\d+\.\d+\.\d+$/, "must look like 0.0.1234");

const schema = z.object({
  HEDERA_NETWORK: z.literal("testnet").default("testnet"),
  HEDERA_ACCOUNT_ID: entityId,
  HEDERA_PRIVATE_KEY: z.string().min(32, "missing Hedera private key"),
  HEDERA_KEY_TYPE: z.preprocess(emptyToUndefined, z.enum(["ecdsa", "ed25519"]).default("ecdsa")),
  HCS_TOPIC_ID: z.preprocess(emptyToUndefined, entityId.optional()),
});

export interface HederaConfig {
  network: "testnet";
  accountId: string;
  privateKey: string;
  keyType: "ecdsa" | "ed25519";
  topicId?: string;
}

export function loadHederaConfig(env: Record<string, string | undefined> = process.env): HederaConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid Hedera configuration:\n${issues}\n(check HEDERA_* in your root .env, see .env.example)`);
  }
  const e = parsed.data;
  return {
    network: e.HEDERA_NETWORK,
    accountId: e.HEDERA_ACCOUNT_ID,
    privateKey: e.HEDERA_PRIVATE_KEY,
    keyType: e.HEDERA_KEY_TYPE,
    topicId: e.HCS_TOPIC_ID,
  };
}
