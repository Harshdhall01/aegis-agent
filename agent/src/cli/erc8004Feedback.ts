import { privateKeyToAccount } from "viem/accounts";
import { loadConfig } from "../config.js";
import { loadHederaConfig } from "../hedera/config.js";
import { createHederaExecutor } from "../hedera/client.js";
import { createAuditLogger } from "../hedera/audit.js";
import { loadErc8004Config } from "../erc8004/config.js";
import {
  buildHcsFeedbackUri,
  createErc8004Client,
  signFeedbackAuth,
} from "../erc8004/erc8004Client.js";

/**
 * Generates an EIP-191 signed ERC-8004 feedbackAuth, anchors a reputation proof on Hedera HCS,
 * and optionally submits `giveFeedback(...)` on Base Sepolia ReputationRegistry.
 *
 * Usage: npm run erc8004-feedback --workspace agent [-- --score=95] [-- --onchain]
 */
async function main() {
  const cfg = loadConfig();
  const ercCfg = loadErc8004Config();
  const scoreArg = process.argv.find((a) => a.startsWith("--score="));
  const score = scoreArg ? Number(scoreArg.slice("--score=".length)) : 95;
  const submitOnchain = process.argv.includes("--onchain");

  const agentId = ercCfg.agentId ?? 1n;
  const baseUrl = process.env.A2A_BASE_URL ?? `http://localhost:${process.env.PORT ?? "4020"}`;

  let hcsReceipt = null;
  let topicId = "0.0.11728906";
  let exec: ReturnType<typeof createHederaExecutor> | undefined;
  let logger: ReturnType<typeof createAuditLogger> | undefined;

  try {
    const h = loadHederaConfig();
    if (h.topicId) {
      topicId = h.topicId;
      exec = createHederaExecutor(h);
      logger = createAuditLogger(exec, h.topicId);
    }
  } catch {
    /* optional if Hedera env missing */
  }

  try {
    if (cfg.deployerPrivateKey) {
      const signer = privateKeyToAccount(cfg.deployerPrivateKey);
      const auth = await signFeedbackAuth({
        signerPrivateKey: cfg.deployerPrivateKey,
        agentId,
        clientAddress: signer.address,
        indexLimit: 100n,
        expiry: Math.floor(Date.now() / 1000) + 86400 * 30,
        identityRegistry: ercCfg.identityRegistry,
      });
      console.log(`Signed feedbackAuth (EIP-191):`);
      console.log(`  agentId=${auth.agentId} signer=${auth.signerAddress} sig=${auth.signature.slice(0, 22)}...`);
    } else {
      console.log("DEPLOYER_PRIVATE_KEY not set: skipping EIP-191 feedbackAuth signing.");
    }

    const { artifact, feedbackURI, feedbackHash } = buildHcsFeedbackUri({
      agentId,
      ensName: cfg.ensName,
      value: score,
      tag1: "starred",
      tag2: "x402-oracle",
      endpoint: `${baseUrl}/a2a`,
      topicId,
    });

    const client = createErc8004Client({
      rpcUrl: cfg.baseSepoliaRpcUrl,
      identityRegistry: ercCfg.identityRegistry,
      reputationRegistry: ercCfg.reputationRegistry,
      privateKey: cfg.deployerPrivateKey,
    });

    if (logger) {
      hcsReceipt = await client.logFeedbackToHcs(logger, {
        agentId: agentId.toString(),
        value: score,
        tag1: "starred",
        tag2: "x402-oracle",
        feedbackURI,
        feedbackHash,
      });
      if (hcsReceipt) {
        console.log(`\nLogged erc8004_feedback to Hedera HCS (seq #${hcsReceipt.sequenceNumber}):`);
        console.log(`  HashScan: ${hcsReceipt.txUrl}`);
      }
    }

    const finalProof = buildHcsFeedbackUri({
      agentId,
      ensName: cfg.ensName,
      value: score,
      tag1: "starred",
      tag2: "x402-oracle",
      endpoint: `${baseUrl}/a2a`,
      topicId,
      hcsReceipt,
    });

    console.log(`\nERC-8004 Reputation Proof Ready:`);
    console.log(`  Registry     : ${ercCfg.reputationRegistry}`);
    console.log(`  Agent ID     : ${agentId.toString()}`);
    console.log(`  Score        : ${score}/100 (${artifact.tag1}, ${artifact.tag2})`);
    console.log(`  Feedback URI : ${finalProof.feedbackURI}`);
    console.log(`  Feedback Hash: ${finalProof.feedbackHash}`);

    if (submitOnchain && cfg.deployerPrivateKey) {
      console.log("\nSubmitting giveFeedback(...) on Base Sepolia ...");
      const { txHash } = await client.submitFeedback({
        agentId,
        value: BigInt(score),
        valueDecimals: 0,
        tag1: "starred",
        tag2: "x402-oracle",
        endpoint: `${baseUrl}/a2a`,
        feedbackURI: finalProof.feedbackURI,
        feedbackHash: finalProof.feedbackHash,
      });
      console.log(`On-Chain Feedback Confirmed: https://sepolia.basescan.org/tx/${txHash}`);
    }
  } finally {
    exec?.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
