import { describe, it, expect, vi } from "vitest";
import { verifyMessage, encodePacked, keccak256 } from "viem";
import {
  buildRegistrationDataUri,
  signFeedbackAuth,
  buildHcsFeedbackUri,
  createErc8004Client,
} from "./erc8004Client.js";
import {
  loadErc8004Config,
  DEFAULT_ERC8004_IDENTITY_REGISTRY,
  DEFAULT_ERC8004_REPUTATION_REGISTRY,
} from "./config.js";

const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as const;

describe("ERC-8004 config & helpers", () => {
  it("loads default Base Sepolia ERC-8004 registries when env vars are unset", () => {
    const cfg = loadErc8004Config({});
    expect(cfg.identityRegistry).toBe(DEFAULT_ERC8004_IDENTITY_REGISTRY);
    expect(cfg.reputationRegistry).toBe(DEFAULT_ERC8004_REPUTATION_REGISTRY);
    expect(cfg.agentId).toBeUndefined();
  });

  it("encodes a spec-compliant EIP-8004 registration data URI with A2A, ENS, and Hedera HCS", () => {
    const uri = buildRegistrationDataUri({
      name: "AegisAgent",
      description: "Autonomous DeFi Risk Agent",
      ensName: "aegis-vault.eth",
      a2aUrl: "http://localhost:4020",
      hederaTopicId: "0.0.11728906",
      agentId: "42",
      identityRegistry: DEFAULT_ERC8004_IDENTITY_REGISTRY,
    });
    expect(uri.startsWith("data:application/json;base64,")).toBe(true);
    const decoded = JSON.parse(Buffer.from(uri.split(",")[1]!, "base64").toString("utf8"));
    expect(decoded.type).toBe("https://eips.ethereum.org/EIPS/eip-8004#registration-v1");
    expect(decoded.x402Support).toBe(true);
    expect(decoded.registrations[0].agentId).toBe("42");
    expect(decoded.services.map((s: { name: string }) => s.name)).toEqual(["A2A", "ENS", "HederaHCS"]);
  });

  it("signs verifiable EIP-191 feedbackAuth tuples", async () => {
    const auth = await signFeedbackAuth({
      signerPrivateKey: TEST_KEY,
      agentId: 7n,
      clientAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      indexLimit: 5n,
      expiry: 1800000000,
      identityRegistry: DEFAULT_ERC8004_IDENTITY_REGISTRY,
    });

    const digest = keccak256(
      encodePacked(
        ["uint256", "address", "uint64", "uint256", "uint256", "address", "address"],
        [
          7n,
          auth.clientAddress,
          5n,
          1800000000n,
          84532n,
          DEFAULT_ERC8004_IDENTITY_REGISTRY,
          auth.signerAddress,
        ]
      )
    );

    const valid = await verifyMessage({
      address: auth.signerAddress,
      message: { raw: digest },
      signature: auth.signature,
    });
    expect(valid).toBe(true);
  });

  it("links ERC-8004 reputation feedbackURI and hash to immutable Hedera HCS receipts", () => {
    const { artifact, feedbackURI, feedbackHash } = buildHcsFeedbackUri({
      agentId: 7n,
      ensName: "aegis-vault.eth",
      value: 95,
      tag1: "starred",
      tag2: "x402-oracle",
      endpoint: "http://localhost:4020/a2a",
      topicId: "0.0.11728906",
      hcsReceipt: {
        sequenceNumber: 13,
        transactionId: "0.0.11717121@1796406969.015482425",
        bytes: 200,
        truncated: false,
        txUrl: "https://hashscan.io/testnet/transaction/0.0.11717121-1796406969-015482425",
      },
      x402TxId: "0.0.11717121@1796406957.104821917",
    });

    expect(feedbackURI).toBe("https://hashscan.io/testnet/transaction/0.0.11717121-1796406969-015482425");
    expect(feedbackHash.startsWith("0x")).toBe(true);
    expect(artifact.hedera.sequenceNumber).toBe(13);
    expect(artifact.hedera.x402TxUrl).toContain("0.0.11717121-1796406957-104821917");
  });

  it("reads reputation summary and logs feedback to HCS", async () => {
    const readContract = vi.fn().mockResolvedValue([3n, 285n, 0]);
    const tryLog = vi.fn().mockResolvedValue({
      sequenceNumber: 14,
      transactionId: "0.0.11717121-1796407000-000000001",
      bytes: 220,
      truncated: false,
      txUrl: "https://hashscan.io/testnet/transaction/0.0.11717121-1796407000-000000001",
    });

    const client = createErc8004Client({
      rpcUrl: "https://sepolia.base.org",
      identityRegistry: DEFAULT_ERC8004_IDENTITY_REGISTRY,
      reputationRegistry: DEFAULT_ERC8004_REPUTATION_REGISTRY,
      publicClient: { readContract } as never,
    });

    const summary = await client.getReputationSummary({ agentId: 7n, tag1: "starred" });
    expect(summary.count).toBe(3n);
    expect(summary.summaryValue).toBe(285n);

    const receipt = await client.logFeedbackToHcs(
      { log: vi.fn(), tryLog },
      {
        agentId: "7",
        value: 95,
        tag1: "starred",
        tag2: "x402-oracle",
        feedbackURI: "https://hashscan.io/testnet/transaction/0.0.11717121-1796406969-015482425",
        feedbackHash: "0x1111111111111111111111111111111111111111111111111111111111111111",
      }
    );
    expect(receipt?.sequenceNumber).toBe(14);
    expect(tryLog).toHaveBeenCalledOnce();
  });
});
