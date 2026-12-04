import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";
import { buildAgentCard, type AgentCard } from "./agentCard.js";
import { X402PaymentGate, type X402VerificationResult } from "./x402.js";
import type { AuditLogger, AuditReceipt } from "../hedera/audit.js";
import type { HookPolicy } from "../policy/types.js";
import type { QuoteResult } from "../uniswap/uniswapClient.js";
import type { BrainResult, MarketSnapshot } from "../brain/marketBrain.js";

const jsonRpcRequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1),
  params: z.record(z.unknown()).optional(),
});

export interface OraclePipeline {
  readPolicy(): Promise<{ policy: HookPolicy; oraclePriceUsd: string; warnings: string[] }>;
  readPoolStatus(poolId?: `0x${string}`): Promise<{ volatilityBps: number | null; hookStatus: string | null; nextFee: number | null }>;
  getQuote(params: {
    tokenIn: string;
    tokenOut: string;
    amountIn: string;
    slippageBps: number;
  }): Promise<QuoteResult>;
  evaluateBrain(snapshot: MarketSnapshot): Promise<BrainResult>;
}

export interface A2AServerDeps {
  baseUrl: string;
  ensName: string;
  hookAddress: string;
  defaultPoolId?: `0x${string}`;
  signerPrivateKey?: `0x${string}`;
  payToAccountId: string;
  paymentGate: X402PaymentGate;
  pipeline: OraclePipeline;
  auditLogger?: AuditLogger;
}

const DEFAULT_TOKEN_IN = "0x0000000000000000000000000000000000000000";
const DEFAULT_TOKEN_OUT = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const DEFAULT_AMOUNT_IN = "10000000000000000";

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}): void {
  const payload = JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type, x-payment",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    ...extraHeaders,
  });
  res.end(payload);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function createA2AServer(deps: A2AServerDeps): {
  server: Server;
  getAgentCard: () => Promise<AgentCard>;
} {
  const signer = deps.signerPrivateKey ? privateKeyToAccount(deps.signerPrivateKey) : null;

  async function getAgentCard(): Promise<AgentCard> {
    let oraclePriceUsd = "0.01";
    try {
      const p = await deps.pipeline.readPolicy();
      oraclePriceUsd = p.oraclePriceUsd;
    } catch {
      /* fallback price */
    }
    return buildAgentCard({
      baseUrl: deps.baseUrl,
      ensName: deps.ensName,
      oraclePriceUsd,
      hookAddress: deps.hookAddress,
      hederaAccountId: deps.payToAccountId,
    });
  }

  async function executePaidSkill(
    skillId: string,
    params: Record<string, unknown>,
    payment: X402VerificationResult
  ): Promise<{
    result: Record<string, unknown>;
    hcsReceipt: AuditReceipt | null;
  }> {
    const { policy, oraclePriceUsd, warnings: ensWarnings } = await deps.pipeline.readPolicy();
    const poolId = (typeof params.poolId === "string" && params.poolId.startsWith("0x")
      ? params.poolId
      : deps.defaultPoolId) as `0x${string}` | undefined;

    const pool = await deps.pipeline.readPoolStatus(poolId);

    const tokenIn = typeof params.tokenIn === "string" ? params.tokenIn : DEFAULT_TOKEN_IN;
    const tokenOut = typeof params.tokenOut === "string" ? params.tokenOut : DEFAULT_TOKEN_OUT;
    const amountIn = typeof params.amountIn === "string" ? params.amountIn : DEFAULT_AMOUNT_IN;

    let quote: QuoteResult | null = null;
    if (policy.riskMode !== "lockdown") {
      quote = await deps.pipeline.getQuote({
        tokenIn,
        tokenOut,
        amountIn,
        slippageBps: policy.maxSlippageBps,
      });
    }

    const brainResult = await deps.pipeline.evaluateBrain({
      poolId: poolId ?? null,
      volatilityBps: pool.volatilityBps,
      hookStatus: pool.hookStatus,
      nextFee: pool.nextFee,
      policy,
      oraclePriceUsd,
      swap: { tokenIn, tokenOut, amountIn },
      quote,
    });

    const timestamp = new Date().toISOString();
    const unsignedPayload = {
      agent: "AegisAgent",
      ensName: deps.ensName,
      skill: skillId,
      timestamp,
      hookAddress: deps.hookAddress,
      poolId: poolId ?? null,
      policy,
      ensWarnings,
      poolState: pool,
      quote:
        skillId === "guarded-swap-quote" || quote
          ? quote
          : null,
      decision: brainResult.decision,
      decisionSource: brainResult.source,
      model: brainResult.model ?? null,
      guardrailsApplied: brainResult.guardrailsApplied,
      payment: {
        network: "hedera-testnet",
        transactionId: payment.normalizedTxId,
        txUrl: payment.txUrl,
        paidTinybars: payment.paidTinybars,
        payerAccountId: payment.payerAccountId ?? null,
      },
    };

    const canonical = JSON.stringify(unsignedPayload);
    const signature = signer ? await signer.signMessage({ message: canonical }) : null;

    let hcsReceipt: AuditReceipt | null = null;
    if (deps.auditLogger) {
      hcsReceipt = await deps.auditLogger.tryLog({
        type: "x402_oracle_query",
        data: {
          skill: skillId,
          txId: payment.normalizedTxId,
          paidTinybars: payment.paidTinybars,
          payer: payment.payerAccountId ?? "unknown",
          action: brainResult.decision.action,
          riskScore: brainResult.decision.riskScore,
          source: brainResult.source,
        },
      });
    }

    return {
      result: {
        ...unsignedPayload,
        attestation: {
          signer: signer?.address ?? null,
          scheme: signer ? "eip191" : "unsigned",
          signature,
        },
        hederaAudit: hcsReceipt
          ? {
              sequenceNumber: hcsReceipt.sequenceNumber,
              transactionId: hcsReceipt.transactionId,
              txUrl: hcsReceipt.txUrl,
            }
          : null,
      },
      hcsReceipt,
    };
  }

  const server = createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const rawUrl = req.url ?? "/";
    const pathname = rawUrl.split("?")[0] ?? "/";

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "content-type, x-payment",
        "access-control-allow-methods": "GET, POST, OPTIONS",
      });
      res.end();
      return;
    }

    if (method === "GET" && pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        service: "aegis-a2a-x402",
        ensName: deps.ensName,
        hookAddress: deps.hookAddress,
        payTo: deps.payToAccountId,
      });
      return;
    }

    if (method === "GET" && pathname === "/.well-known/agent.json") {
      const card = await getAgentCard();
      sendJson(res, 200, card);
      return;
    }

    if (method === "POST" && pathname === "/a2a") {
      let parsedBody: unknown;
      try {
        const raw = await readBody(req);
        parsedBody = JSON.parse(raw);
      } catch {
        sendJson(res, 400, {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error: invalid JSON" },
        });
        return;
      }

      const rpc = jsonRpcRequestSchema.safeParse(parsedBody);
      if (!rpc.success) {
        sendJson(res, 400, {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
        });
        return;
      }

      const { id = null, method: rpcMethod, params = {} } = rpc.data;

      if (rpcMethod === "agent/getCard") {
        const card = await getAgentCard();
        sendJson(res, 200, { jsonrpc: "2.0", id, result: card });
        return;
      }

      const supportedSkills = new Set(["pool-volatility-oracle", "guarded-swap-quote"]);
      const requestedSkill =
        rpcMethod === "tasks/send" && typeof params.skill === "string"
          ? params.skill
          : supportedSkills.has(rpcMethod)
            ? rpcMethod
            : null;

      if (!requestedSkill || !supportedSkills.has(requestedSkill)) {
        sendJson(res, 404, {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32601,
            message: `Method or skill not found: ${rpcMethod}. Supported: pool-volatility-oracle, guarded-swap-quote, tasks/send, agent/getCard`,
          },
        });
        return;
      }

      const xPaymentHeader = typeof req.headers["x-payment"] === "string" ? req.headers["x-payment"] : undefined;

      if (!xPaymentHeader) {
        let usdPrice = "0.01";
        try {
          const p = await deps.pipeline.readPolicy();
          usdPrice = p.oraclePriceUsd;
        } catch {
          /* fallback */
        }
        const challenge = await deps.paymentGate.createChallenge({
          usdPrice,
          resource: `${deps.baseUrl.replace(/\/+$/, "")}/a2a#${requestedSkill}`,
          description: `AegisAgent x402 paid oracle query (${requestedSkill})`,
        });
        sendJson(res, 402, challenge, {
          "x-payment-required": "true",
        });
        return;
      }

      const verification = await deps.paymentGate.verifyPaymentHeader(xPaymentHeader);
      if (!verification.valid) {
        sendJson(res, 402, {
          x402Version: 1,
          error: verification.reason ?? "Invalid x402 payment",
          accepts: [],
        });
        return;
      }

      try {
        const skillInput =
          rpcMethod === "tasks/send" && params.input && typeof params.input === "object"
            ? (params.input as Record<string, unknown>)
            : params;

        const { result } = await executePaidSkill(requestedSkill, skillInput, verification);
        sendJson(res, 200, {
          jsonrpc: "2.0",
          id,
          result,
        });
      } catch (err) {
        sendJson(res, 500, {
          jsonrpc: "2.0",
          id,
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : "Internal oracle error",
          },
        });
      }
      return;
    }

    sendJson(res, 404, { error: "Not found" });
  });

  return { server, getAgentCard };
}
