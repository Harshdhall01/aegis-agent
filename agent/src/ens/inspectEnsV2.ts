import "dotenv/config";
import { createPublicClient, http, namehash, keccak256, toHex, parseAbi } from "viem";
import { sepolia } from "viem/chains";

const ENS_NAME = process.env.ENS_POLICY_NAME || "aegis-vault.eth";
const RESOLVER_ADDRESS = "0x7932d57AB72C103342f6353aA88a763285eC45a9" as const;

const EAC_PROBE_ABI = parseAbi([
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
  "function text(bytes32 node, string key) view returns (string)",
  "function hasRoles(bytes32 resource, uint256 roleBitmap, address account) view returns (bool)",
  "function rootResource() view returns (bytes32)",
  "function owner() view returns (address)",
]);

async function main() {
  const rpcUrl = process.env.SEPOLIA_RPC_URL;
  if (!rpcUrl) {
    throw new Error("Missing SEPOLIA_RPC_URL in .env");
  }

  const client = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  });

  const node = namehash(ENS_NAME);
  const bytecode = await client.getBytecode({ address: RESOLVER_ADDRESS });

  console.log("=== ENSv2 Resolver & EAC Audit ===");
  console.log("ENS Name:", ENS_NAME);
  console.log("Namehash:", node);
  console.log("Resolver Address:", RESOLVER_ADDRESS);
  console.log("Has Contract Bytecode:", Boolean(bytecode && bytecode.length > 2));

  const keys = [
    "com.aegis.volatilityThreshold",
    "com.aegis.maxSlippageBps",
    "com.aegis.riskMode",
    "com.aegis.oraclePriceUsd",
  ];

  console.log("\n--- Live Text Records ---");
  for (const key of keys) {
    try {
      const val = await client.readContract({
        address: RESOLVER_ADDRESS,
        abi: EAC_PROBE_ABI,
        functionName: "text",
        args: [node, key],
      });
      console.log(`  ${key} = "${val}"`);
    } catch (err) {
      console.log(`  ${key} -> read error: ${(err as Error).message}`);
    }
  }

  // Probe ERC-165 interfaces & EAC selectors
  const interfaces: Record<string, `0x${string}`> = {
    "ERC-165 (0x01ffc9a7)": "0x01ffc9a7",
    "ITextResolver (0x59d1d43c)": "0x59d1d43c",
    "IAddrResolver (0x3b3b57de)": "0x3b3b57de",
    "IExtendedResolver (0x9061b923)": "0x9061b923",
  };

  console.log("\n--- Supported Resolver Interfaces ---");
  for (const [label, selector] of Object.entries(interfaces)) {
    try {
      const supported = await client.readContract({
        address: RESOLVER_ADDRESS,
        abi: EAC_PROBE_ABI,
        functionName: "supportsInterface",
        args: [selector],
      });
      console.log(`  ${label}: ${supported}`);
    } catch {
      console.log(`  ${label}: false (or reverted)`);
    }
  }

  console.log("\n--- EAC Resource Hashes (for Key-Level Delegation) ---");
  console.log("  keccak256('com.aegis.riskMode'):", keccak256(toHex("com.aegis.riskMode")));
  console.log(
    "  keccak256('com.aegis.volatilityThreshold'):",
    keccak256(toHex("com.aegis.volatilityThreshold"))
  );
  console.log(
    "  keccak256('com.aegis.maxSlippageBps'):",
    keccak256(toHex("com.aegis.maxSlippageBps"))
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
