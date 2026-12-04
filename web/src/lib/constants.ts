export const AEGIS_CONFIG = {
  ensName: process.env.NEXT_PUBLIC_ENS_NAME || "aegis-vault.eth",
  sepoliaRpcUrl:
    process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
  baseSepoliaRpcUrl:
    process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
  hookAddress: (process.env.HOOK_ADDRESS ||
    "0xb24f8f8a27f8981d4d7cd021707110170c0410C0") as `0x${string}`,
  poolManagerAddress: "0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408" as const,
  ownerWallet: "0x61c84B0441F350A219310D491d20001f842893F3" as const,
  hederaAccountId: process.env.HEDERA_ACCOUNT_ID || "0.0.11717121",
  hcsTopicId: process.env.HCS_TOPIC_ID || "0.0.11728906",
  hederaScheduleId: "0.0.11728912",
  hederaMirrorUrl:
    process.env.HEDERA_MIRROR_URL ||
    "https://testnet.mirrornode.hedera.com/api/v1",
  erc8004IdentityRegistry:
    process.env.ERC8004_IDENTITY_REGISTRY ||
    "0x8004A818BFB912233c491871b3d84c89A494BD9e",
  erc8004ReputationRegistry:
    process.env.ERC8004_REPUTATION_REGISTRY ||
    "0x8004B663056A597Dffe9eCcC1965A193B7388713",
  erc8004AgentId: process.env.ERC8004_AGENT_ID || "1",
  a2aBaseUrl: process.env.A2A_BASE_URL || "http://localhost:4020",
};

export const EXPLORERS = {
  baseSepoliaAddress: (addr: string) =>
    `https://sepolia.basescan.org/address/${addr}`,
  sepoliaEns: (name: string) =>
    `https://sepolia.app.ens.domains/${name}`,
  hashscanTopic: (topicId: string) =>
    `https://hashscan.io/testnet/topic/${topicId}`,
  hashscanAccount: (accountId: string) =>
    `https://hashscan.io/testnet/account/${accountId}`,
  hashscanSchedule: (scheduleId: string) =>
    `https://hashscan.io/testnet/schedule/${scheduleId}`,
  hashscanTx: (txId: string) => {
    const normalized = txId.includes("@")
      ? (() => {
          const [acc, ts] = txId.split("@");
          const [sec, nano] = ts.split(".");
          return `${acc}-${sec}-${nano ?? "0"}`;
        })()
      : txId;
    return `https://hashscan.io/testnet/transaction/${normalized}`;
  },
};
