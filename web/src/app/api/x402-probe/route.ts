import { NextRequest, NextResponse } from "next/server";
import { AEGIS_CONFIG } from "@/lib/constants";

export const dynamic = "force-dynamic";

/**
 * Proxies an unpaid A2A JSON-RPC call to the local AegisAgent A2A server so the UI can demonstrate
 * a real HTTP 402 Payment Required challenge + Hedera HBAR invoice live on screen.
 */
export async function POST(req: NextRequest) {
  let skill = "pool-volatility-oracle";
  try {
    const body = await req.json();
    if (typeof body?.skill === "string") skill = body.skill;
  } catch {
    /* default skill */
  }

  const target = `${AEGIS_CONFIG.a2aBaseUrl.replace(/\/+$/, "")}/a2a`;
  try {
    const upstream = await fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: skill,
        params: {},
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });

    const data = await upstream.json();
    return NextResponse.json({
      reachable: true,
      httpStatus: upstream.status,
      skill,
      payload: data,
    });
  } catch {
    // Graceful preview when local A2A server isn't started yet
    return NextResponse.json({
      reachable: false,
      httpStatus: 402,
      skill,
      payload: {
        x402Version: 1,
        error:
          "Payment Required (Preview — run `npm run serve --workspace agent` for live challenge)",
        accepts: [
          {
            scheme: "hedera-hbar-transfer",
            network: "hedera-testnet",
            asset: "HBAR",
            payTo: AEGIS_CONFIG.hederaAccountId,
            maxAmountRequired: "21040229",
            usdAmount: "0.01",
            hbarUsdRate: 0.047528,
            memo: "aegis-x402:preview-challenge",
          },
        ],
      },
    });
  }
}
