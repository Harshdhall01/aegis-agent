import {
  Client,
  PrivateKey,
  type AccountId,
  type PublicKey,
  type Transaction,
  type TransactionReceipt,
} from "@hiero-ledger/sdk";
import type { HederaConfig } from "./config.js";

/** Accepts DER (`302e...` / `3030...`) or raw 32-byte hex (optionally 0x-prefixed). */
export function parseHederaPrivateKey(raw: string, keyType: "ecdsa" | "ed25519" = "ecdsa"): PrivateKey {
  const cleaned = raw.trim().replace(/^0x/i, "");
  if (cleaned.length > 64) return PrivateKey.fromStringDer(cleaned);
  return keyType === "ed25519" ? PrivateKey.fromStringED25519(cleaned) : PrivateKey.fromStringECDSA(cleaned);
}

/**
 * The only thing the rest of the Hedera code needs from the network layer.
 * Keeping it as an interface makes audit/schedule logic unit-testable without a live network.
 */
export interface HederaExecutor {
  operatorAccountId: AccountId;
  operatorPublicKey: PublicKey;
  send(tx: Transaction): Promise<{ transactionId: string; receipt: TransactionReceipt }>;
  close(): void;
}

export function createHederaExecutor(cfg: HederaConfig): HederaExecutor {
  const key = parseHederaPrivateKey(cfg.privateKey, cfg.keyType);
  const client = Client.forTestnet().setOperator(cfg.accountId, key);
  return {
    operatorAccountId: client.operatorAccountId!,
    operatorPublicKey: key.publicKey,
    async send(tx) {
      const response = await tx.execute(client);
      const receipt = await response.getReceipt(client);
      return { transactionId: response.transactionId.toString(), receipt };
    },
    close: () => client.close(),
  };
}
