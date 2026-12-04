import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  encodePacked,
  http,
  keccak256,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { IDENTITY_REGISTRY_ABI, REPUTATION_REGISTRY_ABI } from "./abi.js";
import type { AuditLogger, AuditReceipt } from "../hedera/audit.js";
import { hashscanTopicUrl, hashscanTxUrl } from "../hedera/hashscan.js";

export interface AgentRegistrationFile {
  type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1";
  name: string;
  description: string;
  image?: string;
  services: Array<{
    name: string;
    endpoint: string;
    version?: string;
  }>;
  x402Support: boolean;
  active: boolean;
  registrations: Array<{
    agentId: number | string;
    agentRegistry: string;
  }>;
  supportedTrust: string[];
}

export interface FeedbackAuthPayload {
  agentId: string;
  clientAddress: `0x${string}`;
  indexLimit: string;
  expiry: number;
  chainId: number;
  identityRegistry: `0x${string}`;
  signerAddress: `0x${string}`;
  signature: Hex;
}

export interface HcsFeedbackArtifact {
  version: "1.0";
  standard: "ERC-8004-HCS-Proof";
  agentId: string;
  ensName: string;
  value: number;
  valueDecimals: number;
  tag1: string;
  tag2: string;
  endpoint: string;
  hedera: {
    network: "testnet";
    topicId: string;
    topicUrl: string;
    sequenceNumber: number | null;
    transactionId: string | null;
    txUrl: string | null;
    x402TxId?: string;
    x402TxUrl?: string;
  };
  createdAt: string;
}

export function buildRegistrationDataUri(opts: {
  name: string;
  description: string;
  ensName: string;
  a2aUrl: string;
  hederaTopicId?: string;
  agentId?: string;
  identityRegistry: `0x${string}`;
  chainId?: number;
}): string {
  const chainId = opts.chainId ?? baseSepolia.id;
  const services: AgentRegistrationFile["services"] = [
    { name: "A2A", endpoint: `${opts.a2aUrl.replace(/\/+$/, "")}/.well-known/agent.json`, version: "0.3.0" },
    { name: "ENS", endpoint: opts.ensName },
  ];
  if (opts.hederaTopicId) {
    services.push({ name: "HederaHCS", endpoint: hashscanTopicUrl(opts.hederaTopicId) });
  }

  const regFile: AgentRegistrationFile = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: opts.name,
    description: opts.description,
    services,
    x402Support: true,
    active: true,
    registrations: opts.agentId
      ? [{ agentId: opts.agentId, agentRegistry: `eip155:${chainId}:${opts.identityRegistry}` }]
      : [],
    supportedTrust: ["reputation", "crypto-economic", "hedera-hcs-audit"],
  };

  const b64 = Buffer.from(JSON.stringify(regFile)).toString("base64");
  return `data:application/json;base64,${b64}`;
}

/** Signs an ERC-8004 feedback authorization tuple binding (agentId, client, indexLimit, expiry, chainId, registry). */
export async function signFeedbackAuth(opts: {
  signerPrivateKey: `0x${string}`;
  agentId: bigint;
  clientAddress: `0x${string}`;
  indexLimit: bigint;
  expiry: number;
  chainId?: number;
  identityRegistry: `0x${string}`;
}): Promise<FeedbackAuthPayload> {
  const account = privateKeyToAccount(opts.signerPrivateKey);
  const chainId = opts.chainId ?? baseSepolia.id;
  const digest = keccak256(
    encodePacked(
      ["uint256", "address", "uint64", "uint256", "uint256", "address", "address"],
      [
        opts.agentId,
        opts.clientAddress,
        opts.indexLimit,
        BigInt(opts.expiry),
        BigInt(chainId),
        opts.identityRegistry,
        account.address,
      ]
    )
  );
  const signature = await account.signMessage({ message: { raw: digest } });
  return {
    agentId: opts.agentId.toString(),
    clientAddress: opts.clientAddress,
    indexLimit: opts.indexLimit.toString(),
    expiry: opts.expiry,
    chainId,
    identityRegistry: opts.identityRegistry,
    signerAddress: account.address,
    signature,
  };
}

/** Builds an immutable HCS-anchored reputation artifact + data URI + keccak256 feedbackHash for ERC-8004. */
export function buildHcsFeedbackUri(opts: {
  agentId: bigint;
  ensName: string;
  value: number;
  valueDecimals?: number;
  tag1: string;
  tag2: string;
  endpoint: string;
  topicId: string;
  hcsReceipt?: AuditReceipt | null;
  x402TxId?: string;
  now?: Date;
}): {
  artifact: HcsFeedbackArtifact;
  feedbackURI: string;
  feedbackHash: Hex;
} {
  const createdAt = (opts.now ?? new Date()).toISOString();
  const artifact: HcsFeedbackArtifact = {
    version: "1.0",
    standard: "ERC-8004-HCS-Proof",
    agentId: opts.agentId.toString(),
    ensName: opts.ensName,
    value: opts.value,
    valueDecimals: opts.valueDecimals ?? 0,
    tag1: opts.tag1,
    tag2: opts.tag2,
    endpoint: opts.endpoint,
    hedera: {
      network: "testnet",
      topicId: opts.topicId,
      topicUrl: hashscanTopicUrl(opts.topicId),
      sequenceNumber: opts.hcsReceipt?.sequenceNumber ?? null,
      transactionId: opts.hcsReceipt?.transactionId ?? null,
      txUrl: opts.hcsReceipt?.txUrl ?? null,
      ...(opts.x402TxId
        ? {
            x402TxId: opts.x402TxId,
            x402TxUrl: hashscanTxUrl(opts.x402TxId),
          }
        : {}),
    },
    createdAt,
  };

  const canonical = JSON.stringify(artifact);
  const feedbackHash = keccak256(encodePacked(["string"], [canonical]));
  const feedbackURI = opts.hcsReceipt?.txUrl
    ? opts.hcsReceipt.txUrl
    : `data:application/json;base64,${Buffer.from(canonical).toString("base64")}`;

  return { artifact, feedbackURI, feedbackHash };
}

export interface Erc8004Client {
  registerAgent(agentURI: string): Promise<{ txHash: Hex; agentId: bigint | null }>;
  submitFeedback(params: {
    agentId: bigint;
    value: bigint;
    valueDecimals?: number;
    tag1: string;
    tag2: string;
    endpoint: string;
    feedbackURI: string;
    feedbackHash: Hex;
  }): Promise<{ txHash: Hex }>;
  getReputationSummary(params: {
    agentId: bigint;
    clientAddresses?: `0x${string}`[];
    tag1?: string;
    tag2?: string;
  }): Promise<{ count: bigint; summaryValue: bigint; summaryValueDecimals: number }>;
  logFeedbackToHcs(
    logger: AuditLogger,
    data: {
      agentId: string;
      value: number;
      tag1: string;
      tag2: string;
      feedbackURI: string;
      feedbackHash: Hex;
      txHash?: Hex;
    }
  ): Promise<AuditReceipt | null>;
}

export function createErc8004Client(opts: {
  rpcUrl: string;
  identityRegistry: `0x${string}`;
  reputationRegistry: `0x${string}`;
  privateKey?: `0x${string}`;
  publicClient?: PublicClient;
  walletClient?: WalletClient;
}): Erc8004Client {
  const publicClient =
    opts.publicClient ??
    createPublicClient({
      chain: baseSepolia,
      transport: http(opts.rpcUrl),
    });

  const account = opts.privateKey ? privateKeyToAccount(opts.privateKey) : undefined;
  const walletClient =
    opts.walletClient ??
    (account
      ? createWalletClient({
          account,
          chain: baseSepolia,
          transport: http(opts.rpcUrl),
        })
      : undefined);

  return {
    async registerAgent(agentURI) {
      if (!walletClient || !account) {
        throw new Error("DEPLOYER_PRIVATE_KEY is required to register on ERC-8004 IdentityRegistry");
      }
      const txHash = await walletClient.writeContract({
        address: opts.identityRegistry,
        abi: IDENTITY_REGISTRY_ABI,
        functionName: "register",
        args: [agentURI],
        account,
        chain: baseSepolia,
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
      let agentId: bigint | null = null;
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({
            abi: IDENTITY_REGISTRY_ABI,
            data: log.data,
            topics: log.topics,
          });
          if (decoded.eventName === "Registered") {
            agentId = decoded.args.agentId;
            break;
          }
        } catch {
          /* ignore non-matching logs */
        }
      }
      return { txHash, agentId };
    },

    async submitFeedback(params) {
      if (!walletClient || !account) {
        throw new Error("DEPLOYER_PRIVATE_KEY is required to submit ERC-8004 feedback");
      }
      const txHash = await walletClient.writeContract({
        address: opts.reputationRegistry,
        abi: REPUTATION_REGISTRY_ABI,
        functionName: "giveFeedback",
        args: [
          params.agentId,
          params.value,
          params.valueDecimals ?? 0,
          params.tag1,
          params.tag2,
          params.endpoint,
          params.feedbackURI,
          params.feedbackHash,
        ],
        account,
        chain: baseSepolia,
      });
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      return { txHash };
    },

    async getReputationSummary(params) {
      const [count, summaryValue, summaryValueDecimals] = await publicClient.readContract({
        address: opts.reputationRegistry,
        abi: REPUTATION_REGISTRY_ABI,
        functionName: "getSummary",
        args: [
          params.agentId,
          params.clientAddresses ?? [],
          params.tag1 ?? "",
          params.tag2 ?? "",
        ],
      });
      return { count, summaryValue, summaryValueDecimals };
    },

    async logFeedbackToHcs(logger, data) {
      return logger.tryLog({
        type: "erc8004_feedback",
        data,
      });
    },
  };
}
