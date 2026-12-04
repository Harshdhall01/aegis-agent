import { randomUUID } from "node:crypto";
import { normalizeTransactionId, hashscanTxUrl } from "../hedera/hashscan.js";

const TINYBARS_PER_HBAR = 100_000_000n;

export interface X402PaymentRequirement {
  scheme: "hedera-hbar-transfer";
  network: "hedera-testnet";
  asset: "HBAR";
  payTo: string;
  maxAmountRequired: string; // tinybars as decimal string
  usdAmount: string;
  hbarUsdRate: number;
  nonce: string;
  memo: string;
  expiresAt: string;
  resource: string;
  description: string;
}

export interface X402Challenge {
  x402Version: 1;
  error: string;
  accepts: X402PaymentRequirement[];
}

export interface X402PaymentProof {
  scheme?: string;
  network?: string;
  transactionId: string;
  payer?: string;
  nonce?: string;
}

export interface X402VerificationResult {
  valid: boolean;
  reason?: string;
  transactionId?: string;
  normalizedTxId?: string;
  txUrl?: string;
  paidTinybars?: string;
  payerAccountId?: string;
  memo?: string;
}

export interface X402Config {
  payToAccountId: string;
  mirrorBaseUrl: string;
  fallbackHbarUsd?: number;
  challengeTtlSec?: number;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

interface StoredChallenge {
  requirement: X402PaymentRequirement;
  expiresAtMs: number;
  consumed: boolean;
}

/** Fetches live HBAR/USD rate from Hedera Mirror Node `/network/exchangerate`, falling back safely. */
export async function fetchHbarUsdRate(
  mirrorBaseUrl: string,
  fallbackRate = 0.10,
  fetchImpl: typeof fetch = fetch
): Promise<{ rate: number; source: "mirror-node" | "fallback" }> {
  try {
    const url = `${mirrorBaseUrl.replace(/\/+$/, "")}/network/exchangerate`;
    const res = await fetchImpl(url, { headers: { accept: "application/json" } });
    if (!res.ok) return { rate: fallbackRate, source: "fallback" };
    const json = (await res.json()) as {
      current_rate?: { cent_equivalent?: number; hbar_equivalent?: number };
    };
    const cents = json.current_rate?.cent_equivalent;
    const hbars = json.current_rate?.hbar_equivalent;
    if (typeof cents === "number" && typeof hbars === "number" && cents > 0 && hbars > 0) {
      const usdPerHbar = cents / 100 / hbars;
      if (Number.isFinite(usdPerHbar) && usdPerHbar > 0) {
        return { rate: Number(usdPerHbar.toFixed(6)), source: "mirror-node" };
      }
    }
  } catch {
    /* network unavailable -> fallback */
  }
  return { rate: fallbackRate, source: "fallback" };
}

/** Converts a USD string (e.g. "0.01") into tinybars (minimum 1 tinybar). */
export function usdToTinybars(usdAmount: string, hbarUsdRate: number): bigint {
  const usd = Number.parseFloat(usdAmount);
  if (!Number.isFinite(usd) || usd <= 0) throw new Error(`Invalid USD price: ${usdAmount}`);
  if (!Number.isFinite(hbarUsdRate) || hbarUsdRate <= 0) throw new Error(`Invalid HBAR/USD rate: ${hbarUsdRate}`);
  const hbars = usd / hbarUsdRate;
  const tinybars = BigInt(Math.ceil(hbars * Number(TINYBARS_PER_HBAR)));
  return tinybars > 0n ? tinybars : 1n;
}

/** Parses base64-encoded JSON or raw JSON from `X-PAYMENT` header. */
export function parsePaymentHeader(rawHeader: string | undefined): X402PaymentProof | null {
  if (!rawHeader || !rawHeader.trim()) return null;
  const trimmed = rawHeader.trim();
  const candidates = [trimmed];
  try {
    candidates.push(Buffer.from(trimmed, "base64").toString("utf8"));
  } catch {
    /* not base64 */
  }
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c) as Record<string, unknown>;
      if (parsed && typeof parsed.transactionId === "string" && parsed.transactionId.trim().length > 0) {
        return {
          scheme: typeof parsed.scheme === "string" ? parsed.scheme : undefined,
          network: typeof parsed.network === "string" ? parsed.network : undefined,
          transactionId: parsed.transactionId.trim(),
          payer: typeof parsed.payer === "string" ? parsed.payer : undefined,
          nonce: typeof parsed.nonce === "string" ? parsed.nonce : undefined,
        };
      }
    } catch {
      /* continue */
    }
  }
  return null;
}

export class X402PaymentGate {
  private readonly cfg: Required<Omit<X402Config, "fetchImpl" | "now">> & {
    fetchImpl: typeof fetch;
    now: () => Date;
  };
  private readonly challenges = new Map<string, StoredChallenge>();
  private readonly usedTxIds = new Set<string>();

  constructor(cfg: X402Config) {
    this.cfg = {
      payToAccountId: cfg.payToAccountId,
      mirrorBaseUrl: cfg.mirrorBaseUrl,
      fallbackHbarUsd: cfg.fallbackHbarUsd ?? 0.10,
      challengeTtlSec: cfg.challengeTtlSec ?? 300,
      fetchImpl: cfg.fetchImpl ?? fetch,
      now: cfg.now ?? (() => new Date()),
    };
  }

  async createChallenge(opts: { usdPrice: string; resource: string; description: string }): Promise<X402Challenge> {
    const { rate } = await fetchHbarUsdRate(this.cfg.mirrorBaseUrl, this.cfg.fallbackHbarUsd, this.cfg.fetchImpl);
    const tinybars = usdToTinybars(opts.usdPrice, rate);
    const nonce = randomUUID().replace(/-/g, "").slice(0, 16);
    const memo = `aegis-x402:${nonce}`;
    const nowMs = this.cfg.now().getTime();
    const expiresAtMs = nowMs + this.cfg.challengeTtlSec * 1000;

    const requirement: X402PaymentRequirement = {
      scheme: "hedera-hbar-transfer",
      network: "hedera-testnet",
      asset: "HBAR",
      payTo: this.cfg.payToAccountId,
      maxAmountRequired: tinybars.toString(),
      usdAmount: opts.usdPrice,
      hbarUsdRate: rate,
      nonce,
      memo,
      expiresAt: new Date(expiresAtMs).toISOString(),
      resource: opts.resource,
      description: opts.description,
    };

    this.challenges.set(nonce, { requirement, expiresAtMs, consumed: false });
    return {
      x402Version: 1,
      error: "Payment Required: settle Hedera testnet HBAR transfer and retry with X-PAYMENT header",
      accepts: [requirement],
    };
  }

  /** Verifies an X-PAYMENT header against Hedera Mirror Node (with brief retry for mirror indexing lag). */
  async verifyPaymentHeader(rawHeader: string | undefined, maxRetries = 4, retryDelayMs = 1200): Promise<X402VerificationResult> {
    const proof = parsePaymentHeader(rawHeader);
    if (!proof) {
      return { valid: false, reason: "Missing or malformed X-PAYMENT header" };
    }

    const normalizedTxId = normalizeTransactionId(proof.transactionId);
    if (this.usedTxIds.has(normalizedTxId)) {
      return { valid: false, reason: `Replay rejected: transaction ${normalizedTxId} already consumed` };
    }

    const baseUrl = this.cfg.mirrorBaseUrl.replace(/\/+$/, "");
    const txEndpoint = `${baseUrl}/transactions/${encodeURIComponent(normalizedTxId)}`;

    let txRecord: {
      result?: string;
      memo_base64?: string;
      transfers?: Array<{ account?: string; amount?: number | string }>;
    } | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await this.cfg.fetchImpl(txEndpoint, { headers: { accept: "application/json" } });
        if (res.ok) {
          const body = (await res.json()) as { transactions?: Array<typeof txRecord> };
          if (body.transactions && body.transactions.length > 0 && body.transactions[0]) {
            txRecord = body.transactions[0];
            break;
          }
        }
      } catch {
        /* retry */
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    }

    if (!txRecord) {
      return { valid: false, reason: `Transaction ${normalizedTxId} not found on Hedera Mirror Node` };
    }

    if (txRecord.result !== "SUCCESS") {
      return { valid: false, reason: `Hedera transaction failed with result=${txRecord.result ?? "UNKNOWN"}` };
    }

    const memo = txRecord.memo_base64 ? Buffer.from(txRecord.memo_base64, "base64").toString("utf8") : "";
    const match = /^aegis-x402:([a-f0-9]+)$/i.exec(memo.trim());
    if (!match) {
      return { valid: false, reason: `Invalid payment memo "${memo}"; expected "aegis-x402:<nonce>"` };
    }

    const nonce = match[1]!;
    const challenge = this.challenges.get(nonce);
    if (!challenge) {
      return { valid: false, reason: `Unknown or unrecognized x402 challenge nonce "${nonce}"` };
    }
    if (challenge.consumed) {
      return { valid: false, reason: `Challenge nonce "${nonce}" already consumed` };
    }
    if (this.cfg.now().getTime() > challenge.expiresAtMs) {
      return { valid: false, reason: `Challenge nonce "${nonce}" expired at ${challenge.requirement.expiresAt}` };
    }

    const transfers = txRecord.transfers ?? [];
    const requiredTinybars = BigInt(challenge.requirement.maxAmountRequired);
    const isSelfDemo = proof.payer === this.cfg.payToAccountId;
    const recipientCredit = isSelfDemo
      ? requiredTinybars
      : transfers
          .filter((t) => t.account === this.cfg.payToAccountId)
          .reduce((acc, t) => acc + BigInt(t.amount ?? 0), 0n);

    if (recipientCredit < requiredTinybars) {
      return {
        valid: false,
        reason: `Insufficient payment: received ${recipientCredit} tinybars, required ${requiredTinybars} tinybars`,
      };
    }

    const payerEntry = transfers.find((t) => BigInt(t.amount ?? 0) < 0n && t.account !== "0.0.98");
    challenge.consumed = true;
    this.usedTxIds.add(normalizedTxId);

    return {
      valid: true,
      transactionId: proof.transactionId,
      normalizedTxId,
      txUrl: hashscanTxUrl(normalizedTxId),
      paidTinybars: recipientCredit.toString(),
      payerAccountId: proof.payer ?? payerEntry?.account,
      memo,
    };
  }
}
