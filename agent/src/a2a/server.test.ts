import { describe, it, expect, vi, afterEach } from "vitest";
import type { AddressInfo } from "node:net";
import { verifyMessage } from "viem";
import { createA2AServer, type OraclePipeline } from "./server.js";
import { X402PaymentGate, usdToTinybars, parsePaymentHeader } from "./x402.js";
import { DEFAULT_POLICY } from "../policy/types.js";

const TEST_SIGNER_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;
const PAY_TO = "0.0.11717121";

function mockPipeline(): OraclePipeline {
  return {
    readPolicy: vi.fn().mockResolvedValue({
      policy: DEFAULT_POLICY,
      oraclePriceUsd: "0.01",
      warnings: [],
    }),
    readPoolStatus: vi.fn().mockResolvedValue({
      volatilityBps: 42,
      hookStatus: "NORMAL",
      nextFee: 3000,
    }),
    getQuote: vi.fn().mockResolvedValue({
      source: "fallback",
      tokenIn: "0x0000000000000000000000000000000000000000",
      tokenOut: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      amountIn: "10000000000000000",
      amountOut: "30000000",
      priceImpactBps: 12,
    }),
    evaluateBrain: vi.fn().mockResolvedValue({
      decision: {
        action: "allow",
        riskScore: 18,
        recommendedRiskMode: "normal",
        maxSlippageBps: 100,
        confidence: 0.92,
        reasoning: "Low volatility and slippage well within ENS bounds.",
      },
      source: "groq",
      model: "openai/gpt-oss-120b",
      floor: { action: "allow", reasons: [] },
      guardrailsApplied: [],
      receipts: {},
    }),
  };
}

describe("x402 helpers", () => {
  it("converts USD to tinybars accurately", () => {
    // $0.01 at $0.10/HBAR = 0.1 HBAR = 10,000,000 tinybars
    expect(usdToTinybars("0.01", 0.1)).toBe(10_000_000n);
  });

  it("parses base64 and raw JSON X-PAYMENT headers", () => {
    const raw = JSON.stringify({ transactionId: "0.0.11717121@1700000000.000000001" });
    const b64 = Buffer.from(raw).toString("base64");
    expect(parsePaymentHeader(b64)?.transactionId).toBe("0.0.11717121@1700000000.000000001");
    expect(parsePaymentHeader(raw)?.transactionId).toBe("0.0.11717121@1700000000.000000001");
    expect(parsePaymentHeader("")).toBeNull();
  });
});

describe("A2A + x402 HTTP Server", () => {
  let activeServer: ReturnType<typeof createA2AServer>["server"] | null = null;

  afterEach(() => {
    activeServer?.close();
    activeServer = null;
  });

  async function startTestServer(mirrorFetch: typeof fetch, tryLog = vi.fn().mockResolvedValue({
    sequenceNumber: 11,
    transactionId: "0.0.11717121-1700000001-000000001",
    bytes: 210,
    truncated: false,
    txUrl: "https://hashscan.io/testnet/transaction/0.0.11717121-1700000001-000000001",
  })) {
    const gate = new X402PaymentGate({
      payToAccountId: PAY_TO,
      mirrorBaseUrl: "https://testnet.mirrornode.hedera.com/api/v1",
      fallbackHbarUsd: 0.1,
      fetchImpl: mirrorFetch,
    });

    const { server } = createA2AServer({
      baseUrl: "http://127.0.0.1:0",
      ensName: "aegis-vault.eth",
      hookAddress: "0xb24f8f8a27f8981d4d7cd021707110170c0410C0",
      signerPrivateKey: TEST_SIGNER_KEY,
      payToAccountId: PAY_TO,
      paymentGate: gate,
      pipeline: mockPipeline(),
      auditLogger: { log: vi.fn(), tryLog },
    });

    activeServer = server;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    return { url: `http://127.0.0.1:${port}`, tryLog };
  }

  it("serves standard A2A Agent Card at /.well-known/agent.json", async () => {
    const mirrorFetch = vi.fn().mockResolvedValue(new Response("{}", { status: 404 }));
    const { url } = await startTestServer(mirrorFetch as unknown as typeof fetch);

    const res = await fetch(`${url}/.well-known/agent.json`);
    expect(res.status).toBe(200);
    const card = await res.json();
    expect(card.name).toBe("AegisAgent");
    expect(card.ensName).toBe("aegis-vault.eth");
    expect(card.capabilities.x402Payments).toBe(true);
    expect(card.skills.map((s: { id: string }) => s.id)).toEqual([
      "pool-volatility-oracle",
      "guarded-swap-quote",
    ]);
  });

  it("returns 402 Payment Required when X-PAYMENT is omitted, then 200 OK + EIP-191 signature + HCS receipt once paid, and blocks replay", async () => {
    let challengeMemo = "";
    const mirrorFetch = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target.includes("/network/exchangerate")) {
        return new Response(
          JSON.stringify({ current_rate: { cent_equivalent: 10, hbar_equivalent: 1 } }),
          { status: 200 }
        );
      }
      if (target.includes("/transactions/")) {
        return new Response(
          JSON.stringify({
            transactions: [
              {
                result: "SUCCESS",
                memo_base64: Buffer.from(challengeMemo).toString("base64"),
                transfers: [
                  { account: "0.0.999999", amount: -10_000_000 },
                  { account: PAY_TO, amount: 10_000_000 },
                ],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    });

    const { url, tryLog } = await startTestServer(mirrorFetch as unknown as typeof fetch);

    // 1. Unpaid request -> 402
    const unpaidRes = await fetch(`${url}/a2a`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "pool-volatility-oracle",
        params: {},
      }),
    });
    expect(unpaidRes.status).toBe(402);
    const challenge = await unpaidRes.json();
    expect(challenge.x402Version).toBe(1);
    expect(challenge.accepts[0].payTo).toBe(PAY_TO);
    expect(challenge.accepts[0].maxAmountRequired).toBe("10000000");
    challengeMemo = challenge.accepts[0].memo;

    // 2. Paid retry -> 200 OK
    const proofHeader = Buffer.from(
      JSON.stringify({ transactionId: "0.0.999999@1700000000.123456789", payer: "0.0.999999" })
    ).toString("base64");

    const paidRes = await fetch(`${url}/a2a`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-payment": proofHeader,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "pool-volatility-oracle",
        params: {},
      }),
    });
    expect(paidRes.status).toBe(200);
    const body = await paidRes.json();
    expect(body.result.decision.action).toBe("allow");
    expect(body.result.hederaAudit.sequenceNumber).toBe(11);
    expect(tryLog).toHaveBeenCalledOnce();
    expect(tryLog.mock.calls[0]![0].type).toBe("x402_oracle_query");

    // Verify EIP-191 signature over unsigned payload
    const { attestation, hederaAudit: _h, ...unsignedPayload } = body.result;
    const isValidSig = await verifyMessage({
      address: attestation.signer,
      message: JSON.stringify(unsignedPayload),
      signature: attestation.signature,
    });
    expect(isValidSig).toBe(true);

    // 3. Replay attempt with same txId -> rejected with 402
    const replayRes = await fetch(`${url}/a2a`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-payment": proofHeader,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "pool-volatility-oracle",
        params: {},
      }),
    });
    expect(replayRes.status).toBe(402);
    const replayBody = await replayRes.json();
    expect(replayBody.error).toContain("Replay rejected");
  });

  it("returns JSON-RPC error codes for invalid JSON and unknown methods", async () => {
    const mirrorFetch = vi.fn();
    const { url } = await startTestServer(mirrorFetch as unknown as typeof fetch);

    const badJson = await fetch(`${url}/a2a`, {
      method: "POST",
      body: "{not-json",
    });
    expect(badJson.status).toBe(400);

    const unknownMethod = await fetch(`${url}/a2a`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "nonexistent/skill" }),
    });
    expect(unknownMethod.status).toBe(404);
  });
});
