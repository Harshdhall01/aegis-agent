import { loadConfig } from "../config.js"; loadConfig();
import { Hbar, TransferTransaction } from "@hiero-ledger/sdk";
import { loadHederaConfig } from "../hedera/config.js";
import { createHederaExecutor } from "../hedera/client.js";
import { hashscanTxUrl } from "../hedera/hashscan.js";
import type { X402Challenge } from "../a2a/x402.js";

/**
- End-to-end x402 paid oracle client demo:
-   1. Fetch /.well-known/agent.json
-   2. Call POST /a2a without payment -> receives HTTP 402 + tinybar challenge
-   3. Settle Hedera Testnet HBAR transfer with challenge memo
-   4. Retry POST /a2a with X-PAYMENT header -> receives HTTP 200 + signed risk decision + HCS link
 *
- Usage:
-   Terminal 1: npm run serve --workspace agent
-   Terminal 2: npm run x402-demo --workspace agent
 */
async function main() {
  const baseUrl = (process.env.A2A_BASE_URL ?? `http://localhost:${process.env.PORT ?? "4020"}`).replace(/\/+$/, "");

  console.log(`1. Discovering A2A Agent Card at ${baseUrl}/.well-known/agent.json ...`);
  const cardRes = await fetch(`${baseUrl}/.well-known/agent.json`);
  if (!cardRes.ok) {
    throw new Error(`Agent Card fetch failed (${cardRes.status}). Is 'npm run serve --workspace agent' running?`);
  }
  const card = (await cardRes.json()) as { name: string; ensName: string; skills: Array<{ id: string }> };
  console.log(`   Discovered ${card.name} (${card.ensName}) | skills: ${card.skills.map((s) => s.id).join(", ")}`);

  const rpcBody = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "pool-volatility-oracle",
    params: {},
  });

  console.log(`
2. Calling POST ${baseUrl}/a2a without X-PAYMENT header ...`);
  const unpaidRes = await fetch(`${baseUrl}/a2a`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: rpcBody,
  });

  if (unpaidRes.status !== 402) {
    throw new Error(`Expected HTTP 402 Payment Required, got ${unpaidRes.status}`);
  }
  const challenge = (await unpaidRes.json()) as X402Challenge;
  const req = challenge.accepts[0]!;
  console.log(`   Received HTTP 402 Payment Required!`);
  console.log(`   Price: $${req.usdAmount} USD = ${req.maxAmountRequired} tinybars (rate $${req.hbarUsdRate}/HBAR)`);
  console.log(`   PayTo: ${req.payTo} | Memo: ${req.memo}`);

  console.log(`
3. Settling HBAR transfer on Hedera Testnet ...`);
  const hederaCfg = loadHederaConfig();
  const exec = createHederaExecutor(hederaCfg);
  try {
    const tinybars = BigInt(req.maxAmountRequired);
    const tx = new TransferTransaction()
      .addHbarTransfer(exec.operatorAccountId, Hbar.fromTinybars(-tinybars))
      .addHbarTransfer(req.payTo, Hbar.fromTinybars(tinybars))
      .setTransactionMemo(req.memo);

    const { transactionId, receipt } = await exec.send(tx);
    console.log(`   Settled! Status=${receipt.status.toString()} | TxID=${transactionId}`);
    console.log(`   HashScan: ${hashscanTxUrl(transactionId)}`);

    const paymentHeader = Buffer.from(
      JSON.stringify({
        scheme: req.scheme,
        network: req.network,
        transactionId,
        payer: exec.operatorAccountId.toString(),
        nonce: req.nonce,
      })
    ).toString("base64");

    console.log(`
4. Retrying POST ${baseUrl}/a2a with X-PAYMENT proof ...`);
    const paidRes = await fetch(`${baseUrl}/a2a`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-payment": paymentHeader,
      },
      body: rpcBody,
    });

    const paidJson = await paidRes.json();
    if (!paidRes.ok) {
      throw new Error(`Paid request failed (${paidRes.status}): ${JSON.stringify(paidJson)}`);
    }

    console.log(`   HTTP 200 OK! Signed Oracle Verdict:`);
    console.log(JSON.stringify(paidJson.result, null, 2));
  } finally {
    exec.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
